import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, Share2, UploadCloud, X } from 'lucide-react';
import { shareOrDownloadFile } from '../data/db';
import { generateReceiptPdfBlob } from '../data/pdfExport';
import { getPaymentMethodLabel, getPaymentStateLabel, getStatusLabel } from '../domain/i18n';
import {
  computeLineItemTotal,
  computePaidTotal,
  computePaymentState,
  formatDigitsForDisplay,
} from '../domain/money';
import { formatInstantDisplay } from '../domain/time';
import type {
  MediaAttachment,
  PaymentEntry,
  PdfLanguage,
  PdfPaperSize,
  PdfType,
  ServiceRecord,
} from '../domain/types';
import { useShopStore } from '../state/useShopStore';
import { MoneyText } from './MoneyText';

export const ReceiptPdfModal: React.FC<{
  record: ServiceRecord;
  payments: PaymentEntry[];
  media: MediaAttachment[];
  onClose: () => void;
}> = ({ record, payments, media, onClose }) => {
  const {
    state,
    strings,
    updateState,
    appendAudit,
    showToast,
    saveGeneratedPdfToDrive,
    driveHasActiveSession,
  } = useShopStore();
  const [exportBusy, setExportBusy] = useState<'DOWNLOAD' | 'SHARE' | 'DRIVE' | null>(null);
  const [paperSize, setPaperSize] = useState<PdfPaperSize>(
    state?.settings.pdfPaperSize ?? 'A4'
  );
  const [pdfType, setPdfType] = useState<PdfType>(state?.settings.pdfType ?? 'FINAL');
  const [pdfLang, setPdfLang] = useState<PdfLanguage>(
    state?.settings.pdfLanguage ?? 'BILINGUAL'
  );
  const [includeTechNotes, setIncludeTechNotes] = useState<boolean>(
    state?.settings.pdfIncludeTechNotes ?? false
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    QRCode.toDataURL(
      `${record.recordId}|${record.customerName}|${record.deviceSerial || record.deviceModel}`,
      { width: 120, margin: 1 }
    )
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [record.recordId, record.customerName, record.deviceSerial, record.deviceModel]);

  if (!state) return null;
  const { settings } = state;

  const livePayments = payments.filter(
    (p) => p.recordUuid === record.uuid && !p.deletedAt && !p.voidedAt
  );
  const paidTotal = computePaidTotal(payments, record.uuid);
  const payState = computePaymentState(record.finalRequiredPrice, paidTotal);
  const remaining =
    record.finalRequiredPrice !== null ? record.finalRequiredPrice - paidTotal : null;

  const collectors = Array.from(
    new Set(livePayments.map((p) => p.receivedByName.trim()).filter(Boolean))
  );

  const logPdfExportAudit = (channel: string) => {
    updateState((prev) => ({
      ...prev,
      auditEvents: appendAudit(prev, 'RECORD', record.uuid, 'PDF_EXPORTED', {
        paperSize,
        pdfType,
        pdfLang,
        includeTechNotes,
        channel,
      }),
    }));
  };

  const buildPdfFileName = () =>
    `${record.recordId}_${pdfType === 'INTAKE' ? 'Intake' : 'Receipt'}_${paperSize}.pdf`;

  const handlePrint = () => {
    logPdfExportAudit('PRINT');
    window.print();
    showToast(
      settings.language === 'ar'
        ? 'تم تسجيل تصدير الإيصال في سجل النشاط'
        : 'Receipt export logged'
    );
  };

  const handleDownloadOrSharePdf = async (preferShare: boolean) => {
    if (exportBusy) return;
    setExportBusy(preferShare ? 'SHARE' : 'DOWNLOAD');
    try {
      const blob = await generateReceiptPdfBlob({
        record,
        payments: livePayments,
        settings,
        paperSize,
        pdfType,
        pdfLang,
        includeTechNotes,
      });
      const fileName = buildPdfFileName();
      const outcome = await shareOrDownloadFile(blob, fileName, 'application/pdf', {
        preferShare,
        title: `${record.recordId} — ${settings.shopName}`,
      });
      logPdfExportAudit(outcome);
      showToast(
        outcome === 'SHARED'
          ? settings.language === 'ar'
            ? 'تمت مشاركة ملف PDF بنجاح'
            : 'PDF shared'
          : settings.language === 'ar'
          ? 'تم تنزيل ملف PDF بنجاح'
          : 'PDF downloaded'
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        showToast(
          settings.language === 'ar'
            ? 'تعذّر إنشاء ملف PDF'
            : 'Failed to generate PDF'
        );
      }
    } finally {
      setExportBusy(null);
    }
  };

  const handleSaveToDrive = async () => {
    if (exportBusy) return;
    if (!driveHasActiveSession) {
      showToast(
        settings.language === 'ar'
          ? 'يرجى تسجيل الدخول إلى Google Drive أولاً'
          : 'Please sign in to Google Drive first'
      );
      return;
    }
    setExportBusy('DRIVE');
    try {
      const blob = await generateReceiptPdfBlob({
        record,
        payments: livePayments,
        settings,
        paperSize,
        pdfType,
        pdfLang,
        includeTechNotes,
      });
      const fileName = buildPdfFileName();
      const ok = await saveGeneratedPdfToDrive(record, fileName, blob);
      if (ok) {
        logPdfExportAudit('DRIVE');
        showToast(
          settings.language === 'ar'
            ? 'تم حفظ الإيصال على Google Drive بنجاح'
            : 'PDF saved to Google Drive'
        );
      }
    } finally {
      setExportBusy(null);
    }
  };

  const widthClass =
    paperSize === 'ROLL_80'
      ? 'max-w-[320px] text-[11px]'
      : paperSize === 'A5'
      ? 'max-w-[560px] text-xs'
      : 'max-w-[780px] text-sm';

  const isAr = pdfLang === 'AR' || pdfLang === 'BILINGUAL';
  const isEn = pdfLang === 'EN' || pdfLang === 'BILINGUAL';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={strings.printReceipt}
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] print-only-sheet">
        {/* Controls Toolbar (hidden during print) */}
        <div className="no-print px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Paper Size"
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as PdfPaperSize)}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="A4">A4</option>
              <option value="A5">A5</option>
              <option value="ROLL_80">80mm Roll</option>
            </select>
            <select
              aria-label="Receipt Type"
              value={pdfType}
              onChange={(e) => setPdfType(e.target.value as PdfType)}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="INTAKE">
                {settings.language === 'ar' ? 'إيصال استلام' : 'Intake Acknowledgement'}
              </option>
              <option value="FINAL">
                {settings.language === 'ar' ? 'فاتورة نهائية' : 'Final Invoice'}
              </option>
            </select>
            <select
              aria-label="Receipt Language"
              value={pdfLang}
              onChange={(e) => setPdfLang(e.target.value as PdfLanguage)}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="AR">العربية</option>
              <option value="EN">English</option>
              <option value="BILINGUAL">ثنائي اللغة / Bilingual</option>
            </select>
            <label className="inline-flex items-center gap-1.5 px-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTechNotes}
                onChange={(e) => setIncludeTechNotes(e.target.checked)}
              />
              <span>
                {settings.language === 'ar' ? 'ملاحظات الفني' : 'Tech notes'}
              </span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleDownloadOrSharePdf(false)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{strings.downloadPdf}</span>
            </button>
            <button
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleDownloadOrSharePdf(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Share2 className="w-4 h-4" />
              <span>{strings.sharePdf}</span>
            </button>
            <button
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleSaveToDrive()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-950 text-sky-700 dark:text-sky-300 text-xs font-semibold hover:bg-sky-50 dark:hover:bg-sky-950/30 disabled:opacity-50"
            >
              <UploadCloud className="w-4 h-4" />
              <span>{strings.savePdfToDrive}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-xs font-semibold"
            >
              <Printer className="w-4 h-4" />
              <span>{settings.language === 'ar' ? 'طباعة' : 'Print'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={strings.close}
              className="p-2 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Sheet */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-100 dark:bg-slate-950">
          <div
            dir={pdfLang === 'EN' ? 'ltr' : 'rtl'}
            className={`mx-auto bg-white text-slate-900 p-6 rounded-lg shadow-sm border border-slate-200 space-y-4 ${widthClass}`}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-300 pb-4">
              <div className="flex items-center gap-3">
                {settings.shopLogoDataUrl && (
                  <img
                    src={settings.shopLogoDataUrl}
                    alt={settings.shopName}
                    className="w-12 h-12 rounded object-cover border border-slate-200"
                  />
                )}
                <div>
                  <h2 className="text-base font-bold">{settings.shopName}</h2>
                  <p className="text-xs text-slate-600">{settings.shopAddress}</p>
                  <p className="text-xs text-slate-600 ltr-run">{settings.shopPhones}</p>
                </div>
              </div>
              <div className="text-end flex flex-col items-end gap-1">
                <span className="font-mono-num font-bold text-base ltr-run">{record.recordId}</span>
                <span className="text-xs text-slate-600">
                  {pdfType === 'INTAKE'
                    ? isAr && isEn
                      ? 'إيصال استلام / Intake Receipt'
                      : isAr
                      ? 'إيصال استلام'
                      : 'Intake Receipt'
                    : isAr && isEn
                    ? 'فاتورة صيانة / Final Invoice'
                    : isAr
                    ? 'فاتورة صيانة'
                    : 'Final Invoice'}
                </span>
                {qrDataUrl && <img src={qrDataUrl} alt="QR Code" className="w-16 h-16 mt-1" />}
              </div>
            </div>

            {/* Customer & Device */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-b border-slate-200 pb-3">
              <div className="space-y-1">
                <p>
                  <strong>{isAr ? 'العميل' : 'Customer'}:</strong> {record.customerName}
                </p>
                <p>
                  <strong>{isAr ? 'الهاتف' : 'Phone'}:</strong>{' '}
                  <span className="ltr-run font-mono-num">{record.phone1}</span>
                </p>
                <p>
                  <strong>{isAr ? 'تاريخ الاستلام' : 'Received'}:</strong>{' '}
                  <span className="ltr-run font-mono-num">
                    {formatInstantDisplay(record.receivedAt, settings.timeZone, settings.numerals)}
                  </span>
                </p>
              </div>
              <div className="space-y-1">
                <p>
                  <strong>{isAr ? 'الجهاز' : 'Device'}:</strong> {record.deviceType}{' '}
                  {record.deviceBrand} {record.deviceModel}
                </p>
                {record.deviceSerial && (
                  <p>
                    <strong>{isAr ? 'السيريال' : 'Serial'}:</strong>{' '}
                    <span className="ltr-run font-mono-num">{record.deviceSerial}</span>
                  </p>
                )}
                {record.accessories && (
                  <p>
                    <strong>{isAr ? 'المشتملات' : 'Accessories'}:</strong> {record.accessories}
                  </p>
                )}
              </div>
            </div>

            {record.intakeCondition && (
              <p className="text-xs">
                <strong>{isAr ? 'الحالة عند الاستلام' : 'Intake Condition'}:</strong>{' '}
                {record.intakeCondition}
              </p>
            )}
            {record.faultType && (
              <p className="text-xs">
                <strong>{isAr ? 'العطل' : 'Fault'}:</strong> {record.faultType}
              </p>
            )}
            {pdfType === 'FINAL' && record.repairDescription && (
              <p className="text-xs">
                <strong>{isAr ? 'وصف الإصلاح' : 'Repair Description'}:</strong>{' '}
                {record.repairDescription}
              </p>
            )}
            {includeTechNotes && record.technicianNotes && (
              <p className="text-xs bg-slate-50 p-2 rounded border border-slate-200">
                <strong>{isAr ? 'ملاحظات فنية' : 'Tech Notes'}:</strong> {record.technicianNotes}
              </p>
            )}

            {/* Line items */}
            {(() => {
              const liveLineItems = record.lineItems.filter((li) => !li.deletedAt);
              return liveLineItems.length > 0 ? (
              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 p-1.5 text-start">
                      {isAr ? 'البند' : 'Item'}
                    </th>
                    <th className="border border-slate-300 p-1.5 text-center">
                      {isAr ? 'الكمية' : 'Qty'}
                    </th>
                    <th className="border border-slate-300 p-1.5 text-end">
                      {isAr ? 'السعر' : 'Unit'}
                    </th>
                    <th className="border border-slate-300 p-1.5 text-end">
                      {isAr ? 'الإجمالي' : 'Total'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {liveLineItems.map((li) => (
                    <tr key={li.uuid}>
                      <td className="border border-slate-300 p-1.5">{li.name}</td>
                      <td className="border border-slate-300 p-1.5 text-center font-mono-num">
                        {formatDigitsForDisplay(li.quantity, settings.numerals)}
                      </td>
                      <td className="border border-slate-300 p-1.5 text-end font-mono-num">
                        <MoneyText
                          amount={li.unitPrice}
                          currency={settings.currency}
                          numerals={settings.numerals}
                        />
                      </td>
                      <td className="border border-slate-300 p-1.5 text-end font-mono-num">
                        <MoneyText
                          amount={computeLineItemTotal(li.unitPrice, li.quantity)}
                          currency={settings.currency}
                          numerals={settings.numerals}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              ) : null;
            })()}

            {/* Totals & Payments */}
            <div className="border-t border-slate-300 pt-3 space-y-1 text-xs">
              {record.adjustment !== 0 && (
                <div className="flex justify-between">
                  <span>
                    {isAr ? 'تعديل / خصم' : 'Adjustment'} ({record.adjustmentNote})
                  </span>
                  <MoneyText
                    amount={record.adjustment}
                    currency={settings.currency}
                    numerals={settings.numerals}
                  />
                </div>
              )}
              <div className="flex justify-between font-bold text-sm">
                <span>{isAr ? 'المطلوب النهائي' : 'Final Required'}</span>
                {record.finalRequiredPrice !== null ? (
                  <MoneyText
                    amount={record.finalRequiredPrice}
                    currency={settings.currency}
                    numerals={settings.numerals}
                  />
                ) : (
                  <span className="font-mono-num">{getPaymentStateLabel('UNPRICED', strings)}</span>
                )}
              </div>
              <div className="flex justify-between">
                <span>{isAr ? 'المدفوع' : 'Paid'}</span>
                <MoneyText
                  amount={paidTotal}
                  currency={settings.currency}
                  numerals={settings.numerals}
                />
              </div>
              {remaining !== null && (
                <div className="flex justify-between font-semibold">
                  <span>{isAr ? 'المتبقي' : 'Remaining'}</span>
                  <MoneyText
                    amount={remaining}
                    currency={settings.currency}
                    numerals={settings.numerals}
                  />
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>{isAr ? 'الحالة' : 'Status'}</span>
                <span>
                  {getStatusLabel(record.status, strings)} · {getPaymentStateLabel(payState, strings)}
                </span>
              </div>
              {collectors.length > 0 && (
                <p className="text-slate-600">
                  {isAr ? 'المستلمون' : 'Collectors'}: {collectors.join('، ')}
                </p>
              )}
              {record.varianceNote && (
                <p className="text-slate-600">
                  {isAr ? 'ملاحظة فرق الدفع' : 'Variance note'}: {record.varianceNote}
                </p>
              )}
            </div>

            {/* Payments table */}
            {livePayments.length > 0 && (
              <div className="text-[11px] space-y-1">
                <p className="font-semibold">{isAr ? 'تفاصيل الدفعات' : 'Payments'}</p>
                {livePayments.map((p) => (
                  <div key={p.uuid} className="flex justify-between border-b border-slate-100 py-0.5">
                    <span>
                      {p.type === 'REFUND' ? (isAr ? 'مرتجع' : 'Refund') : isAr ? 'دفعة' : 'Payment'} ·{' '}
                      {getPaymentMethodLabel(p.method, pdfLang === 'EN' ? 'en' : 'ar')} ·{' '}
                      {p.receivedByName}
                    </span>
                    <MoneyText
                      amount={p.amount}
                      currency={settings.currency}
                      numerals={settings.numerals}
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Media filename summary (no customer data, names & counts only) */}
            {(() => {
              const liveMedia = media.filter((m) => !m.deletedAt);
              return liveMedia.length > 0 ? (
                <p className="text-[11px] text-slate-500">
                  {isAr ? 'ملخص المرفقات' : 'Media summary'}: {liveMedia.length} (
                  {liveMedia.map((m) => m.slot).join(', ')})
                </p>
              ) : null;
            })()}

            {/* Warranty & Terms */}
            {(record.isWarranty || record.warrantyDays) && (
              <p className="text-xs border-t border-slate-200 pt-2">
                <strong>{isAr ? 'الضمان' : 'Warranty'}:</strong>{' '}
                {record.warrantyDays ? `${record.warrantyDays} يوم` : ''} {record.warrantyNote}
              </p>
            )}
            <p className="text-[11px] text-slate-600 border-t border-slate-200 pt-2">
              {settings.receiptTerms}
            </p>
            <p className="text-xs font-medium pt-4 text-center">{settings.signatureLines}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
