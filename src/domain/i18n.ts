import type {
  Expense,
  LanguageCode,
  PaidByKind,
  PaymentMethod,
  PaymentState,
  RecordStatus,
  StaffRole,
} from './types';

export interface Strings {
  appName: string;
  navHome: string;
  navRecords: string;
  navLists: string;
  navExpenses: string;
  navAccounts: string;
  navSettings: string;
  openMenu: string;
  closeMenu: string;
  installApp: string;
  offlineBanner: string;

  // Sync states
  syncSynced: string;
  syncPending: string;
  syncLocalMode: string;
  syncNeedsAttention: string;
  syncCenterTitle: string;
  driveUnavailableNote: string;
  signInWithGoogleDrive: string;
  signOutGoogleDrive: string;
  restoreFromGoogleDrive: string;
  syncingNow: string;
  restoringNow: string;
  driveConnectedAs: string;
  driveClientIdLabel: string;
  driveNeedsClientIdNote: string;
  syncNow: string;
  retry: string;
  retryAll: string;
  copyDiagnostics: string;
  diagnosticsCopied: string;
  cloudSyncTitle: string;
  cloudSyncLive: string;
  cloudSyncConnecting: string;
  cloudSyncDisconnected: string;
  cloudSyncBadgeLive: string;
  cloudSyncBadgeConnecting: string;
  cloudSyncBadgeDisconnected: string;
  cloudSyncBadgeError: string;
  cloudSyncEnableBtn: string;
  cloudSyncDisableBtn: string;
  cloudSyncPushNowBtn: string;
  cloudSyncRestoreOnlyBtn: string;
  cloudSyncBackupShareBtn: string;
  cloudSyncDesc: string;
  cloudAutoSyncLabel: string;
  cloudAutoSyncOn: string;
  cloudAutoSyncOff: string;
  cloudAutoSyncToggleEnable: string;
  cloudAutoSyncToggleDisable: string;
  cloudBadgeManual: string;
  cloudItemUpload: string;
  cloudItemModified: string;
  cloudItemSynced: string;
  cloudItemDeleteServer: string;
  cloudItemSignInFirst: string;

  // Media Viewer & Lazy Drive
  mediaPhotosCount: string;
  mediaVideosCount: string;
  mediaAudioCount: string;
  mediaOnDeviceAndDrive: string;
  mediaOnDeviceOnly: string;
  mediaOnDriveOnly: string;
  mediaDownloading: string;
  mediaFailedUpload: string;
  audioConversationSlot: string;
  audioHandoverSlot: string;


  // Home
  homeOpenRepairs: string;
  homeReadyPickup: string;
  homeDeliveredMonth: string;
  homeOverdue: string;
  homeNeedsAttention: string;
  homeCollectedToday: string;
  homeExpensesMonth: string;
  homeThirdPartySub: string;
  newRecord: string;
  newExpense: string;
  quickSearch: string;
  dueThisMonth: string;
  postTemplate: string;

  // Glossary & Statuses
  statusReceived: string;
  statusInRepair: string;
  statusReady: string;
  statusDelivered: string;
  statusCancelled: string;

  payStateUnpriced: string;
  payStateUnpaid: string;
  payStatePartial: string;
  payStatePaid: string;
  payStateOverpaid: string;

  receivedBy: string;
  amountPaid: string;
  remaining: string;
  partner: string;
  warranty: string;
  followUp: string;
  expenses: string;
  expense: string;
  category: string;
  paidBy: string;
  thirdParty: string;
  grossCollected: string;
  totalExpenses: string;
  netAfterExpenses: string;
  deficit: string;
  deductExpenses: string;
  doNotDeductExpenses: string;
  handledSeparately: string;
  unsettled: string;
  distribution: string;
  voided: string;

  // Common actions
  save: string;
  saving: string;
  cancel: string;
  discard: string;
  keepEditing: string;
  delete: string;
  restore: string;
  edit: string;
  add: string;
  clear: string;
  close: string;
  confirm: string;
  view: string;
  searchPlaceholder: string;
  resultsCount: string;
  noResults: string;
  requiredField: string;

  // Records
  customerSection: string;
  deviceSection: string;
  intakeSection: string;
  pricingStatusSection: string;
  repairDetailsSection: string;
  lineItemsSection: string;
  postRepairMediaSection: string;
  communicationSection: string;
  paymentsDeliverySection: string;
  warrantySection: string;
  activityLogSection: string;
  customerName: string;
  primaryPhone: string;
  secondaryPhone: string;
  deviceType: string;
  deviceBrand: string;
  deviceModel: string;
  serialNumber: string;
  accessories: string;
  paperRef: string;
  agreedPickupDate: string;
  intakeCondition: string;
  initialEstimate: string;
  adjustment: string;
  adjustmentNote: string;
  finalRequiredPrice: string;
  varianceNote: string;
  faultType: string;
  repairDescription: string;
  technicianNotes: string;
  customerConfirmed: string;
  deliveredAt: string;
  recordRemainingBalance: string;
  addPayment: string;
  addRefund: string;
  paymentMethod: string;
  paymentReference: string;
  linkedExpensesHint: string;
  printReceipt: string;
  messageCustomer: string;
  unsavedPromptTitle: string;
  unsavedPromptBody: string;
  deliveryWarningsTitle: string;
  saveAnyway: string;
  goBack: string;
  backToList: string;
  duplicateBanner: string;
  useCustomerDetails: string;

  // Expenses
  expenseNo: string;
  expenseFormTitle: string;
  separationHelpText: string;
  expenseAmount: string;
  expenseDate: string;
  payee: string;
  invoiceRef: string;
  note: string;
  handledSeparatelySwitch: string;
  relatedRecordOptional: string;
  receiptPhotos: string;
  exportCsv: string;

  // Accounts
  periodToday: string;
  periodCurrentMonth: string;
  periodLastXDays: string;
  periodLastXMonths: string;
  periodCustom: string;
  collectorsBreakdownTitle: string;
  markHandedOver: string;
  revertHandover: string;
  heldLabel: string;
  handedOverLabel: string;
  calculatorTab: string;
  historyTab: string;
  partnersTitle: string;
  totalPercent: string;
  rescaleProportionally: string;
  confirmDistribution: string;
  includeEarlierItems: string;
  askEachTimePrompt: string;
  noExpensesToDeduct: string;
  undistributedCollected: string;
  selectedExpenses: string;
  netBase: string;
  manualOverride: string;
  voidDistribution: string;
  voidReasonPrompt: string;
  adjustedAfterDist: string;

  // Settings & Lock
  settingsShopProfile: string;
  settingsRegional: string;
  settingsStaff: string;
  settingsDriveSync: string;
  settingsMedia: string;
  settingsBackup: string;
  settingsAccounts: string;
  settingsPdfDefaults: string;
  settingsTrash: string;
  settingsSecurity: string;
  settingsDataTools: string;
  settingsAbout: string;
  checkIntegrity: string;
  exportJsonBackup: string;
  importJsonBackup: string;
  appLockTitle: string;
  unlockApp: string;
  wrongPin: string;
  pinChallengeTitle: string;
  pinChallengeBody: string;
  driveRefresh: string;
  refreshingNow: string;
  driveConflictsTitle: string;
  driveBackupFolderBtn: string;
  savePdfToDrive: string;
  downloadPdf: string;
  sharePdf: string;
  exportPdf: string;
  viewExpenses: string;
  viewDeductedExpenses: string;
  loadMore: string;
  dateFrom: string;
  dateTo: string;
  warrantyOnly: string;
  failedMediaOnly: string;
  wipeLocalData: string;
  cancelReasonPrompt: string;
  deleteReasonPrompt: string;
  smsMessage: string;
  whatsappMessage: string;
  adHocOption: string;
}

const AR: Strings = {
  appName: 'إدارة مركز الصيانة',
  navHome: 'الرئيسية',
  navRecords: 'القطع والاستلامات',
  navLists: 'القوائم المخصصة',
  navExpenses: 'المصاريف',
  navAccounts: 'الحسابات وتقسيم النسب',
  navSettings: 'الإعدادات',
  openMenu: 'فتح القائمة الجانبية',
  closeMenu: 'إغلاق القائمة',
  installApp: 'تثبيت التطبيق',
  offlineBanner: 'وضع عدم الاتصال — البيانات محفوظة محلياً بأمان',

  syncSynced: 'متزامن',
  syncPending: 'بانتظار المزامنة',
  syncLocalMode: 'حفظ محلي',
  syncNeedsAttention: 'يحتاج انتباه',
  syncCenterTitle: 'مركز المزامنة والرفع',
  driveUnavailableNote: 'يعمل التطبيق محلياً بدون إنترنت؛ أدخل معرّف عميل Google OAuth للربط مع Google Drive أو استخدم التصدير/الاستيراد الاحتياطي JSON.',
  signInWithGoogleDrive: 'تسجيل الدخول بـ Google Drive',
  signOutGoogleDrive: 'فصل حساب Google Drive',
  restoreFromGoogleDrive: 'استعادة البيانات من Google Drive',
  syncingNow: 'جاري المزامنة والرفع...',
  restoringNow: 'جاري الاستعادة من Google Drive...',
  driveConnectedAs: 'متصل بالحساب',
  driveClientIdLabel: 'معرّف عميل Google OAuth (Web Client ID)',
  driveNeedsClientIdNote: 'أضف معرّف العميل (*.apps.googleusercontent.com) من Google Cloud Console مع تفعيل Google Drive API وإضافة رابط الموقع في Authorized JavaScript origins.',
  syncNow: 'مزامنة الآن',
  retry: 'إعادة المحاولة',
  retryAll: 'إعادة محاولة الكل',
  copyDiagnostics: 'نسخ بيانات التشخيص',
  diagnosticsCopied: 'تم نسخ التشخيص المنقّح (بدون أي بيانات عملاء)',
  cloudSyncTitle: 'المزامنة التلقائية الحية بين الأجهزة (ويندوز + أندرويد)',
  cloudSyncLive: 'متزامن تلقائياً (مباشر)',
  cloudSyncConnecting: 'جاري الاتصال والمزامنة...',
  cloudSyncDisconnected: 'غير مفعّل — اضغط لتسجيل الدخول ومزامنة أجهزتك تلقائياً',
  cloudSyncBadgeLive: 'متصل ومباشر',
  cloudSyncBadgeConnecting: 'جاري المزامنة...',
  cloudSyncBadgeDisconnected: 'غير مفعّل',
  cloudSyncBadgeError: 'تعذّر الاتصال',
  cloudSyncEnableBtn: 'تسجيل الدخول بحساب Google للسحابة',
  cloudSyncDisableBtn: 'تسجيل الخروج من السحابة',
  cloudSyncPushNowBtn: 'مزامنة الحالة الحالية للسحابة',
  cloudSyncRestoreOnlyBtn: 'استعادة من السحابة (دون تعديلها)',
  cloudSyncBackupShareBtn: 'نسخ احتياطي ومشاركة السحابة (تليجرام / ملف)',
  cloudSyncDesc: 'اختر بين المزامنة التلقائية الحية أو الوضع اليدوي الآمن، كما يمكنك رفع أو حذف كل عنصر منفرداً.',
  cloudAutoSyncLabel: 'المزامنة التلقائية الحية',
  cloudAutoSyncOn: 'مفعّلة',
  cloudAutoSyncOff: 'متوقفة (وضع يدوي)',
  cloudAutoSyncToggleEnable: 'تفعيل المزامنة التلقائية',
  cloudAutoSyncToggleDisable: 'إيقاف المزامنة التلقائية',
  cloudBadgeManual: 'متصل (يدوي)',
  cloudItemUpload: 'غير مرفوع — اضغط للرفع للسيرفر',
  cloudItemModified: 'معدّل محلياً — اضغط لتحديث السيرفر',
  cloudItemSynced: 'مرفوع ومتطابق — اضغط للحذف من السيرفر',
  cloudItemDeleteServer: 'حذف من السيرفر',
  cloudItemSignInFirst: 'سجّل الدخول للسحابة لرفع هذا العنصر',

  mediaPhotosCount: 'صور',
  mediaVideosCount: 'فيديو',
  mediaAudioCount: 'صوتيات',
  mediaOnDeviceAndDrive: 'على الهاتف + Drive',
  mediaOnDeviceOnly: 'على الهاتف (بانتظار الرفع)',
  mediaOnDriveOnly: 'على Drive فقط — اضغط للتحميل والعرض',
  mediaDownloading: 'جاري التحميل من Drive...',
  mediaFailedUpload: 'تعثر الرفع',
  audioConversationSlot: 'محادثة / تواصل',
  audioHandoverSlot: 'تسليم / معاينة',

  homeOpenRepairs: 'قيد الاستلام والإصلاح',
  homeReadyPickup: 'جاهز للاستلام',
  homeDeliveredMonth: 'تم التسليم هذا الشهر',
  homeOverdue: 'متأخرة عن الموعد',
  homeNeedsAttention: 'تحتاج انتباه',
  homeCollectedToday: 'محصّل اليوم',
  homeExpensesMonth: 'مصاريف هذا الشهر',
  homeThirdPartySub: 'طرف ثالث (لا يُخصم من صافي المحل)',
  newRecord: 'استلام جديد',
  newExpense: 'مصروف جديد',
  quickSearch: 'بحث سريع في السجلات',
  dueThisMonth: 'مصروفات دورية مستحقة هذا الشهر',
  postTemplate: 'فتح مسودة المصروف',

  statusReceived: 'تم الاستلام',
  statusInRepair: 'قيد الإصلاح',
  statusReady: 'جاهز للاستلام',
  statusDelivered: 'تم التسليم',
  statusCancelled: 'ملغي / غير قابل للإصلاح',

  payStateUnpriced: 'بدون سعر',
  payStateUnpaid: 'غير مدفوع',
  payStatePartial: 'مدفوع جزئياً',
  payStatePaid: 'مدفوع بالكامل',
  payStateOverpaid: 'مدفوع بزيادة',

  receivedBy: 'المستلم',
  amountPaid: 'المبلغ المدفوع',
  remaining: 'المتبقي',
  partner: 'شريك',
  warranty: 'ضمان',
  followUp: 'متابعة',
  expenses: 'المصاريف',
  expense: 'مصروف',
  category: 'البند',
  paidBy: 'الدافع',
  thirdParty: 'طرف ثالث',
  grossCollected: 'إجمالي المحصّل',
  totalExpenses: 'إجمالي المصاريف',
  netAfterExpenses: 'الصافي بعد المصاريف',
  deficit: 'عجز',
  deductExpenses: 'خصم المصاريف',
  doNotDeductExpenses: 'عدم خصم المصاريف',
  handledSeparately: 'تُسوّى خارج التوزيع',
  unsettled: 'غير مُسوّى',
  distribution: 'توزيع',
  voided: 'مُبطَل',

  save: 'حفظ',
  saving: 'جاري الحفظ...',
  cancel: 'إلغاء',
  discard: 'تجاهل التعديلات',
  keepEditing: 'مواصلة التعديل',
  delete: 'حذف',
  restore: 'استعادة',
  edit: 'تعديل',
  add: 'إضافة',
  clear: 'مسح الكل',
  close: 'إغلاق',
  confirm: 'تأكيد',
  view: 'عرض',
  searchPlaceholder: 'ابحث بالاسم، الهاتف، السيريال، رقم الإيصال، الموديل...',
  resultsCount: 'النتائج',
  noResults: 'لا توجد نتائج مطابقة',
  requiredField: 'حقل مطلوب',

  customerSection: 'بيانات العميل',
  deviceSection: 'بيانات الجهاز',
  intakeSection: 'الاستلام والحالة المبدئية',
  pricingStatusSection: 'التسعير والحالة',
  repairDetailsSection: 'تفاصيل الإصلاح',
  lineItemsSection: 'بنود الفاتورة',
  postRepairMediaSection: 'وسائط ما بعد الإصلاح',
  communicationSection: 'المتابعة والتواصل والمرفقات الصوتية',
  paymentsDeliverySection: 'المدفوعات والتسليم',
  warrantySection: 'الضمان والمتابعة',
  activityLogSection: 'سجل النشاط',
  customerName: 'اسم العميل',
  primaryPhone: 'الهاتف الأساسي',
  secondaryPhone: 'هاتف إضافي',
  deviceType: 'نوع الجهاز',
  deviceBrand: 'الماركة',
  deviceModel: 'الموديل',
  serialNumber: 'الرقم التسلسلي / IMEI',
  accessories: 'المشتملات والملحقات',
  paperRef: 'رقم الدفتر / الإيصال الورقي',
  agreedPickupDate: 'موعد التسليم المتفق عليه',
  intakeCondition: 'حالة الجهاز عند الاستلام',
  initialEstimate: 'التكلفة التقديرية المبدئية',
  adjustment: 'تعديل / خصم (+ أو −)',
  adjustmentNote: 'سبب التعديل / الخصم',
  finalRequiredPrice: 'السعر النهائي المطلوب',
  varianceNote: 'ملاحظة فرق الدفع',
  faultType: 'نوع العطل',
  repairDescription: 'وصف الإصلاح المنفذ',
  technicianNotes: 'ملاحظات فنية داخلية',
  customerConfirmed: 'تأكيد العميل واستلام الجهاز سليماً',
  deliveredAt: 'تاريخ ووقت التسليم',
  recordRemainingBalance: 'تحصيل المتبقي بالكامل',
  addPayment: 'إضافة دفعة',
  addRefund: 'إضافة مرتجع',
  paymentMethod: 'طريقة الدفع',
  paymentReference: 'مرجع التحويل / المحفظة',
  linkedExpensesHint: 'مصاريف مرتبطة (داخلي فقط)',
  printReceipt: 'معاينة وطباعة الإيصال (PDF)',
  messageCustomer: 'مراسلة العميل',
  unsavedPromptTitle: 'تعديلات غير محفوظة',
  unsavedPromptBody: 'لديك تعديلات لم تُحفظ بعد. ماذا تريد أن تفعل؟',
  deliveryWarningsTitle: 'تنبيهات قبل إتمام التسليم',
  saveAnyway: 'حفظ على أي حال',
  goBack: 'العودة للمراجعة',
  backToList: 'رجوع للقائمة',
  duplicateBanner: 'موجود مسبقاً في السجل',
  useCustomerDetails: 'استخدام بيانات هذا العميل',

  expenseNo: 'رقم المصروف',
  expenseFormTitle: 'تسجيل مصروف تشغيلي',
  separationHelpText: 'تنبيه: قطعة الغيار المشتراة لعميل معيّن تُسجَّل في بنود فاتورة جهازه وتُحصَّل منه. أما الأجور، الإيجار، الكهرباء، العدد أو قطع الغيار العامة للمحل فتُسجَّل هنا حتى لا تختلط مصاريف التشغيل بإيرادات العملاء.',
  expenseAmount: 'قيمة المصروف',
  expenseDate: 'تاريخ ووقت المصروف',
  payee: 'المستفيد / المورد',
  invoiceRef: 'رقم الفاتورة / الإيصال',
  note: 'ملاحظات',
  handledSeparatelySwitch: 'تُسوّى خارج التوزيع (لا تُعرض للخصم افتراضياً)',
  relatedRecordOptional: 'ربط بسجل جهاز (اختياري)',
  receiptPhotos: 'صور إيصال المصروف',
  exportCsv: 'تصدير CSV',

  periodToday: 'هذا اليوم',
  periodCurrentMonth: 'هذا الشهر',
  periodLastXDays: 'آخر كذا يوم',
  periodLastXMonths: 'آخر كذا شهر',
  periodCustom: 'فترة مخصصة',
  collectorsBreakdownTitle: 'المبلغ الكلي وتوزيعه حسب المستلم',
  markHandedOver: 'تسليم للمالك',
  revertHandover: 'إلغاء التسليم',
  heldLabel: 'عهدة مع المستلم',
  handedOverLabel: 'تم تسليمه للمالك',
  calculatorTab: 'حاسبة التوزيع',
  historyTab: 'سجل التوزيعات',
  partnersTitle: 'الشركاء والنسب',
  totalPercent: 'إجمالي النسب',
  rescaleProportionally: 'إعادة توزيع النسب تلقائياً لـ 100%',
  confirmDistribution: 'تأكيد التوزيع',
  includeEarlierItems: 'تضمين البنود غير المسوّاة من فترات سابقة',
  askEachTimePrompt: 'اختر هل تريد خصم المصاريف أم عدم خصمها قبل التوزيع',
  noExpensesToDeduct: 'لا توجد مصاريف متاحة للخصم في هذه الفترة',
  undistributedCollected: 'المحصّل غير الموزّع',
  selectedExpenses: 'المصاريف المختارة للخصم',
  netBase: 'صافي الأساس القابل للتوزيع',
  manualOverride: 'تجاوز يدوي',
  voidDistribution: 'إبطال التوزيع',
  voidReasonPrompt: 'اكتب سبب إبطال التوزيع (تعود المدفوعات والمصاريف للرصيد المتاح):',
  adjustedAfterDist: 'تم التعديل بعد التوزيع',

  settingsShopProfile: 'بيانات المحل والإيصال',
  settingsRegional: 'اللغة والأرقام والعملة والمنطقة الزمنية',
  settingsStaff: 'فريق العمل والمستلمون',
  settingsDriveSync: 'Google Drive والمزامنة',
  settingsMedia: 'إعدادات ضغط الوسائط والذاكرة المؤقتة',
  settingsBackup: 'النسخ الاحتياطي والاستعادة',
  settingsAccounts: 'افتراضيات الحسابات وتوزيع الأرباح',
  settingsPdfDefaults: 'إعدادات طباعة PDF الافتراضية',
  settingsTrash: 'سلة المحذوفات والاستعادة',
  settingsSecurity: 'الأمان وقفل التطبيق والخصوصية',
  settingsDataTools: 'أدوات فحص السلامة وتصدير CSV',
  settingsAbout: 'حول التطبيق والتراخيص والخصوصية',
  checkIntegrity: 'فحص سلامة البيانات ومعادلة التوازن',
  exportJsonBackup: 'تنزيل نسخة احتياطية كاملة (JSON)',
  importJsonBackup: 'استعادة نسخة احتياطية (JSON)',
  appLockTitle: 'التطبيق مقفول',
  unlockApp: 'فتح القفل',
  wrongPin: 'رمز الدخول غير صحيح',
  pinChallengeTitle: 'تأكيد رمز الأمان',
  pinChallengeBody: 'أدخل رمز PIN للمتابعة إلى هذا الإجراء الحساس:',
  driveRefresh: 'تحديث وجلب من Drive',
  refreshingNow: 'جاري الجلب من Google Drive...',
  driveConflictsTitle: 'تعارضات المزامنة المعالجة',
  driveBackupFolderBtn: 'إنشاء مجلد نسخ احتياطي على Drive',
  savePdfToDrive: 'حفظ في Drive',
  downloadPdf: 'تنزيل PDF',
  sharePdf: 'مشاركة',
  exportPdf: 'تصدير PDF',
  viewExpenses: 'عرض المصاريف',
  viewDeductedExpenses: 'المصاريف المخصومة',
  loadMore: 'عرض المزيد',
  dateFrom: 'من تاريخ',
  dateTo: 'إلى تاريخ',
  warrantyOnly: 'الضمان فقط',
  failedMediaOnly: 'الوسائط المتعثرة فقط',
  wipeLocalData: 'مسح جميع البيانات المحلية',
  cancelReasonPrompt: 'اكتب سبب الإلغاء:',
  deleteReasonPrompt: 'اكتب سبب الحذف (أو اتركه افتراضياً):',
  smsMessage: 'رسالة نصية SMS',
  whatsappMessage: 'واتساب',
  adHocOption: 'بند حر (بدون قائمة)',
};

const EN: Strings = {
  appName: 'Repair Shop Ledger',
  navHome: 'Home',
  navRecords: 'Devices & Service Records',
  navLists: 'Custom Lists',
  navExpenses: 'Expenses',
  navAccounts: 'Accounts & Profit Split',
  navSettings: 'Settings',
  openMenu: 'Open navigation drawer',
  closeMenu: 'Close navigation drawer',
  installApp: 'Install App',
  offlineBanner: 'Offline Mode — Data is saved safely on this device',

  syncSynced: 'Synced',
  syncPending: 'Pending Sync',
  syncLocalMode: 'Local Only',
  syncNeedsAttention: 'Needs Attention',
  syncCenterTitle: 'Sync & Upload Center',
  driveUnavailableNote: 'The app runs offline-first in IndexedDB; add a Google OAuth Web Client ID to connect Google Drive (drive.file) or use full JSON Backup Export & Restore.',
  signInWithGoogleDrive: 'Sign in with Google Drive',
  signOutGoogleDrive: 'Disconnect Google Drive',
  restoreFromGoogleDrive: 'Restore from Google Drive',
  syncingNow: 'Syncing with Google Drive...',
  restoringNow: 'Restoring from Google Drive...',
  driveConnectedAs: 'Connected as',
  driveClientIdLabel: 'Google OAuth Web Client ID',
  driveNeedsClientIdNote: 'Enter your Google Cloud Web Client ID (*.apps.googleusercontent.com) with Google Drive API enabled and this app URL in Authorized JavaScript origins.',
  syncNow: 'Sync now',
  retry: 'Retry',
  retryAll: 'Retry all',
  copyDiagnostics: 'Copy diagnostics',
  diagnosticsCopied: 'Redacted diagnostics copied (no customer data)',
  cloudSyncTitle: 'Real-Time Multi-Device Auto Sync (Windows + Android)',
  cloudSyncLive: 'Auto-Synced (Live)',
  cloudSyncConnecting: 'Connecting & syncing...',
  cloudSyncDisconnected: 'Not linked — sign in with Google to auto-sync across devices',
  cloudSyncBadgeLive: 'Live Sync',
  cloudSyncBadgeConnecting: 'Syncing...',
  cloudSyncBadgeDisconnected: 'Not Linked',
  cloudSyncBadgeError: 'Sync Error',
  cloudSyncEnableBtn: 'Sign in with Google Cloud',
  cloudSyncDisableBtn: 'Sign Out Cloud Account',
  cloudSyncPushNowBtn: 'Sync App State to Cloud',
  cloudSyncRestoreOnlyBtn: 'Restore from Cloud (Read-Only)',
  cloudSyncBackupShareBtn: 'Backup & Share Cloud (Telegram / File)',
  cloudSyncDesc: 'Switch between live automatic sync and safe manual mode, or upload/remove individual items directly.',
  cloudAutoSyncLabel: 'Automatic Live Sync',
  cloudAutoSyncOn: 'Enabled',
  cloudAutoSyncOff: 'Disabled (Manual)',
  cloudAutoSyncToggleEnable: 'Enable Auto-Sync',
  cloudAutoSyncToggleDisable: 'Disable Auto-Sync',
  cloudBadgeManual: 'Connected (Manual)',
  cloudItemUpload: 'Not uploaded — click to upload to server',
  cloudItemModified: 'Edited locally — click to update server',
  cloudItemSynced: 'Uploaded & synced — click to delete from server',
  cloudItemDeleteServer: 'Delete from server',
  cloudItemSignInFirst: 'Sign in to Cloud to upload this item',

  mediaPhotosCount: 'Photos',
  mediaVideosCount: 'Videos',
  mediaAudioCount: 'Audio',
  mediaOnDeviceAndDrive: 'On device + Drive',
  mediaOnDeviceOnly: 'On device (pending upload)',
  mediaOnDriveOnly: 'On Drive only — tap to download & view',
  mediaDownloading: 'Downloading from Drive...',
  mediaFailedUpload: 'Upload failed',
  audioConversationSlot: 'Conversation / Call note',
  audioHandoverSlot: 'Handover / Inspection',

  homeOpenRepairs: 'Open Repairs',
  homeReadyPickup: 'Ready for Pickup',
  homeDeliveredMonth: 'Delivered This Month',
  homeOverdue: 'Overdue Pickups',
  homeNeedsAttention: 'Needs Attention',
  homeCollectedToday: 'Collected Today',
  homeExpensesMonth: 'Expenses This Month',
  homeThirdPartySub: 'Third-party (excluded from shop net)',
  newRecord: 'New Record',
  newExpense: 'New Expense',
  quickSearch: 'Quick Search Records',
  dueThisMonth: 'Recurring Expenses Due This Month',
  postTemplate: 'Open Prefilled Draft',

  statusReceived: 'Received',
  statusInRepair: 'In Repair',
  statusReady: 'Ready',
  statusDelivered: 'Delivered',
  statusCancelled: 'Cancelled',

  payStateUnpriced: 'Not priced',
  payStateUnpaid: 'Unpaid',
  payStatePartial: 'Partial',
  payStatePaid: 'Paid in full',
  payStateOverpaid: 'Overpaid',

  receivedBy: 'Received By',
  amountPaid: 'Amount paid',
  remaining: 'Remaining',
  partner: 'Partner',
  warranty: 'Warranty',
  followUp: 'Follow-up',
  expenses: 'Expenses',
  expense: 'Expense',
  category: 'Category',
  paidBy: 'Paid by',
  thirdParty: 'Third-party',
  grossCollected: 'Gross collected',
  totalExpenses: 'Total expenses',
  netAfterExpenses: 'Net after expenses',
  deficit: 'Deficit',
  deductExpenses: 'Deduct expenses',
  doNotDeductExpenses: 'Do not deduct expenses',
  handledSeparately: 'Handled separately',
  unsettled: 'Unsettled',
  distribution: 'Distribution',
  voided: 'Voided',

  save: 'Save',
  saving: 'Saving...',
  cancel: 'Cancel',
  discard: 'Discard',
  keepEditing: 'Keep editing',
  delete: 'Delete',
  restore: 'Restore',
  edit: 'Edit',
  add: 'Add',
  clear: 'Clear',
  close: 'Close',
  confirm: 'Confirm',
  view: 'View',
  searchPlaceholder: 'Search by name, phone, serial, REC-ID, model...',
  resultsCount: 'Results',
  noResults: 'No matching records found',
  requiredField: 'Required field',

  customerSection: 'Customer',
  deviceSection: 'Device',
  intakeSection: 'Intake & Condition',
  pricingStatusSection: 'Pricing & Status',
  repairDetailsSection: 'Repair Details',
  lineItemsSection: 'Line Items',
  postRepairMediaSection: 'Post-repair Media',
  communicationSection: 'Communication & Audio Uploads',
  paymentsDeliverySection: 'Payments & Delivery',
  warrantySection: 'Warranty & Follow-up',
  activityLogSection: 'Activity Log',
  customerName: 'Customer Name',
  primaryPhone: 'Primary Phone',
  secondaryPhone: 'Secondary Phone',
  deviceType: 'Device Type',
  deviceBrand: 'Brand',
  deviceModel: 'Model',
  serialNumber: 'Serial / IMEI',
  accessories: 'Accessories',
  paperRef: 'Paper Receipt Reference',
  agreedPickupDate: 'Agreed Pickup Date',
  intakeCondition: 'Intake Condition',
  initialEstimate: 'Initial Estimate',
  adjustment: 'Adjustment / Discount (+ or −)',
  adjustmentNote: 'Adjustment Note',
  finalRequiredPrice: 'Final Required Price',
  varianceNote: 'Payment Variance Note',
  faultType: 'Fault Type',
  repairDescription: 'Repair Description',
  technicianNotes: 'Internal Technician Notes',
  customerConfirmed: 'Customer Confirmed',
  deliveredAt: 'Delivered At',
  recordRemainingBalance: 'Record remaining balance',
  addPayment: 'Add Payment',
  addRefund: 'Add Refund',
  paymentMethod: 'Method',
  paymentReference: 'Reference',
  linkedExpensesHint: 'Linked expenses (internal only)',
  printReceipt: 'Preview & Print PDF Receipt',
  messageCustomer: 'Message Customer',
  unsavedPromptTitle: 'Unsaved Changes',
  unsavedPromptBody: 'You have unsaved changes. What would you like to do?',
  deliveryWarningsTitle: 'Warnings Before Delivery',
  saveAnyway: 'Save anyway',
  goBack: 'Go back',
  backToList: 'Back to list',
  duplicateBanner: 'Already found on',
  useCustomerDetails: "Use this customer's details",

  expenseNo: 'Expense No',
  expenseFormTitle: 'Operating Expense',
  separationHelpText: 'Note: A part bought for one customer belongs in their record line items. Shop operating costs (wages, rent, electricity, tools, bulk stock) belong here so operating costs never mix with customer revenue.',
  expenseAmount: 'Amount',
  expenseDate: 'Expense Date & Time',
  payee: 'Payee / Vendor',
  invoiceRef: 'Invoice / Voucher Ref',
  note: 'Note',
  handledSeparatelySwitch: 'Handled separately (not offered for deduction)',
  relatedRecordOptional: 'Related Record (optional)',
  receiptPhotos: 'Receipt Photos',
  exportCsv: 'Export CSV',

  periodToday: 'Today',
  periodCurrentMonth: 'Current Month',
  periodLastXDays: 'Last X Days',
  periodLastXMonths: 'Last X Months',
  periodCustom: 'Custom Range',
  collectorsBreakdownTitle: 'Total Collected by Collector',
  markHandedOver: 'Handed over to owner',
  revertHandover: 'Revert handover',
  heldLabel: 'Held',
  handedOverLabel: 'Handed over',
  calculatorTab: 'Split Calculator',
  historyTab: 'Distribution History',
  partnersTitle: 'Partners & Percentages',
  totalPercent: 'Total',
  rescaleProportionally: 'Rescale proportionally to 100%',
  confirmDistribution: 'Confirm Distribution',
  includeEarlierItems: 'Include earlier unsettled payments & expenses',
  askEachTimePrompt: 'Choose whether to deduct expenses before confirming',
  noExpensesToDeduct: 'No expenses to deduct in this period',
  undistributedCollected: 'Undistributed collected',
  selectedExpenses: 'Selected expenses',
  netBase: 'Net base',
  manualOverride: 'Manual override',
  voidDistribution: 'Void distribution',
  voidReasonPrompt: 'Enter void reason (allocations return to the available pool):',
  adjustedAfterDist: 'Adjusted after distribution',

  settingsShopProfile: 'Shop Profile & Receipt Header',
  settingsRegional: 'Language, Numerals, Currency & Time Zone',
  settingsStaff: 'Staff & Collectors',
  settingsDriveSync: 'Google Drive & Sync',
  settingsMedia: 'Media Compression & Preview Cache',
  settingsBackup: 'Backup & Restore',
  settingsAccounts: 'Accounts & Split Defaults',
  settingsPdfDefaults: 'PDF Receipt Defaults',
  settingsTrash: 'Trash & Restore',
  settingsSecurity: 'Security, App Lock & Privacy',
  settingsDataTools: 'Integrity Check & CSV Exports',
  settingsAbout: 'About, Licenses & Privacy Policy',
  checkIntegrity: 'Check data integrity',
  exportJsonBackup: 'Export Full JSON Backup',
  importJsonBackup: 'Restore JSON Backup',
  appLockTitle: 'App Locked',
  unlockApp: 'Unlock',
  wrongPin: 'Incorrect PIN',
  pinChallengeTitle: 'Verify Security PIN',
  pinChallengeBody: 'Enter your PIN to access this sensitive action:',
  driveRefresh: 'Refresh from Drive',
  refreshingNow: 'Refreshing from Drive...',
  driveConflictsTitle: 'Resolved Sync Conflicts',
  driveBackupFolderBtn: 'Create Drive Backup Folder',
  savePdfToDrive: 'Save to Drive',
  downloadPdf: 'Download PDF',
  sharePdf: 'Share',
  exportPdf: 'Export PDF',
  viewExpenses: 'View Expenses',
  viewDeductedExpenses: 'Deducted Expenses',
  loadMore: 'Show more',
  dateFrom: 'From date',
  dateTo: 'To date',
  warrantyOnly: 'Warranty only',
  failedMediaOnly: 'Failed media only',
  wipeLocalData: 'Wipe all local data',
  cancelReasonPrompt: 'Enter cancellation reason:',
  deleteReasonPrompt: 'Enter deletion reason (or keep default):',
  smsMessage: 'SMS',
  whatsappMessage: 'WhatsApp',
  adHocOption: 'Custom ad-hoc item',
};

export function getStrings(lang: LanguageCode): Strings {
  return lang === 'en' ? EN : AR;
}

export function getStatusLabel(status: RecordStatus, s: Strings): string {
  switch (status) {
    case 'RECEIVED':
      return s.statusReceived;
    case 'IN_REPAIR':
      return s.statusInRepair;
    case 'READY':
      return s.statusReady;
    case 'DELIVERED':
      return s.statusDelivered;
    case 'CANCELLED':
      return s.statusCancelled;
  }
}

export function getPaymentStateLabel(state: PaymentState, s: Strings): string {
  switch (state) {
    case 'UNPRICED':
      return s.payStateUnpriced;
    case 'UNPAID':
      return s.payStateUnpaid;
    case 'PARTIAL':
      return s.payStatePartial;
    case 'PAID':
      return s.payStatePaid;
    case 'OVERPAID':
      return s.payStateOverpaid;
  }
}

export function getPaymentMethodLabel(method: PaymentMethod, lang: LanguageCode): string {
  if (lang === 'en') {
    switch (method) {
      case 'CASH':
        return 'Cash';
      case 'TRANSFER':
        return 'Bank Transfer';
      case 'WALLET':
        return 'Mobile Wallet';
      case 'CARD':
        return 'Card';
      case 'OTHER':
        return 'Other';
    }
  }
  switch (method) {
    case 'CASH':
      return 'نقدي';
    case 'TRANSFER':
      return 'تحويل بنكي';
    case 'WALLET':
      return 'محفظة إلكترونية';
    case 'CARD':
      return 'بطاقة';
    case 'OTHER':
      return 'أخرى';
  }
}

export function getPaidByKindLabel(kind: PaidByKind, lang: LanguageCode): string {
  if (lang === 'en') {
    switch (kind) {
      case 'OWNER':
        return 'Owner';
      case 'MANAGER':
        return 'Manager';
      case 'STAFF':
        return 'Staff';
      case 'THIRD_PARTY':
        return 'Third-party';
    }
  }
  switch (kind) {
    case 'OWNER':
      return 'المالك';
    case 'MANAGER':
      return 'المدير';
    case 'STAFF':
      return 'موظف';
    case 'THIRD_PARTY':
      return 'طرف ثالث';
  }
}

export function getStaffRoleLabel(role: StaffRole, lang: LanguageCode): string {
  if (lang === 'en') {
    switch (role) {
      case 'OWNER':
        return 'Owner';
      case 'MANAGER':
        return 'Manager';
      case 'STAFF':
        return 'Staff';
    }
  }
  switch (role) {
    case 'OWNER':
      return 'مالك';
    case 'MANAGER':
      return 'مدير';
    case 'STAFF':
      return 'موظف / فني';
  }
}
