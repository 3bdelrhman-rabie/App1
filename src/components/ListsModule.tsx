import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  ListPlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatDigitsForDisplay, formatMinorToInput, parseMoneyInput } from '../domain/money';
import { normalizeArabicText } from '../domain/normalizers';
import type { CustomList, CustomListRole, ListField, ListFieldType, ListItem } from '../domain/types';
import { useShopStore } from '../state/useShopStore';
import { CloudItemSyncButton } from './CloudItemSyncButton';
import { MoneyText } from './MoneyText';

export const ListsModule: React.FC = () => {
  const { state, strings, updateState, appendAudit, showToast, requestConfirm } = useShopStore();
  const [selectedListUuid, setSelectedListUuid] = useState<string | null>(null);
  const [newListName, setNewListName] = useState('');
  const [newListRole, setNewListRole] = useState<CustomListRole>('MIXED');
  const [listSearch, setListSearch] = useState('');

  // Inline list editing
  const [editingListUuid, setEditingListUuid] = useState<string | null>(null);
  const [editListName, setEditListName] = useState('');
  const [editListRole, setEditListRole] = useState<CustomListRole>('MIXED');

  // Field builder & editor
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<ListFieldType>('TEXT');
  const [newFieldRequired, setNewFieldRequired] = useState(false);
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [newFieldPrimaryPrice, setNewFieldPrimaryPrice] = useState(false);

  const [editingFieldUuid, setEditingFieldUuid] = useState<string | null>(null);
  const [editFieldLabel, setEditFieldLabel] = useState('');
  const [editFieldRequired, setEditFieldRequired] = useState(false);
  const [editFieldOptions, setEditFieldOptions] = useState('');
  const [editFieldPrimaryPrice, setEditFieldPrimaryPrice] = useState(false);

  // Item builder & editor
  const [itemSearch, setItemSearch] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemValues, setNewItemValues] = useState<Record<string, string>>({});
  const [editingItemUuid, setEditingItemUuid] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState('');
  const [editItemValues, setEditItemValues] = useState<Record<string, string>>({});
  const [bulkText, setBulkText] = useState('');
  const [showBulkModal, setShowBulkModal] = useState(false);

  const customLists = state?.customLists ?? [];
  const listFields = state?.listFields ?? [];
  const listItems = state?.listItems ?? [];
  const settings = state?.settings;

  const liveLists = useMemo(
    () =>
      customLists
        .filter((l) => l.deletedAt === null)
        .filter((l) =>
          listSearch ? normalizeArabicText(l.name).includes(normalizeArabicText(listSearch)) : true
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [customLists, listSearch]
  );

  const activeList =
    liveLists.find((l) => l.uuid === selectedListUuid) ?? liveLists[0] ?? null;

  const activeFields = useMemo(
    () =>
      activeList
        ? listFields
            .filter((f) => f.listUuid === activeList.uuid && !f.deletedAt && !f.archivedAt)
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [activeList, listFields]
  );

  const activeItems = useMemo(
    () =>
      activeList
        ? listItems
            .filter((it) => it.listUuid === activeList.uuid && !it.deletedAt)
            .filter((it) =>
              itemSearch
                ? normalizeArabicText(it.name).includes(normalizeArabicText(itemSearch))
                : true
            )
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [activeList, listItems, itemSearch]
  );

  if (!state || !settings) return null;
  const isAr = settings.language === 'ar';

  const roleLabel = (role: CustomListRole) => {
    const map: Record<CustomListRole, { ar: string; en: string }> = {
      INFO: { ar: 'معلومات / أعطال', en: 'Info only' },
      PARTS: { ar: 'قطع غيار', en: 'Parts' },
      LABOR: { ar: 'مصنعية', en: 'Labor' },
      MIXED: { ar: 'مختلطة (قطع ومصنعية)', en: 'Mixed' },
      EXPENSES: { ar: 'بنود مصاريف (للمصاريف فقط)', en: 'Expenses (Expenses module only)' },
    };
    return isAr ? map[role].ar : map[role].en;
  };

  const handleCreateList = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    const nowIso = new Date().toISOString();
    const list: CustomList = {
      uuid: 'list-' + crypto.randomUUID(),
      name: newListName.trim(),
      role: newListRole,
      sortOrder: liveLists.length,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };
    updateState((prev) => ({
      ...prev,
      customLists: [...prev.customLists, list],
      auditEvents: appendAudit(prev, 'LIST', list.uuid, 'CREATED', { name: list.name, role: list.role }),
    }));
    setSelectedListUuid(list.uuid);
    setNewListName('');
    showToast(isAr ? 'تم إنشاء القائمة' : 'List created');
  };

  const handleSaveListEdit = () => {
    if (!editingListUuid || !editListName.trim()) return;
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      customLists: prev.customLists.map((l) =>
        l.uuid === editingListUuid
          ? {
              ...l,
              name: editListName.trim(),
              role: editListRole,
              updatedAt: nowIso,
              revision: l.revision + 1,
            }
          : l
      ),
      auditEvents: appendAudit(prev, 'LIST', editingListUuid, 'FIELD_CHANGED', {
        name: editListName.trim(),
        role: editListRole,
      }),
    }));
    setEditingListUuid(null);
    showToast(isAr ? 'تم تعديل القائمة' : 'List updated');
  };

  const handleDeleteList = async (list: CustomList) => {
    const ok = await requestConfirm({
      title: isAr ? 'تأكيد حذف القائمة' : 'Confirm Delete List',
      message: isAr
        ? `هل تريد حذف القائمة "${list.name}"؟ ستبقى السجلات والمصاريف المحفوظة محتفظة ببياناتها التاريخية.`
        : `Delete "${list.name}"? Saved records keep their historical snapshots.`,
      confirmLabel: strings.delete,
      tone: 'danger',
    });
    if (!ok) return;
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      customLists: prev.customLists.map((l) =>
        l.uuid === list.uuid ? { ...l, deletedAt: nowIso, updatedAt: nowIso, revision: l.revision + 1 } : l
      ),
      auditEvents: appendAudit(prev, 'LIST', list.uuid, 'ARCHIVED', { name: list.name }),
    }));
    if (selectedListUuid === list.uuid) setSelectedListUuid(null);
    showToast(isAr ? 'تم حذف القائمة' : 'List deleted');
  };

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList || !newFieldLabel.trim()) return;
    const nowIso = new Date().toISOString();
    const field: ListField = {
      uuid: 'fld-' + crypto.randomUUID(),
      listUuid: activeList.uuid,
      type: newFieldType,
      label: newFieldLabel.trim(),
      required: newFieldRequired,
      options:
        newFieldType === 'SELECT'
          ? newFieldOptions
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      isPrimaryPrice: newFieldType === 'PRICE' && newFieldPrimaryPrice,
      sortOrder: activeFields.length,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };
    updateState((prev) => ({
      ...prev,
      listFields: [
        ...prev.listFields.map((f) =>
          f.listUuid === activeList.uuid && field.isPrimaryPrice && f.isPrimaryPrice
            ? { ...f, isPrimaryPrice: false, updatedAt: nowIso, revision: f.revision + 1 }
            : f
        ),
        field,
      ],
    }));
    setNewFieldLabel('');
    setNewFieldOptions('');
    setNewFieldRequired(false);
    setNewFieldPrimaryPrice(false);
  };

  const handleSaveFieldEdit = (field: ListField) => {
    if (!activeList || !editFieldLabel.trim()) return;
    const nowIso = new Date().toISOString();
    const nextPrimary = field.type === 'PRICE' && editFieldPrimaryPrice;
    const nextOptions =
      field.type === 'SELECT'
        ? editFieldOptions
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : field.options;
    updateState((prev) => ({
      ...prev,
      listFields: prev.listFields.map((f) => {
        if (f.uuid === field.uuid) {
          return {
            ...f,
            label: editFieldLabel.trim(),
            required: editFieldRequired,
            options: nextOptions,
            isPrimaryPrice: nextPrimary,
            updatedAt: nowIso,
            revision: f.revision + 1,
          };
        }
        if (f.listUuid === activeList.uuid && nextPrimary && f.isPrimaryPrice) {
          return { ...f, isPrimaryPrice: false, updatedAt: nowIso, revision: f.revision + 1 };
        }
        return f;
      }),
    }));
    setEditingFieldUuid(null);
    showToast(isAr ? 'تم تعديل الحقل' : 'Field updated');
  };

  const parseFieldValues = (rawValues: Record<string, string>): Record<string, string> | null => {
    const values: Record<string, string> = {};
    for (const f of activeFields) {
      const raw = (rawValues[f.uuid] ?? '').trim();
      if (f.required && !raw) {
        showToast(`${f.label}: ${strings.requiredField}`);
        return null;
      }
      if (f.type === 'PRICE' && raw) {
        const minor = parseMoneyInput(raw, settings.currency.decimals, false);
        if (minor === null) {
          showToast(`${f.label}: ${isAr ? 'سعر غير صالح' : 'Invalid price'}`);
          return null;
        }
        values[f.uuid] = String(minor);
      } else if (raw) {
        values[f.uuid] = raw;
      }
    }
    return values;
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList || !newItemName.trim()) return;
    const values = parseFieldValues(newItemValues);
    if (!values) return;
    const nowIso = new Date().toISOString();
    const item: ListItem = {
      uuid: 'item-' + crypto.randomUUID(),
      listUuid: activeList.uuid,
      name: newItemName.trim(),
      sortOrder: activeItems.length,
      values,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };
    updateState((prev) => ({
      ...prev,
      listItems: [...prev.listItems, item],
    }));
    setNewItemName('');
    setNewItemValues({});
  };

  const startEditItem = (it: ListItem) => {
    const initialVals: Record<string, string> = {};
    for (const f of activeFields) {
      const raw = it.values[f.uuid] ?? '';
      initialVals[f.uuid] =
        f.type === 'PRICE' && raw !== ''
          ? formatMinorToInput(Number(raw) || 0, settings.currency.decimals)
          : raw;
    }
    setEditingItemUuid(it.uuid);
    setEditItemName(it.name);
    setEditItemValues(initialVals);
  };

  const handleSaveItemEdit = (it: ListItem) => {
    if (!editItemName.trim()) return;
    const values = parseFieldValues(editItemValues);
    if (!values) return;
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      listItems: prev.listItems.map((x) =>
        x.uuid === it.uuid
          ? {
              ...x,
              name: editItemName.trim(),
              values,
              updatedAt: nowIso,
              revision: x.revision + 1,
            }
          : x
      ),
    }));
    setEditingItemUuid(null);
    showToast(isAr ? 'تم تحديث العنصر' : 'Item updated');
  };

  const moveItem = (item: ListItem, dir: -1 | 1) => {
    const idx = activeItems.findIndex((x) => x.uuid === item.uuid);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= activeItems.length) return;
    const other = activeItems[swapIdx];
    const nowIso = new Date().toISOString();
    updateState((prev) => ({
      ...prev,
      listItems: prev.listItems.map((it) => {
        if (it.uuid === item.uuid) {
          return { ...it, sortOrder: swapIdx, updatedAt: nowIso, revision: it.revision + 1 };
        }
        if (it.uuid === other.uuid) {
          return { ...it, sortOrder: idx, updatedAt: nowIso, revision: it.revision + 1 };
        }
        return it;
      }),
    }));
  };

  const handleBulkAdd = () => {
    if (!activeList || !bulkText.trim()) return;
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const nowIso = new Date().toISOString();
    const added: ListItem[] = lines.map((name, i) => ({
      uuid: 'item-' + crypto.randomUUID(),
      listUuid: activeList.uuid,
      name,
      sortOrder: activeItems.length + i,
      values: {},
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    }));
    updateState((prev) => ({
      ...prev,
      listItems: [...prev.listItems, ...added],
    }));
    setBulkText('');
    setShowBulkModal(false);
    showToast(isAr ? `تمت إضافة ${added.length} عنصر` : `Added ${added.length} items`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Master Lists Column */}
      <div className="lg:col-span-4 space-y-3">
        <form
          onSubmit={handleCreateList}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
        >
          <h2 className="text-sm font-bold">{isAr ? 'إنشاء قائمة مخصصة جديدة' : 'New Custom List'}</h2>
          <input
            type="text"
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder={isAr ? 'اسم القائمة (مثلاً: شاشات أصلية)' : 'List name...'}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          />
          <select
            value={newListRole}
            onChange={(e) => setNewListRole(e.target.value as CustomListRole)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          >
            {(['INFO', 'PARTS', 'LABOR', 'MIXED', 'EXPENSES'] as CustomListRole[]).map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="w-full py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold"
          >
            {strings.add}
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="search"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder={isAr ? 'بحث في القوائم...' : 'Search lists...'}
              className="w-full ps-9 pe-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {liveLists.map((l) => {
              const selected = activeList?.uuid === l.uuid;
              return (
                <div
                  key={l.uuid}
                  className={`py-2.5 px-2 rounded-lg flex items-center justify-between gap-2 ${
                    selected ? 'bg-slate-100 dark:bg-slate-800' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedListUuid(l.uuid);
                      setEditingListUuid(null);
                      setEditingFieldUuid(null);
                      setEditingItemUuid(null);
                    }}
                    className="text-start flex-1 min-w-0"
                  >
                    <p className="text-sm font-semibold truncate">{l.name}</p>
                    <p className="text-[11px] text-slate-500">{roleLabel(l.role)}</p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <CloudItemSyncButton
                      colName="customLists"
                      uuid={l.uuid}
                      label={l.name}
                      compact
                    />
                    <button
                      type="button"
                      onClick={() => void handleDeleteList(l)}
                      aria-label={`${strings.delete} ${l.name}`}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Active List Schema & Items */}
      <div className="lg:col-span-8 space-y-4">
        {!activeList ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
            {strings.noResults}
          </div>
        ) : (
          <>
            {/* Schema Builder */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              {editingListUuid === activeList.uuid ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="text"
                    value={editListName}
                    onChange={(e) => setEditListName(e.target.value)}
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <select
                    value={editListRole}
                    onChange={(e) => setEditListRole(e.target.value as CustomListRole)}
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(['INFO', 'PARTS', 'LABOR', 'MIXED', 'EXPENSES'] as CustomListRole[]).map((r) => (
                      <option key={r} value={r}>
                        {roleLabel(r)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleSaveListEdit}
                    aria-label={strings.save}
                    className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingListUuid(null)}
                    aria-label={strings.cancel}
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">{activeList.name}</h2>
                    <p className="text-xs text-slate-500">{roleLabel(activeList.role)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingListUuid(activeList.uuid);
                        setEditListName(activeList.name);
                        setEditListRole(activeList.role);
                      }}
                      aria-label={`${strings.edit} ${activeList.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{strings.edit}</span>
                    </button>
                    <CloudItemSyncButton
                      colName="customLists"
                      uuid={activeList.uuid}
                      label={activeList.name}
                      compact
                    />
                    <button
                      type="button"
                      onClick={() => setShowBulkModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                    >
                      <ListPlus className="w-4 h-4" />
                      <span>{isAr ? 'إضافة مجموعة سطور' : 'Bulk Add'}</span>
                    </button>
                  </div>
                </div>
              )}

              {activeFields.length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {activeFields.map((f) =>
                    editingFieldUuid === f.uuid ? (
                      <div
                        key={f.uuid}
                        className="w-full p-2.5 rounded-lg border border-sky-300 dark:border-sky-700 bg-sky-50/40 dark:bg-sky-950/20 flex flex-wrap items-center gap-2"
                      >
                        <input
                          type="text"
                          value={editFieldLabel}
                          onChange={(e) => setEditFieldLabel(e.target.value)}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        {f.type === 'SELECT' && (
                          <input
                            type="text"
                            value={editFieldOptions}
                            onChange={(e) => setEditFieldOptions(e.target.value)}
                            placeholder={isAr ? 'خيارات مفصولة بفاصلة' : 'Comma-separated options'}
                            className="flex-1 min-w-[140px] px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        )}
                        {f.type === 'PRICE' && (
                          <label className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={editFieldPrimaryPrice}
                              onChange={(e) => setEditFieldPrimaryPrice(e.target.checked)}
                            />
                            <span>{isAr ? 'سعر أساسي' : 'Primary price'}</span>
                          </label>
                        )}
                        <label className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={editFieldRequired}
                            onChange={(e) => setEditFieldRequired(e.target.checked)}
                          />
                          <span>{isAr ? 'مطلوب' : 'Required'}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleSaveFieldEdit(f)}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                        >
                          {strings.save}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingFieldUuid(null)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                        >
                          {strings.cancel}
                        </button>
                      </div>
                    ) : (
                      <div
                        key={f.uuid}
                        className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 flex items-center gap-2"
                      >
                        <span className="font-medium">{f.label}</span>
                        <span className="text-slate-400">({f.type})</span>
                        {f.isPrimaryPrice && (
                          <span className="text-emerald-600 font-semibold">★</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFieldUuid(f.uuid);
                            setEditFieldLabel(f.label);
                            setEditFieldRequired(f.required);
                            setEditFieldOptions(f.options.join(', '));
                            setEditFieldPrimaryPrice(f.isPrimaryPrice);
                          }}
                          aria-label={`${strings.edit} ${f.label}`}
                          className="text-sky-600 hover:underline px-0.5"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await requestConfirm({
                              title: isAr ? 'تأكيد حذف الحقل' : 'Confirm Delete Field',
                              message: isAr
                                ? `هل تريد حذف الحقل "${f.label}" من القائمة؟`
                                : `Remove field "${f.label}" from this list?`,
                              confirmLabel: strings.delete,
                              tone: 'danger',
                            });
                            if (!ok) return;
                            const nowIso = new Date().toISOString();
                            updateState((prev) => ({
                              ...prev,
                              listFields: prev.listFields.map((x) =>
                                x.uuid === f.uuid
                                  ? { ...x, archivedAt: nowIso, updatedAt: nowIso, revision: x.revision + 1 }
                                  : x
                              ),
                            }));
                            showToast(isAr ? 'تم حذف الحقل' : 'Field removed');
                          }}
                          aria-label={`${strings.delete} ${f.label}`}
                          className="text-rose-500 hover:underline px-1"
                        >
                          ×
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}

              <form onSubmit={handleAddField} className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                <input
                  type="text"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                  placeholder={isAr ? 'اسم حقل مخصص...' : 'New field label...'}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={newFieldType}
                  onChange={(e) => setNewFieldType(e.target.value as ListFieldType)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="TEXT">{isAr ? 'نص' : 'Text'}</option>
                  <option value="NUMBER">{isAr ? 'رقم' : 'Number'}</option>
                  <option value="PRICE">{isAr ? 'سعر' : 'Price'}</option>
                  <option value="DATE">{isAr ? 'تاريخ' : 'Date'}</option>
                  <option value="SELECT">{isAr ? 'اختيارات' : 'Selection'}</option>
                </select>
                {newFieldType === 'SELECT' && (
                  <input
                    type="text"
                    value={newFieldOptions}
                    onChange={(e) => setNewFieldOptions(e.target.value)}
                    placeholder={isAr ? 'الخيارات مفصولة بفاصلة ,' : 'Options comma-separated'}
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                )}
                {newFieldType === 'PRICE' && (
                  <label className="flex items-center gap-1.5 px-2">
                    <input
                      type="checkbox"
                      checked={newFieldPrimaryPrice}
                      onChange={(e) => setNewFieldPrimaryPrice(e.target.checked)}
                    />
                    <span>{isAr ? 'سعر أساسي' : 'Primary price'}</span>
                  </label>
                )}
                <label className="flex items-center gap-1.5 px-2">
                  <input
                    type="checkbox"
                    checked={newFieldRequired}
                    onChange={(e) => setNewFieldRequired(e.target.checked)}
                  />
                  <span>{isAr ? 'مطلوب' : 'Required'}</span>
                </label>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-slate-900 dark:bg-sky-600 text-white font-medium"
                >
                  {isAr ? '+ حقل' : '+ Field'}
                </button>
              </form>
            </div>

            {/* Sub-items Add & List */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <form onSubmit={handleAddItem} className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <input
                    type="text"
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder={isAr ? 'اسم العنصر الجديد...' : 'New item name...'}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  {activeFields.map((f) =>
                    f.type === 'SELECT' ? (
                      <select
                        key={f.uuid}
                        value={newItemValues[f.uuid] ?? ''}
                        onChange={(e) =>
                          setNewItemValues((prev) => ({ ...prev, [f.uuid]: e.target.value }))
                        }
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">{f.label}</option>
                        {f.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        key={f.uuid}
                        type={f.type === 'DATE' ? 'date' : 'text'}
                        value={newItemValues[f.uuid] ?? ''}
                        onChange={(e) =>
                          setNewItemValues((prev) => ({ ...prev, [f.uuid]: e.target.value }))
                        }
                        placeholder={f.label}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    )
                  )}
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white font-semibold"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{strings.add}</span>
                  </button>
                </div>
              </form>

              <div className="flex items-center justify-between gap-2">
                <input
                  type="search"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder={isAr ? 'بحث في عناصر القائمة...' : 'Search items...'}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs w-64"
                />
                <span className="text-xs text-slate-500 font-mono-num">
                  {formatDigitsForDisplay(String(activeItems.length), settings.numerals)}
                </span>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {activeItems.map((it, idx) =>
                  editingItemUuid === it.uuid ? (
                    <div key={it.uuid} className="py-3 space-y-2 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={editItemName}
                          onChange={(e) => setEditItemName(e.target.value)}
                          className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        {activeFields.map((f) =>
                          f.type === 'SELECT' ? (
                            <select
                              key={f.uuid}
                              value={editItemValues[f.uuid] ?? ''}
                              onChange={(e) =>
                                setEditItemValues((prev) => ({ ...prev, [f.uuid]: e.target.value }))
                              }
                              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              <option value="">{f.label}</option>
                              {f.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              key={f.uuid}
                              type={f.type === 'DATE' ? 'date' : 'text'}
                              value={editItemValues[f.uuid] ?? ''}
                              onChange={(e) =>
                                setEditItemValues((prev) => ({ ...prev, [f.uuid]: e.target.value }))
                              }
                              placeholder={f.label}
                              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          )
                        )}
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingItemUuid(null)}
                          className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700"
                        >
                          {strings.cancel}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveItemEdit(it)}
                          className="px-3 py-1 rounded bg-emerald-600 text-white font-semibold"
                        >
                          {strings.save}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      key={it.uuid}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                    >
                      <div>
                        <span className="font-semibold">{it.name}</span>
                        <div className="text-xs text-slate-500 flex flex-wrap gap-2 mt-0.5">
                          {activeFields.map((f) => {
                            const v = it.values[f.uuid];
                            if (!v) return null;
                            return (
                              <span key={f.uuid}>
                                {f.label}:{' '}
                                {f.type === 'PRICE' ? (
                                  <MoneyText
                                    amount={Number(v)}
                                    currency={settings.currency}
                                    numerals={settings.numerals}
                                  />
                                ) : (
                                  v
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <CloudItemSyncButton
                          colName="listItems"
                          uuid={it.uuid}
                          label={it.name}
                          compact
                        />
                        <button
                          type="button"
                          onClick={() => startEditItem(it)}
                          aria-label={`${strings.edit} ${it.name}`}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-sky-600"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveItem(it, -1)}
                          aria-label={`Move up ${it.name}`}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeItems.length - 1}
                          onClick={() => moveItem(it, 1)}
                          aria-label={`Move down ${it.name}`}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nowIso = new Date().toISOString();
                            updateState((prev) => ({
                              ...prev,
                              listItems: [
                                ...prev.listItems,
                                {
                                  ...it,
                                  uuid: 'item-' + crypto.randomUUID(),
                                  name: `${it.name} (${isAr ? 'نسخة' : 'Copy'})`,
                                  sortOrder: activeItems.length,
                                  createdAt: nowIso,
                                  updatedAt: nowIso,
                                  revision: 1,
                                  deletedAt: null,
                                },
                              ],
                            }));
                          }}
                          aria-label={`Duplicate ${it.name}`}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await requestConfirm({
                              title: isAr ? 'تأكيد حذف العنصر' : 'Confirm Delete Item',
                              message: isAr
                                ? `هل تريد حذف العنصر "${it.name}"؟`
                                : `Delete item "${it.name}"?`,
                              confirmLabel: strings.delete,
                              tone: 'danger',
                            });
                            if (!ok) return;
                            const nowIso = new Date().toISOString();
                            updateState((prev) => ({
                              ...prev,
                              listItems: prev.listItems.map((x) =>
                                x.uuid === it.uuid
                                  ? { ...x, deletedAt: nowIso, updatedAt: nowIso, revision: x.revision + 1 }
                                  : x
                              ),
                            }));
                            showToast(isAr ? 'تم حذف العنصر' : 'Item deleted');
                          }}
                          aria-label={`${strings.delete} ${it.name}`}
                          className="p-1.5 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {showBulkModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="font-bold text-sm">
              {isAr ? 'إضافة مجموعة عناصر (سطر لكل عنصر)' : 'Bulk Add Items (one per line)'}
            </h3>
            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
              >
                {strings.cancel}
              </button>
              <button
                type="button"
                onClick={handleBulkAdd}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                {strings.add}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
