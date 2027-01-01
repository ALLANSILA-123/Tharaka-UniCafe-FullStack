/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { GatewaysView } from './components/GatewaysView';
import { MenuView } from './components/MenuView';
import { OrderDetailDrawer, OrdersView, ReceiptModal } from './components/OrdersView';
import { OverviewView } from './components/OverviewView';
import { SalesView } from './components/SalesView';
import { CounterView } from './components/CounterView';
import { AdminAccountsView } from './components/AdminAccountsView';
import { Sidebar } from './components/Sidebar';
import { StudentsView } from './components/StudentsView';
import { ToastStack } from './components/Toast';
import { TopBar } from './components/TopBar';
import { AuthView, type AuthenticatedOperator } from './components/AuthView';
import {
  MenuItem,
  NavView,
  OrderStatus,
  PaymentGateway,
  PaymentGatewayId,
  StudentAccount,
  StudentAccountInput,
  StudentOrder,
  ToastMessage,
} from './types';
import {
  exportOrdersToCsv,
  formatCurrency,
  GATEWAY_SHORT_LABELS,
} from './utils/format';
import { api } from './api';

const STORAGE_KEY_THEME = 'predine_theme';
const STORAGE_KEY_ADMIN_TAB_SESSION = 'predine_admin_tab_session';

interface BootstrapState {
  menuItems: MenuItem[];
  orders: StudentOrder[];
  students: StudentAccount[];
  gateways: PaymentGateway[];
}

export default function App() {
  const isServingCounter = window.location.pathname.replace(/\/+$/, '') === '/counter';
  const [operator, setOperator] = useState<AuthenticatedOperator | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY_THEME);
      if (saved) return saved === 'dark';
      return document.documentElement.classList.contains('dark');
    } catch {
      return false;
    }
  });

  const [activeView, setActiveView] = useState<NavView>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<StudentOrder[]>([]);
  const [students, setStudents] = useState<StudentAccount[]>([]);
  const [gateways, setGateways] = useState<PaymentGateway[]>([]);

  const [selectedOrder, setSelectedOrder] = useState<StudentOrder | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<StudentOrder | null>(null);
  const [createMenuModalOpen, setCreateMenuModalOpen] = useState(false);
  const [createStudentModalOpen, setCreateStudentModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!isServingCounter) return;
    const previousTitle = document.title;
    document.title = 'Serving Counter · PreDine';
    return () => {
      document.title = previousTitle;
    };
  }, [isServingCounter]);

  useEffect(() => {
    if (isServingCounter) {
      setBootstrapping(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const tabSessionState = window.sessionStorage.getItem(STORAGE_KEY_ADMIN_TAB_SESSION);
        const navigation = window.performance
          .getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        if (tabSessionState !== 'authenticated' || navigation?.type !== 'reload') {
          window.sessionStorage.setItem(STORAGE_KEY_ADMIN_TAB_SESSION, 'login-required');
          return;
        }

        const authenticated = await api<AuthenticatedOperator>('/api/auth/me');
        if (cancelled) return;
        setOperator(authenticated);
        const state = await api<BootstrapState>('/api/bootstrap');
        if (!cancelled) {
          setMenuItems(state.menuItems);
          setOrders(state.orders);
          setStudents(state.students);
          setGateways(state.gateways);
        }
      } catch {
        if (!cancelled) {
          window.sessionStorage.setItem(STORAGE_KEY_ADMIN_TAB_SESSION, 'login-required');
          setOperator(null);
        }
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!operator || bootstrapping) return;

    let cancelled = false;
    let refreshing = false;
    const refresh = async () => {
      if (cancelled || refreshing || document.visibilityState !== 'visible') return;
      refreshing = true;
      try {
        const state = await api<BootstrapState>('/api/bootstrap');
        if (cancelled) return;
        setMenuItems(state.menuItems);
        setOrders(state.orders);
        setStudents(state.students);
        setGateways(state.gateways);
        setSelectedOrder((current) =>
          current ? state.orders.find((order) => order.id === current.id) ?? current : null,
        );
        setReceiptOrder((current) =>
          current ? state.orders.find((order) => order.id === current.id) ?? current : null,
        );
      } catch {
        // Keep the last known state when a silent background refresh fails.
      } finally {
        refreshing = false;
      }
    };

    const interval = window.setInterval(() => void refresh(), 6000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [operator, bootstrapping]);

  const pushToast = useCallback(
    (title: string, detail?: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, detail, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3800);
    },
    [],
  );

  // Sync Tailwind v4 dark class & persist theme preference
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(STORAGE_KEY_THEME, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage quota errors
    }
  }, [darkMode]);

  // Keep relative timestamps fresh
  useEffect(() => {
    const timer = window.setInterval(() => setNowTs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Close drawer/modals with Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedOrder(null);
        setReceiptOrder(null);
        setCreateMenuModalOpen(false);
        setCreateStudentModalOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const scopedOrders = useMemo(
    () => orders.map((order) => ({ ...order, hall: 'Main Cafeteria' as const })),
    [orders],
  );

  const scopedMenuItems = useMemo(
    () =>
      menuItems.map((item) => ({
        ...item,
        hall: 'Main Cafeteria' as const,
      })),
    [menuItems],
  );

  const openOrdersCount = useMemo(
    () =>
      scopedOrders.filter(
        (o) =>
          o.status === 'pending' ||
          o.status === 'preparing' ||
          o.status === 'ready',
      ).length,
    [scopedOrders],
  );

  const lowStockCount = useMemo(
    () =>
      scopedMenuItems.filter((i) => i.stock <= i.lowStockThreshold).length,
    [scopedMenuItems],
  );

  // Handlers
  const handleToggleAvailability = (itemId: string) => {
    const target = menuItems.find((item) => item.id === itemId);
    if (!target) return;
    void api<MenuItem>(`/api/menu-items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ available: !target.available }),
    }).then((saved) =>
      setMenuItems((prev) => prev.map((item) => (item.id === itemId ? saved : item))),
    ).catch((error) =>
      pushToast('Could not update availability', error instanceof Error ? error.message : undefined, 'danger'),
    );
  };

  const handleAdjustStock = (itemId: string, delta: number) => {
    const target = menuItems.find((item) => item.id === itemId);
    if (!target) return;
    const stock = Math.max(0, target.stock + delta);
    const patch = { stock, available: stock > 0 ? target.available : false };
    void api<MenuItem>(`/api/menu-items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }).then((saved) =>
      setMenuItems((prev) => prev.map((item) => (item.id === itemId ? saved : item))),
    ).catch((error) =>
      pushToast('Could not adjust stock', error instanceof Error ? error.message : undefined, 'danger'),
    );
  };

  const handleSaveMenuItem = (saved: MenuItem, isNew: boolean) => {
    const request = isNew
      ? api<MenuItem>('/api/menu-items', { method: 'POST', body: JSON.stringify(saved) })
      : api<MenuItem>(`/api/menu-items/${saved.id}`, { method: 'PUT', body: JSON.stringify(saved) });
    void request.then((stored) => {
      setMenuItems((prev) =>
        isNew ? [stored, ...prev] : prev.map((item) => (item.id === stored.id ? stored : item)),
      );
      pushToast(
        isNew ? 'Menu item added' : 'Menu item updated',
        `${stored.name} · ${formatCurrency(stored.price)}`,
        'success',
      );
    }).catch((error) =>
      pushToast('Could not save menu item', error instanceof Error ? error.message : undefined, 'danger'),
    );
  };

  const handleDeleteMenuItem = (itemId: string) => {
    const target = menuItems.find((i) => i.id === itemId);
    void api<MenuItem>(`/api/menu-items/${itemId}`, { method: 'DELETE' })
      .then(() => {
        setMenuItems((prev) => prev.filter((item) => item.id !== itemId));
        pushToast(
          'Menu item removed',
          target ? `${target.name} deleted from catalog` : undefined,
          'warning',
        );
      })
      .catch((error) =>
        pushToast('Could not remove menu item', error instanceof Error ? error.message : undefined, 'danger'),
      );
  };

  const handleCreateStudent = async (input: StudentAccountInput): Promise<StudentAccount> => {
    const saved = await api<StudentAccount>('/api/students', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setStudents((prev) => [saved, ...prev]);
    pushToast('Student account created', saved.fullName, 'success');
    return saved;
  };

  const handleUpdateStudent = async (
    id: number,
    input: StudentAccountInput,
  ): Promise<StudentAccount> => {
    const saved = await api<StudentAccount>(`/api/students/${id}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
    setStudents((prev) => prev.map((student) => (student.id === saved.id ? saved : student)));
    pushToast('Student account updated', saved.fullName, 'success');
    return saved;
  };

  const handleDeleteStudent = async (id: number): Promise<void> => {
    await api<void>(`/api/students/${id}`, { method: 'DELETE' });
    setStudents((prev) => prev.filter((student) => student.id !== id));
    pushToast('Student account deleted', undefined, 'warning');
  };

  const handleUpdateOrderStatus = (orderId: string, status: OrderStatus) => {
    void api<StudentOrder>(`/api/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }).then((saved) => {
      setOrders((prev) => prev.map((order) => (order.id === orderId ? saved : order)));
      setSelectedOrder((current) => current?.id === orderId ? saved : current);
      pushToast('Order status updated', `${saved.id} · ${saved.status}`, 'success');
    }).catch((error) =>
      pushToast('Could not update order', error instanceof Error ? error.message : undefined, 'danger'),
    );
  };

  const handleToggleGateway = (id: PaymentGatewayId) => {
    const target = gateways.find((gateway) => gateway.id === id);
    if (!target) return;
    void api<PaymentGateway>(`/api/gateways/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled: !target.enabled }),
    }).then((saved) => {
      setGateways((prev) => prev.map((gateway) => (gateway.id === id ? saved : gateway)));
      pushToast(
        `${saved.name} ${saved.enabled ? 'enabled' : 'disabled'}`,
        undefined,
        saved.enabled ? 'success' : 'warning',
      );
    }).catch((error) =>
      pushToast('Could not update gateway', error instanceof Error ? error.message : undefined, 'danger'),
    );
  };

  const handleUpdateGatewayFee = (
    id: PaymentGatewayId,
    feePercent: number,
    dailyLimit: number,
  ) => {
    void api<PaymentGateway>(`/api/gateways/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ feePercent, dailyLimit }),
    }).then((saved) => {
      setGateways((prev) => prev.map((gateway) => (gateway.id === id ? saved : gateway)));
      pushToast('Gateway settings saved', `${GATEWAY_SHORT_LABELS[id]} updated`, 'success');
    }).catch((error) =>
      pushToast('Could not save gateway', error instanceof Error ? error.message : undefined, 'danger'),
    );
  };

  const handleTestGateway = (id: PaymentGatewayId) => {
    void api<PaymentGateway>(`/api/gateways/${id}/test`, { method: 'PATCH' })
      .then((saved) => {
        setGateways((prev) => prev.map((gateway) => (gateway.id === id ? saved : gateway)));
        pushToast(
          `${GATEWAY_SHORT_LABELS[id]} connection verified`,
          'Test authorization succeeded',
          'success',
        );
      })
      .catch((error) =>
        pushToast('Could not test gateway', error instanceof Error ? error.message : undefined, 'danger'),
      );
  };

  const handlePrimaryAction = () => {
    if (activeView === 'menu') {
      setCreateMenuModalOpen(true);
    } else if (activeView === 'students') {
      setCreateStudentModalOpen(true);
    } else if (activeView === 'sales') {
      exportOrdersToCsv(
        scopedOrders,
        `predine-daily-sales-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      pushToast('CSV exported', `${scopedOrders.length} rows downloaded`, 'success');
    }
  };

  if (isServingCounter) {
    return <CounterView />;
  }

  if (bootstrapping) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F7F8] text-sm text-[#64748B] dark:bg-[#0C1116] dark:text-[#94A3B8]">
        Loading PreDine...
      </main>
    );
  }

  if (!operator) {
    return (
      <AuthView
        onAuthenticated={(authenticated) => {
          window.sessionStorage.setItem(STORAGE_KEY_ADMIN_TAB_SESSION, 'authenticated');
          setOperator(authenticated);
          void api<BootstrapState>('/api/bootstrap').then((state) => {
            setMenuItems(state.menuItems);
            setOrders(state.orders);
            setStudents(state.students);
            setGateways(state.gateways);
          });
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7F8] text-[#111827] dark:bg-[#0C1116] dark:text-[#F1F5F9] transition-colors">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        operator={operator}
        onUpdateOperator={setOperator}
        onSignOut={() => {
          window.sessionStorage.setItem(STORAGE_KEY_ADMIN_TAB_SESSION, 'login-required');
          void api('/api/auth/logout', { method: 'POST' });
          setOperator(null);
        }}
        openOrdersCount={openOrdersCount}
        lowStockCount={lowStockCount}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-h-screen flex-col lg:pl-[248px]">
        <TopBar
          activeView={activeView}
          operator={operator}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onPrimaryAction={handlePrimaryAction}
          onSignOut={() => {
            window.sessionStorage.setItem(STORAGE_KEY_ADMIN_TAB_SESSION, 'login-required');
            void api('/api/auth/logout', { method: 'POST' });
            setOperator(null);
          }}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
          {activeView === 'overview' && (
            <OverviewView
              orders={scopedOrders}
              menuItems={scopedMenuItems}
              onSelectOrder={setSelectedOrder}
              onNavigate={setActiveView}
              nowTs={nowTs}
            />
          )}

          {activeView === 'orders' && (
            <OrdersView
              orders={scopedOrders}
              gateways={gateways}
              onSelectOrder={setSelectedOrder}
              onOpenReceipt={setReceiptOrder}
              onUpdateStatus={handleUpdateOrderStatus}
              nowTs={nowTs}
            />
          )}

          {activeView === 'menu' && (
            <MenuView
              items={scopedMenuItems}
              onToggleAvailability={handleToggleAvailability}
              onAdjustStock={handleAdjustStock}
              onSaveItem={handleSaveMenuItem}
              onDeleteItem={handleDeleteMenuItem}
              createModalOpen={createMenuModalOpen}
              onOpenCreateModal={() => setCreateMenuModalOpen(true)}
              onCloseCreateModal={() => setCreateMenuModalOpen(false)}
            />
          )}

          {activeView === 'students' && (
            <StudentsView
              students={students}
              createModalOpen={createStudentModalOpen}
              onOpenCreateModal={() => setCreateStudentModalOpen(true)}
              onCloseCreateModal={() => setCreateStudentModalOpen(false)}
              onCreateStudent={handleCreateStudent}
              onUpdateStudent={handleUpdateStudent}
              onDeleteStudent={handleDeleteStudent}
            />
          )}

          {activeView === 'sales' && (
            <SalesView
              orders={scopedOrders}
              menuItems={scopedMenuItems}
              gateways={gateways}
              onSelectOrder={setSelectedOrder}
              onExported={() =>
                pushToast(
                  'CSV exported',
                  `${scopedOrders.length} rows downloaded`,
                  'success',
                )
              }
            />
          )}

          {activeView === 'gateways' && (
            <GatewaysView
              gateways={gateways}
              orders={scopedOrders}
              onToggleGateway={handleToggleGateway}
              onUpdateGatewayFee={handleUpdateGatewayFee}
              onTestCharge={handleTestGateway}
              nowTs={nowTs}
            />
          )}

          {activeView === 'accounts' && operator.role === 'System Administrator' && (
            <AdminAccountsView />
          )}
        </main>
      </div>

      <OrderDetailDrawer
        order={selectedOrder}
        onClose={() => setSelectedOrder(null)}
        onOpenReceipt={(order) => {
          setSelectedOrder(null);
          setReceiptOrder(order);
        }}
        onUpdateStatus={handleUpdateOrderStatus}
      />

      <ReceiptModal
        order={receiptOrder}
        onClose={() => setReceiptOrder(null)}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((toast) => toast.id !== id))
        }
      />
    </div>
  );
}
