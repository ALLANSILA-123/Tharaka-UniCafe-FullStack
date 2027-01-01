import { FormEvent, useMemo, useState } from 'react';
import {
  LayoutGrid,
  List,
  Minus,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DietaryTag, DiningHall, MenuCategory, MenuItem } from '../types';
import { formatCurrency } from '../utils/format';
import { uploadMenuImage } from '../api';
import { FoodVisual, resolveFoodImageUrl } from './FoodVisual';

interface MenuViewProps {
  items: MenuItem[];
  onToggleAvailability: (itemId: string) => void;
  onAdjustStock: (itemId: string, delta: number) => void;
  onSaveItem: (item: MenuItem, isNew: boolean) => void;
  onDeleteItem: (itemId: string) => void;
  createModalOpen: boolean;
  onOpenCreateModal: () => void;
  onCloseCreateModal: () => void;
}

const CATEGORIES: ('All' | MenuCategory)[] = [
  'All',
  'Breakfast',
  'Lunch',
  'Supper',
  'Snacks',
  'Drinks',
];

const DIETARY_OPTIONS: DietaryTag[] = [
  'Vegetarian',
  'Vegan',
  'Halal',
  'Gluten-Free',
  'Dairy-Free',
];

const STATIONS = [
  'Harvest Line',
  'Flat Top Grill',
  'Morning Bar',
  'Deck Oven',
  'Espresso Bar',
  'Cold Prep',
  'Grab & Go',
];

export function MenuView({
  items,
  onToggleAvailability,
  onAdjustStock,
  onSaveItem,
  onDeleteItem,
  createModalOpen,
  onOpenCreateModal,
  onCloseCreateModal,
}: MenuViewProps) {
  const [category, setCategory] = useState<'All' | MenuCategory>('All');
  const [dietaryFilter, setDietaryFilter] = useState<'All' | DietaryTag>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (dietaryFilter !== 'All' && !item.dietary.includes(dietaryFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.station.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [items, category, dietaryFilter, searchQuery]);

  const activeModalItem = editingItem;
  const isModalOpen = createModalOpen || Boolean(editingItem);

  const closeModal = () => {
    setEditingItem(null);
    onCloseCreateModal();
  };

  return (
    <div className="space-y-5">
      {/* Category & Search Toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  category === cat
                    ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                    : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-[210px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dish or SKU"
                aria-label="Search menu items"
                className="h-9 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#131A22] pl-9 pr-3 text-[13px] text-[#111827] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
              />
            </div>

            <select
              value={dietaryFilter}
              onChange={(e) =>
                setDietaryFilter(e.target.value as 'All' | DietaryTag)
              }
              aria-label="Filter by dietary requirement"
              className="h-9 rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#131A22] px-3 text-[13px] text-[#111827] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
            >
              <option value="All">All Dietary</option>
              {DIETARY_OPTIONS.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-lg border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                    : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8]'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="Table view"
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  viewMode === 'table'
                    ? 'bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]'
                    : 'text-[#64748B] hover:text-[#111827] dark:text-[#94A3B8]'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
          Showing {filteredItems.length} of {items.length} menu items ·{' '}
          {items.filter((i) => i.available).length} active on campus registers
        </p>
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] px-6 py-16 text-center space-y-3">
          <p className="text-[15px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
            {items.length === 0 ? 'No menu items yet' : 'No menu items match this filter'}
          </p>
          <p className="text-[13px] text-[#64748B] dark:text-[#94A3B8]">
            {items.length === 0
              ? 'Add a menu item to get started.'
              : 'Try clearing your filters or add a new dish to the cafeteria menu.'}
          </p>
          <button
            type="button"
            onClick={onOpenCreateModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 text-[13px] font-medium text-white hover:bg-[#0D645D] dark:bg-[#14B8A6] dark:text-[#08201E]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Menu Item</span>
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredItems.map((item) => {
            const isLowStock = item.stock <= item.lowStockThreshold && item.stock > 0;
            const isOut = item.stock === 0;
            return (
              <article
                key={item.id}
                className="group flex flex-col rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden"
              >
                <FoodVisual
                  name={item.name}
                  category={item.category}
                  imageUrl={item.imageUrl}
                  className="aspect-[4/3] w-full shrink-0"
                />

                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-display text-[16px] font-semibold text-[#111827] dark:text-[#F1F5F9] leading-snug">
                        {item.name}
                      </h2>
                      <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                        {item.category} · {item.station}
                        {item.dietary.length > 0 && ` · ${item.dietary[0]}`}
                      </p>
                    </div>
                    <span className="font-mono text-[15px] font-semibold text-[#111827] dark:text-[#F1F5F9] tabular-nums shrink-0">
                      {formatCurrency(item.price)}
                    </span>
                  </div>

                  <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-[#525B68] dark:text-[#94A3B8]">
                    {item.description}
                  </p>

                  <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-[#E5E7EB] dark:border-[#232E3B] mt-4">
                    {/* Stock Control */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onAdjustStock(item.id, -5)}
                        aria-label={`Decrease stock for ${item.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E5E7EB] dark:border-[#2A3644] text-[#525B68] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span
                        className={`min-w-[68px] text-center font-mono text-[12px] font-medium tabular-nums ${
                          isOut
                            ? 'text-[#B91C1C] dark:text-[#F87171]'
                            : isLowStock
                              ? 'text-[#B45309] dark:text-[#FBBF24]'
                              : 'text-[#334155] dark:text-[#CBD5E1]'
                        }`}
                      >
                        {item.stock} left
                      </span>
                      <button
                        type="button"
                        onClick={() => onAdjustStock(item.id, 10)}
                        aria-label={`Restock ${item.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E5E7EB] dark:border-[#2A3644] text-[#525B68] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Availability & Edit */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleAvailability(item.id)}
                        className={`text-[12px] font-medium px-2 py-1 rounded-md transition-colors whitespace-nowrap ${
                          item.available
                            ? 'text-[#059669] hover:bg-[#ECFDF5] dark:text-[#34D399] dark:hover:bg-[#09281D]'
                            : 'text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]'
                        }`}
                      >
                        {item.available ? 'Available' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingItem(item)}
                        aria-label={`Edit ${item.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E5E7EB] dark:border-[#2A3644] text-[#525B68] hover:bg-[#F3F4F6] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:bg-[#1A232E] dark:hover:text-[#F1F5F9]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C] text-[12px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 pl-5 pr-3">Dish</th>
                  <th className="py-3 px-3">SKU</th>
                  <th className="py-3 px-3 hidden md:table-cell">Category</th>
                  <th className="py-3 px-3 text-right">Price</th>
                  <th className="py-3 px-3 text-right hidden lg:table-cell">Margin</th>
                  <th className="py-3 px-3 text-right">Stock</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B] text-[13px]">
                {filteredItems.map((item) => {
                  const marginPct =
                    item.price > 0
                      ? ((item.price - item.cost) / item.price) * 100
                      : 0;
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#F8FAFC] dark:hover:bg-[#17202A]"
                    >
                      <td className="py-3 pl-5 pr-3 font-medium text-[#111827] dark:text-[#F1F5F9]">
                        {item.name}
                        <p className="text-[11px] font-normal text-[#64748B] dark:text-[#94A3B8]">
                          {item.station} · {item.prepMinutes}m prep
                        </p>
                      </td>
                      <td className="py-3 px-3 font-mono text-[12px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                        {item.sku}
                      </td>
                      <td className="py-3 px-3 hidden md:table-cell text-[#525B68] dark:text-[#94A3B8] whitespace-nowrap">
                        {item.category}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-medium text-[#111827] dark:text-[#F1F5F9] tabular-nums whitespace-nowrap">
                        {formatCurrency(item.price)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-[12px] text-[#525B68] dark:text-[#94A3B8] tabular-nums hidden lg:table-cell whitespace-nowrap">
                        {marginPct.toFixed(0)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            item.stock === 0
                              ? 'text-[#B91C1C] dark:text-[#F87171]'
                              : item.stock <= item.lowStockThreshold
                                ? 'text-[#B45309] dark:text-[#FBBF24]'
                                : 'text-[#334155] dark:text-[#CBD5E1]'
                          }
                        >
                          {item.stock}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onToggleAvailability(item.id)}
                          className={`text-[12px] font-medium ${
                            item.available
                              ? 'text-[#059669] dark:text-[#34D399]'
                              : 'text-[#64748B] dark:text-[#94A3B8]'
                          }`}
                        >
                          {item.available ? 'Available' : 'Paused'}
                        </button>
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingItem(item)}
                            className="rounded-md px-2.5 py-1 text-[12px] font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F0FDFA] dark:hover:bg-[#102927]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            aria-label={`Delete ${item.name}`}
                            className="rounded-md p-1.5 text-[#64748B] hover:text-[#B91C1C] dark:text-[#94A3B8] dark:hover:text-[#F87171]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Add / Edit Item Modal */}
      {isModalOpen && (
        <MenuItemModal
          initialItem={activeModalItem}
          onClose={closeModal}
          onSave={(saved, isNew) => {
            onSaveItem(saved, isNew);
            closeModal();
          }}
          onDelete={
            activeModalItem
              ? () => {
                  onDeleteItem(activeModalItem.id);
                  closeModal();
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

interface MenuItemModalProps {
  initialItem: MenuItem | null;
  onClose: () => void;
  onSave: (item: MenuItem, isNew: boolean) => void;
  onDelete?: () => void;
}

function MenuItemModal({
  initialItem,
  onClose,
  onSave,
  onDelete,
}: MenuItemModalProps) {
  const isNew = !initialItem;
  const [name, setName] = useState(initialItem?.name ?? '');
  const [sku, setSku] = useState(initialItem?.sku ?? '');
  const [category, setCategory] = useState<MenuCategory>(
    initialItem?.category ?? 'Breakfast',
  );
  const [description, setDescription] = useState(initialItem?.description ?? '');
  const [price, setPrice] = useState(initialItem?.price.toFixed(2) ?? '');
  const [cost, setCost] = useState(initialItem?.cost.toFixed(2) ?? '');
  const [calories, setCalories] = useState(String(initialItem?.calories ?? ''));
  const [prepMinutes, setPrepMinutes] = useState(
    String(initialItem?.prepMinutes ?? ''),
  );
  const [stock, setStock] = useState(String(initialItem?.stock ?? ''));
  const [station, setStation] = useState(initialItem?.station ?? STATIONS[0]);
  const hall: DiningHall = 'Main Cafeteria';
  const [dietary, setDietary] = useState<DietaryTag[]>(initialItem?.dietary ?? []);
  const [available, setAvailable] = useState(initialItem?.available ?? true);
  const [imageUrl, setImageUrl] = useState(initialItem?.imageUrl ?? '');
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false);
  const [imageUploading, setImageUploading] = useState(false);
  const [error, setError] = useState('');
  const imagePreviewUrl = resolveFoodImageUrl(imageUrl);

  const toggleDietary = (tag: DietaryTag) => {
    setDietary((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (imageUploading) return;
    const parsedPrice = parseFloat(price);
    const parsedCost = parseFloat(cost);
    const parsedStock = parseInt(stock, 10);
    const parsedCal = parseInt(calories, 10);
    const parsedPrep = parseInt(prepMinutes, 10);

    if (!name.trim()) {
      setError('Please enter a dish name.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError('Price must be greater than KSh 0.');
      return;
    }

    onSave(
      {
        id: initialItem?.id ?? `itm-${Date.now()}`,
        name: name.trim(),
        sku: sku.trim().toUpperCase() || 'MN-NEW',
        category,
        description:
          description.trim() ||
          'Prepared fresh daily at campus dining stations.',
        price: parsedPrice,
        cost: Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : 0,
        calories: Number.isFinite(parsedCal) && parsedCal >= 0 ? parsedCal : 0,
        prepMinutes: Number.isFinite(parsedPrep) && parsedPrep > 0 ? parsedPrep : 4,
        stock: Number.isFinite(parsedStock) && parsedStock >= 0 ? parsedStock : 0,
        lowStockThreshold: initialItem?.lowStockThreshold ?? 10,
        available,
        station,
        hall,
        dietary,
        imageUrl: imageUrl.trim() || undefined,
        soldToday: initialItem?.soldToday ?? 0,
      },
      isNew,
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#0C1116]/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label={isNew ? 'Add menu item' : 'Edit menu item'}
        className="relative z-10 w-full max-w-[580px] max-h-[90vh] overflow-y-auto rounded-xl border border-[#E5E7EB] dark:border-[#232E3B] bg-white dark:bg-[#131A22] shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E7EB] dark:border-[#232E3B]">
          <h2 className="font-display text-[18px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
            {isNew ? 'Add Menu Item' : 'Edit Menu Item'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <p className="rounded-lg border border-[#FECACA] dark:border-[#5B2126] bg-[#FEF2F2] dark:bg-[#2B1214] px-3 py-2 text-[13px] text-[#B91C1C] dark:text-[#F87171]">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Dish Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError('');
                }}
                placeholder="e.g. Teriyaki Salmon Bowl"
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 text-[13px] text-[#111827] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                SKU Code
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 font-mono text-[13px] text-[#111827] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MenuCategory)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 text-[13px] text-[#111827] dark:text-[#F1F5F9]"
              >
                {CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Station
              </label>
              <select
                value={station}
                onChange={(e) => setStation(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 text-[13px] text-[#111827] dark:text-[#F1F5F9]"
              >
                {STATIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Location
              </label>
              <div className="flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 text-[13px] text-[#334155] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#CBD5E1]">
                Main Cafeteria
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description shown to students at ordering kiosks and mobile app"
              className="w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] p-3 text-[13px] text-[#111827] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
            />
          </div>

          <div>
            <label
              htmlFor="menu-item-image-url"
              className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1"
            >
              Image URL
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="menu-item-image-url"
                type="text"
                inputMode="url"
                autoComplete="url"
                value={imageUrl}
                onChange={(event) => {
                  setImageUrl(event.target.value);
                  setImagePreviewFailed(false);
                  setError('');
                }}
                placeholder="https://... or /uploads/..."
                className="h-10 min-w-0 flex-1 rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 text-[13px] text-[#111827] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40"
              />
              <label className={`inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] px-3 text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1] ${imageUploading ? 'opacity-60' : 'hover:bg-[#F3F4F6] dark:hover:bg-[#1A232E]'}`}>
                {imageUploading ? 'Uploading image...' : 'Choose Image File'}
                <input
                  type="file"
                  accept="image/*"
                  disabled={imageUploading}
                  className="sr-only"
                  onChange={async (event) => {
                    const input = event.currentTarget;
                    const file = input.files?.[0];
                    if (!file) return;
                    setImageUploading(true);
                    setError('');
                    try {
                      setImageUrl(await uploadMenuImage(file));
                      setImagePreviewFailed(false);
                    } catch (uploadError) {
                      setError(uploadError instanceof Error ? uploadError.message : 'Image upload failed.');
                    } finally {
                      setImageUploading(false);
                      input.value = '';
                    }
                  }}
                />
              </label>
            </div>
            <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              JPEG, PNG, or WebP · up to 5 MB
            </p>
            {imagePreviewUrl && !imagePreviewFailed ? (
              <img
                src={imagePreviewUrl}
                alt={`${name || 'Menu item'} image preview`}
                onError={() => setImagePreviewFailed(true)}
                className="mt-2 h-28 w-40 rounded-lg border border-[#E5E7EB] object-cover dark:border-[#2A3644]"
              />
            ) : (
              <div className="mt-2 flex h-28 w-40 items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] text-[12px] text-[#64748B] dark:border-[#334155] dark:text-[#94A3B8]">
                {imagePreviewFailed ? 'Image preview unavailable' : 'No image selected'}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Price (KSh)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 font-mono text-[13px] text-[#111827] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Cost (KSh)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 font-mono text-[13px] text-[#111827] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Stock
              </label>
              <input
                type="number"
                min="0"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 font-mono text-[13px] text-[#111827] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Calories
              </label>
              <input
                type="number"
                min="0"
                value={calories}
                onChange={(e) => setCalories(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 font-mono text-[13px] text-[#111827] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-1">
                Prep (min)
              </label>
              <input
                type="number"
                min="1"
                value={prepMinutes}
                onChange={(e) => setPrepMinutes(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#0F151C] px-3 font-mono text-[13px] text-[#111827] dark:text-[#F1F5F9] tabular-nums"
              />
            </div>
          </div>

          <div>
            <span className="block text-[12px] font-medium text-[#525B68] dark:text-[#94A3B8] mb-2">
              Dietary Attributes
            </span>
            <div className="flex flex-wrap gap-2">
              {DIETARY_OPTIONS.map((tag) => {
                const selected = dietary.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleDietary(tag)}
                    className={`rounded-md border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                      selected
                        ? 'border-[#0F766E] bg-[#EEF6F5] text-[#0F766E] dark:border-[#2DD4BF] dark:bg-[#102927] dark:text-[#2DD4BF]'
                        : 'border-[#E5E7EB] dark:border-[#2A3644] text-[#525B68] dark:text-[#94A3B8] hover:text-[#111827] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-1 text-[13px] font-medium text-[#111827] dark:text-[#F1F5F9]">
            <input
              type="checkbox"
              checked={available}
              onChange={(e) => setAvailable(e.target.checked)}
              className="h-4 w-4 accent-[#0F766E]"
            />
            <span>Available immediately on student ordering channels</span>
          </label>
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#E5E7EB] dark:border-[#232E3B] bg-[#F8FAFC] dark:bg-[#0F151C]">
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="rounded-lg px-3 py-2 text-[13px] font-medium text-[#B91C1C] hover:bg-[#FEF2F2] dark:text-[#F87171] dark:hover:bg-[#2B1214]"
            >
              Delete Item
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-[#E5E7EB] dark:border-[#2A3644] bg-white dark:bg-[#131A22] px-4 text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={imageUploading}
              className="h-10 rounded-lg bg-[#0F766E] px-5 text-[13px] font-semibold text-white hover:bg-[#0D645D] dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF]"
            >
              {isNew ? 'Create Item' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
