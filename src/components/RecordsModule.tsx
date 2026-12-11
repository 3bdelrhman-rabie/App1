import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  MessageSquare,
  Mic,
  Phone,
  Plus,
  Printer,
  Search,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { clearDraftRecord, loadDraftRecord, saveDraftRecord } from '../data/db';
import { processMediaFile } from '../data/media';
import { CloudItemSyncButton } from './CloudItemSyncButton';
import {
  getPaymentMethodLabel,
  getPaymentStateLabel,
  getStatusLabel,
} from '../domain/i18n';
import {
  computeLineItemTotal,
  computePaidTotal,
  computePaymentState,
  computeRecordPricing,
  formatDigitsForDisplay,
  formatMinorToInput,
  formatMoney,
  isRecordOverdue,
  parseDecimalQuantity,
  parseMoneyInput,
} from '../domain/money';
import {
  normalizePhone,
  normalizeSerial,
} from '../domain/normalizers';
import {
  recordMatchesSearch,
  sortRecordsList,
  type RecordsListSortOption,
} from '../domain/recordsQuery';
import { detectAffectedDistributionsForPaymentEdit } from '../domain/settlement';
import {
  computePeriodBounds,
  epochDayToIsoDate,
  formatInstantDisplay,
  isoDateToEpochDay,
  toLocalDateDay,
} from '../domain/time';
import type {
  CustomListPickSnapshot,
  LineItem,
  MediaAttachment,
  MediaSlot,
  PaymentEntry,
  PaymentMethod,
  PaymentState,
  RecordStatus,
  ServiceRecord,
} from '../domain/types';
import { useShopStore, useTodayLocalDate } from '../state/useShopStore';
import type { RecordFilterPreset } from './HomeDashboard';
import { MediaGallery, MediaKindSummaryStrip } from './MediaGallery';
import { MoneyText } from './MoneyText';
import { ReceiptPdfModal } from './ReceiptPdfModal';

interface RecordFormDraft {
  draftUuid: string;
  existingUuid: string | null;
  customerName: string;
  phone1: string;
  phone2: string;
  deviceType: string;
  deviceBrand: string;
  deviceModel: string;
  deviceSerial: string;
  accessories: string;
  externalRef: string;
  intakeCondition: string;
  agreedPickupDateStr: string;
  initialEstimateStr: string;
  adjustmentStr: string;
  adjustmentNote: string;
  hasExplicitPrice: boolean;
  status: RecordStatus;
  faultType: string;
  repairDescription: string;
  technicianNotes: string;
  customerConfirmed: boolean;
  deliveredAtStr: string;
  varianceNote: string;
  isWarranty: boolean;
  linkedRecordUuid: string | null;
  warrantyDaysStr: string;
  warrantyNote: string;
  lineItems: LineItem[];
  listPicks: CustomListPickSnapshot[];
  notes: ServiceRecord['notes'];
  localPayments: PaymentEntry[];
  localMedia: MediaAttachment[];
}

interface StoredRecordDraft {
  draft: RecordFormDraft;
  isDirty: boolean;
  savedAt: string;
}

function isStoredRecordDraft(val: unknown): val is StoredRecordDraft {
  return Boolean(
    val &&
      typeof val === 'object' &&
      'isDirty' in val &&
      'draft' in val &&
      (val as StoredRecordDraft).isDirty === true
  );
}

function emptyDraft(todayDay: number): RecordFormDraft {
  return {
    draftUuid: 'draft-' + crypto.randomUUID(),
    existingUuid: null,
    customerName: '',
    phone1: '',
    phone2: '',
    deviceType: '',
    deviceBrand: '',
    deviceModel: '',
    deviceSerial: '',
    accessories: '',
    externalRef: '',
    intakeCondition: '',
    agreedPickupDateStr: epochDayToIsoDate(todayDay + 2),
    initialEstimateStr: '',
    adjustmentStr: '0',
    adjustmentNote: '',
    hasExplicitPrice: false,
    status: 'RECEIVED',
    faultType: '',
    repairDescription: '',
    technicianNotes: '',
    customerConfirmed: false,
    deliveredAtStr: '',
    varianceNote: '',
    isWarranty: false,
    linkedRecordUuid: null,
    warrantyDaysStr: '',
    warrantyNote: '',
    lineItems: [],
    listPicks: [],
    notes: [],
    localPayments: [],
    localMedia: [],
  };
}

export const RecordsModule: React.FC<{
  filterPreset: RecordFilterPreset | null;
  openCreateTrigger: number;
  returnToListTrigger?: number;
  onClearPreset: () => void;
  onClearCreateTrigger?: () => void;
}> = ({
  filterPreset,
  openCreateTrigger,
  returnToListTrigger = 0,
  onClearPreset,
  onClearCreateTrigger,
}) => {
  const {
    state,
    strings,
    showToast,
    requestConfirm,
    saveRecordTransactional,
    softDeleteRecord,
    savePaymentEntry,
    voidPaymentEntry,
    setHasUnsavedDrafts,
  } = useShopStore();
  const todayDay = useTodayLocalDate();

  const [queryInput, setQueryInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<RecordStatus[]>([]);
  const [payStateFilter, setPayStateFilter] = useState<PaymentState[]>([]);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [onlyWarranty, setOnlyWarranty] = useState(false);
  const [onlyUploadIssues, setOnlyUploadIssues] = useState(false);
  const [dateFromStr, setDateFromStr] = useState('');
  const [dateToStr, setDateToStr] = useState('');
  const [visibleCount, setVisibleCount] = useState(30);
  const [sortBy, setSortBy] = useState<RecordsListSortOption>(
    state?.settings.defaultRecordSort ?? 'DATE_DESC'
  );
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const userChangedSortRef = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const defaultSort = state?.settings.defaultRecordSort;
    if (defaultSort && !userChangedSortRef.current) {
      setSortBy(defaultSort);
    }
  }, [state?.settings.defaultRecordSort]);

  // Active editor state
  const [editingDraft, setEditingDraft] = useState<RecordFormDraft | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<RecordFormDraft | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const lastReturnTriggerRef = useRef(returnToListTrigger);
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [deliveryWarnings, setDeliveryWarnings] = useState<string[] | null>(null);
  const [unsavedConfirmOpen, setUnsavedConfirmOpen] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [deleteConfirmRec, setDeleteConfirmRec] = useState<ServiceRecord | null>(null);
  const [linePriceDrafts, setLinePriceDrafts] = useState<Record<string, string>>({});
  const [finalPriceInput, setFinalPriceInput] = useState<string | null>(null);
  const [cancelReasonOpen, setCancelReasonOpen] = useState(false);
  const [cancelReasonText, setCancelReasonText] = useState('');
  const [showLinkedExpensesModal, setShowLinkedExpensesModal] = useState(false);
  const [linkedRecordQuery, setLinkedRecordQuery] = useState('');
  const [listItemQueries, setListItemQueries] = useState<Record<string, string>>({});
  const [adHocListInputs, setAdHocListInputs] = useState<
    Record<string, { name: string; priceStr: string }>
  >({});

  // Payment inline form
  const [editingPaymentUuid, setEditingPaymentUuid] = useState<string | null>(null);
  const [payType, setPayType] = useState<'PAYMENT' | 'REFUND'>('PAYMENT');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('CASH');
  const [payRef, setPayRef] = useState('');
  const [payStaffUuid, setPayStaffUuid] = useState<string>('');
  const [payStaffCustom, setPayStaffCustom] = useState('');
  const [payNote, setPayNote] = useState('');
  const [audioSlot, setAudioSlot] = useState<'AUDIO_CONVERSATION' | 'AUDIO_HANDOVER'>('AUDIO_CONVERSATION');
  const [audioConsentChecked, setAudioConsentChecked] = useState(false);
  const [audioLabel, setAudioLabel] = useState('');
  const [newNoteKind, setNewNoteKind] = useState<'CALL' | 'VISIT' | 'OTHER'>('CALL');
  const [newNoteText, setNewNoteText] = useState('');

  // Collapsible sections
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    customer: true,
    device: true,
    intake: true,
    pricing: true,
    repair: true,
    lineItems: true,
    lists: true,
    postRepair: false,
    communication: false,
    payments: true,
    warranty: false,
    audit: false,
  });

  // Fast responsive search debounce (instant clear when emptied)
  useEffect(() => {
    if (!queryInput) {
      setDebouncedQuery('');
      return;
    }
    const t = window.setTimeout(() => setDebouncedQuery(queryInput), 120);
    return () => window.clearTimeout(t);
  }, [queryInput]);

  // Close sort dropdown on outside click or Escape
  useEffect(() => {
    if (!sortMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [sortMenuOpen]);

  // Apply Home dashboard presets (always show list and focus search when requested)
  useEffect(() => {
    if (!filterPreset) return;
    setStatusFilter([]);
    setPayStateFilter([]);
    setOnlyOverdue(false);
    setOnlyWarranty(false);
    setOnlyUploadIssues(false);
    setDateFromStr('');
    setDateToStr('');
    setEditingDraft(null);
    setFinalPriceInput(null);
    setIsDirty(false);
    if (filterPreset.kind === 'OPEN') setStatusFilter(['RECEIVED', 'IN_REPAIR']);
    else if (filterPreset.kind === 'READY') setStatusFilter(['READY']);
    else if (filterPreset.kind === 'DELIVERED_MONTH') {
      const monthBounds = computePeriodBounds('CURRENT_MONTH', todayDay);
      setStatusFilter(['DELIVERED']);
      setDateFromStr(epochDayToIsoDate(monthBounds.start));
      setDateToStr(epochDayToIsoDate(monthBounds.end));
    } else if (filterPreset.kind === 'OVERDUE') setOnlyOverdue(true);
    else if (filterPreset.kind === 'UPLOAD_PROBLEMS') setOnlyUploadIssues(true);
    else if (filterPreset.kind === 'FOCUS_SEARCH') {
      window.setTimeout(() => searchRef.current?.focus(), 60);
    }
    onClearPreset();
  }, [filterPreset, todayDay, onClearPreset]);

  useEffect(() => {
    setHasUnsavedDrafts(Boolean(editingDraft && isDirty));
  }, [editingDraft, isDirty, setHasUnsavedDrafts]);

  useEffect(() => {
    return () => setHasUnsavedDrafts(false);
  }, [setHasUnsavedDrafts]);

  useEffect(() => {
    setVisibleCount(30);
  }, [debouncedQuery, statusFilter, payStateFilter, onlyOverdue, onlyWarranty, onlyUploadIssues, dateFromStr, dateToStr, sortBy]);

  // Check for genuinely edited unsaved draft without hijacking the Records list
  useEffect(() => {
    const saved = loadDraftRecord<StoredRecordDraft | RecordFormDraft>();
    if (isStoredRecordDraft(saved)) {
      setRecoverableDraft(saved.draft);
    } else if (saved) {
      // Clean up legacy unedited view snapshots from prior sessions
      clearDraftRecord();
    }
  }, []);

  useEffect(() => {
    if (openCreateTrigger > 0) {
      const d = emptyDraft(todayDay);
      setEditingDraft(d);
      setFinalPriceInput(null);
      setIsDirty(false);
      setValidationError(null);
      onClearCreateTrigger?.();
    }
  }, [openCreateTrigger, todayDay, onClearCreateTrigger]);

  const records = state?.records ?? [];
  const payments = state?.payments ?? [];
  const expenses = state?.expenses ?? [];
  const media = state?.media ?? [];
  const customLists = state?.customLists ?? [];
  const listFields = state?.listFields ?? [];
  const listItems = state?.listItems ?? [];
  const staff = state?.staff ?? [];
  const settings = state?.settings;

  const liveRecords = useMemo(() => records.filter((r) => r.deletedAt === null), [records]);

  const filteredRecords = useMemo(() => {
    const lang = settings?.language ?? 'ar';
    const tz = settings?.timeZone ?? 'Africa/Cairo';
    const fromEpoch = dateFromStr ? isoDateToEpochDay(dateFromStr) : null;
    const toEpoch = dateToStr ? isoDateToEpochDay(dateToStr) : null;
    const failedRecUuids = new Set(
      media
        .filter((m) => !m.deletedAt && m.status === 'FAILED' && m.ownerType === 'RECORD' && m.ownerUuid)
        .map((m) => m.ownerUuid!)
    );

    const list = liveRecords.filter((r) => {
      if (debouncedQuery && !recordMatchesSearch(r, payments, debouncedQuery)) return false;
      if (statusFilter.length > 0 && !statusFilter.includes(r.status)) return false;
      if (payStateFilter.length > 0) {
        const paid = computePaidTotal(payments, r.uuid);
        const ps = computePaymentState(r.finalRequiredPrice, paid);
        if (!payStateFilter.includes(ps)) return false;
      }
      if (onlyOverdue && !isRecordOverdue(r, todayDay)) return false;
      if (onlyWarranty && !r.isWarranty) return false;
      if (onlyUploadIssues && !failedRecUuids.has(r.uuid)) return false;
      if (fromEpoch !== null || toEpoch !== null) {
        if (statusFilter.length === 1 && statusFilter[0] === 'DELIVERED') {
          if (r.deliveredLocalDate === null) return false;
          if (fromEpoch !== null && r.deliveredLocalDate < fromEpoch) return false;
          if (toEpoch !== null && r.deliveredLocalDate > toEpoch) return false;
        } else {
          const recDay = toLocalDateDay(r.receivedAt, tz);
          if (fromEpoch !== null && recDay < fromEpoch) return false;
          if (toEpoch !== null && recDay > toEpoch) return false;
        }
      }
      return true;
    });

    return sortRecordsList(list, sortBy, lang);
  }, [
    liveRecords,
    debouncedQuery,
    statusFilter,
    payStateFilter,
    onlyOverdue,
    onlyWarranty,
    onlyUploadIssues,
    dateFromStr,
    dateToStr,
    sortBy,
    media,
    payments,
    todayDay,
    settings?.language,
    settings?.timeZone,
  ]);

  if (!state || !settings) return null;
  const isAr = settings.language === 'ar';

  const openExistingRecord = (rec: ServiceRecord) => {
    const recPayments = payments.filter((p) => p.recordUuid === rec.uuid && !p.deletedAt);
    const recMedia = media.filter(
      (m) => m.ownerType === 'RECORD' && m.ownerUuid === rec.uuid && !m.deletedAt
    );
    const d: RecordFormDraft = {
      draftUuid: rec.draftUuid ?? 'draft-' + rec.uuid,
      existingUuid: rec.uuid,
      customerName: rec.customerName,
      phone1: rec.phone1,
      phone2: rec.phone2,
      deviceType: rec.deviceType,
      deviceBrand: rec.deviceBrand,
      deviceModel: rec.deviceModel,
      deviceSerial: rec.deviceSerial,
      accessories: rec.accessories,
      externalRef: rec.externalRef,
      intakeCondition: rec.intakeCondition,
      agreedPickupDateStr: rec.agreedPickupDate ? epochDayToIsoDate(rec.agreedPickupDate) : '',
      initialEstimateStr:
        rec.initialEstimate !== null
          ? formatMinorToInput(rec.initialEstimate, settings.currency.decimals)
          : '',
      adjustmentStr: formatMinorToInput(rec.adjustment, settings.currency.decimals),
      adjustmentNote: rec.adjustmentNote,
      hasExplicitPrice: rec.hasExplicitPrice,
      status: rec.status,
      faultType: rec.faultType,
      repairDescription: rec.repairDescription,
      technicianNotes: rec.technicianNotes,
      customerConfirmed: rec.customerConfirmed,
      deliveredAtStr: rec.deliveredAt ? rec.deliveredAt.slice(0, 16) : '',
      varianceNote: rec.varianceNote,
      isWarranty: rec.isWarranty,
      linkedRecordUuid: rec.linkedRecordUuid,
      warrantyDaysStr: rec.warrantyDays !== null ? String(rec.warrantyDays) : '',
      warrantyNote: rec.warrantyNote,
      lineItems: rec.lineItems,
      listPicks: rec.listPicks,
      notes: rec.notes,
      localPayments: recPayments,
      localMedia: recMedia,
    };
    setEditingDraft(d);
    setFinalPriceInput(null);
    setLinkedRecordQuery('');
    setIsDirty(false);
    setValidationError(null);
  };

  const patchDraft = (updater: (d: RecordFormDraft) => RecordFormDraft) => {
    setEditingDraft((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      const stored: StoredRecordDraft = {
        draft: next,
        isDirty: true,
        savedAt: new Date().toISOString(),
      };
      saveDraftRecord(stored);
      setRecoverableDraft(next);
      return next;
    });
    setIsDirty(true);
  };

  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const attemptCloseEditor = () => {
    if (isDirty) {
      setUnsavedConfirmOpen(true);
    } else {
      clearDraftRecord();
      setRecoverableDraft(null);
      setEditingDraft(null);
    }
  };

  // Support clicking the active "القطع والاستلامات" tab to return to the list
  useEffect(() => {
    if (returnToListTrigger > lastReturnTriggerRef.current) {
      lastReturnTriggerRef.current = returnToListTrigger;
      if (editingDraft) {
        attemptCloseEditor();
      }
    }
  }, [returnToListTrigger]);

  const executeSave = (bypassDeliveryWarnings = false) => {
    if (!editingDraft) return;
    if (!editingDraft.customerName.trim()) {
      setValidationError(isAr ? 'اسم العميل مطلوب' : 'Customer name is required');
      return;
    }
    const phoneCheck = normalizePhone(editingDraft.phone1, settings.defaultCountryCode);
    if (!phoneCheck.valid) {
      setValidationError(
        isAr ? 'رقم الهاتف الأساسي غير صحيح (7 إلى 15 رقم)' : 'Valid primary phone required (7-15 digits)'
      );
      return;
    }
    if (!editingDraft.deviceType.trim()) {
      setValidationError(isAr ? 'نوع الجهاز مطلوب' : 'Device type is required');
      return;
    }

    const adjVal = parseMoneyInput(editingDraft.adjustmentStr || '0', settings.currency.decimals, true);
    if (adjVal === null) {
      setValidationError(isAr ? 'قيمة التعديل غير صالحة' : 'Invalid adjustment amount');
      return;
    }
    const initEst = editingDraft.initialEstimateStr.trim()
      ? parseMoneyInput(editingDraft.initialEstimateStr, settings.currency.decimals, false)
      : null;

    const pricing = computeRecordPricing(
      editingDraft.lineItems,
      adjVal,
      editingDraft.hasExplicitPrice
    );
    const paidSum = editingDraft.localPayments
      .filter((p) => !p.deletedAt && !p.voidedAt)
      .reduce((s, p) => s + (p.type === 'PAYMENT' ? p.amount : -p.amount), 0);

    // Delivery warnings when status is DELIVERED
    if (editingDraft.status === 'DELIVERED' && !bypassDeliveryWarnings) {
      const warnings: string[] = [];
      if (paidSum <= 0) {
        warnings.push(isAr ? 'المبلغ المدفوع يساوي 0' : 'Amount paid is 0');
      }
      if (pricing.finalRequiredPrice !== null && pricing.finalRequiredPrice - paidSum !== 0) {
        warnings.push(
          isAr ? 'المتبقي على العميل لا يساوي صفر' : 'Remaining balance is not zero'
        );
      }
      if (!editingDraft.customerConfirmed) {
        warnings.push(
          isAr ? 'خانة "تأكيد العميل" غير محددة' : 'Customer Confirmed is unchecked'
        );
      }
      if (
        editingDraft.localPayments.some(
          (p) => !p.voidedAt && !p.deletedAt && !p.receivedByName.trim()
        )
      ) {
        warnings.push(
          isAr ? 'لم يتم تحديد المستلم في إحدى الدفعات' : 'Received By not chosen on a payment'
        );
      }
      if (warnings.length > 0) {
        setDeliveryWarnings(warnings);
        return;
      }
    }

    setSaving(true);
    setValidationError(null);
    const nowIso = new Date().toISOString();
    const existingRec = editingDraft.existingUuid
      ? records.find((r) => r.uuid === editingDraft.existingUuid)
      : null;

    const deliveredIso =
      editingDraft.status === 'DELIVERED'
        ? editingDraft.deliveredAtStr
          ? new Date(editingDraft.deliveredAtStr).toISOString()
          : existingRec?.deliveredAt ?? nowIso
        : null;

    const saved = saveRecordTransactional({
      draftUuid: editingDraft.draftUuid,
      existingUuid: editingDraft.existingUuid,
      fields: {
        customerName: editingDraft.customerName.trim(),
        phone1: editingDraft.phone1.trim(),
        phone2: editingDraft.phone2.trim(),
        deviceType: editingDraft.deviceType.trim(),
        deviceBrand: editingDraft.deviceBrand.trim(),
        deviceModel: editingDraft.deviceModel.trim(),
        deviceSerial: editingDraft.deviceSerial.trim(),
        accessories: editingDraft.accessories.trim(),
        externalRef: editingDraft.externalRef.trim(),
        receivedAt: existingRec?.receivedAt ?? nowIso,
        intakeCondition: editingDraft.intakeCondition.trim(),
        agreedPickupDate: editingDraft.agreedPickupDateStr
          ? isoDateToEpochDay(editingDraft.agreedPickupDateStr)
          : null,
        initialEstimate: initEst,
        adjustment: adjVal,
        adjustmentNote: editingDraft.adjustmentNote.trim(),
        hasExplicitPrice: editingDraft.hasExplicitPrice,
        status: editingDraft.status,
        inspectionStartedAt:
          editingDraft.status !== 'RECEIVED'
            ? existingRec?.inspectionStartedAt ?? nowIso
            : null,
        repairCompletedAt:
          editingDraft.status === 'READY' || editingDraft.status === 'DELIVERED'
            ? existingRec?.repairCompletedAt ?? nowIso
            : null,
        deliveredAt: deliveredIso,
        deliveredLocalDate: deliveredIso ? toLocalDateDay(deliveredIso, settings.timeZone) : null,
        faultType: editingDraft.faultType.trim(),
        repairDescription: editingDraft.repairDescription.trim(),
        technicianNotes: editingDraft.technicianNotes.trim(),
        customerConfirmed: editingDraft.customerConfirmed,
        customerConfirmedAt: editingDraft.customerConfirmed
          ? existingRec?.customerConfirmedAt ?? nowIso
          : null,
        varianceNote: editingDraft.varianceNote.trim(),
        isWarranty: editingDraft.isWarranty,
        linkedRecordUuid: editingDraft.linkedRecordUuid,
        warrantyDays: editingDraft.warrantyDaysStr ? Number(editingDraft.warrantyDaysStr) : null,
        warrantyNote: editingDraft.warrantyNote.trim(),
        lineItems: editingDraft.lineItems,
        listPicks: editingDraft.listPicks,
        notes: editingDraft.notes,
      },
      pendingPayments: editingDraft.localPayments,
      pendingMedia: editingDraft.localMedia,
    });

    setSaving(false);
    setIsDirty(false);
    setDeliveryWarnings(null);
    clearDraftRecord();
    setRecoverableDraft(null);
    setEditingDraft((prev) => (prev ? { ...prev, existingUuid: saved.uuid } : null));
    showToast(`${saved.recordId} — ${isAr ? 'تم الحفظ بنجاح' : 'Saved'}`);
  };

  // RENDER EDITOR VIEW
  if (editingDraft) {
    const currentExisting = editingDraft.existingUuid
      ? records.find((r) => r.uuid === editingDraft.existingUuid) ?? null
      : null;
    const adjMinor =
      parseMoneyInput(editingDraft.adjustmentStr || '0', settings.currency.decimals, true) ?? 0;
    const pricing = computeRecordPricing(
      editingDraft.lineItems,
      adjMinor,
      editingDraft.hasExplicitPrice
    );
    const paidSum = editingDraft.localPayments
      .filter((p) => !p.deletedAt && !p.voidedAt)
      .reduce((s, p) => s + (p.type === 'PAYMENT' ? p.amount : -p.amount), 0);
    const payState = computePaymentState(pricing.finalRequiredPrice, paidSum);
    const remaining =
      pricing.finalRequiredPrice !== null ? pricing.finalRequiredPrice - paidSum : null;

    // Duplicate helpers (non-blocking banners)
    const p1Norm = normalizePhone(editingDraft.phone1, settings.defaultCountryCode).normalized;
    const snNorm = normalizeSerial(editingDraft.deviceSerial);
    const dupPhoneRec = p1Norm
      ? liveRecords.find(
          (r) =>
            r.uuid !== editingDraft.existingUuid &&
            (r.phone1Normalized === p1Norm || r.phone2Normalized === p1Norm)
        )
      : undefined;
    const dupSerialRec = snNorm
      ? liveRecords.find(
          (r) => r.uuid !== editingDraft.existingUuid && r.deviceSerialNormalized === snNorm
        )
      : undefined;

    // Linked expenses hint (internal only)
    const linkedExps = editingDraft.existingUuid
      ? expenses.filter(
          (e) => e.deletedAt === null && e.relatedRecordUuid === editingDraft.existingUuid
        )
      : [];
    const linkedExpsSum = linkedExps.reduce((s, e) => s + e.amount, 0);

    // Record custom lists (exclude EXPENSES role!)
    const recordLists = customLists.filter((l) => l.deletedAt === null && l.role !== 'EXPENSES');

    // Customer suggestions grouped by normalized phone for quick repeat-customer entry
    const customerSuggestions = (() => {
      if (editingDraft.existingUuid) return [];
      const qName = editingDraft.customerName.trim().toLowerCase();
      const qPhone = editingDraft.phone1.replace(/\D+/g, '');
      if (qName.length < 2 && qPhone.length < 3) return [];
      const byPhone = new Map<string, ServiceRecord>();
      for (const r of liveRecords) {
        if (!r.phone1Normalized) continue;
        if (!byPhone.has(r.phone1Normalized)) {
          const nameMatch = qName.length >= 2 && r.customerName.toLowerCase().includes(qName);
          const phoneMatch =
            qPhone.length >= 3 &&
            (r.phone1Normalized.includes(qPhone) || r.phone1.replace(/\D+/g, '').includes(qPhone));
          if (nameMatch || phoneMatch) {
            byPhone.set(r.phone1Normalized, r);
          }
        }
      }
      return Array.from(byPhone.values()).slice(0, 4);
    })();

    const handleDownloadDraftMedia = (uuid: string, dataUrl: string) => {
      setEditingDraft((prev) =>
        prev
          ? {
              ...prev,
              localMedia: prev.localMedia.map((m) =>
                m.uuid === uuid
                  ? { ...m, localDataUrl: dataUrl, status: 'UPLOADED', waitReason: null }
                  : m
              ),
            }
          : prev
      );
    };

    const resetPaymentForm = () => {
      setEditingPaymentUuid(null);
      setPayType('PAYMENT');
      setPayAmountStr('');
      setPayMethod('CASH');
      setPayRef('');
      setPayStaffUuid('');
      setPayStaffCustom('');
      setPayNote('');
    };

    const startEditPayment = (p: PaymentEntry) => {
      setEditingPaymentUuid(p.uuid);
      setPayType(p.type);
      setPayAmountStr(formatMinorToInput(p.amount, settings.currency.decimals));
      setPayMethod(p.method);
      setPayRef(p.reference);
      setPayStaffUuid(p.receivedByStaffUuid ?? '');
      setPayStaffCustom(p.receivedByStaffUuid ? '' : p.receivedByName);
      setPayNote(p.note);
    };

    const handleAddOrUpdatePayment = async () => {
      const amount = parseMoneyInput(payAmountStr, settings.currency.decimals, false);
      if (!amount || amount <= 0) {
        showToast(isAr ? 'أدخل مبلغاً صحيحاً أكبر من صفر' : 'Enter a valid positive amount');
        return;
      }
      const chosenStaff = staff.find((s) => s.uuid === payStaffUuid) ?? null;
      const receiverName = chosenStaff?.name ?? payStaffCustom.trim();
      const nowIso = new Date().toISOString();

      if (editingPaymentUuid) {
        const existingPay = editingDraft.localPayments.find((x) => x.uuid === editingPaymentUuid);
        if (!existingPay) {
          resetPaymentForm();
          return;
        }
        const affected = detectAffectedDistributionsForPaymentEdit(
          [existingPay.uuid],
          state.distributions
        );
        if (affected.length > 0) {
          const msg = isAr
            ? `هذه الدفعة مخصّصة في (${affected.length}) توزيع أرباح. تعديلها سيُسجل فرقاً في التوزيع القادم. متابعة؟`
            : `This payment is allocated to ${affected.length} distribution(s). Editing logs a delta for the next distribution. Continue?`;
          const ok = await requestConfirm({
            title: isAr ? 'تنبيه تعديل دفعة موزّعة' : 'Allocated Payment Warning',
            message: msg,
            confirmLabel: isAr ? 'متابعة التعديل' : 'Continue',
            tone: 'primary',
          });
          if (!ok) return;
        }
        const updated: PaymentEntry = {
          ...existingPay,
          type: payType,
          amount,
          method: payMethod,
          reference: payRef.trim(),
          receivedByStaffUuid: chosenStaff?.uuid ?? null,
          receivedByName: receiverName,
          note: payNote.trim(),
          updatedAt: nowIso,
          revision: existingPay.revision + 1,
        };
        if (editingDraft.existingUuid) {
          savePaymentEntry(updated, true);
          setEditingDraft((d) =>
            d
              ? {
                  ...d,
                  localPayments: d.localPayments.map((x) => (x.uuid === updated.uuid ? updated : x)),
                }
              : d
          );
          if (!isDirty) {
            clearDraftRecord();
            setRecoverableDraft(null);
          }
        } else {
          patchDraft((d) => ({
            ...d,
            localPayments: d.localPayments.map((x) => (x.uuid === updated.uuid ? updated : x)),
          }));
        }
        resetPaymentForm();
        showToast(isAr ? 'تم تعديل الدفعة' : 'Payment updated');
        return;
      }

      const entry: PaymentEntry = {
        uuid: 'pay-' + crypto.randomUUID(),
        recordUuid: editingDraft.existingUuid ?? '',
        type: payType,
        amount,
        method: payMethod,
        reference: payRef.trim(),
        paidAt: nowIso,
        paidLocalDate: toLocalDateDay(nowIso, settings.timeZone),
        receivedByStaffUuid: chosenStaff?.uuid ?? null,
        receivedByName: receiverName,
        note: payNote.trim(),
        voidedAt: null,
        voidReason: null,
        handoverUuid: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        revision: 1,
        deletedAt: null,
      };
      if (editingDraft.existingUuid) {
        savePaymentEntry(entry, false);
        setEditingDraft((d) => (d ? { ...d, localPayments: [entry, ...d.localPayments] } : d));
        if (!isDirty) {
          clearDraftRecord();
          setRecoverableDraft(null);
        }
      } else {
        patchDraft((d) => ({ ...d, localPayments: [entry, ...d.localPayments] }));
      }
      resetPaymentForm();
    };

    const handleVoidPayment = async (p: PaymentEntry) => {
      const affected = detectAffectedDistributionsForPaymentEdit([p.uuid], state.distributions);
      const msg =
        affected.length > 0
          ? isAr
            ? `هذه الدفعة داخلة في (${affected.length}) توزيع أرباح. إبطالها سيسجل فرقاً (${formatMoney(
                p.amount,
                settings.currency,
                settings.numerals
              )}) في التوزيع القادم. هل تريد المتابعة؟`
            : `This payment is allocated to ${affected.length} distribution(s). Voiding creates a delta. Continue?`
          : isAr
          ? `هل تريد إبطال هذه الدفعة (${formatMoney(
              p.amount,
              settings.currency,
              settings.numerals
            )})؟`
          : `Void this payment (${formatMoney(p.amount, settings.currency, settings.numerals)})?`;
      const ok = await requestConfirm({
        title: isAr ? 'تأكيد إبطال الدفعة' : 'Confirm Void Payment',
        message: msg,
        confirmLabel: isAr ? 'إبطال الدفعة' : 'Void Payment',
        tone: 'danger',
      });
      if (!ok) return;
      const voidAt = new Date().toISOString();
      const voidReason = isAr ? 'إبطال يدوي' : 'Manual void';
      if (editingDraft.existingUuid) {
        voidPaymentEntry(p.uuid, voidReason);
        setEditingDraft((d) =>
          d
            ? {
                ...d,
                localPayments: d.localPayments.map((x) =>
                  x.uuid === p.uuid
                    ? { ...x, voidedAt: voidAt, voidReason, updatedAt: voidAt, revision: x.revision + 1 }
                    : x
                ),
              }
            : d
        );
        if (!isDirty) {
          clearDraftRecord();
          setRecoverableDraft(null);
        }
      } else {
        patchDraft((d) => ({
          ...d,
          localPayments: d.localPayments.map((x) =>
            x.uuid === p.uuid
              ? { ...x, voidedAt: voidAt, voidReason, updatedAt: voidAt, revision: x.revision + 1 }
              : x
          ),
        }));
      }
    };

    const handleUploadMedia = async (slot: MediaSlot, files: FileList | null) => {
      if (!files || files.length === 0) return;
      const isAudio = slot === 'AUDIO_CONVERSATION' || slot === 'AUDIO_HANDOVER';
      if (isAudio && !audioConsentChecked) {
        showToast(
          isAr
            ? 'يجب تحديد موافقة العميل على التسجيل أولاً'
            : 'Customer consent checkbox is required first'
        );
        return;
      }
      const processed: MediaAttachment[] = [];
      for (const f of Array.from(files)) {
        const att = await processMediaFile({
          file: f,
          ownerType: 'RECORD',
          ownerUuid: editingDraft.existingUuid,
          draftUuid: editingDraft.draftUuid,
          slot,
          label: isAudio ? audioLabel : f.name,
          photoLongEdgePx: settings.photoLongEdgePx,
          audioConsentGiven: isAudio ? audioConsentChecked : false,
        });
        processed.push(att);
      }
      patchDraft((d) => ({ ...d, localMedia: [...processed, ...d.localMedia] }));
      showToast(isAr ? `تمت إضافة ${processed.length} ملف` : `Added ${processed.length} file(s)`);
    };

    return (
      <div className="space-y-4 pb-16">
        {/* Sticky Summary Strip with prominent Back-to-List Arrow */}
        <div className="sticky top-[68px] z-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={attemptCloseEditor}
              aria-label={strings.backToList}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{strings.backToList}</span>
            </button>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono-num font-bold text-base ltr-run">
                  {currentExisting?.recordId ?? (isAr ? 'مسودة جديدة' : 'New Draft')}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-semibold">
                  {editingDraft.customerName || (isAr ? 'عميل جديد' : 'New Customer')}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-xs font-medium text-sky-700 dark:text-sky-300">
                  {getStatusLabel(editingDraft.status, strings)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span>{strings.finalRequiredPrice}:</span>
                  {pricing.finalRequiredPrice !== null ? (
                    <MoneyText
                      amount={pricing.finalRequiredPrice}
                      currency={settings.currency}
                      numerals={settings.numerals}
                      className="font-bold text-slate-900 dark:text-slate-100"
                    />
                  ) : (
                    <strong className="font-mono-num text-slate-900 dark:text-slate-100">
                      {strings.payStateUnpriced}
                    </strong>
                  )}
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <span>{strings.amountPaid}:</span>
                  <MoneyText
                    amount={paidSum}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold text-emerald-700 dark:text-emerald-400"
                  />
                </span>
                {remaining !== null && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1">
                      <span>{strings.remaining}:</span>
                      <MoneyText
                        amount={remaining}
                        currency={settings.currency}
                        numerals={settings.numerals}
                        className="font-bold"
                      />
                    </span>
                  </>
                )}
                <span>·</span>
                <span className="font-semibold">{getPaymentStateLabel(payState, strings)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {currentExisting && (
              <>
                <CloudItemSyncButton
                  colName="records"
                  uuid={currentExisting.uuid}
                  label={currentExisting.recordId}
                  compact
                />
                <button
                  type="button"
                  onClick={() => setShowPdfModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
                >
                  <Printer className="w-4 h-4" />
                  <span>{strings.printReceipt}</span>
                </button>
                <a
                  href={`sms:${editingDraft.phone1}?body=${encodeURIComponent(
                    isAr
                      ? `مرحباً ${editingDraft.customerName}، بخصوص جهازك (${currentExisting.recordId}): حالته الآن "${getStatusLabel(
                          editingDraft.status,
                          strings
                        )}".`
                      : `Hello ${editingDraft.customerName}, your device (${currentExisting.recordId}) is now ${getStatusLabel(
                          editingDraft.status,
                          strings
                        )}.`
                  )}`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>{strings.smsMessage}</span>
                </a>
                {(() => {
                  const waDigits = normalizePhone(
                    editingDraft.phone1,
                    settings.defaultCountryCode
                  ).normalized.replace(/\D+/g, '');
                  if (!waDigits) return null;
                  const waMsg = isAr
                    ? `مرحباً ${editingDraft.customerName}، بخصوص جهازك (${currentExisting.recordId}): حالته الآن "${getStatusLabel(
                        editingDraft.status,
                        strings
                      )}".`
                    : `Hello ${editingDraft.customerName}, your device (${currentExisting.recordId}) is now ${getStatusLabel(
                        editingDraft.status,
                        strings
                      )}.`;
                  return (
                    <a
                      href={`https://wa.me/${waDigits}?text=${encodeURIComponent(waMsg)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/30 min-h-[40px]"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>{strings.whatsappMessage}</span>
                    </a>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => setDeleteConfirmRec(currentExisting)}
                  aria-label={strings.delete}
                  className="p-2 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 min-h-[40px] min-w-[40px] flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => executeSave(false)}
              className="px-5 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[40px]"
            >
              {saving ? strings.saving : strings.save}
            </button>
          </div>
        </div>

        {validationError && (
          <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-sm">
            {validationError}
          </div>
        )}

        {/* Duplicate Non-blocking Banners */}
        {(dupPhoneRec || dupSerialRec) && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-2">
            {dupPhoneRec && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {strings.duplicateBanner}:{' '}
                  <strong className="ltr-run">{dupPhoneRec.recordId}</strong> (
                  {dupPhoneRec.customerName})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      patchDraft((d) => ({
                        ...d,
                        customerName: dupPhoneRec.customerName,
                        phone1: dupPhoneRec.phone1,
                        phone2: dupPhoneRec.phone2,
                      }))
                    }
                    className="px-2.5 py-1 rounded bg-amber-700 text-white font-medium"
                  >
                    {strings.useCustomerDetails}
                  </button>
                  <button
                    type="button"
                    onClick={() => openExistingRecord(dupPhoneRec)}
                    className="underline font-medium"
                  >
                    {strings.view}
                  </button>
                </div>
              </div>
            )}
            {dupSerialRec && (
              <div className="flex items-center justify-between gap-2">
                <span>
                  {strings.serialNumber} — {strings.duplicateBanner}{' '}
                  <strong className="ltr-run">{dupSerialRec.recordId}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => openExistingRecord(dupSerialRec)}
                  className="underline font-medium"
                >
                  {strings.view}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Collapsible Section: Customer */}
        <CollapsibleCard
          title={strings.customerSection}
          open={openSections.customer}
          onToggle={() => toggleSection('customer')}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium mb-1">
                {strings.customerName} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={editingDraft.customerName}
                onChange={(e) => patchDraft((d) => ({ ...d, customerName: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {strings.primaryPhone} <span className="text-rose-500">*</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="tel"
                  value={editingDraft.phone1}
                  onChange={(e) => patchDraft((d) => ({ ...d, phone1: e.target.value }))}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                />
                {editingDraft.phone1 && (
                  <a
                    href={`tel:${editingDraft.phone1}`}
                    aria-label={strings.primaryPhone}
                    className="p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Phone className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>
              <div>
                <label className="block text-xs font-medium mb-1">{strings.secondaryPhone}</label>
                <input
                  type="tel"
                  value={editingDraft.phone2}
                  onChange={(e) => patchDraft((d) => ({ ...d, phone2: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                />
              </div>
            </div>

            {customerSuggestions.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <p className="text-[11px] text-slate-500">
                  {isAr ? 'عملاء سابقون مطابقون (اضغط للتعبئة التلقائية):' : 'Matching existing customers:'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {customerSuggestions.map((c) => (
                    <button
                      key={c.uuid}
                      type="button"
                      onClick={() =>
                        patchDraft((d) => ({
                          ...d,
                          customerName: c.customerName,
                          phone1: c.phone1,
                          phone2: c.phone2,
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <strong>{c.customerName}</strong> ·{' '}
                      <span className="ltr-run font-mono-num">{c.phone1}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CollapsibleCard>

        {/* Collapsible Section: Device */}
        <CollapsibleCard
          title={strings.deviceSection}
          open={openSections.device}
          onToggle={() => toggleSection('device')}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium mb-1">
                {strings.deviceType} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={editingDraft.deviceType}
                onChange={(e) => patchDraft((d) => ({ ...d, deviceType: e.target.value }))}
                placeholder={isAr ? 'موبايل / لابتوب / شاشة...' : 'Phone / Laptop / Tablet...'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.deviceBrand}</label>
              <input
                type="text"
                value={editingDraft.deviceBrand}
                onChange={(e) => patchDraft((d) => ({ ...d, deviceBrand: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.deviceModel}</label>
              <input
                type="text"
                value={editingDraft.deviceModel}
                onChange={(e) => patchDraft((d) => ({ ...d, deviceModel: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.serialNumber}</label>
              <input
                type="text"
                value={editingDraft.deviceSerial}
                onChange={(e) => patchDraft((d) => ({ ...d, deviceSerial: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.accessories}</label>
              <input
                type="text"
                value={editingDraft.accessories}
                onChange={(e) => patchDraft((d) => ({ ...d, accessories: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.paperRef}</label>
              <input
                type="text"
                value={editingDraft.externalRef}
                onChange={(e) => patchDraft((d) => ({ ...d, externalRef: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
              />
            </div>
          </div>
        </CollapsibleCard>

        {/* Collapsible Section: Intake & Media */}
        <CollapsibleCard
          title={strings.intakeSection}
          open={openSections.intake}
          onToggle={() => toggleSection('intake')}
        >
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">{strings.agreedPickupDate}</label>
                <input
                  type="date"
                  value={editingDraft.agreedPickupDateStr}
                  onChange={(e) =>
                    patchDraft((d) => ({ ...d, agreedPickupDateStr: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{strings.intakeCondition}</label>
                <input
                  type="text"
                  value={editingDraft.intakeCondition}
                  onChange={(e) => patchDraft((d) => ({ ...d, intakeCondition: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                <ImageIcon className="w-4 h-4" />
                <span>{isAr ? 'إرفاق صور الاستلام' : 'Add Intake Photos'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => void handleUploadMedia('INTAKE', e.target.files)}
                />
              </label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                <Video className="w-4 h-4" />
                <span>{isAr ? 'إرفاق فيديو الاستلام' : 'Add Intake Video'}</span>
                <input
                  type="file"
                  accept="video/*"
                  className="sr-only"
                  onChange={(e) => void handleUploadMedia('INTAKE', e.target.files)}
                />
              </label>
            </div>
            <MediaGallery
              items={editingDraft.localMedia.filter((m) => m.slot === 'INTAKE')}
              onDownloaded={handleDownloadDraftMedia}
              onRemove={(uuid) =>
                patchDraft((d) => ({
                  ...d,
                  localMedia: d.localMedia.filter((m) => m.uuid !== uuid),
                }))
              }
            />
          </div>
        </CollapsibleCard>

        {/* Collapsible Section: Pricing & Status */}
        <CollapsibleCard
          title={strings.pricingStatusSection}
          open={openSections.pricing}
          onToggle={() => toggleSection('pricing')}
        >
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
              {(['RECEIVED', 'IN_REPAIR', 'READY', 'DELIVERED', 'CANCELLED'] as RecordStatus[]).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      if (st === 'CANCELLED' && editingDraft.status !== 'CANCELLED') {
                        setCancelReasonText('');
                        setCancelReasonOpen(true);
                      } else {
                        patchDraft((d) => ({ ...d, status: st }));
                      }
                    }}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                      editingDraft.status === st
                        ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                        : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {getStatusLabel(st, strings)}
                  </button>
                )
              )}
            </div>

            {currentExisting && (currentExisting.inspectionStartedAt || currentExisting.repairCompletedAt) && (
              <div className="flex flex-wrap gap-4 text-[11px] text-slate-500">
                {currentExisting.inspectionStartedAt && (
                  <span>
                    {isAr ? 'بدء الفحص/الإصلاح:' : 'Repair started:'}{' '}
                    <span className="ltr-run font-mono-num">
                      {formatInstantDisplay(
                        currentExisting.inspectionStartedAt,
                        settings.timeZone,
                        settings.numerals
                      )}
                    </span>
                  </span>
                )}
                {currentExisting.repairCompletedAt && (
                  <span>
                    {isAr ? 'اكتمال الإصلاح:' : 'Repair completed:'}{' '}
                    <span className="ltr-run font-mono-num">
                      {formatInstantDisplay(
                        currentExisting.repairCompletedAt,
                        settings.timeZone,
                        settings.numerals
                      )}
                    </span>
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">{strings.initialEstimate}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={editingDraft.initialEstimateStr}
                  onChange={(e) =>
                    patchDraft((d) => ({ ...d, initialEstimateStr: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{strings.adjustment}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={editingDraft.adjustmentStr}
                  onChange={(e) => {
                    setFinalPriceInput(null);
                    patchDraft((d) => ({
                      ...d,
                      adjustmentStr: e.target.value,
                      hasExplicitPrice: true,
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{strings.adjustmentNote}</label>
                <input
                  type="text"
                  value={editingDraft.adjustmentNote}
                  onChange={(e) => patchDraft((d) => ({ ...d, adjustmentNote: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{strings.finalRequiredPrice}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={
                    finalPriceInput !== null
                      ? finalPriceInput
                      : pricing.finalRequiredPrice !== null
                      ? formatMinorToInput(pricing.finalRequiredPrice, settings.currency.decimals)
                      : ''
                  }
                  onChange={(e) => {
                    const raw = e.target.value;
                    setFinalPriceInput(raw);
                    if (raw.trim() === '' && editingDraft.lineItems.length === 0) {
                      patchDraft((d) => ({
                        ...d,
                        hasExplicitPrice: false,
                        adjustmentStr: '0',
                      }));
                      return;
                    }
                    const parsed = parseMoneyInput(raw, settings.currency.decimals, false);
                    if (parsed !== null) {
                      const newAdj = parsed - pricing.linesSum;
                      patchDraft((d) => ({
                        ...d,
                        hasExplicitPrice: true,
                        adjustmentStr: formatMinorToInput(newAdj, settings.currency.decimals),
                      }));
                    }
                  }}
                  onBlur={() => setFinalPriceInput(null)}
                  placeholder={strings.payStateUnpriced}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num font-bold"
                />
              </div>
            </div>

            {linkedExps.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowLinkedExpensesModal(true)}
                  className="inline-flex items-center gap-1 underline text-sky-600 dark:text-sky-400 font-medium"
                >
                  <span>
                    {strings.linkedExpensesHint}: <strong>{linkedExps.length}</strong> (
                  </span>
                  <MoneyText
                    amount={linkedExpsSum}
                    currency={settings.currency}
                    numerals={settings.numerals}
                  />
                  <span>)</span>
                </button>
                <span className="inline-flex items-center gap-1">
                  <span>{isAr ? 'المدفوع ناقص المصاريف المرتبطة:' : 'Paid minus linked expenses:'}</span>
                  <MoneyText
                    amount={paidSum - linkedExpsSum}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="font-bold"
                  />
                </span>
              </div>
            )}
          </div>
        </CollapsibleCard>

        {/* Collapsible Section: Line Items */}
        <CollapsibleCard
          title={strings.lineItemsSection}
          open={openSections.lineItems}
          onToggle={() => toggleSection('lineItems')}
        >
          <div className="space-y-3 text-sm">
            {editingDraft.lineItems.map((li) => (
              <div
                key={li.uuid}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center border-b border-slate-200 dark:border-slate-800 pb-2"
              >
                <select
                  value={li.kind}
                  onChange={(e) =>
                    patchDraft((d) => ({
                      ...d,
                      lineItems: d.lineItems.map((x) =>
                        x.uuid === li.uuid
                          ? { ...x, kind: e.target.value as LineItem['kind'] }
                          : x
                      ),
                    }))
                  }
                  className="sm:col-span-2 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="PART">{isAr ? 'قطعة غيار' : 'Part'}</option>
                  <option value="LABOR">{isAr ? 'مصنعية' : 'Labor'}</option>
                  <option value="OTHER">{isAr ? 'أخرى' : 'Other'}</option>
                </select>
                <input
                  type="text"
                  value={li.name}
                  placeholder={isAr ? 'اسم البند' : 'Item name'}
                  onChange={(e) =>
                    patchDraft((d) => ({
                      ...d,
                      lineItems: d.lineItems.map((x) =>
                        x.uuid === li.uuid ? { ...x, name: e.target.value } : x
                      ),
                    }))
                  }
                  className="sm:col-span-4 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  value={li.quantity}
                  placeholder="1"
                  onChange={(e) => {
                    const q = parseDecimalQuantity(e.target.value) ?? e.target.value;
                    patchDraft((d) => ({
                      ...d,
                      lineItems: d.lineItems.map((x) =>
                        x.uuid === li.uuid ? { ...x, quantity: q } : x
                      ),
                    }));
                  }}
                  className="sm:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs ltr-run font-mono-num"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={
                    linePriceDrafts[li.uuid] !== undefined
                      ? linePriceDrafts[li.uuid]
                      : formatMinorToInput(li.unitPrice, settings.currency.decimals)
                  }
                  onChange={(e) => {
                    const raw = e.target.value;
                    setLinePriceDrafts((prev) => ({ ...prev, [li.uuid]: raw }));
                    if (raw.trim() === '') {
                      patchDraft((d) => ({
                        ...d,
                        lineItems: d.lineItems.map((x) =>
                          x.uuid === li.uuid ? { ...x, unitPrice: 0 } : x
                        ),
                      }));
                      return;
                    }
                    const val = parseMoneyInput(raw, settings.currency.decimals, false);
                    if (val !== null) {
                      patchDraft((d) => ({
                        ...d,
                        lineItems: d.lineItems.map((x) =>
                          x.uuid === li.uuid ? { ...x, unitPrice: val } : x
                        ),
                      }));
                    }
                  }}
                  onBlur={() => {
                    setLinePriceDrafts((prev) => {
                      const next = { ...prev };
                      delete next[li.uuid];
                      return next;
                    });
                  }}
                  className="sm:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs ltr-run font-mono-num"
                />
                <div className="sm:col-span-2 flex items-center justify-between gap-2">
                  <MoneyText
                    amount={computeLineItemTotal(li.unitPrice, li.quantity)}
                    currency={settings.currency}
                    numerals={settings.numerals}
                    className="text-xs font-semibold"
                  />
                  <button
                    type="button"
                    aria-label={strings.delete}
                    onClick={async () => {
                      const itemTitle = li.name.trim() || (isAr ? 'هذا البند' : 'this item');
                      const ok = await requestConfirm({
                        title: isAr ? 'تأكيد حذف البند' : 'Confirm Delete Item',
                        message: isAr
                          ? `هل تريد حذف "${itemTitle}" من التسعير؟`
                          : `Delete "${itemTitle}" from pricing?`,
                        confirmLabel: strings.delete,
                        tone: 'danger',
                      });
                      if (!ok) return;
                      patchDraft((d) => ({
                        ...d,
                        lineItems: d.lineItems.filter((x) => x.uuid !== li.uuid),
                      }));
                    }}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={() => {
                const nowIso = new Date().toISOString();
                patchDraft((d) => ({
                  ...d,
                  hasExplicitPrice: true,
                  lineItems: [
                    ...d.lineItems,
                    {
                      uuid: 'li-' + crypto.randomUUID(),
                      recordUuid: d.existingUuid ?? '',
                      kind: 'PART',
                      name: '',
                      quantity: '1',
                      unitPrice: 0,
                      sourceListUuid: null,
                      sourceItemUuid: null,
                      sourceListName: null,
                      attributesSnapshotJson: '{}',
                      sortOrder: d.lineItems.length,
                      createdAt: nowIso,
                      updatedAt: nowIso,
                      revision: 1,
                      deletedAt: null,
                    },
                  ],
                }));
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة بند يدوي' : 'Add Ad-hoc Line Item'}</span>
            </button>
          </div>
        </CollapsibleCard>

        {/* Generic Schema-Driven Custom Lists (never EXPENSES!) */}
        {recordLists.length > 0 && (
          <CollapsibleCard
            title={strings.navLists}
            open={openSections.lists}
            onToggle={() => toggleSection('lists')}
          >
            <div className="space-y-4 text-sm">
              {recordLists.map((list) => {
                const fields = listFields.filter(
                  (f) => f.listUuid === list.uuid && !f.deletedAt && !f.archivedAt
                );
                const primaryPriceField = fields.find((f) => f.isPrimaryPrice);
                const listQuery = (listItemQueries[list.uuid] ?? '').trim().toLowerCase();
                const items = listItems
                  .filter((it) => it.listUuid === list.uuid && !it.deletedAt)
                  .filter((it) => !listQuery || it.name.toLowerCase().includes(listQuery));
                const adHoc = adHocListInputs[list.uuid] ?? { name: '', priceStr: '' };

                return (
                  <div
                    key={list.uuid}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-xs">{list.name}</p>
                      <input
                        type="text"
                        value={listItemQueries[list.uuid] ?? ''}
                        onChange={(e) =>
                          setListItemQueries((prev) => ({
                            ...prev,
                            [list.uuid]: e.target.value,
                          }))
                        }
                        placeholder={isAr ? `بحث في ${list.name}...` : `Filter ${list.name}...`}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs w-44"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {items.map((item) => {
                        const rawPrice = primaryPriceField
                          ? Number(item.values[primaryPriceField.uuid] ?? 0)
                          : 0;
                        return (
                          <button
                            key={item.uuid}
                            type="button"
                            onClick={() => {
                              const nowIso = new Date().toISOString();
                              const snapshot: CustomListPickSnapshot = {
                                uuid: 'pick-' + crypto.randomUUID(),
                                recordUuid: editingDraft.existingUuid ?? '',
                                listUuid: list.uuid,
                                listName: list.name,
                                listRole: list.role,
                                itemUuid: item.uuid,
                                itemName: item.name,
                                attributesSnapshot: { ...item.values },
                                adHoc: false,
                              };
                              patchDraft((d) => {
                                const nextLineItems = [...d.lineItems];
                                if (primaryPriceField && rawPrice > 0) {
                                  nextLineItems.push({
                                    uuid: 'li-' + crypto.randomUUID(),
                                    recordUuid: d.existingUuid ?? '',
                                    kind:
                                      list.role === 'LABOR'
                                        ? 'LABOR'
                                        : list.role === 'PARTS'
                                        ? 'PART'
                                        : 'OTHER',
                                    name: item.name,
                                    quantity: '1',
                                    unitPrice: rawPrice,
                                    sourceListUuid: list.uuid,
                                    sourceItemUuid: item.uuid,
                                    sourceListName: list.name,
                                    attributesSnapshotJson: JSON.stringify(item.values),
                                    sortOrder: nextLineItems.length,
                                    createdAt: nowIso,
                                    updatedAt: nowIso,
                                    revision: 1,
                                    deletedAt: null,
                                  });
                                }
                                return {
                                  ...d,
                                  hasExplicitPrice:
                                    d.hasExplicitPrice || (Boolean(primaryPriceField) && rawPrice > 0),
                                  faultType:
                                    list.role === 'INFO' && !d.faultType
                                      ? item.name
                                      : d.faultType,
                                  listPicks: [...d.listPicks, snapshot],
                                  lineItems: nextLineItems,
                                };
                              });
                              showToast(
                                isAr ? `تمت إضافة "${item.name}"` : `Added "${item.name}"`
                              );
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                          >
                            <Plus className="w-3 h-3" />
                            <span>{item.name}</span>
                            {primaryPriceField && rawPrice > 0 && (
                              <span className="text-slate-500">
                                (<MoneyText amount={rawPrice} currency={settings.currency} numerals={settings.numerals} />)
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Inline Ad-hoc Entry for Custom List */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/60 text-xs">
                      <input
                        type="text"
                        value={adHoc.name}
                        onChange={(e) =>
                          setAdHocListInputs((prev) => ({
                            ...prev,
                            [list.uuid]: { ...adHoc, name: e.target.value },
                          }))
                        }
                        placeholder={`+ ${strings.adHocOption}`}
                        className="flex-1 min-w-[140px] px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      {list.role !== 'INFO' && (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={adHoc.priceStr}
                          onChange={(e) =>
                            setAdHocListInputs((prev) => ({
                              ...prev,
                              [list.uuid]: { ...adHoc, priceStr: e.target.value },
                            }))
                          }
                          placeholder={isAr ? 'السعر' : 'Price'}
                          className="w-24 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run font-mono-num"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const title = adHoc.name.trim();
                          if (!title) return;
                          const unitPrice =
                            list.role !== 'INFO' && adHoc.priceStr.trim()
                              ? parseMoneyInput(adHoc.priceStr, settings.currency.decimals, false) ?? 0
                              : 0;
                          const nowIso = new Date().toISOString();
                          const snapshot: CustomListPickSnapshot = {
                            uuid: 'pick-' + crypto.randomUUID(),
                            recordUuid: editingDraft.existingUuid ?? '',
                            listUuid: list.uuid,
                            listName: list.name,
                            listRole: list.role,
                            itemUuid: null,
                            itemName: title,
                            attributesSnapshot: {},
                            adHoc: true,
                          };
                          patchDraft((d) => {
                            const nextLineItems = [...d.lineItems];
                            if (list.role !== 'INFO') {
                              nextLineItems.push({
                                uuid: 'li-' + crypto.randomUUID(),
                                recordUuid: d.existingUuid ?? '',
                                kind:
                                  list.role === 'LABOR'
                                    ? 'LABOR'
                                    : list.role === 'PARTS'
                                    ? 'PART'
                                    : 'OTHER',
                                name: title,
                                quantity: '1',
                                unitPrice,
                                sourceListUuid: list.uuid,
                                sourceItemUuid: null,
                                sourceListName: list.name,
                                attributesSnapshotJson: '{}',
                                sortOrder: nextLineItems.length,
                                createdAt: nowIso,
                                updatedAt: nowIso,
                                revision: 1,
                                deletedAt: null,
                              });
                            }
                            return {
                              ...d,
                              hasExplicitPrice: d.hasExplicitPrice || list.role !== 'INFO',
                              faultType: list.role === 'INFO' && !d.faultType ? title : d.faultType,
                              listPicks: [...d.listPicks, snapshot],
                              lineItems: nextLineItems,
                            };
                          });
                          setAdHocListInputs((prev) => ({
                            ...prev,
                            [list.uuid]: { name: '', priceStr: '' },
                          }));
                        }}
                        className="px-2.5 py-1 rounded bg-slate-900 dark:bg-sky-600 text-white font-medium"
                      >
                        {strings.add}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </CollapsibleCard>
        )}

        {/* Repair Details */}
        <CollapsibleCard
          title={strings.repairDetailsSection}
          open={openSections.repair}
          onToggle={() => toggleSection('repair')}
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium mb-1">{strings.faultType}</label>
              <input
                type="text"
                value={editingDraft.faultType}
                onChange={(e) => patchDraft((d) => ({ ...d, faultType: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.repairDescription}</label>
              <input
                type="text"
                value={editingDraft.repairDescription}
                onChange={(e) => patchDraft((d) => ({ ...d, repairDescription: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{strings.technicianNotes}</label>
              <input
                type="text"
                value={editingDraft.technicianNotes}
                onChange={(e) => patchDraft((d) => ({ ...d, technicianNotes: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </CollapsibleCard>

        {/* Post-Repair Media Section (Photos & Video with lazy Drive download) */}
        <CollapsibleCard
          title={strings.postRepairMediaSection}
          open={openSections.postRepair}
          onToggle={() => toggleSection('postRepair')}
        >
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                <ImageIcon className="w-4 h-4" />
                <span>{isAr ? 'إرفاق صور بعد الإصلاح' : 'Add Post-repair Photos'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => void handleUploadMedia('POST_REPAIR', e.target.files)}
                />
              </label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
                <Video className="w-4 h-4" />
                <span>{isAr ? 'إرفاق فيديو بعد الإصلاح' : 'Add Post-repair Video'}</span>
                <input
                  type="file"
                  accept="video/*"
                  className="sr-only"
                  onChange={(e) => void handleUploadMedia('POST_REPAIR', e.target.files)}
                />
              </label>
            </div>
            <MediaGallery
              items={editingDraft.localMedia.filter((m) => m.slot === 'POST_REPAIR')}
              onDownloaded={handleDownloadDraftMedia}
              onRemove={(uuid) =>
                patchDraft((d) => ({
                  ...d,
                  localMedia: d.localMedia.filter((m) => m.uuid !== uuid),
                }))
              }
            />
          </div>
        </CollapsibleCard>

        {/* Payments & Delivery Ledger */}
        <CollapsibleCard
          title={strings.paymentsDeliverySection}
          open={openSections.payments}
          onToggle={() => toggleSection('payments')}
        >
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 items-end bg-slate-50 dark:bg-slate-800/40 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-xs mb-1">{isAr ? 'النوع' : 'Type'}</label>
                <select
                  value={payType}
                  onChange={(e) => setPayType(e.target.value as 'PAYMENT' | 'REFUND')}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="PAYMENT">{isAr ? 'دفعة تحصيل' : 'Payment'}</option>
                  <option value="REFUND">{isAr ? 'مرتجع للعميل' : 'Refund'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1">{isAr ? 'المبلغ' : 'Amount'}</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={payAmountStr}
                  onChange={(e) => setPayAmountStr(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs ltr-run font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{strings.paymentMethod}</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  {(['CASH', 'TRANSFER', 'WALLET', 'CARD', 'OTHER'] as PaymentMethod[]).map((m) => (
                    <option key={m} value={m}>
                      {getPaymentMethodLabel(m, settings.language)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1">{strings.paymentReference}</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder={isAr ? 'اختياري' : 'Optional'}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs ltr-run"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{strings.receivedBy}</label>
                <select
                  value={payStaffUuid}
                  onChange={(e) => setPayStaffUuid(e.target.value)}
                  className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="">{isAr ? '-- اكتب يدوياً --' : '-- Custom --'}</option>
                  {staff
                    .filter((s) => s.deletedAt === null && s.active)
                    .map((s) => (
                      <option key={s.uuid} value={s.uuid}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </div>
              {!payStaffUuid && (
                <div>
                  <label className="block text-xs mb-1">{isAr ? 'اسم المستلم' : 'Collector'}</label>
                  <input
                    type="text"
                    value={payStaffCustom}
                    onChange={(e) => setPayStaffCustom(e.target.value)}
                    className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleAddOrUpdatePayment}
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold"
                >
                  {editingPaymentUuid
                    ? strings.save
                    : payType === 'PAYMENT'
                    ? strings.addPayment
                    : strings.addRefund}
                </button>
                {editingPaymentUuid && (
                  <button
                    type="button"
                    onClick={resetPaymentForm}
                    className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                  >
                    {strings.cancel}
                  </button>
                )}
              </div>
            </div>

            {remaining !== null && remaining > 0 && (
              <button
                type="button"
                onClick={() =>
                  setPayAmountStr(formatMinorToInput(remaining, settings.currency.decimals))
                }
                className="text-xs text-sky-600 dark:text-sky-400 underline font-medium inline-flex items-center gap-1"
              >
                <span>{strings.recordRemainingBalance} (</span>
                <MoneyText
                  amount={remaining}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
                <span>)</span>
              </button>
            )}

            {/* Ledger list */}
            {editingDraft.localPayments.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {editingDraft.localPayments.map((p) => (
                  <div
                    key={p.uuid}
                    className={`px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                      p.voidedAt ? 'opacity-50 line-through' : ''
                    }`}
                  >
                    <div>
                      <span className="font-semibold">
                        {p.type === 'REFUND'
                          ? isAr
                            ? 'مرتجع'
                            : 'Refund'
                          : isAr
                          ? 'دفعة'
                          : 'Payment'}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span>{getPaymentMethodLabel(p.method, settings.language)}</span>
                      {p.reference && (
                        <>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span className="ltr-run font-mono-num text-slate-500">{p.reference}</span>
                        </>
                      )}
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span>{p.receivedByName || '—'}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="ltr-run font-mono-num">
                        {formatInstantDisplay(p.paidAt, settings.timeZone, settings.numerals)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <MoneyText
                        amount={p.type === 'REFUND' ? -p.amount : p.amount}
                        currency={settings.currency}
                        numerals={settings.numerals}
                        className="font-bold"
                      />
                      {!p.voidedAt && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditPayment(p)}
                            className="text-sky-600 dark:text-sky-400 hover:underline"
                          >
                            {strings.edit}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVoidPayment(p)}
                            className="text-rose-600 hover:underline"
                          >
                            {isAr ? 'إبطال' : 'Void'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 items-end">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer pb-1.5">
                <input
                  type="checkbox"
                  checked={editingDraft.customerConfirmed}
                  onChange={(e) =>
                    patchDraft((d) => ({ ...d, customerConfirmed: e.target.checked }))
                  }
                />
                <span>{strings.customerConfirmed}</span>
              </label>
              {editingDraft.status === 'DELIVERED' && (
                <div>
                  <label className="block text-xs font-medium mb-1">{strings.deliveredAt}</label>
                  <input
                    type="datetime-local"
                    value={editingDraft.deliveredAtStr}
                    onChange={(e) =>
                      patchDraft((d) => ({ ...d, deliveredAtStr: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs ltr-run"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1">{strings.varianceNote}</label>
                <input
                  type="text"
                  value={editingDraft.varianceNote}
                  onChange={(e) => patchDraft((d) => ({ ...d, varianceNote: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
          </div>
        </CollapsibleCard>

        {/* Communication & Audio Consent Gate */}
        <CollapsibleCard
          title={strings.communicationSection}
          open={openSections.communication}
          onToggle={() => toggleSection('communication')}
        >
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <select
                value={newNoteKind}
                onChange={(e) => setNewNoteKind(e.target.value as 'CALL' | 'VISIT' | 'OTHER')}
                className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="CALL">{isAr ? 'مكالمة' : 'Call'}</option>
                <option value="VISIT">{isAr ? 'زيارة' : 'Visit'}</option>
                <option value="OTHER">{isAr ? 'أخرى' : 'Other'}</option>
              </select>
              <input
                type="text"
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                placeholder={isAr ? 'أضف ملاحظة تواصل...' : 'Add communication note...'}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newNoteText.trim()) return;
                  const nowIso = new Date().toISOString();
                  patchDraft((d) => ({
                    ...d,
                    notes: [
                      {
                        uuid: 'note-' + crypto.randomUUID(),
                        recordUuid: d.existingUuid ?? '',
                        kind: newNoteKind,
                        text: newNoteText.trim(),
                        createdAt: nowIso,
                        updatedAt: nowIso,
                        revision: 1,
                        deletedAt: null,
                      },
                      ...d.notes,
                    ],
                  }));
                  setNewNoteText('');
                }}
                className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium"
              >
                {strings.add}
              </button>
            </div>

            {editingDraft.notes.map((n) => (
              <div key={n.uuid} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-2">
                <span className="font-semibold">{n.kind}</span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="ltr-run font-mono-num text-slate-500">
                  {formatInstantDisplay(n.createdAt, settings.timeZone, settings.numerals)}
                </span>
                <p className="mt-1">{n.text}</p>
              </div>
            ))}

            {/* Audio Consent Gate (no microphone permission; manual file upload only) */}
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={audioConsentChecked}
                  onChange={(e) => setAudioConsentChecked(e.target.checked)}
                />
                <span>
                  {isAr
                    ? 'وافق العميل على رفع هذا التسجيل الصوتي'
                    : 'Customer consented to this recording'}
                </span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={audioSlot}
                  onChange={(e) =>
                    setAudioSlot(e.target.value as 'AUDIO_CONVERSATION' | 'AUDIO_HANDOVER')
                  }
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                >
                  <option value="AUDIO_CONVERSATION">{strings.audioConversationSlot}</option>
                  <option value="AUDIO_HANDOVER">{strings.audioHandoverSlot}</option>
                </select>
                <input
                  type="text"
                  value={audioLabel}
                  onChange={(e) => setAudioLabel(e.target.value)}
                  placeholder={isAr ? 'وصف الملف الصوتي...' : 'Audio label...'}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <label
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium ${
                    audioConsentChecked
                      ? 'border-slate-900 bg-slate-900 text-white cursor-pointer'
                      : 'border-slate-300 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>{isAr ? 'رفع ملف صوتي يدوياً' : 'Upload Audio File'}</span>
                  <input
                    type="file"
                    accept="audio/*"
                    disabled={!audioConsentChecked}
                    className="sr-only"
                    onChange={(e) => void handleUploadMedia(audioSlot, e.target.files)}
                  />
                </label>
              </div>
              <MediaGallery
                items={editingDraft.localMedia.filter(
                  (m) => m.slot === 'AUDIO_CONVERSATION' || m.slot === 'AUDIO_HANDOVER'
                )}
                onDownloaded={handleDownloadDraftMedia}
                onRemove={(uuid) =>
                  patchDraft((d) => ({
                    ...d,
                    localMedia: d.localMedia.filter((m) => m.uuid !== uuid),
                  }))
                }
              />
            </div>
          </div>
        </CollapsibleCard>

        {/* Warranty & Follow-up */}
        <CollapsibleCard
          title={strings.warrantySection}
          open={openSections.warranty}
          onToggle={() => toggleSection('warranty')}
        >
          <div className="space-y-3 text-xs">
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={editingDraft.isWarranty}
                onChange={(e) => patchDraft((d) => ({ ...d, isWarranty: e.target.checked }))}
              />
              <span>{strings.warranty}</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block mb-1">{isAr ? 'مدة الضمان (أيام)' : 'Warranty Days'}</label>
                <input
                  type="number"
                  value={editingDraft.warrantyDaysStr}
                  onChange={(e) => patchDraft((d) => ({ ...d, warrantyDaysStr: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
                />
              </div>
              <div>
                <label className="block mb-1">{isAr ? 'ملاحظات الضمان' : 'Warranty Note'}</label>
                <input
                  type="text"
                  value={editingDraft.warrantyNote}
                  onChange={(e) => patchDraft((d) => ({ ...d, warrantyNote: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {/* Searchable Linked Previous Record Picker */}
            <div className="space-y-1.5 pt-1">
              <label className="block font-medium">
                {isAr ? 'ربط بسجل سابق (اختياري للمتابعة / الضمان)' : 'Link Previous Record (Optional)'}
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={linkedRecordQuery}
                  onChange={(e) => setLinkedRecordQuery(e.target.value)}
                  placeholder={isAr ? 'ابحث برقم الإيصال أو اسم العميل...' : 'Search REC-ID or customer...'}
                  className="w-56 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={editingDraft.linkedRecordUuid ?? ''}
                  onChange={(e) =>
                    patchDraft((d) => ({
                      ...d,
                      linkedRecordUuid: e.target.value || null,
                    }))
                  }
                  className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{isAr ? '— بدون سجل مرتبط —' : '— None —'}</option>
                  {liveRecords
                    .filter((r) => r.uuid !== editingDraft.existingUuid)
                    .filter((r) => {
                      const q = linkedRecordQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        r.recordId.toLowerCase().includes(q) ||
                        r.customerName.toLowerCase().includes(q) ||
                        r.phone1.includes(q)
                      );
                    })
                    .slice(0, 40)
                    .map((r) => (
                      <option key={r.uuid} value={r.uuid}>
                        {r.recordId} — {r.customerName} ({r.deviceType})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {currentExisting && (
              <button
                type="button"
                onClick={() => {
                  const follow = emptyDraft(todayDay);
                  follow.customerName = currentExisting.customerName;
                  follow.phone1 = currentExisting.phone1;
                  follow.phone2 = currentExisting.phone2;
                  follow.deviceType = currentExisting.deviceType;
                  follow.deviceBrand = currentExisting.deviceBrand;
                  follow.deviceModel = currentExisting.deviceModel;
                  follow.deviceSerial = currentExisting.deviceSerial;
                  follow.isWarranty = true;
                  follow.linkedRecordUuid = currentExisting.uuid;
                  setEditingDraft(follow);
                  setFinalPriceInput(null);
                  setIsDirty(true);
                  const stored: StoredRecordDraft = {
                    draft: follow,
                    isDirty: true,
                    savedAt: new Date().toISOString(),
                  };
                  saveDraftRecord(stored);
                  setRecoverableDraft(follow);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium"
              >
                {isAr ? 'إنشاء سجل متابعة من هذا الجهاز' : 'Create follow-up from this record'}
              </button>
            )}
          </div>
        </CollapsibleCard>

        {/* Activity Log */}
        {currentExisting && (
          <CollapsibleCard
            title={strings.activityLogSection}
            open={openSections.audit}
            onToggle={() => toggleSection('audit')}
          >
            <div className="space-y-1.5 text-xs max-h-56 overflow-y-auto">
              {state.auditEvents
                .filter((a) => a.subjectUuid === currentExisting.uuid)
                .map((a) => (
                  <div key={a.uuid} className="flex justify-between border-b border-slate-100 dark:border-slate-800 py-1">
                    <span>
                      <strong>{a.type}</strong> · {a.actingStaffName}
                    </span>
                    <span className="ltr-run font-mono-num text-slate-500">
                      {formatInstantDisplay(a.timestamp, settings.timeZone, settings.numerals)}
                    </span>
                  </div>
                ))}
            </div>
          </CollapsibleCard>
        )}

        {/* Modals */}
        {deliveryWarnings && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <div className="flex items-center gap-2 text-amber-600">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-bold text-base">{strings.deliveryWarningsTitle}</h3>
              </div>
              <ul className="list-disc ps-5 text-sm space-y-1">
                {deliveryWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeliveryWarnings(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                >
                  {strings.goBack}
                </button>
                <button
                  type="button"
                  onClick={() => executeSave(true)}
                  className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                >
                  {strings.saveAnyway}
                </button>
              </div>
            </div>
          </div>
        )}

        {unsavedConfirmOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <h3 className="font-bold text-base">{strings.unsavedPromptTitle}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">{strings.unsavedPromptBody}</p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUnsavedConfirmOpen(false)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                >
                  {strings.keepEditing}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUnsavedConfirmOpen(false);
                    clearDraftRecord();
                    setRecoverableDraft(null);
                    setIsDirty(false);
                    setEditingDraft(null);
                  }}
                  className="px-3 py-2 rounded-lg border border-rose-300 text-rose-600 text-xs"
                >
                  {strings.discard}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUnsavedConfirmOpen(false);
                    executeSave(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  {strings.save}
                </button>
              </div>
            </div>
          </div>
        )}

        {deleteConfirmRec && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-sm">
              <h3 className="font-bold text-base text-rose-600">
                {isAr ? 'تأكيد أرشفة وحذف السجل' : 'Confirm Archive & Delete Record'}
              </h3>
              <p>
                <strong className="ltr-run">{deleteConfirmRec.recordId}</strong> ·{' '}
                {deleteConfirmRec.customerName} · {deleteConfirmRec.deviceType}{' '}
                {deleteConfirmRec.deviceModel}
              </p>
              <p className="text-xs text-slate-500">
                {isAr
                  ? 'سيتم نقل السجل إلى سلة المحذوفات ويمكن استعادته لاحقاً من الإعدادات.'
                  : 'Record will be archived and can be restored from Settings -> Trash.'}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmRec(null)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                >
                  {strings.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    softDeleteRecord(deleteConfirmRec.uuid);
                    setDeleteConfirmRec(null);
                    clearDraftRecord();
                    setRecoverableDraft(null);
                    setIsDirty(false);
                    setEditingDraft(null);
                    showToast(isAr ? 'تمت أرشفة السجل' : 'Record archived');
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                >
                  {strings.delete}
                </button>
              </div>
            </div>
          </div>
        )}

        {showPdfModal && currentExisting && (
          <ReceiptPdfModal
            record={currentExisting}
            payments={payments}
            media={editingDraft.localMedia}
            onClose={() => setShowPdfModal(false)}
          />
        )}

        {/* Cancel Reason Modal */}
        {cancelReasonOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-sm">
              <h3 className="font-bold text-base">{strings.statusCancelled}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">{strings.cancelReasonPrompt}</p>
              <input
                type="text"
                value={cancelReasonText}
                onChange={(e) => setCancelReasonText(e.target.value)}
                autoFocus
                placeholder={isAr ? 'سبب الإلغاء...' : 'Cancellation reason...'}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelReasonOpen(false)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                >
                  {strings.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const reason = cancelReasonText.trim();
                    const nowIso = new Date().toISOString();
                    patchDraft((d) => ({
                      ...d,
                      status: 'CANCELLED',
                      notes: reason
                        ? [
                            {
                              uuid: 'note-' + crypto.randomUUID(),
                              recordUuid: d.existingUuid ?? '',
                              kind: 'OTHER',
                              text: `${strings.statusCancelled}: ${reason}`,
                              createdAt: nowIso,
                              updatedAt: nowIso,
                              revision: 1,
                              deletedAt: null,
                            },
                            ...d.notes,
                          ]
                        : d.notes,
                    }));
                    setCancelReasonOpen(false);
                  }}
                  className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold"
                >
                  {strings.confirm}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Linked Expenses Modal */}
        {showLinkedExpensesModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base">{strings.linkedExpensesHint}</h3>
                <button
                  type="button"
                  onClick={() => setShowLinkedExpensesModal(false)}
                  aria-label={strings.close}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {linkedExps.map((e) => (
                  <div key={e.uuid} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono-num font-bold ltr-run">{e.expenseNo}</span> · {e.category} ·{' '}
                      <span className="text-slate-500">{e.paidByName}</span>
                    </div>
                    <MoneyText
                      amount={e.amount}
                      currency={settings.currency}
                      numerals={settings.numerals}
                      className="font-bold"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const sortChoices: Array<{ id: RecordsListSortOption; label: string; shortLabel: string }> = [
    {
      id: 'DATE_DESC',
      label: isAr ? 'التاريخ: الأحدث أولاً (تنازلي)' : 'Date: Newest first (Desc)',
      shortLabel: isAr ? 'الأحدث أولاً' : 'Newest',
    },
    {
      id: 'DATE_ASC',
      label: isAr ? 'التاريخ: الأقدم أولاً (تصاعدي)' : 'Date: Oldest first (Asc)',
      shortLabel: isAr ? 'الأقدم أولاً' : 'Oldest',
    },
    {
      id: 'CUSTOMER_ASC',
      label: isAr ? 'اسم العميل: تصاعدي (أ ← ي)' : 'Customer Name: A → Z',
      shortLabel: isAr ? 'العميل (أ ← ي)' : 'Customer A→Z',
    },
    {
      id: 'CUSTOMER_DESC',
      label: isAr ? 'اسم العميل: تنازلي (ي ← أ)' : 'Customer Name: Z → A',
      shortLabel: isAr ? 'العميل (ي ← أ)' : 'Customer Z→A',
    },
    {
      id: 'DEVICE_ASC',
      label: isAr ? 'اسم الجهاز / القطعة: تصاعدي (أ ← ي)' : 'Device Name: A → Z',
      shortLabel: isAr ? 'الجهاز (أ ← ي)' : 'Device A→Z',
    },
    {
      id: 'DEVICE_DESC',
      label: isAr ? 'اسم الجهاز / القطعة: تنازلي (ي ← أ)' : 'Device Name: Z → A',
      shortLabel: isAr ? 'الجهاز (ي ← أ)' : 'Device Z→A',
    },
    {
      id: 'RECORD_ID_DESC',
      label: isAr ? 'رقم الاستلام: الأكبر أولاً (تنازلي)' : 'Record ID: Highest first (Desc)',
      shortLabel: isAr ? 'الرقم (تنازلي)' : 'ID Desc',
    },
    {
      id: 'RECORD_ID_ASC',
      label: isAr ? 'رقم الاستلام: الأصغر أولاً (تصاعدي)' : 'Record ID: Lowest first (Asc)',
      shortLabel: isAr ? 'الرقم (تصاعدي)' : 'ID Asc',
    },
    {
      id: 'PRICE_DESC',
      label: isAr ? 'السعر: الأعلى أولاً (تنازلي)' : 'Price: Highest first (Desc)',
      shortLabel: isAr ? 'السعر (الأعلى)' : 'Price High',
    },
    {
      id: 'PRICE_ASC',
      label: isAr ? 'السعر: الأقل أولاً (تصاعدي)' : 'Price: Lowest first (Asc)',
      shortLabel: isAr ? 'السعر (الأقل)' : 'Price Low',
    },
  ];
  const activeSortChoice = sortChoices.find((c) => c.id === sortBy) ?? sortChoices[0];

  // RENDER RECORDS LIST VIEW
  return (
    <div className="space-y-4">
      {/* Non-blocking unsaved draft recovery banner (never hijacks tab entry) */}
      {recoverableDraft && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-amber-900 dark:text-amber-200 font-medium">
            {isAr
              ? `توجد مسودة غير محفوظة (${
                  recoverableDraft.customerName.trim() ||
                  (recoverableDraft.existingUuid ? 'تعديل استلام' : 'استلام جديد')
                })`
              : `Unsaved draft available (${
                  recoverableDraft.customerName.trim() ||
                  (recoverableDraft.existingUuid ? 'Edited record' : 'New record')
                })`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingDraft(recoverableDraft);
                setIsDirty(true);
                setValidationError(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800"
            >
              {isAr ? 'استكمال التحرير' : 'Resume Draft'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearDraftRecord();
                setRecoverableDraft(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40"
            >
              {strings.discard}
            </button>
          </div>
        </div>
      )}

      {/* Search + Sort Icon Menu + Add Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={
                isAr
                  ? 'ابحث بالاسم، الهاتف، القطع، السيريال، رقم الاستلام، الملاحظات...'
                  : 'Search by name, phone, parts, serial, REC-ID, notes...'
              }
              aria-label={strings.quickSearch}
              className="w-full ps-9 pe-9 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm min-h-[40px]"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => {
                  setQueryInput('');
                  setDebouncedQuery('');
                  searchRef.current?.focus();
                }}
                aria-label={strings.clear}
                className="absolute top-1/2 -translate-y-1/2 end-2 p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="relative shrink-0" ref={sortMenuRef}>
            <button
              type="button"
              onClick={() => setSortMenuOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={sortMenuOpen}
              aria-label={isAr ? 'ترتيب الاستلامات' : 'Sort records'}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium min-h-[40px] whitespace-nowrap"
            >
              <ArrowUpDown className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                {isAr ? `ترتيب: ${activeSortChoice.shortLabel}` : `Sort: ${activeSortChoice.shortLabel}`}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {sortMenuOpen && (
              <div
                role="menu"
                aria-label={isAr ? 'خيارات الترتيب' : 'Sort options'}
                className="absolute end-0 mt-1.5 w-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 z-30"
              >
                {sortChoices.map((opt) => {
                  const selected = opt.id === sortBy;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        userChangedSortRef.current = true;
                        setSortBy(opt.id);
                        setSortMenuOpen(false);
                      }}
                      className={`w-full px-3.5 py-2 text-start text-xs flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              const d = emptyDraft(todayDay);
              setEditingDraft(d);
              setIsDirty(false);
              setValidationError(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs sm:text-sm font-semibold min-h-[40px] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{strings.newRecord}</span>
          </button>
        </div>

        {/* Interactive Filter Buttons */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(['RECEIVED', 'IN_REPAIR', 'READY', 'DELIVERED', 'CANCELLED'] as RecordStatus[]).map(
            (st) => {
              const active = statusFilter.includes(st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() =>
                    setStatusFilter((prev) =>
                      prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]
                    )
                  }
                  className={`px-2.5 py-1.5 rounded-lg border font-medium transition-colors ${
                    active
                      ? 'bg-slate-900 dark:bg-sky-600 text-white border-transparent'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {getStatusLabel(st, strings)}
                </button>
              );
            }
          )}
          <button
            type="button"
            onClick={() => setOnlyOverdue((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-medium ${
              onlyOverdue
                ? 'bg-rose-600 text-white border-transparent'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            {isAr ? 'متأخرة' : 'Overdue'}
          </button>
          <button
            type="button"
            onClick={() =>
              setPayStateFilter((prev) =>
                prev.includes('UNPAID') || prev.includes('UNPRICED')
                  ? []
                  : ['UNPAID', 'UNPRICED', 'PARTIAL']
              )
            }
            className={`px-2.5 py-1.5 rounded-lg border font-medium ${
              payStateFilter.length > 0
                ? 'bg-amber-600 text-white border-transparent'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            {isAr ? 'غير مسدد بالكامل' : 'Unpaid / Partial'}
          </button>

          <button
            type="button"
            onClick={() => setOnlyWarranty((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-medium ${
              onlyWarranty
                ? 'bg-sky-600 text-white border-transparent'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            {strings.warrantyOnly}
          </button>
          <button
            type="button"
            onClick={() => setOnlyUploadIssues((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-medium ${
              onlyUploadIssues
                ? 'bg-rose-600 text-white border-transparent'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          >
            {strings.failedMediaOnly}
          </button>
          <div className="flex items-center gap-1.5">
            <label className="text-[11px] text-slate-500">{strings.dateFrom}</label>
            <input
              type="date"
              value={dateFromStr}
              onChange={(e) => setDateFromStr(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[11px] text-slate-500">{strings.dateTo}</label>
            <input
              type="date"
              value={dateToStr}
              onChange={(e) => setDateToStr(e.target.value)}
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 ltr-run"
            />
          </div>

          <span className="ms-auto text-slate-500 font-mono-num">
            {formatDigitsForDisplay(
              `${filteredRecords.length} / ${liveRecords.length}`,
              settings.numerals
            )}
          </span>
          {(queryInput ||
            statusFilter.length > 0 ||
            payStateFilter.length > 0 ||
            onlyOverdue ||
            onlyWarranty ||
            onlyUploadIssues ||
            dateFromStr ||
            dateToStr) && (
            <button
              type="button"
              onClick={() => {
                setQueryInput('');
                setStatusFilter([]);
                setPayStateFilter([]);
                setOnlyOverdue(false);
                setOnlyWarranty(false);
                setOnlyUploadIssues(false);
                setDateFromStr('');
                setDateToStr('');
              }}
              className="text-sky-600 underline font-medium"
            >
              {strings.clear}
            </button>
          )}
        </div>
      </div>

      {/* Notebook-style Vertical Record Cards */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <p className="text-sm text-slate-500">{strings.noResults}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredRecords.slice(0, visibleCount).map((rec) => {
            const paid = computePaidTotal(payments, rec.uuid);
            const pState = computePaymentState(rec.finalRequiredPrice, paid);
            const overdue = isRecordOverdue(rec, todayDay);
            const recMedia = media.filter(
              (m) => m.ownerType === 'RECORD' && m.ownerUuid === rec.uuid && !m.deletedAt
            );

            return (
              <div
                key={rec.uuid}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 rounded-xl p-4 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => openExistingRecord(rec)}
                  className="flex-1 min-w-0 text-start space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono-num font-bold text-slate-900 dark:text-white ltr-run">
                      {rec.recordId}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {rec.customerName}
                    </span>
                    {overdue && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                          {isAr ? 'متأخر عن الموعد' : 'Overdue'}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {rec.deviceType} {rec.deviceBrand} {rec.deviceModel}
                    {rec.faultType ? ` · ${rec.faultType}` : ''}
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="ltr-run font-mono-num">
                      {formatInstantDisplay(rec.receivedAt, settings.timeZone, settings.numerals)}
                    </span>
                  </p>
                  {recMedia.length > 0 && (
                    <div className="pt-1">
                      <MediaKindSummaryStrip items={recMedia} />
                    </div>
                  )}
                </button>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 text-xs">
                  <button
                    type="button"
                    onClick={() => openExistingRecord(rec)}
                    className="flex flex-wrap sm:flex-col items-end gap-1 text-end"
                  >
                    <span className="font-semibold text-sky-700 dark:text-sky-300">
                      {getStatusLabel(rec.status, strings)}
                    </span>
                    <div className="flex items-center gap-2">
                      {rec.finalRequiredPrice !== null ? (
                        <MoneyText
                          amount={rec.finalRequiredPrice}
                          currency={settings.currency}
                          numerals={settings.numerals}
                          className="font-bold text-slate-900 dark:text-slate-100"
                        />
                      ) : (
                        <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                          {strings.payStateUnpriced}
                        </span>
                      )}
                      <span className="text-slate-400">·</span>
                      <span
                        className={`font-medium ${
                          pState === 'PAID'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : pState === 'UNPAID' || pState === 'OVERPAID'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {getPaymentStateLabel(pState, strings)}
                      </span>
                    </div>
                  </button>
                  {rec.deletedAt === null && (
                    <CloudItemSyncButton
                      colName="records"
                      uuid={rec.uuid}
                      label={rec.recordId}
                      compact
                    />
                  )}
                </div>
              </div>
            );
          })}
          {filteredRecords.length > visibleCount && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 30)}
                className="px-5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {strings.loadMore} ({filteredRecords.length - visibleCount})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const CollapsibleCard: React.FC<{
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ title, open, onToggle, children }) => (
  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="w-full px-4 py-3 flex items-center justify-between text-start font-bold text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40 min-h-[44px]"
    >
      <span>{title}</span>
      {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
    </button>
    {open && <div className="p-4 border-t border-slate-200 dark:border-slate-800">{children}</div>}
  </section>
);

