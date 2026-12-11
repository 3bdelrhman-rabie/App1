import { buildExpenseSearchText, buildRecordSearchText, normalizeArabicText, normalizePhone, normalizeSerial } from './normalizers';
import { computeLineItemTotal } from './money';
import { toLocalDateDay } from './time';
import type {
  AppDatabaseState,
  CustomList,
  Expense,
  ListField,
  ListItem,
  Partner,
  PaymentEntry,
  RecurringExpenseTemplate,
  ServiceRecord,
  ShopSettings,
  StaffMember,
} from './types';

export function createDefaultSettings(): ShopSettings {
  const detectedZone =
    typeof Intl !== 'undefined' && Intl.DateTimeFormat
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo'
      : 'Africa/Cairo';

  return {
    schemaVersion: 1,
    wizardCompleted: false,
    shopName: 'ورشة النور لصيانة الإلكترونيات',
    shopLogoDataUrl: null,
    shopAddress: 'شارع التحرير، وسط البلد — القاهرة',
    shopPhones: '01012345678 / 01122334455',
    receiptTerms: 'الضمان ساري على العطل المُصلَح فقط خلال المدة المحددة ولا يشمل سوء الاستخدام أو الكسر أو السوائل.',
    signatureLines: 'توقيع المستلم / الفني          توقيع العميل',
    language: 'ar',
    numerals: 'WESTERN',
    theme: 'LIGHT',
    currency: {
      label: 'جنيه مصري',
      symbol: 'ج.م',
      decimals: 2,
      symbolPosition: 'AFTER',
    },
    timeZone: detectedZone,
    defaultCountryCode: '+20',
    defaultRecordSort: 'DATE_DESC',
    expectedOwnerEmail: '',
    linkedOwnerEmail: null,
    googleClientId: '',
    lastSyncAt: null,
    driveLastSyncAt: null,
    firebaseLastSyncAt: null,
    wifiOnlyThresholdMb: 5,
    videoMaxHeight: 480,
    removeAudioFromVideos: false,
    audioProfileKbps: 32,
    photoLongEdgePx: 1600,
    mediaSoftLimitPerSlot: 10,
    previewCacheCapMb: 300,
    defaultExpenseHandling: 'ASK_EACH_TIME',
    earlierItemsToggleDefault: true,
    pdfPaperSize: 'A4',
    pdfType: 'FINAL',
    pdfLanguage: 'BILINGUAL',
    pdfIncludeTechNotes: false,
    appLockEnabled: false,
    appLockPinHash: null,
    appLockDelaySec: 60,
    hideContentInRecents: false,
    sensitiveScreenLock: true,
  };
}

export function buildSeedLists(nowIso: string): {
  customLists: CustomList[];
  listFields: ListField[];
  listItems: ListItem[];
} {
  const customLists: CustomList[] = [
    {
      uuid: 'list-faults',
      name: 'الأعطال الشائعة',
      role: 'INFO',
      sortOrder: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'list-pricing',
      name: 'أسعار الصيانة وقطع الغيار',
      role: 'MIXED',
      sortOrder: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'list-expenses',
      name: 'بنود المصاريف',
      role: 'EXPENSES',
      sortOrder: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
  ];

  const listFields: ListField[] = [
    {
      uuid: 'fld-fault-severity',
      listUuid: 'list-faults',
      type: 'SELECT',
      label: 'الأولوية',
      required: false,
      options: ['عادي', 'مستعجل', 'حرج'],
      isPrimaryPrice: false,
      sortOrder: 0,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'fld-price-primary',
      listUuid: 'list-pricing',
      type: 'PRICE',
      label: 'سعر الوحدة',
      required: true,
      options: [],
      isPrimaryPrice: true,
      sortOrder: 0,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'fld-price-kind',
      listUuid: 'list-pricing',
      type: 'SELECT',
      label: 'التصنيف',
      required: false,
      options: ['قطع غيار', 'مصنعية'],
      isPrimaryPrice: false,
      sortOrder: 1,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'fld-exp-default',
      listUuid: 'list-expenses',
      type: 'PRICE',
      label: 'القيمة الافتراضية',
      required: false,
      options: [],
      isPrimaryPrice: true,
      sortOrder: 0,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'fld-exp-payer',
      listUuid: 'list-expenses',
      type: 'SELECT',
      label: 'الدافع المعتاد',
      required: false,
      options: ['OWNER', 'MANAGER', 'STAFF', 'THIRD_PARTY'],
      isPrimaryPrice: false,
      sortOrder: 1,
      archivedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
  ];

  const expCategoryNames = [
    'الأجور',
    'قطع غيار ومستلزمات الورشة',
    'الإيجار',
    'الكهرباء والمياه',
    'الإنترنت والاتصالات',
    'العدد والأدوات',
    'المواصلات',
    'صيانة المحل',
    'رسوم وضرائب',
    'أخرى',
  ];

  const listItems: ListItem[] = [
    {
      uuid: 'item-fault-1',
      listUuid: 'list-faults',
      name: 'كسر شاشة / تاتش لا يستجيب',
      sortOrder: 0,
      values: { 'fld-fault-severity': 'مستعجل' },
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'item-fault-2',
      listUuid: 'list-faults',
      name: 'تلف سوكيت شحن / بطارية',
      sortOrder: 1,
      values: { 'fld-fault-severity': 'عادي' },
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'item-fault-3',
      listUuid: 'list-faults',
      name: 'تلف دائرة باور / شورت بوردة',
      sortOrder: 2,
      values: { 'fld-fault-severity': 'حرج' },
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'item-price-1',
      listUuid: 'list-pricing',
      name: 'تغيير شاشة أصلية OLED',
      sortOrder: 0,
      values: { 'fld-price-primary': '220000', 'fld-price-kind': 'قطع غيار' },
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'item-price-2',
      listUuid: 'list-pricing',
      name: 'تغيير سوكيت شحن Type-C + فحص',
      sortOrder: 1,
      values: { 'fld-price-primary': '35000', 'fld-price-kind': 'مصنعية' },
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'item-price-3',
      listUuid: 'list-pricing',
      name: 'صيانة بوردة ومكثفات باور',
      sortOrder: 2,
      values: { 'fld-price-primary': '75000', 'fld-price-kind': 'مصنعية' },
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    ...expCategoryNames.map((name, idx) => ({
      uuid: `item-exp-${idx + 1}`,
      listUuid: 'list-expenses',
      name,
      sortOrder: idx,
      values: (name === 'الإيجار'
        ? { 'fld-exp-default': '450000', 'fld-exp-payer': 'OWNER' }
        : name === 'الإنترنت والاتصالات'
        ? { 'fld-exp-default': '45000', 'fld-exp-payer': 'OWNER' }
        : {}) as Record<string, string>,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    })),
  ];

  return { customLists, listFields, listItems };
}

export function createSeedDatabaseState(now = new Date()): AppDatabaseState {
  const nowIso = now.toISOString();
  const settings = createDefaultSettings();
  const tz = settings.timeZone;
  const todayDay = toLocalDateDay(nowIso, tz);

  const staff: StaffMember[] = [
    {
      uuid: 'staff-owner',
      name: 'م. طارق المنصور',
      role: 'OWNER',
      active: true,
      sortOrder: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'staff-manager',
      name: 'كريم عبد الله',
      role: 'MANAGER',
      active: true,
      sortOrder: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'staff-tech',
      name: 'أحمد سعيد',
      role: 'STAFF',
      active: true,
      sortOrder: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
  ];

  const partners: Partner[] = [
    {
      uuid: 'partner-1',
      name: 'طارق المنصور',
      percentBp: 6000,
      sortOrder: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'partner-2',
      name: 'كريم عبد الله',
      percentBp: 4000,
      sortOrder: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
  ];

  const { customLists, listFields, listItems } = buildSeedLists(nowIso);

  const rawRecords: Array<{
    uuid: string;
    seq: number;
    recordId: string;
    customerName: string;
    phone1: string;
    deviceType: string;
    deviceBrand: string;
    deviceModel: string;
    serial: string;
    status: ServiceRecord['status'];
    agreedDeltaDays: number;
    items: Array<{ kind: 'PART' | 'LABOR' | 'OTHER'; name: string; qty: string; price: number }>;
    adjustment: number;
    fault: string;
    repairDesc: string;
    deliveredToday?: boolean;
  }> = [
    {
      uuid: 'rec-seed-1',
      seq: 1,
      recordId: 'REC-0001',
      customerName: 'محمد حسن السعيد',
      phone1: '01098765432',
      deviceType: 'موبايل',
      deviceBrand: 'Apple',
      deviceModel: 'iPhone 14 Pro',
      serial: 'SN-IP14P-8821',
      status: 'READY',
      agreedDeltaDays: 0,
      items: [
        { kind: 'PART', name: 'تغيير شاشة أصلية OLED', qty: '1', price: 220000 },
        { kind: 'LABOR', name: 'تركيب وفحص مقاومة الماء', qty: '1', price: 30000 },
      ],
      adjustment: -10000,
      fault: 'كسر شاشة / تاتش لا يستجيب',
      repairDesc: 'تم استبدال الشاشة واختبار السطوع والـ Face ID',
    },
    {
      uuid: 'rec-seed-2',
      seq: 2,
      recordId: 'REC-0002',
      customerName: 'سارة محمود علي',
      phone1: '01155443322',
      deviceType: 'لابتوب',
      deviceBrand: 'Dell',
      deviceModel: 'Latitude 5420',
      serial: 'DL-5420-9910',
      status: 'IN_REPAIR',
      agreedDeltaDays: -1, // Overdue!
      items: [{ kind: 'LABOR', name: 'صيانة بوردة ومكثفات باور', qty: '1', price: 75000 }],
      adjustment: 0,
      fault: 'تلف دائرة باور / شورت بوردة',
      repairDesc: 'تحديد مكثف تالف على خط 19V وجاري الاستبدال',
    },
    {
      uuid: 'rec-seed-3',
      seq: 3,
      recordId: 'REC-0003',
      customerName: 'خالد إبراهيم فتحي',
      phone1: '01233445566',
      deviceType: 'موبايل',
      deviceBrand: 'Samsung',
      deviceModel: 'Galaxy S23',
      serial: 'SM-S23-4412',
      status: 'DELIVERED',
      agreedDeltaDays: -2,
      items: [{ kind: 'LABOR', name: 'تغيير سوكيت شحن Type-C + فحص', qty: '1', price: 35000 }],
      adjustment: 0,
      fault: 'تلف سوكيت شحن / بطارية',
      repairDesc: 'استبدال فلاتة وسوكيت الشحن السريع بنجاح',
      deliveredToday: true,
    },
    {
      uuid: 'rec-seed-4',
      seq: 4,
      recordId: 'REC-0004',
      customerName: 'نورهان عادل مصطفى',
      phone1: '01577889900',
      deviceType: 'تابلت',
      deviceBrand: 'Lenovo',
      deviceModel: 'Tab P11',
      serial: 'LN-P11-2201',
      status: 'RECEIVED',
      agreedDeltaDays: 2,
      items: [],
      adjustment: 0,
      fault: 'لا يشحن عند التوصيل',
      repairDesc: '',
    },
  ];

  const payments: PaymentEntry[] = [
    {
      uuid: 'pay-seed-1',
      recordUuid: 'rec-seed-1',
      type: 'PAYMENT',
      amount: 120000,
      method: 'CASH',
      reference: '',
      paidAt: nowIso,
      paidLocalDate: todayDay,
      receivedByStaffUuid: 'staff-manager',
      receivedByName: 'كريم عبد الله',
      note: 'دفعة مقدمة عند الاستلام',
      voidedAt: null,
      voidReason: null,
      handoverUuid: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'pay-seed-2',
      recordUuid: 'rec-seed-3',
      type: 'PAYMENT',
      amount: 35000,
      method: 'WALLET',
      reference: 'VF-99402',
      paidAt: nowIso,
      paidLocalDate: todayDay,
      receivedByStaffUuid: 'staff-owner',
      receivedByName: 'م. طارق المنصور',
      note: 'سداد كامل عند التسليم',
      voidedAt: null,
      voidReason: null,
      handoverUuid: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
  ];

  const records: ServiceRecord[] = rawRecords.map((r) => {
    const lineItems = r.items.map((it, idx) => ({
      uuid: `li-${r.uuid}-${idx}`,
      recordUuid: r.uuid,
      kind: it.kind,
      name: it.name,
      quantity: it.qty,
      unitPrice: it.price,
      sourceListUuid: null,
      sourceItemUuid: null,
      sourceListName: null,
      attributesSnapshotJson: '{}',
      sortOrder: idx,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    }));
    const linesSum = lineItems.reduce(
      (s, li) => s + computeLineItemTotal(li.unitPrice, li.quantity),
      0
    );
    const hasPrice = lineItems.length > 0 || r.adjustment !== 0;
    const finalPrice = hasPrice ? linesSum + r.adjustment : null;
    const recPayments = payments.filter((p) => p.recordUuid === r.uuid);
    const paidTotal = recPayments.reduce((s, p) => s + p.amount, 0);

    const p1Norm = normalizePhone(r.phone1, settings.defaultCountryCode).normalized;
    const baseRec: ServiceRecord = {
      uuid: r.uuid,
      seq: r.seq,
      recordId: r.recordId,
      draftUuid: null,
      customerName: r.customerName,
      customerNameNormalized: normalizeArabicText(r.customerName),
      phone1: r.phone1,
      phone1Normalized: p1Norm,
      phone2: '',
      phone2Normalized: '',
      deviceType: r.deviceType,
      deviceBrand: r.deviceBrand,
      deviceModel: r.deviceModel,
      deviceSerial: r.serial,
      deviceSerialNormalized: normalizeSerial(r.serial),
      accessories: 'الجهاز بدون شاحن',
      externalRef: `P-${100 + r.seq}`,
      receivedAt: nowIso,
      intakeCondition: 'خدوش خفيفة بالظهر، الجهاز يعمل',
      agreedPickupDate: todayDay + r.agreedDeltaDays,
      initialEstimate: finalPrice,
      adjustment: r.adjustment,
      adjustmentNote: r.adjustment !== 0 ? 'خصم عميل دائم' : '',
      hasExplicitPrice: hasPrice,
      finalRequiredPrice: finalPrice,
      paidTotal,
      status: r.status,
      inspectionStartedAt: r.status !== 'RECEIVED' ? nowIso : null,
      repairCompletedAt: r.status === 'READY' || r.status === 'DELIVERED' ? nowIso : null,
      deliveredAt: r.deliveredToday ? nowIso : null,
      deliveredLocalDate: r.deliveredToday ? todayDay : null,
      faultType: r.fault,
      repairDescription: r.repairDesc,
      technicianNotes: '',
      customerConfirmed: Boolean(r.deliveredToday),
      customerConfirmedAt: r.deliveredToday ? nowIso : null,
      varianceNote: '',
      isWarranty: false,
      linkedRecordUuid: null,
      warrantyDays: 14,
      warrantyNote: 'ضمان أسبوعين على العطل',
      lineItems,
      listPicks: [],
      notes: [],
      driveFolderId: null,
      searchText: '',
      syncState: 'PENDING',
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    };
    baseRec.searchText = buildRecordSearchText(baseRec, recPayments);
    return baseRec;
  });

  const expenses: Expense[] = [
    {
      uuid: 'exp-seed-1',
      seq: 1,
      expenseNo: 'EXP-0001',
      draftUuid: null,
      amount: 45000,
      expenseLocalDate: todayDay,
      expenseAt: nowIso,
      category: 'الإنترنت والاتصالات',
      categorySourceListUuid: 'list-expenses',
      categorySourceItemUuid: 'item-exp-5',
      categorySourceListName: 'بنود المصاريف',
      categoryAttributesSnapshotJson: '{}',
      payee: 'شركة الاتصالات',
      payeeStaffUuid: null,
      note: 'اشتراك إنترنت الورشة الشهري',
      reference: 'INV-4421',
      paidByKind: 'OWNER',
      paidByStaffUuid: 'staff-owner',
      paidByName: 'م. طارق المنصور',
      deductionPolicy: 'OFFER',
      relatedRecordUuid: null,
      deleteReason: null,
      searchText: '',
      syncState: 'PENDING',
      driveFolderId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
    {
      uuid: 'exp-seed-2',
      seq: 2,
      expenseNo: 'EXP-0002',
      draftUuid: null,
      amount: 25000,
      expenseLocalDate: todayDay,
      expenseAt: nowIso,
      category: 'العدد والأدوات',
      categorySourceListUuid: 'list-expenses',
      categorySourceItemUuid: 'item-exp-6',
      categorySourceListName: 'بنود المصاريف',
      categoryAttributesSnapshotJson: '{}',
      payee: 'شركة النيل للأدوات',
      payeeStaffUuid: null,
      note: 'قصدير وفلكس لحام للورشة',
      reference: 'V-881',
      paidByKind: 'THIRD_PARTY',
      paidByStaffUuid: null,
      paidByName: 'طرف ثالث — الموزع',
      deductionPolicy: 'HANDLED_SEPARATELY',
      relatedRecordUuid: null,
      deleteReason: null,
      searchText: '',
      syncState: 'PENDING',
      driveFolderId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
  ];
  for (const e of expenses) {
    e.searchText = buildExpenseSearchText(e);
  }

  const recurringTemplates: RecurringExpenseTemplate[] = [
    {
      uuid: 'rec-exp-tpl-1',
      title: 'إيجار المحل الشهري',
      amount: 450000,
      category: 'الإيجار',
      payee: 'مالك العقار',
      paidByKind: 'OWNER',
      paidByStaffUuid: 'staff-owner',
      paidByName: 'م. طارق المنصور',
      deductionPolicy: 'OFFER',
      dayOfMonth: 1,
      lastPostedYearMonth: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
      deletedAt: null,
    },
  ];

  return {
    schemaVersion: 1,
    counters: {
      lastIssuedSeq: 4,
      lastIssuedExpenseSeq: 2,
      deviceId: 'web-' + Math.random().toString(36).slice(2, 10),
      driveRootId: null,
      ownerPermissionId: null,
    },
    settings,
    records,
    payments,
    expenses,
    recurringTemplates,
    media: [],
    customLists,
    listFields,
    listItems,
    staff,
    partners,
    distributions: [],
    handovers: [],
    auditEvents: [
      {
        uuid: 'audit-seed-init',
        timestamp: nowIso,
        actingStaffUuid: 'staff-owner',
        actingStaffName: 'م. طارق المنصور',
        subjectType: 'SETTINGS',
        subjectUuid: 'seed',
        type: 'CREATED',
        detailsJson: '{"seed":true}',
      },
    ],
    outbox: [],
    backups: [],
  };
}
