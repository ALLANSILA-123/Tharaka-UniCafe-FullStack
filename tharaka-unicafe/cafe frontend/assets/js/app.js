let meals = [];

let recentOrders = [];
let notifications = [];
const appDataVersion = "unicafe-empty-2026-12-31";
if (localStorage.getItem("unicafe-app-data-version") !== appDataVersion) {
  [
    "unicafe-cart",
    "unicafe-meal-stock",
    "unicafe-demo-accounts",
    "unicafe-demo-username",
    "unicafe-demo-signed-in"
  ].forEach(key => localStorage.removeItem(key));
  [
    "unicafe-cart",
    "unicafe-pickup-passes",
    "unicafe-active-pickup-pass",
    "unicafe-demo-username",
    "unicafe-demo-signed-in"
  ].forEach(key => sessionStorage.removeItem(key));
  localStorage.setItem("unicafe-app-data-version", appDataVersion);
}

let cart = JSON.parse(sessionStorage.getItem("unicafe-cart") || "{}");
let pendingLivePaymentOrderId = Number(sessionStorage.getItem("unicafe-pending-live-payment-order")) || null;
let selectedOrderId = null;
const savedMealStock = JSON.parse(localStorage.getItem("unicafe-meal-stock") || "null");
let mealStock = Object.fromEntries(meals.map(meal => {
  const savedStock = savedMealStock?.[meal.id];
  const reservedInCart = Math.max(0, Number(cart[meal.id]) || 0);
  return [meal.id, Number.isInteger(savedStock) && savedStock >= 0 ? savedStock : Math.max(0, 50 - reservedInCart)];
}));
localStorage.setItem("unicafe-meal-stock", JSON.stringify(mealStock));
let pickupPasses = {};
let openPickupQrOrderId = null;
let currentPage = "student";

const content = document.querySelector("#content");
const formatKES = value => `KES ${value.toLocaleString("en-KE")}`;
const API_BASE = `${window.location.origin}/Cafe/backend%20cafe/index.php/api`;
const MEAL_IMAGE_FALLBACK = "assets/images/meal-placeholder.svg";
const PREDINE_UPLOADS_BASE = `http://${window.location.hostname}:3001`;
let csrfToken = "";
let signedInAccount = null;
let isSignedIn = false;
let pendingDemoPayment = null;
let demoPaymentCancelRequested = false;

async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");
  if (options.body && !(options.body instanceof Blob)) headers.set("Content-Type", "application/json");
  if (csrfToken && !["GET", "HEAD"].includes((options.method || "GET").toUpperCase())) {
    headers.set("X-CSRF-Token", csrfToken);
  }
  const response = await fetch(API_BASE + path, {
    ...options,
    headers,
    credentials: "include"
  });
  const rawResponse = await response.text();
  let payload;
  try {
    payload = JSON.parse(rawResponse);
  } catch {
    console.error("API returned a non-JSON response.", {
      url: response.url,
      status: response.status,
      response: rawResponse
    });
    const message = response.ok
      ? "The backend returned a non-JSON response. Check the API URL and PHP/Apache logs."
      : `The backend returned HTTP ${response.status} without JSON. Check API routing and PHP/Apache logs.`;
    throw new Error(message);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || typeof payload.success !== "boolean") {
    console.error("API returned malformed JSON.", {
      url: response.url,
      status: response.status,
      response: rawResponse
    });
    throw new Error("The backend returned malformed JSON. Check the API URL and PHP/Apache logs.");
  }
  if (!response.ok || payload.success === false) {
    const error = new Error(payload.message || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return payload;
}

function resolveMealImageUrl(value) {
  const imageUrl = typeof value === "string" ? value.trim() : "";
  if (!imageUrl) return "";
  if (imageUrl.startsWith("/uploads/")) return `${PREDINE_UPLOADS_BASE}${imageUrl}`;
  try {
    const url = new URL(imageUrl, window.location.origin);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    if (url.pathname.startsWith("/uploads/") && ["localhost", "127.0.0.1"].includes(url.hostname)) {
      url.protocol = "http:";
      url.host = `${window.location.hostname}:3001`;
    }
    return url.href;
  } catch {
    return "";
  }
}

function mealPhotoMarkup(meal, className = "") {
  const hasImage = Boolean(meal.image);
  const source = hasImage ? meal.image : MEAL_IMAGE_FALLBACK;
  return `<img class="${className}" data-meal-photo data-fallback-applied="${!hasImage}" src="${escapeHtml(source)}" data-fallback-src="${MEAL_IMAGE_FALLBACK}" alt="${hasImage ? escapeHtml(meal.name) : ""}" loading="lazy">`;
}

function bindMealImageFallbacks(root) {
  root.querySelectorAll("img[data-meal-photo]").forEach(image => {
    image.addEventListener("error", () => {
      if (image.dataset.fallbackApplied !== "true") {
        image.dataset.fallbackApplied = "true";
        image.src = image.dataset.fallbackSrc;
        image.alt = "";
        return;
      }
      image.closest(".meal-image-wrap, .mini-meal-photo")?.classList.add("meal-image-fallback-visible");
    });
  });
}

function updatePickupQrModal(pass = pickupPasses[openPickupQrOrderId]) {
  if (!openPickupQrOrderId) return;
  const qrContainer = document.querySelector("#pickupQrCanvas");
  const reference = document.querySelector("#pickupQrCode");
  const status = document.querySelector("#pickupQrStatus");
  if (!qrContainer || !reference || !status) return;
  qrContainer.replaceChildren();
  reference.textContent = openPickupQrOrderId;
  const active = pass?.status === "active" && typeof pass.token === "string" && pass.token;
  qrContainer.hidden = !active;
  if (!active) {
    status.textContent = pass?.status === "served"
      ? "Used / Invalid · This order has already been collected."
      : "Expired / Invalid · This ticket can no longer be scanned.";
    return;
  }
  status.textContent = "Present this QR code at the collection counter.";
  if (typeof QRCode !== "function") {
    qrContainer.hidden = true;
    status.textContent = "The QR code could not be rendered. Please reload and try again.";
    console.error("The QR code library did not load.");
    return;
  }
  new QRCode(qrContainer, {
    text: pass.token,
    width: 280,
    height: 280,
    colorDark: "#10251b",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.Q
  });
}

function resolveAvatarUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim(), window.location.origin);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function setAvatarContent(element, account, name) {
  if (!element) return;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "GU";
  const avatarUrl = resolveAvatarUrl(account?.avatar_url);
  element.replaceChildren();
  if (!avatarUrl) {
    element.textContent = initials;
    return;
  }
  const image = document.createElement("img");
  image.src = avatarUrl;
  image.alt = "";
  image.addEventListener("error", () => {
    element.textContent = initials;
  }, { once: true });
  element.append(image);
}

async function loadMeals(silent = false) {
  const activeCategory = document.querySelector(".category-tab.active")?.dataset.category || "All";
  const searchQuery = document.querySelector("#menuSearch")?.value || "";
  try {
    const payload = await apiRequest("/meals");
    if (Array.isArray(payload.data)) {
      meals = payload.data.map(meal => ({
        id: meal.id,
        name: meal.name,
        category: meal.category,
        price: Number(meal.price),
        description: meal.description || "",
        image: resolveMealImageUrl(meal.image_url),
        badge: Number(meal.available) ? "Available" : "Unavailable"
      }));
      mealStock = Object.fromEntries(payload.data.map(meal => {
        const availableStock = Number(meal.stock) || 0;
        const inCart = Math.max(0, Number(cart[meal.id]) || 0);
        return [meal.id, Math.max(0, availableStock - inCart)];
      }));
      localStorage.setItem("unicafe-meal-stock", JSON.stringify(mealStock));
      if (currentPage === "menu") {
        const selectedCategory = document.querySelector(".category-tab.active")?.dataset.category || activeCategory;
        const currentQuery = document.querySelector("#menuSearch")?.value ?? searchQuery;
        renderMenuCards(selectedCategory, currentQuery);
      }
      if (!silent) updateCart();
    }
  } catch (error) {
    if (!silent) showToast(error instanceof Error ? error.message : "Could not load the live menu.");
  }
}

function pageHeading(eyebrow, title, action = "") {
  const today = new Date().toLocaleDateString("en-KE", { weekday: "long", month: "long", day: "numeric" });
  return `<div class="page-heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1></div>${action || `<span class="date-text">${today}</span>`}</div>`;
}

function orderProgress(order) {
  if (order && ["cancelled", "payment_failed"].includes(order.rawStatus)) {
    const message = order.rawStatus === "payment_failed"
      ? "Payment failed, so this order did not proceed."
      : "This order was cancelled.";
    return `<div class="alert alert-danger mb-0 d-flex align-items-start gap-2" role="status">
      <i class="fa-solid fa-circle-xmark mt-1"></i><div><strong>Order Cancelled</strong><div class="small">${message}</div></div>
    </div>`;
  }
  const collected = order?.rawStatus === "served";
  return `<div class="progress-track three-step">
    <div class="step done"><i class="fa-solid fa-check"></i><span>Paid</span></div>
    <div class="step done"><i class="fa-solid fa-check"></i><span>Accepted</span></div>
    <div class="step ${collected ? "done" : ""}"><i class="fa-solid ${collected ? "fa-check" : "fa-bag-shopping"}"></i><span>${collected ? "Collected" : "Ready for Pickup"}</span></div>
  </div>`;
}

function orderStatusLabel(rawStatus) {
  if (rawStatus === "served") return "Collected";
  if (rawStatus === "awaiting_collection") return "Ready for Pickup";
  return rawStatus.split("_").map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

function renderStudent() {
  const studentName = signedInAccount?.full_name?.trim() || signedInAccount?.username?.trim() || "Student";
  const greetingName = studentName.split(/\s+/)[0];
  const inProgressStatuses = new Set(["pending_payment", "paid", "awaiting_collection"]);
  const completedStatuses = new Set(["served", "verified"]);
  const paidStatuses = new Set(["paid", "awaiting_collection", "verified", "served"]);
  const inProgressCount = recentOrders.filter(order => inProgressStatuses.has(order.rawStatus)).length;
  const completedCount = recentOrders.filter(order => completedStatuses.has(order.rawStatus)).length;
  const totalSpent = recentOrders.reduce(
    (total, order) => total + (paidStatuses.has(order.rawStatus) ? order.total : 0),
    0
  );
  const currentOrder = recentOrders.find(order => order.rawStatus === "awaiting_collection")
    || recentOrders.find(order => order.rawStatus === "served");
  const currentPass = currentOrder ? pickupPasses[currentOrder.id] : null;
  content.innerHTML = `${pageHeading("Student dashboard", "Welcome, " + escapeHtml(greetingName))}
    <div class="stats-grid">
      <div class="stat-card"><div class="stat-top"><span>Total orders</span><span class="stat-icon"><i class="fa-solid fa-bag-shopping"></i></span></div><strong>${recentOrders.length.toLocaleString("en-KE")}</strong><small>All orders placed</small></div>
      <div class="stat-card"><div class="stat-top"><span>In progress</span><span class="stat-icon"><i class="fa-solid fa-clock"></i></span></div><strong>${inProgressCount.toLocaleString("en-KE")}</strong><small>Active orders</small></div>
      <div class="stat-card"><div class="stat-top"><span>Completed</span><span class="stat-icon"><i class="fa-solid fa-circle-check"></i></span></div><strong>${completedCount.toLocaleString("en-KE")}</strong><small>Served orders</small></div>
      <div class="stat-card"><div class="stat-top"><span>Total spent</span><span class="stat-icon"><i class="fa-solid fa-wallet"></i></span></div><strong>${formatKES(totalSpent)}</strong><small>Paid orders</small></div>
    </div>
    <div class="dashboard-grid">
      <div>
        <div class="panel"><div class="panel-header"><h2>Recent orders</h2><button class="text-button" data-page="orders">View all</button></div>
          ${recentOrders.length ? recentOrders.slice(0, 3).map(order => `<div class="order-card"><div class="mini-meal-photo">${mealPhotoMarkup({ name: order.meal, image: order.image }, "order-thumb")}<span class="meal-photo-placeholder" aria-hidden="true"><i class="fa-solid fa-utensils"></i></span></div><div class="order-info"><strong>${escapeHtml(order.id)} · ${escapeHtml(order.meal)}</strong><small>${escapeHtml(order.date)}</small></div><span class="status">${escapeHtml(order.status)}</span></div>`).join("") : '<div class="panel p-4 text-muted">No recent orders.</div>'}
        </div>
        <div class="panel mt-3"><div class="panel-header"><h2>Recommended for you</h2><button class="text-button" data-page="menu">Browse menu</button></div>
          <div class="row g-2 p-2">${meals.length ? meals.slice(0, 3).map(meal => `<div class="col-md-4"><div class="d-flex align-items-center gap-2 p-2"><div class="mini-meal-photo">${mealPhotoMarkup(meal)}<span class="meal-photo-placeholder" aria-hidden="true"><i class="fa-solid fa-utensils"></i></span></div><div class="flex-grow-1"><strong style="font-size:12px">${escapeHtml(meal.name)}</strong><br><small class="text-muted">${formatKES(meal.price)}</small></div></div></div>`).join("") : '<div class="col-12 p-3 text-muted">No recommended meals yet.</div>'}</div>
        </div>
      </div>
      <div class="panel progress-card"><h3>Current order</h3>${currentOrder
        ? `<div class="p-3"><strong>${escapeHtml(currentOrder.id)}</strong><span class="status ms-2">${escapeHtml(currentOrder.status)}</span><p class="small text-muted mt-2 mb-0">${escapeHtml(currentOrder.meal)}</p>${currentPass ? pickupPassCard(currentPass) : currentOrder.rawStatus === "awaiting_collection" ? '<p class="small text-danger mt-2 mb-0">Your pickup QR ticket is not available yet. Refresh your orders shortly.</p>' : ""}</div>`
        : '<div class="p-4 text-muted">No active order.</div>'}</div>
    </div>`;
  bindMealImageFallbacks(content);
  renderPickupQrCodes(content);
}

function renderMenu(activeCategory = "All", searchQuery = "") {
  content.innerHTML = `<section class="cafeteria-hero"><div class="hero-copy"><p><i class="fa-solid fa-location-dot"></i> THE CAMPUS KITCHEN</p><h1>Good food.<br><span>Great studying.</span></h1><p class="hero-subtitle">Find your campus favorites and plan your next meal. All in one place.</p></div><div class="hero-photo" role="img" aria-label="Fresh university cafeteria meal"></div></section>
    <section class="menu-section"><div class="menu-status-row"><div class="cafeteria-status closed" id="cafeteriaStatus"><span class="status-dot"></span><div><strong id="cafeteriaStatusLabel">Closed</strong><small id="cafeteriaHoursLabel">Open 7:00 AM - 6:30 PM</small></div></div></div>
    <div class="menu-heading"><div><p>MADE FOR CAMPUS</p><h2>Today's menu</h2><small>Fresh meals, ready for campus.</small></div></div>
    <div class="menu-toolbar"><div class="search-box"><i class="fa-solid fa-magnifying-glass"></i><input id="menuSearch" class="form-control" placeholder="Search meals..."></div><div class="category-tabs" id="categoryTabs"><button class="category-tab active" data-category="All"><i class="fa-solid fa-border-all"></i> All meals</button><button class="category-tab" data-category="Breakfast"><i class="fa-solid fa-mug-hot"></i> Breakfast</button><button class="category-tab" data-category="Lunch"><i class="fa-solid fa-leaf"></i> Main dishes</button><button class="category-tab" data-category="Snacks"><i class="fa-solid fa-burger"></i> Snacks</button><button class="category-tab" data-category="Drinks"><i class="fa-solid fa-martini-glass-citrus"></i> Drinks</button></div></div>
    <div class="results-count"><span id="resultCount">${meals.length} meals shown</span></div><div class="meal-grid" id="mealGrid">${mealCards(meals)}</div></section>`;
  bindMenuInteractions(activeCategory, searchQuery);
}

function updateCafeteriaStatus() {
  const status = document.querySelector("#cafeteriaStatus");
  const label = document.querySelector("#cafeteriaStatusLabel");
  const hours = document.querySelector("#cafeteriaHoursLabel");
  if (!status || !label || !hours) return;
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const isOpen = minutes >= 7 * 60 && minutes < 18 * 60 + 30;
  status.classList.toggle("open", isOpen);
  status.classList.toggle("closed", !isOpen);
  label.textContent = isOpen ? "Cafeteria open" : "Cafeteria closed";
  hours.textContent = isOpen
    ? `Closes at 6:30 PM · ${now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : `Opens at 7:00 AM · ${now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function mealCards(items) {
  return items.map(meal => {
    const available = mealStock[meal.id];
    const soldOut = available === 0;
    return `<article class="meal-card" data-meal-id="${escapeHtml(meal.id)}"><div class="meal-image-wrap">${mealPhotoMarkup(meal)}<span class="meal-photo-placeholder" aria-hidden="true"><i class="fa-solid fa-utensils"></i><span>Meal photo unavailable</span></span><span class="meal-badge">${escapeHtml(meal.badge)}</span><button class="meal-favorite" data-favorite="${escapeHtml(meal.id)}" aria-label="Save ${escapeHtml(meal.name)}"><i class="fa-regular fa-heart"></i></button></div><div class="meal-body"><span class="meal-category">${escapeHtml(meal.category)}</span><h3>${escapeHtml(meal.name)}</h3><p>${escapeHtml(meal.description)}</p><small class="meal-stock${soldOut ? " sold-out" : ""}" data-stock-for="${escapeHtml(meal.id)}">${available} ${available === 1 ? "portion" : "portions"} available</small><div class="meal-footer"><strong>${formatKES(meal.price)}</strong><button class="add-to-cart" data-add="${escapeHtml(meal.id)}" aria-label="${soldOut ? `${escapeHtml(meal.name)} sold out` : `Add ${escapeHtml(meal.name)} to cart`}" ${soldOut ? "disabled" : ""}>${soldOut ? "Sold out" : '<i class="fa-solid fa-plus"></i> Add'}</button></div></div></article>`;
  }).join("");
}

function bindMenuInteractions(activeCategory = "All", searchQuery = "") {
  updateCafeteriaStatus();
  window.clearInterval(window.cafeteriaStatusTimer);
  window.cafeteriaStatusTimer = window.setInterval(updateCafeteriaStatus, 30000);
  const searchInput = document.querySelector("#menuSearch");
  searchInput.value = searchQuery;
  document.querySelectorAll(".category-tab").forEach(tab => tab.addEventListener("click", () => {
    document.querySelectorAll(".category-tab").forEach(item => item.classList.remove("active"));
    tab.classList.add("active");
    renderMenuCards(tab.dataset.category, searchInput.value);
  }));
  searchInput.addEventListener("input", event => {
    const activeCategory = document.querySelector(".category-tab.active").dataset.category;
    renderMenuCards(activeCategory, event.target.value);
  });
  const categoryTabs = Array.from(document.querySelectorAll(".category-tab"));
  const categoryTab = categoryTabs.find(tab => tab.dataset.category === activeCategory)
    || categoryTabs.find(tab => tab.dataset.category === "All");
  categoryTabs.forEach(tab => tab.classList.toggle("active", tab === categoryTab));
  renderMenuCards(categoryTab.dataset.category, searchInput.value);
}

function renderMenuCards(category, query) {
  const grid = document.querySelector("#mealGrid");
  if (!grid) return;
  const filtered = meals.filter(meal =>
    (category === "All" || meal.category === category)
    && meal.name.toLowerCase().includes(query.toLowerCase())
  );
  grid.innerHTML = filtered.length ? mealCards(filtered) : `<div class="panel p-4 text-muted">No meals match your search.</div>`;
  bindMealImageFallbacks(grid);
  const count = document.querySelector("#resultCount");
  if (count) count.textContent = `${filtered.length} ${filtered.length === 1 ? "meal" : "meals"} shown`;
}

function renderOrders() {
  const passes = Object.values(pickupPasses);
  const passCards = [
    ...passes.filter(pass => pass.status === "active"),
    ...passes.filter(pass => pass.status === "served").slice(0, 3),
    ...passes.filter(pass => pass.status === "expired").slice(0, 3),
    ...passes.filter(pass => pass.status === "unavailable")
  ].map(pickupPassCard).join("");
  const selectedOrder = recentOrders.find(order => order.id === selectedOrderId) || recentOrders[0];
  selectedOrderId = selectedOrder?.id || null;
  content.innerHTML = `${pageHeading("Order history", "My orders", '<span></span>')}
    <div class="orders-date"><span>Today</span><strong>${new Date().toLocaleDateString("en-KE", { weekday: "long", month: "short", day: "numeric" })}</strong></div>
    ${passCards ? `<div class="pickup-section"><p class="eyebrow">Pickup tickets</p><div class="pickup-grid">${passCards}</div></div>` : ""}
    <div class="orders-layout">
      <div class="orders-main">
        <div class="panel table-panel"><div class="panel-header"><h2>Recent and previous orders</h2><button class="text-button" data-page="menu">Place new order</button></div>
          <table class="data-table"><thead><tr><th>Order</th><th>Items</th><th>Date</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>
          ${recentOrders.length ? recentOrders.map(order => `<tr><td><strong>${escapeHtml(order.id)}</strong></td><td>${escapeHtml(order.meal)}</td><td>${escapeHtml(order.date)}</td><td>${formatKES(order.total)}</td><td><span class="status">${escapeHtml(order.status)}</span></td><td><button class="text-button" data-order="${escapeHtml(order.id)}">Track / Receipt</button></td></tr>`).join("") : '<tr><td colspan="6" class="text-center text-muted p-4">No orders yet.</td></tr>'}
          </tbody></table>
        </div>
        ${selectedOrder ? `<div class="panel mt-3 progress-card"><h3>Order progress</h3>${orderProgress(selectedOrder)}</div>` : ""}
      </div>
    </div>`;
  renderPickupQrCodes(content);
}

function pickupPassCard(pass) {
  const collected = pass.status === "served";
  const expired = pass.status === "expired";
  const unavailable = pass.status === "unavailable";
  const items = pass.items ? `<span>Items</span><strong>${escapeHtml(pass.items)}</strong>` : "";
  const total = pass.total ? `<span>Total paid</span><strong>${formatKES(pass.total)}</strong>` : "";
  const qr = pass.status === "active" && pass.token
    ? `<div class="pickup-pass-qr" data-qr-token="${escapeHtml(pass.token)}" role="img" aria-label="Scannable pickup QR code"></div>`
    : "";
  const ticketLabel = collected ? "Used / Invalid" : expired ? "Expired / Invalid" : unavailable ? "QR Unavailable" : "Ready for Pickup";
  return `<article class="pickup-pass ${collected ? "collected" : ""}">
    <div class="pickup-pass-top"><div><p>THARAKA UNICAFE</p><strong>Pickup pass</strong></div><span class="pickup-status ${collected || expired || unavailable ? "collected" : "active"}">${ticketLabel}</span></div>
    <div class="pickup-pass-body"><div class="pickup-details"><span>Order reference</span><strong>${escapeHtml(pass.orderId)}</strong>${items}${total}${pass.expiresAt ? `<span>Valid until</span><strong>${escapeHtml(new Date(pass.expiresAt.replace(" ", "T")).toLocaleString("en-KE"))}</strong>` : ""}${qr}${pass.status === "active" ? `<strong class="pickup-qr-code">${escapeHtml(pass.orderId)}</strong><button class="show-qr-btn" type="button" data-open-qr="${escapeHtml(pass.orderId)}"><i class="fa-solid fa-qrcode"></i> Show larger QR</button>` : `<small>${collected ? "This ticket was used when the order was collected." : expired ? "This ticket can no longer be scanned." : "Your order is paid, but its pickup QR is not available. Refresh your orders shortly."}</small>`}</div></div>
  </article>`;
}

function renderPickupQrCodes(root) {
  root.querySelectorAll("[data-qr-token]").forEach(container => {
    container.replaceChildren();
    if (typeof QRCode !== "function") {
      container.textContent = "QR code could not be rendered.";
      console.error("The QR code library did not load.");
      return;
    }
    new QRCode(container, {
      text: container.dataset.qrToken,
      width: 184,
      height: 184,
      colorDark: "#10251b",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.Q
    });
  });
}

function renderNotifications() {
  const notificationRows = notifications.map(notification => {
    const date = new Date(notification.created_at);
    const created = Number.isNaN(date.getTime()) ? "" : date.toLocaleString("en-KE");
    const unread = !Boolean(Number(notification.is_read));
    return `<article class="panel p-3 mb-2${unread ? " border-start border-4 border-success" : ""}">
      <div class="d-flex justify-content-between gap-3"><strong>${escapeHtml(notification.title)}</strong><small class="text-muted">${escapeHtml(created)}</small></div>
      <p class="mb-0 mt-2">${escapeHtml(notification.message)}</p>
    </article>`;
  }).join("");
  content.innerHTML = `${pageHeading("Updates", "Notifications", `<button class="btn btn-outline-secondary btn-sm" id="markRead">Mark all read</button>`)}
    ${notificationRows || '<div class="panel p-4 text-muted">No notifications.</div>'}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

async function refreshStudentData() {
  if (!isSignedIn) return;
  const results = await Promise.allSettled([
    apiRequest("/orders"),
    apiRequest("/notifications"),
    apiRequest("/qr-tickets")
  ]);
  if (!isSignedIn) return;
  const sessionExpired = results.find(result =>
    result.status === "rejected" && result.reason?.status === 401
  );
  if (sessionExpired) {
    isSignedIn = false;
    signedInAccount = null;
    csrfToken = "";
    recentOrders = [];
    notifications = [];
    updateAccountBadge(null);
    updateAuthEntryButton();
    showAuthGate("Your session expired. Sign in again to continue.");
    return;
  }

  if (results[0].status === "fulfilled" && Array.isArray(results[0].value.data)) {
    recentOrders = results[0].value.data.map(order => {
      const items = Array.isArray(order.items) ? order.items : [];
      const firstItem = items[0];
      const firstMeal = firstItem && meals.find(meal =>
        (firstItem.meal_id && meal.id === Number(firstItem.meal_id))
        || (firstItem.name && meal.name.toLowerCase() === String(firstItem.name).toLowerCase())
      );
      const rawStatus = String(order.status || "pending");
      const status = orderStatusLabel(rawStatus);
      const createdAt = new Date(order.created_at);
      return {
        id: order.order_reference || String(order.id),
        meal: items.map(item => `${Number(item.quantity) || 0}× ${item.name}`).join(", ") || "Order",
        image: resolveMealImageUrl(firstItem?.image_url || firstItem?.image) || firstMeal?.image || "",
        date: Number.isNaN(createdAt.getTime()) ? "" : createdAt.toLocaleDateString("en-KE"),
        total: Number(order.total_amount) || 0,
        status,
        rawStatus,
        numericId: Number(order.id)
      };
    });
    const previousPasses = pickupPasses;
    pickupPasses = {};
    if (results[2].status === "fulfilled" && Array.isArray(results[2].value.data)) {
      const ticketsByOrderId = new Map(
        results[2].value.data.map(ticket => [Number(ticket.order_id), ticket])
      );
      for (const order of recentOrders) {
        const ticket = ticketsByOrderId.get(order.numericId);
        if (order.rawStatus === "served") {
          pickupPasses[order.id] = {
            orderId: order.id,
            status: "served",
            items: order.meal,
            total: order.total
          };
        } else if (ticket?.status === "active" && typeof ticket.token === "string" && ticket.token) {
          pickupPasses[order.id] = {
            orderId: order.id,
            status: "active",
            token: ticket.token,
            expiresAt: ticket.expires_at,
            items: order.meal,
            total: order.total
          };
        } else if (ticket?.status === "expired") {
          pickupPasses[order.id] = {
            orderId: order.id,
            status: "expired",
            items: order.meal,
            total: order.total
          };
        } else if (order.rawStatus === "awaiting_collection" && previousPasses[order.id]?.status === "active") {
          pickupPasses[order.id] = previousPasses[order.id];
        } else if (order.rawStatus === "awaiting_collection") {
          pickupPasses[order.id] = {
            orderId: order.id,
            status: "unavailable",
            items: order.meal,
            total: order.total
          };
        }
      }
    } else {
      if (results[2].status === "rejected" && results[2].reason?.status !== 401) {
        console.error("Could not load pickup tickets.", results[2].reason);
      }
      for (const order of recentOrders) {
        if (order.rawStatus === "served") {
          pickupPasses[order.id] = {
            orderId: order.id,
            status: "served",
            items: order.meal,
            total: order.total
          };
        } else if (order.rawStatus === "awaiting_collection" && previousPasses[order.id]?.status === "active") {
          pickupPasses[order.id] = previousPasses[order.id];
        } else if (order.rawStatus === "awaiting_collection") {
          pickupPasses[order.id] = {
            orderId: order.id,
            status: "unavailable",
            items: order.meal,
            total: order.total
          };
        }
      }
    }
    updatePickupQrModal();
    if (currentPage === "orders") renderOrders();
    else if (currentPage === "student") renderStudent();
  }

  if (results[1].status === "fulfilled" && Array.isArray(results[1].value.data)) {
    notifications = results[1].value.data;
    if (currentPage === "notifications") renderNotifications();
  }
}

function renderProfile() {
  const account = signedInAccount || {};
  const name = account.full_name || account.username || "Student";
  content.innerHTML = `${pageHeading("Account", "My Profile", '<button class="btn btn-outline-secondary btn-sm" id="profileLogoutButton" type="button"><i class="fa-solid fa-arrow-right-from-bracket me-1"></i>Sign out</button>')}
    <div class="profile-layout">
      <div class="panel profile-card">
        <div class="avatar profile-avatar" id="profileAvatarPreview">--</div>
        <h3 id="profileDisplayName">${escapeHtml(name)}</h3>
        <p>${escapeHtml(account.email || "")}</p>
        <label class="btn btn-outline-secondary btn-sm profile-upload-button" for="profileAvatarUpload"><i class="fa-solid fa-camera me-1"></i>Change photo</label>
        <input id="profileAvatarUpload" class="visually-hidden" type="file" accept="image/*">
        <small class="profile-upload-hint">JPEG, PNG, or WebP · up to 5 MB</small>
        <p class="profile-upload-status" id="profileAvatarStatus" role="status" aria-live="polite"></p>
      </div>
      <div class="panel form-panel">
        <h2 class="fs-5 mb-3">Personal details</h2>
        <form id="profileForm">
          <div class="row g-3">
            <div class="col-md-6"><label class="form-label" for="profileFullName">Full name</label><input id="profileFullName" name="full_name" class="form-control" value="${escapeHtml(account.full_name || "")}" autocomplete="name" required></div>
            <div class="col-md-6"><label class="form-label" for="profileRegistrationNumber">Registration number</label><input id="profileRegistrationNumber" class="form-control" value="${escapeHtml(account.registration_number || "")}" readonly></div>
            <div class="col-md-6"><label class="form-label" for="profileUsername">Username</label><input id="profileUsername" class="form-control" value="${escapeHtml(account.username || "")}" readonly></div>
            <div class="col-md-6"><label class="form-label" for="profileEmail">Email address</label><input id="profileEmail" name="email" type="email" class="form-control" value="${escapeHtml(account.email || "")}" autocomplete="email" required></div>
            <div class="col-md-6"><label class="form-label" for="profilePhone">Phone number</label><input id="profilePhone" name="phone" type="tel" class="form-control" value="${escapeHtml(account.phone || "")}" autocomplete="tel"></div>
            <div class="col-12"><hr><h3 class="fs-6 mb-0">Change password</h3><small class="text-muted">Leave both fields empty to keep your current password.</small></div>
            <div class="col-md-6"><label class="form-label" for="profileCurrentPassword">Current password</label><input id="profileCurrentPassword" name="current_password" type="password" class="form-control" autocomplete="current-password"></div>
            <div class="col-md-6"><label class="form-label" for="profileNewPassword">New password</label><input id="profileNewPassword" name="new_password" type="password" class="form-control" minlength="8" autocomplete="new-password"></div>
            <div class="col-12"><button class="btn btn-primary" type="submit">Save changes</button></div>
          </div>
        </form>
      </div>
    </div>`;
  setAvatarContent(document.querySelector("#profileAvatarPreview"), account, name);
}

async function loadStudentProfile() {
  if (!isSignedIn) return;
  try {
    const payload = await apiRequest("/student/profile");
    if (!isSignedIn || !payload.data || typeof payload.data !== "object") return;
    signedInAccount = payload.data;
    csrfToken = payload.data.csrf_token || csrfToken;
    updateAccountBadge(signedInAccount);
    if (currentPage === "profile") renderProfile();
  } catch (error) {
    if (error?.status === 401) {
      void logoutStudent();
    } else if (currentPage === "profile") {
      showToast(error instanceof Error ? error.message : "Could not load your profile.");
    }
  }
}

function renderStaff() {
  content.innerHTML = `${pageHeading("Staff operations", "Order queue", `<button class="btn btn-primary" id="scanBtn"><i class="fa-solid fa-qrcode me-2"></i>Scan collection code</button>`)}
    <div class="stats-grid"><div class="stat-card"><div class="stat-top"><span>Paid orders</span><span class="stat-icon"><i class="fa-solid fa-credit-card"></i></span></div><strong>0</strong></div><div class="stat-card"><div class="stat-top"><span>Preparing</span><span class="stat-icon"><i class="fa-solid fa-fire-burner"></i></span></div><strong>0</strong></div><div class="stat-card"><div class="stat-top"><span>Ready</span><span class="stat-icon"><i class="fa-solid fa-bell"></i></span></div><strong>0</strong></div><div class="stat-card"><div class="stat-top"><span>Collected today</span><span class="stat-icon"><i class="fa-solid fa-circle-check"></i></span></div><strong>0</strong></div></div>
    <div class="panel table-panel"><div class="panel-header"><h2>Active order queue</h2></div><div class="p-4 text-muted">No active orders.</div></div>`;
}

function renderAdmin() {
  content.innerHTML = `${pageHeading("Administration", "Dashboard")}
    <div class="stats-grid"><div class="stat-card"><div class="stat-top"><span>Registered students</span><span class="stat-icon"><i class="fa-solid fa-users"></i></span></div><strong>0</strong><small>No registered students</small></div><div class="stat-card"><div class="stat-top"><span>Total orders</span><span class="stat-icon"><i class="fa-solid fa-receipt"></i></span></div><strong>0</strong><small>No orders</small></div><div class="stat-card"><div class="stat-top"><span>Today's sales</span><span class="stat-icon"><i class="fa-solid fa-coins"></i></span></div><strong>${formatKES(0)}</strong><small>No transactions</small></div><div class="stat-card"><div class="stat-top"><span>Pending payments</span><span class="stat-icon"><i class="fa-solid fa-clock"></i></span></div><strong>0</strong><small>No pending payments</small></div></div>
    <div class="admin-grid"><div class="panel"><div class="panel-header"><h2>Weekly revenue</h2></div><div class="chart-wrap"><canvas id="salesChart"></canvas></div></div><div class="panel"><div class="panel-header"><h2>Popular meals</h2><button class="text-button" data-page="menu">Manage menu</button></div><div class="p-4 text-muted">No meal data yet.</div></div></div>
    <div class="panel mt-3"><div class="panel-header"><h2>Recent transactions</h2></div><div class="p-4 text-muted">No recent transactions.</div></div>`;
  setTimeout(drawSalesChart, 50);
}

function drawSalesChart() {
  const canvas = document.querySelector("#salesChart");
  if (!canvas) return;
  new Chart(canvas, { type: "bar", data: { labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], datasets: [{ label: "Revenue", data: [0, 0, 0, 0, 0, 0, 0], backgroundColor: "#1b6b4a", borderRadius: 5, barThickness: 24 }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, border: { display: false }, grid: { color: "#edf0ed" }, ticks: { callback: value => `KES ${value / 1000}k`, font: { size: 10 } } }, x: { border: { display: false }, grid: { display: false }, ticks: { font: { size: 10 } } } } } });
}

function navigate(page) {
  if (!isSignedIn) return;
  currentPage = page;
  document.body.classList.toggle("profile-page-active", page === "profile");
  document.querySelectorAll("[data-page]").forEach(el => el.classList.remove("active"));
  document.querySelectorAll(`.nav-item[data-page="${page}"], .topnav-item[data-page="${page}"], .top-profile-button[data-page="${page}"]`).forEach(el => el.classList.add("active"));
  document.querySelector("#sidebar")?.classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
  ({ student: renderStudent, menu: renderMenu, orders: renderOrders, notifications: renderNotifications, profile: renderProfile, staff: renderStaff, admin: renderAdmin })[page]?.();
  if (page === "profile") void loadStudentProfile();
}

function updateCart() {
  const entries = Object.entries(cart).map(([id, quantity]) => ({ meal: meals.find(meal => meal.id === Number(id)), quantity })).filter(item => item.meal);
  const subtotal = entries.reduce((sum, item) => sum + item.meal.price * item.quantity, 0);
  const count = entries.reduce((sum, item) => sum + item.quantity, 0);
  if (Object.keys(cart).length) sessionStorage.setItem("unicafe-cart", JSON.stringify(cart));
  else {
    localStorage.removeItem("unicafe-cart");
    sessionStorage.removeItem("unicafe-cart");
  }
  document.querySelector("#headerCartCount")?.replaceChildren(document.createTextNode(count));
  document.querySelector("#cartCount")?.replaceChildren(document.createTextNode(count));
  document.querySelector("#cartSubtotal").textContent = formatKES(subtotal);
  document.querySelector("#cartFee").textContent = formatKES(entries.length ? 20 : 0);
  document.querySelector("#cartTotal").textContent = formatKES(subtotal + (entries.length ? 20 : 0));
  document.querySelector("#checkoutBtn").disabled = !entries.length;
  const cartItems = document.querySelector("#cartItems");
  cartItems.innerHTML = entries.length ? entries.map(({ meal, quantity }) => `<div class="cart-row"><div class="mini-meal-photo cart-photo-mini">${mealPhotoMarkup(meal)}<span class="meal-photo-placeholder" aria-hidden="true"><i class="fa-solid fa-utensils"></i></span></div><div><strong>${escapeHtml(meal.name)}</strong><small>${formatKES(meal.price)}</small></div><div class="qty-control"><button data-qty="-1" data-id="${escapeHtml(meal.id)}">−</button><span>${quantity}</span><button data-qty="1" data-id="${escapeHtml(meal.id)}" ${mealStock[meal.id] === 0 ? "disabled" : ""}>+</button></div></div>`).join("") : `<div class="text-center text-muted py-5"><i class="fa-solid fa-bag-shopping fs-2 mb-3"></i><p>Your cart is empty</p></div>`;
  bindMealImageFallbacks(cartItems);
}

function clearCartAfterSuccessfulPayment() {
  cart = {};
  localStorage.removeItem("unicafe-cart");
  sessionStorage.removeItem("unicafe-cart");
  updateCart();
  document.querySelector("#cartPayment").hidden = true;
  document.querySelector("#cartReview").hidden = false;
}

function clearPendingLivePayment() {
  pendingLivePaymentOrderId = null;
  sessionStorage.removeItem("unicafe-pending-live-payment-order");
}

function updateMealStockDisplay(id) {
  const meal = meals.find(item => item.id === id);
  const available = mealStock[id];
  document.querySelectorAll(`[data-stock-for="${id}"]`).forEach(label => {
    label.textContent = `${available} ${available === 1 ? "portion" : "portions"} available`;
    label.classList.toggle("sold-out", available === 0);
  });
  const addButton = document.querySelector(`.meal-card[data-meal-id="${id}"] [data-add]`);
  if (addButton) {
    addButton.disabled = available === 0;
    addButton.textContent = available === 0 ? "Sold out" : "Add";
    addButton.setAttribute("aria-label", available === 0 ? `${meal.name} sold out` : `Add ${meal.name} to cart`);
    if (available > 0) addButton.innerHTML = '<i class="fa-solid fa-plus"></i> Add';
  }
}

function changeCartQuantity(id, amount) {
  const meal = meals.find(item => item.id === id);
  if (!meal) return false;
  if (amount > 0 && mealStock[id] < amount) {
    showToast(`${meal.name} is out of stock.`);
    return false;
  }
  const quantity = (Number(cart[id]) || 0) + amount;
  if (quantity <= 0) delete cart[id];
  else cart[id] = quantity;
  mealStock[id] -= amount;
  localStorage.setItem("unicafe-meal-stock", JSON.stringify(mealStock));
  updateCart();
  updateMealStockDisplay(id);
  return true;
}

function addToCart(id) {
  const meal = meals.find(item => item.id === id);
  if (meal && changeCartQuantity(id, 1)) showToast(`${meal.name} added to your cart`);
}

function showToast(message) {
  document.querySelector("#toastMessage").textContent = message;
  bootstrap.Toast.getOrCreateInstance(document.querySelector("#appToast")).show();
}

document.addEventListener("click", event => {
  const pageElement = event.target.closest("[data-page]");
  if (pageElement) navigate(pageElement.dataset.page);
  const sideCategory = event.target.closest(".side-nav-item[data-category]");
  if (sideCategory) {
    if (currentPage !== "menu") navigate("menu");
    setTimeout(() => {
      document.querySelectorAll(".side-nav-item").forEach(item => item.classList.remove("active"));
      sideCategory.classList.add("active");
      const tab = document.querySelector(`.category-tab[data-category="${sideCategory.dataset.category}"]`);
      tab?.click();
      document.querySelector("#ecommerceSidebar")?.classList.remove("open");
    }, 20);
  }
  const favoriteButton = event.target.closest("[data-favorite]");
  if (favoriteButton) {
    favoriteButton.classList.toggle("saved");
    const icon = favoriteButton.querySelector("i");
    icon.className = favoriteButton.classList.contains("saved") ? "fa-solid fa-heart" : "fa-regular fa-heart";
    showToast(favoriteButton.classList.contains("saved") ? "Meal saved to favorites" : "Meal removed from favorites");
  }
  const qrButton = event.target.closest("[data-open-qr]");
  if (qrButton) {
    const pass = pickupPasses[qrButton.dataset.openQr];
    if (!pass || pass.status !== "active" || !pass.token) {
      showToast("This pickup QR is invalid.");
      return;
    }
    document.querySelector("#pickupQrOrder").textContent = `Pickup QR · ${pass.orderId}`;
    openPickupQrOrderId = pass.orderId;
    updatePickupQrModal(pass);
    bootstrap.Modal.getOrCreateInstance(document.querySelector("#pickupQrModal")).show();
  }
  const detailsButton = event.target.closest("[data-details]");
  if (detailsButton) {
    const meal = meals.find(item => item.id === Number(detailsButton.dataset.details));
    showToast(`${meal.name} · ${formatKES(meal.price)} · ${meal.description}`);
  }
  const addButton = event.target.closest("[data-add]");
  if (addButton) addToCart(Number(addButton.dataset.add));
  const qtyButton = event.target.closest("[data-qty]");
  if (qtyButton) {
    const id = Number(qtyButton.dataset.id);
    const amount = Number(qtyButton.dataset.qty);
    if (amount > 0) addToCart(id);
    else changeCartQuantity(id, amount);
  }
  const statusButton = event.target.closest("[data-status]");
  if (statusButton) {
    if (statusButton.dataset.status === "1048") {
      document.querySelector("#staffStatus1048").textContent = "Ready";
      document.querySelector("#staffStatus1048").className = "status paid";
      statusButton.textContent = "Mark collected";
      showToast("Order is ready for collection");
    } else showToast("Collection recorded successfully");
  }
  const orderButton = event.target.closest("[data-order]");
  if (orderButton) {
    selectedOrderId = orderButton.dataset.order;
    const selectedOrder = recentOrders.find(order => order.id === selectedOrderId);
    renderOrders();
    showToast(`Tracking order ${selectedOrderId}${selectedOrder ? ` · ${selectedOrder.status}` : ""}`);
  }
});

document.querySelector("#pickupQrModal")?.addEventListener("hidden.bs.modal", () => {
  openPickupQrOrderId = null;
  document.querySelector("#pickupQrCanvas")?.replaceChildren();
});

const headerCartButton = document.querySelector("#headerCartButton");
if (headerCartButton) headerCartButton.addEventListener("click", () => bootstrap.Offcanvas.getOrCreateInstance(document.querySelector("#cartDrawer")).show());

document.querySelector("#checkoutBtn")?.addEventListener("click", () => {
  document.querySelector("#cartReview").hidden = true;
  document.querySelector("#cartPayment").hidden = false;
  document.querySelector("#paymentAmount").textContent = document.querySelector("#cartTotal").textContent;
  document.querySelector("#mpesaPhone").focus();
});

document.querySelector("#paymentBack")?.addEventListener("click", () => {
  document.querySelector("#cartPayment").hidden = true;
  document.querySelector("#cartReview").hidden = false;
  document.querySelector("#paymentStatus").textContent = "";
});

document.querySelector("#payNowBtn")?.addEventListener("click", async event => {
  const payButton = event.currentTarget;
  if (pendingLivePaymentOrderId) {
    showToast("A payment is still pending. Please wait for its confirmation.");
    return;
  }
  const phoneInput = document.querySelector("#mpesaPhone");
  const phone = phoneInput.value.replace(/\D/g, "");
  const validPhone = /^7\d{8}$/.test(phone);
  const status = document.querySelector("#paymentStatus");
  if (!validPhone) {
    phoneInput.classList.add("is-invalid");
    status.className = "payment-status error";
    status.textContent = "Enter a valid number starting with 7.";
    return;
  }
  phoneInput.classList.remove("is-invalid");
  payButton.disabled = true;
  payButton.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Waiting for PIN...';
  status.className = "payment-status pending";
  try {
    const entries = Object.entries(cart).map(([id, quantity]) => ({
      meal_id: Number(id),
      quantity: Number(quantity)
    })).filter(item => item.quantity > 0);
    if (!entries.length) throw new Error("Your cart is empty.");

    const csrf = await apiRequest("/csrf");
    csrfToken = csrf.data.csrf_token;
    const orderPayload = await apiRequest("/orders", {
      method: "POST",
      body: JSON.stringify({ csrf_token: csrfToken, items: entries })
    });
    const orderId = orderPayload.data.id;
    const paymentPayload = await apiRequest("/payments/stk-push", {
      method: "POST",
      body: JSON.stringify({ csrf_token: csrfToken, order_id: orderId, phone })
    });

    payButton.disabled = false;
    payButton.innerHTML = '<i class="fa-solid fa-mobile-screen-button me-2"></i>Pay with M-Pesa';
    if (paymentPayload.data.demo_mode === true || paymentPayload.data.mode === "demo") {
      pendingDemoPayment = {
        orderId,
        orderReference: orderPayload.data.order_reference,
        checkoutRequestId: paymentPayload.data.checkout_request_id,
        amount: Number(paymentPayload.data.amount ?? orderPayload.data.total_amount),
        confirming: false
      };
      demoPaymentCancelRequested = false;
      document.querySelector("#demoMpesaPrompt").textContent =
        `Enter M-Pesa PIN to pay ${formatKES(pendingDemoPayment.amount)} to Tharaka UniCafe`;
      document.querySelector("#demoMpesaPin").value = "";
      document.querySelector("#demoMpesaError").hidden = true;
      document.querySelector("#demoMpesaForm").hidden = false;
      document.querySelector("#demoPaymentReceipt").hidden = true;
      document.querySelector("#demoMpesaTitle").textContent = "M-Pesa Demo Prompt";
      status.className = "payment-status pending";
      status.textContent = `Demo STK Push started for order ${orderPayload.data.order_reference}.`;
      const demoModalElement = document.querySelector("#demoMpesaModal");
      const cartDrawerElement = document.querySelector("#cartDrawer");
      const cartDrawer = bootstrap.Offcanvas.getInstance(cartDrawerElement);
      const showDemoModal = () => bootstrap.Modal.getOrCreateInstance(demoModalElement).show();
      if (cartDrawer && cartDrawerElement.classList.contains("show")) {
        cartDrawerElement.addEventListener("hidden.bs.offcanvas", showDemoModal, { once: true });
        cartDrawer.hide();
      } else {
        showDemoModal();
      }
      return;
    }

    status.className = "payment-status pending";
    status.textContent = "Check your phone and enter your M-Pesa PIN. Order " + orderPayload.data.order_reference + " is waiting for the Daraja callback.";
    pendingLivePaymentOrderId = Number(orderId);
    sessionStorage.setItem("unicafe-pending-live-payment-order", String(orderId));
    void refreshPendingLivePayment();
    showToast(paymentPayload.data.message);
  } catch (error) {
    payButton.disabled = false;
    payButton.innerHTML = '<i class="fa-solid fa-mobile-screen-button me-2"></i>Pay with M-Pesa';
    status.className = "payment-status error";
    status.textContent = error instanceof Error ? error.message : "Payment could not be initiated.";
  }
});

document.querySelector("#demoMpesaForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const pending = pendingDemoPayment;
  const pinInput = document.querySelector("#demoMpesaPin");
  const confirmButton = document.querySelector("#demoMpesaConfirm");
  const cancelButton = document.querySelector("#demoMpesaCancel");
  const closeButton = document.querySelector("#demoMpesaClose");
  const errorMessage = document.querySelector("#demoMpesaError");
  if (!pending) {
    errorMessage.textContent = "There is no pending demo payment.";
    errorMessage.hidden = false;
    return;
  }
  const pin = pinInput.value.trim();
  if (!/^\d{4,6}$/.test(pin)) {
    errorMessage.textContent = "Enter any 4–6 digits to confirm this demo payment.";
    errorMessage.hidden = false;
    return;
  }

  pending.confirming = true;
  confirmButton.disabled = true;
  cancelButton.disabled = true;
  closeButton.disabled = true;
  confirmButton.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Confirming...';
  errorMessage.hidden = true;
  try {
    const confirmation = await apiRequest("/payments/callback", {
      method: "POST",
      body: JSON.stringify({
        csrf_token: csrfToken,
        demo_confirmation: true,
        checkout_request_id: pending.checkoutRequestId,
        pin
      })
    });
    if (confirmation.data?.payment_status !== "successful") {
      throw new Error("The payment confirmation was not successful.");
    }
    clearCartAfterSuccessfulPayment();
    const [paymentPayload, ticketPayload] = await Promise.all([
      apiRequest(`/payments/status/${pending.orderId}`),
      apiRequest(`/qr-tickets/${pending.orderId}`)
    ]);
    if (paymentPayload.data.status !== "successful" || Number(ticketPayload.data.order_id) !== Number(pending.orderId)) {
      throw new Error("Payment completed, but its receipt or pickup ticket could not be confirmed.");
    }

    document.querySelector("#demoReceiptOrder").textContent =
      ticketPayload.data.order_reference || pending.orderReference;
    document.querySelector("#demoReceiptAmount").textContent =
      formatKES(Number(paymentPayload.data.amount) || pending.amount);
    document.querySelector("#demoReceiptNumber").textContent =
      paymentPayload.data.mpesa_receipt_number || "Demo receipt unavailable";
    document.querySelector("#demoReceiptTicket").textContent = "Active pickup QR ticket generated";
    const paymentStatus = document.querySelector("#paymentStatus");
    paymentStatus.className = "payment-status success";
    paymentStatus.textContent = `Payment complete · receipt ${paymentPayload.data.mpesa_receipt_number}.`;
    document.querySelector("#demoMpesaForm").hidden = true;
    document.querySelector("#demoPaymentReceipt").hidden = false;
    document.querySelector("#demoMpesaTitle").textContent = "Payment receipt";
    pendingDemoPayment = null;
    pinInput.value = "";
    void loadMeals(true);
    void refreshStudentData();
    showToast("Demo payment successful. Your receipt and pickup ticket are ready.");
  } catch (error) {
    pending.confirming = false;
    confirmButton.disabled = false;
    cancelButton.disabled = false;
    closeButton.disabled = false;
    confirmButton.textContent = "Confirm Payment";
    errorMessage.textContent = error instanceof Error ? error.message : "Could not complete the demo payment.";
    errorMessage.hidden = false;
  }
});

const requestDemoPaymentCancel = () => {
  if (pendingDemoPayment && !pendingDemoPayment.confirming) {
    demoPaymentCancelRequested = true;
  }
};
document.querySelector("#demoMpesaCancel")?.addEventListener("click", requestDemoPaymentCancel);
document.querySelector("#demoMpesaClose")?.addEventListener("click", requestDemoPaymentCancel);
document.querySelector("#demoMpesaModal")?.addEventListener("hidden.bs.modal", () => {
  const abandoned = demoPaymentCancelRequested ? pendingDemoPayment : null;
  demoPaymentCancelRequested = false;
  if (abandoned && !abandoned.confirming) {
    pendingDemoPayment = null;
    void apiRequest(`/orders/${abandoned.orderId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ csrf_token: csrfToken })
    }).then(() => {
      document.querySelector("#cartPayment").hidden = true;
      document.querySelector("#cartReview").hidden = false;
      document.querySelector("#paymentStatus").textContent = "";
      void refreshStudentData();
      bootstrap.Offcanvas.getOrCreateInstance(document.querySelector("#cartDrawer")).show();
      showToast("Demo payment cancelled. Your cart is ready to try again.");
    }).catch(error => {
      showToast(error instanceof Error ? error.message : "Could not cancel the pending demo payment.");
    });
  }
  document.querySelector("#demoMpesaForm").reset();
  document.querySelector("#demoMpesaForm").hidden = false;
  document.querySelector("#demoPaymentReceipt").hidden = true;
  document.querySelector("#demoMpesaTitle").textContent = "M-Pesa Demo Prompt";
  document.querySelector("#demoMpesaError").hidden = true;
  document.querySelector("#demoMpesaConfirm").disabled = false;
  document.querySelector("#demoMpesaCancel").disabled = false;
  document.querySelector("#demoMpesaClose").disabled = false;
  document.querySelector("#demoMpesaConfirm").textContent = "Confirm Payment";
});

const sidebarToggle = document.querySelector("#sidebarToggle");
sidebarToggle?.setAttribute("aria-expanded", window.innerWidth <= 575 ? "false" : "true");
if (sidebarToggle) sidebarToggle.addEventListener("click", event => {
  event.stopPropagation();
  const sidebar = document.querySelector("#ecommerceSidebar");
  if (window.innerWidth <= 575) {
    sidebar?.classList.toggle("open");
  } else {
    sidebar?.classList.toggle("collapsed");
    document.querySelector(".public-main")?.classList.toggle("expanded");
  }
  sidebarToggle.setAttribute("aria-expanded", sidebar?.classList.contains("open") || !sidebar?.classList.contains("collapsed") && window.innerWidth > 575 ? "true" : "false");
});

function closeSidebar() {
  const sidebar = document.querySelector("#ecommerceSidebar");
  if (!sidebar) return;
  if (window.innerWidth <= 575) {
    sidebar.classList.remove("open");
  } else {
    sidebar.classList.add("collapsed");
    document.querySelector(".public-main")?.classList.add("expanded");
  }
  sidebarToggle?.setAttribute("aria-expanded", "false");
}

document.addEventListener("click", event => {
  const sidebar = document.querySelector("#ecommerceSidebar");
  if (!sidebar || event.target.closest("#ecommerceSidebar") || event.target.closest("#sidebarToggle")) return;
  closeSidebar();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeSidebar();
});

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("unicafe-theme", theme);
  document.querySelectorAll("[data-theme]").forEach(button => button.classList.toggle("active", button.dataset.theme === theme));
}

document.querySelectorAll("[data-theme]").forEach(button => button.addEventListener("click", () => applyTheme(button.dataset.theme)));
applyTheme(localStorage.getItem("unicafe-theme") || "light");
const authGate = document.querySelector("#authGate");
const authGatePanel = document.querySelector("#authGatePanel");
const authGateChecking = document.querySelector("#authGateChecking");
const authGateMessage = document.querySelector("#authGateMessage");
const authForm = document.querySelector("#authForm");
const registrationFields = document.querySelectorAll("[data-registration-field]");
const loginFields = document.querySelectorAll("[data-login-field]");
const authPassword = document.querySelector("#authPassword");
const authSubmitButton = document.querySelector("#authSubmitButton");
const passwordVisibilityToggle = document.querySelector("#passwordVisibilityToggle");
const authEntryButton = document.querySelector("#openAuthButton");
const authTitle = document.querySelector("#authTitle");
const authSwitchPrompt = document.querySelector(".auth-switch-prompt");
const authRecoveryPrompt = document.querySelector("#authRecoveryPrompt");
const authRecoveryView = document.querySelector("#authRecoveryView");
const authRecoveryStatus = document.querySelector("#authRecoveryStatus");
const recoverUsernameForm = document.querySelector("#recoverUsernameForm");
const resetPasswordForm = document.querySelector("#resetPasswordForm");
const resetCodeFields = document.querySelector("#resetCodeFields");
const resetPasswordSubmit = document.querySelector("#resetPasswordSubmit");
const resetPasswordResend = document.querySelector("#resetPasswordResend");
let resetCodeRequested = false;

function updateAccountBadge(account) {
  const sideAccount = document.querySelector(".side-account");
  const name = account?.full_name || account?.username || "Guest";
  if (sideAccount) {
    sideAccount.querySelector("strong").textContent = account?.username || name;
    sideAccount.querySelector("small").textContent = account ? "Student account" : "Not signed in";
    setAvatarContent(sideAccount.querySelector(".avatar"), account, name);
  }
  const profileButton = document.querySelector("#profileEntryButton");
  if (profileButton) {
    profileButton.hidden = !account;
    document.querySelector("#topProfileName").textContent = name;
    setAvatarContent(document.querySelector("#topProfileAvatar"), account, name);
  }
}

function updateAuthEntryButton() {
  authEntryButton.textContent = isSignedIn ? "Log out" : "Sign in";
  authEntryButton.setAttribute("aria-label", isSignedIn ? "Log out" : "Sign in");
  authEntryButton.hidden = isSignedIn;
}

function setAuthGateMessage(message = "") {
  authGateMessage.textContent = message;
  authGateMessage.hidden = !message;
}

function showAuthGate(message = "") {
  document.querySelector("#app").hidden = true;
  authGate.hidden = false;
  authGateChecking.hidden = true;
  authGatePanel.hidden = false;
  setAuthMode(false);
  setAuthGateMessage(message);
}

function showAuthGateChecking(message) {
  document.querySelector("#app").hidden = true;
  authGate.hidden = false;
  authGateChecking.textContent = message;
  authGateChecking.hidden = false;
  authGatePanel.hidden = true;
  setAuthGateMessage("");
}

function setAuthMode(isRegistration) {
  authRecoveryView.hidden = true;
  authForm.hidden = false;
  authSwitchPrompt.hidden = false;
  authTitle.hidden = false;
  authRecoveryPrompt.hidden = isRegistration;
  authTitle.textContent = isRegistration ? "Create your account" : "Sign in to Tharaka UniCafe";
  authSubmitButton.textContent = isRegistration ? "Create account" : "Sign in";
  document.querySelector("#authSwitchText").textContent = isRegistration ? "Already have an account?" : "New to Tharaka UniCafe?";
  const toggle = document.querySelector("#authModeToggle");
  toggle.textContent = isRegistration ? "Sign in" : "Create an account";
  toggle.setAttribute("aria-expanded", String(isRegistration));
  loginFields.forEach(field => {
    field.hidden = isRegistration;
    const input = field.querySelector("input");
    input.disabled = isRegistration;
    input.required = !isRegistration;
  });
  registrationFields.forEach(field => {
    field.hidden = !isRegistration;
    const input = field.querySelector("input");
    input.disabled = !isRegistration;
    input.required = isRegistration;
  });
  setAuthGateMessage("");
  authPassword.autocomplete = isRegistration ? "new-password" : "current-password";
  authPassword.type = "password";
  passwordVisibilityToggle.setAttribute("aria-label", "Show password");
  passwordVisibilityToggle.setAttribute("aria-pressed", "false");
  passwordVisibilityToggle.querySelector("i").className = "fa-solid fa-eye";
}

function setRecoveryStatus(message = "", isError = false) {
  authRecoveryStatus.textContent = message;
  authRecoveryStatus.hidden = !message;
  authRecoveryStatus.classList.toggle("is-error", isError);
  authRecoveryStatus.classList.toggle("is-success", Boolean(message) && !isError);
}

function setResetCodeStep(requested) {
  resetCodeRequested = requested;
  resetCodeFields.hidden = !requested;
  resetPasswordForm.querySelectorAll('input[name="registration_number"], input[name="email"]').forEach(input => {
    input.disabled = requested;
  });
  resetCodeFields.querySelectorAll("input").forEach(input => {
    input.disabled = !requested;
  });
  resetPasswordSubmit.textContent = requested ? "Reset password" : "Send verification code";
  resetPasswordResend.hidden = !requested;
}

function setRecoveryTab(tab) {
  const recoverUsername = tab === "username";
  document.querySelector("#recoverUsernameTab").setAttribute("aria-selected", String(recoverUsername));
  document.querySelector("#resetPasswordTab").setAttribute("aria-selected", String(!recoverUsername));
  recoverUsernameForm.hidden = !recoverUsername;
  resetPasswordForm.hidden = recoverUsername;
  recoverUsernameForm.querySelectorAll("input, button").forEach(control => {
    control.disabled = !recoverUsername;
  });
  resetPasswordForm.querySelectorAll('input[name="registration_number"], input[name="email"]').forEach(input => {
    input.disabled = recoverUsername || resetCodeRequested;
  });
  resetCodeFields.querySelectorAll("input").forEach(input => {
    input.disabled = recoverUsername || !resetCodeRequested;
  });
  resetPasswordSubmit.disabled = recoverUsername;
  resetPasswordResend.disabled = recoverUsername;
}

function showAuthRecovery() {
  authForm.hidden = true;
  authSwitchPrompt.hidden = true;
  authRecoveryPrompt.hidden = true;
  authTitle.hidden = true;
  authRecoveryView.hidden = false;
  recoverUsernameForm.reset();
  resetPasswordForm.reset();
  setResetCodeStep(false);
  setRecoveryTab("username");
  setRecoveryStatus();
}

passwordVisibilityToggle.addEventListener("click", () => {
  const isShowing = authPassword.type === "password";
  authPassword.type = isShowing ? "text" : "password";
  passwordVisibilityToggle.setAttribute("aria-label", isShowing ? "Hide password" : "Show password");
  passwordVisibilityToggle.setAttribute("aria-pressed", String(isShowing));
  passwordVisibilityToggle.querySelector("i").className = `fa-solid ${isShowing ? "fa-eye-slash" : "fa-eye"}`;
});
setAuthMode(false);
updateAuthEntryButton();

function showStudentApp(student, refreshProfile = true) {
  signedInAccount = student;
  isSignedIn = true;
  csrfToken = student.csrf_token || csrfToken;
  authForm.reset();
  setAuthMode(false);
  updateAuthEntryButton();
  updateAccountBadge(student);
  authGate.hidden = true;
  document.querySelector("#app").hidden = false;
  navigate("menu");
  void loadMeals().then(() => refreshStudentData());
  if (refreshProfile) void loadStudentProfile();
}

async function logoutStudent() {
  const logoutToken = csrfToken;
  isSignedIn = false;
  signedInAccount = null;
  recentOrders = [];
  notifications = [];
  csrfToken = "";
  cart = {};
  pickupPasses = {};
  clearPendingLivePayment();
  sessionStorage.removeItem("unicafe-cart");
  authForm.reset();
  setAuthMode(false);
  showAuthGateChecking("Signing you out...");
  updateAccountBadge(null);
  updateAuthEntryButton();

  try {
    try {
      await apiRequest("/student/logout", {
        method: "POST",
        body: JSON.stringify({ csrf_token: logoutToken })
      });
    } catch (error) {
      if (error?.status !== 419) throw error;
      const csrf = await apiRequest("/csrf");
      await apiRequest("/student/logout", {
        method: "POST",
        body: JSON.stringify({ csrf_token: csrf.data.csrf_token })
      });
    }
    csrfToken = "";
    updateCart();
    showAuthGate("You have logged out.");
  } catch {
    csrfToken = "";
    showAuthGate("Could not confirm sign out. Please try again.");
  }
}

authEntryButton.addEventListener("click", () => {
  if (isSignedIn) {
    void logoutStudent();
  } else {
    showAuthGate();
  }
});
document.querySelector("#authModeToggle").addEventListener("click", () => {
  setAuthMode(document.querySelector("#authModeToggle").getAttribute("aria-expanded") !== "true");
});
document.querySelector("#openAuthRecovery").addEventListener("click", showAuthRecovery);
document.querySelector("#authRecoveryBack").addEventListener("click", () => {
  setAuthMode(false);
});
document.querySelector("#recoverUsernameTab").addEventListener("click", () => {
  setRecoveryTab("username");
  setRecoveryStatus();
});
document.querySelector("#resetPasswordTab").addEventListener("click", () => {
  setRecoveryTab("password");
  setRecoveryStatus();
});
resetPasswordResend.addEventListener("click", () => {
  resetPasswordForm.reset();
  setResetCodeStep(false);
  setRecoveryTab("password");
  setRecoveryStatus();
});
recoverUsernameForm.addEventListener("submit", async event => {
  event.preventDefault();
  const submitButton = recoverUsernameForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  try {
    const csrf = await apiRequest("/csrf");
    csrfToken = csrf.data.csrf_token;
    const payload = await apiRequest("/student/recover-username", {
      method: "POST",
      body: JSON.stringify({
        csrf_token: csrfToken,
        registration_number: document.querySelector("#recoverRegistrationNumber").value.trim(),
        email: document.querySelector("#recoverEmail").value.trim()
      })
    });
    setRecoveryStatus(`Your username is ${payload.data.username}.`);
  } catch (error) {
    setRecoveryStatus(error instanceof Error ? error.message : "Could not recover your username.", true);
  } finally {
    submitButton.disabled = false;
  }
});
resetPasswordForm.addEventListener("submit", async event => {
  event.preventDefault();
  resetPasswordSubmit.disabled = true;
  try {
    const csrf = await apiRequest("/csrf");
    csrfToken = csrf.data.csrf_token;
    const body = {
      csrf_token: csrfToken,
      registration_number: document.querySelector("#resetRegistrationNumber").value.trim(),
      email: document.querySelector("#resetEmail").value.trim()
    };
    if (resetCodeRequested) {
      body.verification_code = document.querySelector("#resetVerificationCode").value.trim();
      body.new_password = document.querySelector("#resetNewPassword").value;
    }
    const payload = await apiRequest("/student/reset-password", {
      method: "POST",
      body: JSON.stringify(body)
    });
    if (!resetCodeRequested) {
      setResetCodeStep(true);
      setRecoveryTab("password");
      setRecoveryStatus(`Development verification code: ${payload.data.verification_code}. It expires in 10 minutes.`);
    } else {
      resetPasswordForm.reset();
      setResetCodeStep(false);
      setRecoveryTab("password");
      setRecoveryStatus(payload.message || "Password reset successfully. You can now sign in.");
    }
  } catch (error) {
    setRecoveryStatus(error instanceof Error ? error.message : "Could not reset your password.", true);
  } finally {
    resetPasswordSubmit.disabled = false;
  }
});
authForm.addEventListener("submit", async event => {
  event.preventDefault();
  const isRegistration = document.querySelector("#authModeToggle").getAttribute("aria-expanded") === "true";
  const submitLabel = isRegistration ? "Create account" : "Sign in";
  authSubmitButton.disabled = true;
  authSubmitButton.textContent = "Please wait...";
  try {
    const csrf = await apiRequest("/csrf");
    csrfToken = csrf.data.csrf_token;
    if (isRegistration) {
      const username = document.querySelector("#authUsername").value.trim();
      const fullName = document.querySelector("#authFullName").value.trim();
      const registrationNumber = document.querySelector("#authRegistrationNumber").value.trim();
      const email = document.querySelector("#authEmail").value.trim();
      const phone = document.querySelector("#authPhone").value.trim();
      const payload = await apiRequest("/student/register", {
        method: "POST",
        body: JSON.stringify({
          csrf_token: csrfToken,
          username,
          registration_number: registrationNumber,
          full_name: fullName,
          email,
          phone: phone || null,
          password: authPassword.value
        })
      });
      csrfToken = payload.data.csrf_token;
      showStudentApp(payload.data);
      return;
    }

    const username = document.querySelector("#authLoginUsername").value.trim();
    const payload = await apiRequest("/student/login", {
      method: "POST",
      body: JSON.stringify({ csrf_token: csrfToken, identifier: username, password: authPassword.value })
    });
    csrfToken = payload.data.csrf_token;
    showStudentApp(payload.data);
  } catch (error) {
    setAuthGateMessage(error instanceof Error ? error.message : "Could not complete authentication.");
  } finally {
    authSubmitButton.disabled = false;
    if (!isSignedIn) authSubmitButton.textContent = submitLabel;
  }
});

async function initializeStudentApp() {
  try {
    const profile = await apiRequest("/student/profile");
    csrfToken = profile.data.csrf_token;
    showStudentApp(profile.data, false);
  } catch (error) {
    if (error?.status === 401) {
      showAuthGate();
    } else {
      showAuthGate("We could not verify your session. Sign in or register to continue.");
    }
  }
}
document.addEventListener("submit", async event => {
  if (event.target.id !== "profileForm") return;
  event.preventDefault();
  const form = event.target;
  const currentPassword = form.elements.current_password.value;
  const newPassword = form.elements.new_password.value;
  if (currentPassword && !newPassword) {
    showToast("Enter a new password or clear the current password field.");
    return;
  }
  const body = {
    csrf_token: csrfToken,
    full_name: form.elements.full_name.value.trim(),
    phone: form.elements.phone.value.trim() || null,
    email: form.elements.email.value.trim()
  };
  if (currentPassword || newPassword) {
    body.current_password = currentPassword;
    body.new_password = newPassword;
  }
  try {
    const csrf = await apiRequest("/csrf");
    csrfToken = csrf.data.csrf_token;
    body.csrf_token = csrfToken;
    const payload = await apiRequest("/student/profile", {
      method: "PUT",
      body: JSON.stringify(body)
    });
    signedInAccount = payload.data;
    csrfToken = payload.data.csrf_token || csrfToken;
    updateAccountBadge(signedInAccount);
    renderProfile();
    showToast("Profile changes saved");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not save profile.");
  }
});
document.addEventListener("change", async event => {
  if (event.target.id !== "profileAvatarUpload") return;
  const file = event.target.files?.[0];
  if (!file) return;
  const status = document.querySelector("#profileAvatarStatus");
  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!allowedTypes.has(file.type)) {
    status.textContent = "Choose a JPEG, PNG, or WebP image.";
    event.target.value = "";
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    status.textContent = "The selected image is larger than 5 MB.";
    event.target.value = "";
    return;
  }
  status.textContent = "Uploading profile photo...";
  try {
    const payload = await apiRequest("/student/avatar", {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file
    });
    signedInAccount = { ...signedInAccount, avatar_url: payload.data.avatar_url };
    updateAccountBadge(signedInAccount);
    renderProfile();
    showToast("Profile photo updated.");
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Could not upload the profile photo.";
    showToast(status.textContent);
    event.target.value = "";
  }
});
document.addEventListener("click", event => {
  if (event.target.closest("#profileLogoutButton")) {
    void logoutStudent();
    return;
  }
  if (event.target.closest("#markRead")) {
    apiRequest("/notifications/read-all", {
      method: "PUT",
      body: JSON.stringify({ csrf_token: csrfToken })
    }).then(() => {
      document.querySelector("#notificationBadge")?.remove();
      document.querySelector("#topNotificationDot")?.remove();
      showToast("Notifications marked as read");
    }).catch(error => showToast(error instanceof Error ? error.message : "Could not mark notifications as read."));
  }
  if (event.target.closest("#scanBtn")) showToast("Camera scanner ready. Manual code entry can be used as a fallback.");
  if (event.target.closest("#exploreMenu")) document.querySelector(".menu-section")?.scrollIntoView({ behavior: "smooth" });
});

let liveRefreshRunning = false;
let livePaymentCheckRunning = false;
async function refreshPendingLivePayment() {
  const orderId = pendingLivePaymentOrderId;
  if (!orderId || !isSignedIn || livePaymentCheckRunning) return;
  livePaymentCheckRunning = true;
  try {
    const payload = await apiRequest(`/payments/status/${orderId}`);
    if (pendingLivePaymentOrderId !== orderId) return;
    if (payload.data.status === "successful") {
      clearPendingLivePayment();
      clearCartAfterSuccessfulPayment();
      showToast("M-Pesa payment successful. Your cart has been cleared.");
      void refreshStudentData();
    } else if (payload.data.status === "failed") {
      clearPendingLivePayment();
      const status = document.querySelector("#paymentStatus");
      status.className = "payment-status error";
      status.textContent = "Payment failed. Your cart is still available.";
      showToast("M-Pesa payment failed. Your cart was kept.");
    }
  } catch (error) {
    if (error?.status !== 401) {
      console.error("Could not check the pending M-Pesa payment status.", error);
    }
  } finally {
    livePaymentCheckRunning = false;
  }
}

async function refreshLiveData() {
  if (!isSignedIn || document.visibilityState !== "visible" || liveRefreshRunning) return;
  liveRefreshRunning = true;
  try {
    await loadMeals(true);
    if (isSignedIn) await refreshStudentData();
    if (isSignedIn) await refreshPendingLivePayment();
  } finally {
    liveRefreshRunning = false;
  }
}

window.setInterval(refreshLiveData, 8000);
document.addEventListener("visibilitychange", () => {
  if (isSignedIn && document.visibilityState === "visible") refreshLiveData();
});
void initializeStudentApp();
