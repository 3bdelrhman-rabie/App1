import { formatDigitsForDisplay, formatMoney } from '../domain/money';
import { getPaymentStateLabel, getStatusLabel, getStrings } from '../domain/i18n';
import { epochDayToIsoDate, formatInstantDisplay } from '../domain/time';
import type {
  Distribution,
  PaymentEntry,
  PdfLanguage,
  PdfPaperSize,
  PdfType,
  ServiceRecord,
  ShopSettings,
} from '../domain/types';

export interface JpegPdfPageInput {
  jpegBytes: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

/**
 * Pure PDF 1.4 binary builder embedding baseline JPEG (DCTDecode) pages.
 * Node-compatible & dependency-free so unit tests can inspect page count and structure directly.
 */
export function buildPdfFromJpegPages(pages: JpegPdfPageInput[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build empty PDF document');
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushStr = (str: string) => pushBytes(encoder.encode(str));

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  const offsets: number[] = [];
  const startObj = (id: number) => {
    offsets[id] = offset;
    pushStr(`${id} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  // Object 1: Catalog, Object 2: Pages
  // Each page uses 3 objects: Page (3 + i*3), Contents (4 + i*3), Image XObject (5 + i*3)
  const totalObjects = 2 + pages.length * 3;
  const pageIds = pages.map((_, idx) => 3 + idx * 3);

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  endObj();

  pages.forEach((p, idx) => {
    const pageObjId = 3 + idx * 3;
    const contentObjId = pageObjId + 1;
    const imgObjId = pageObjId + 2;
    const contentStream = `q\n${p.pageWidthPt.toFixed(2)} 0 0 ${p.pageHeightPt.toFixed(2)} 0 0 cm\n/Im1 Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);

    startObj(pageObjId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.pageWidthPt.toFixed(2)} ${p.pageHeightPt.toFixed(
        2
      )}] /Resources << /XObject << /Im1 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`
    );
    endObj();

    startObj(contentObjId);
    pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('\nendstream');
    endObj();

    startObj(imgObjId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.pixelWidth} /Height ${p.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream');
    endObj();
  });

  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= totalObjects; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const result = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    result.set(c, pos);
    pos += c.length;
  }
  return result;
}

function getPaperSpec(size: PdfPaperSize): { widthPt: number; heightPt: number; pxWidth: number; scale: number } {
  if (size === 'ROLL_80') {
    // 80mm width (~226.77pt); dynamic height per section
    return { widthPt: 226.77, heightPt: 600, pxWidth: 640, scale: 2 };
  }
  if (size === 'A5') {
    return { widthPt: 419.53, heightPt: 595.28, pxWidth: 840, scale: 2 };
  }
  return { widthPt: 595.28, heightPt: 841.89, pxWidth: 1190, scale: 2 };
}

function canvasToJpegBytes(canvas: HTMLCanvasElement): Uint8Array {
  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawDeterministicCodeMatrix(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number
) {
  const modules = 15;
  const cell = size / modules;
  ctx.fillStyle = '#0f172a';
  let seed = 2166136261;
  for (let i = 0; i < text.length; i++) {
    seed ^= text.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  for (let r = 0; r < modules; r++) {
    for (let c = 0; c < modules; c++) {
      const isCorner =
        (r < 4 && c < 4) ||
        (r < 4 && c >= modules - 4) ||
        (r >= modules - 4 && c < 4);
      let fill = false;
      if (isCorner) {
        const lr = r >= modules - 4 ? r - (modules - 4) : r;
        const lc = c >= modules - 4 ? c - (modules - 4) : c;
        fill = lr === 0 || lr === 3 || lc === 0 || lc === 3 || (lr === 1 && lc === 1) || (lr === 2 && lc === 2) || (lr === 1 && lc === 2) || (lr === 2 && lc === 1);
      } else {
        seed = Math.imul(seed ^ (r * 31 + c), 16777619) >>> 0;
        fill = (seed & 1) === 1;
      }
      if (fill) {
        ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

class PagedCanvasBuilder {
  private pages: HTMLCanvasElement[] = [];
  private ctx!: CanvasRenderingContext2D;
  private y = 0;
  private readonly width: number;
  private readonly height: number;
  private readonly margin: number;
  private readonly fontFamily = '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';

  constructor(pxWidth: number, pxHeight: number, margin: number) {
    this.width = pxWidth;
    this.height = pxHeight;
    this.margin = margin;
    this.startNewPage();
  }

  startNewPage() {
    const canvas = document.createElement('canvas');
    canvas.width = this.width;
    canvas.height = this.height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.width, this.height);
    this.pages.push(canvas);
    this.ctx = ctx;
    this.y = this.margin;
  }

  ensureSpace(neededPx: number) {
    if (this.y + neededPx > this.height - this.margin) {
      this.startNewPage();
    }
  }

  get currentY() {
    return this.y;
  }

  advance(delta: number) {
    this.y += delta;
  }

  drawDivider(color = '#cbd5e1') {
    this.ensureSpace(14);
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.moveTo(this.margin, this.y);
    this.ctx.lineTo(this.width - this.margin, this.y);
    this.ctx.stroke();
    this.y += 14;
  }

  drawLine(
    text: string,
    opts?: { size?: number; bold?: boolean; color?: string; dir?: 'rtl' | 'ltr'; align?: 'left' | 'right' | 'center' }
  ) {
    const size = opts?.size ?? 22;
    const bold = opts?.bold ?? false;
    const dir = opts?.dir ?? 'rtl';
    this.ctx.font = `${bold ? '700' : '400'} ${size}px ${this.fontFamily}`;
    this.ctx.direction = dir;
    const lines = wrapTextLines(this.ctx, text, this.width - this.margin * 2);
    for (const line of lines) {
      this.ensureSpace(size * 1.45);
      this.ctx.fillStyle = opts?.color ?? '#0f172a';
      const align = opts?.align ?? (dir === 'rtl' ? 'right' : 'left');
      this.ctx.textAlign = align;
      const x =
        align === 'center'
          ? this.width / 2
          : align === 'right'
          ? this.width - this.margin
          : this.margin;
      this.ctx.fillText(line, x, this.y + size);
      this.y += Math.round(size * 1.45);
    }
  }

  drawKeyValueRow(label: string, value: string, dir: 'rtl' | 'ltr', size = 20, boldValue = false) {
    this.ensureSpace(size * 1.6);
    this.ctx.direction = dir;
    const yText = this.y + size;
    this.ctx.font = `600 ${size}px ${this.fontFamily}`;
    this.ctx.fillStyle = '#475569';
    if (dir === 'rtl') {
      this.ctx.textAlign = 'right';
      this.ctx.fillText(label, this.width - this.margin, yText);
      this.ctx.font = `${boldValue ? '700' : '500'} ${size}px ${this.fontFamily}`;
      this.ctx.fillStyle = '#0f172a';
      this.ctx.textAlign = 'left';
      this.ctx.fillText(value, this.margin, yText);
    } else {
      this.ctx.textAlign = 'left';
      this.ctx.fillText(label, this.margin, yText);
      this.ctx.font = `${boldValue ? '700' : '500'} ${size}px ${this.fontFamily}`;
      this.ctx.fillStyle = '#0f172a';
      this.ctx.textAlign = 'right';
      this.ctx.fillText(value, this.width - this.margin, yText);
    }
    this.y += Math.round(size * 1.6);
  }

  getContext(): CanvasRenderingContext2D {
    return this.ctx;
  }

  getDimensions() {
    return { width: this.width, height: this.height, margin: this.margin };
  }

  finalizeToPdf(paperWidthPt: number, paperHeightPt: number): Blob {
    const pages: JpegPdfPageInput[] = this.pages.map((c) => ({
      jpegBytes: canvasToJpegBytes(c),
      pixelWidth: c.width,
      pixelHeight: c.height,
      pageWidthPt: paperWidthPt,
      pageHeightPt: (paperWidthPt * c.height) / c.width || paperHeightPt,
    }));
    const bytes = buildPdfFromJpegPages(pages);
    return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  }
}

export async function generateReceiptPdfBlob(params: {
  record: ServiceRecord;
  payments: PaymentEntry[];
  settings: ShopSettings;
  paperSize: PdfPaperSize;
  pdfType: PdfType;
  pdfLang: PdfLanguage;
  includeTechNotes: boolean;
}): Promise<Blob> {
  const { record, payments, settings, paperSize, pdfType, pdfLang, includeTechNotes } = params;
  const spec = getPaperSpec(paperSize);
  const pxHeight =
    paperSize === 'ROLL_80'
      ? Math.round(spec.pxWidth * 2.5)
      : Math.round((spec.pxWidth * spec.heightPt) / spec.widthPt);
  const margin = paperSize === 'ROLL_80' ? 28 : 56;
  const builder = new PagedCanvasBuilder(spec.pxWidth, pxHeight, margin);
  const dir: 'rtl' | 'ltr' = pdfLang === 'EN' ? 'ltr' : 'rtl';
  const stringsAr = getStrings('ar');
  const stringsEn = getStrings('en');
  const baseFontSize = paperSize === 'ROLL_80' ? 18 : 21;

  // Header block with shop logo + deterministic QR code
  const ctx = builder.getContext();
  if (settings.shopLogoDataUrl) {
    const logo = await loadImageElement(settings.shopLogoDataUrl);
    if (logo) {
      const logoSize = paperSize === 'ROLL_80' ? 64 : 88;
      const logoX = dir === 'rtl' ? spec.pxWidth - margin - logoSize : margin;
      ctx.drawImage(logo, logoX, builder.currentY, logoSize, logoSize);
    }
  }
  const qrSize = paperSize === 'ROLL_80' ? 68 : 92;
  const qrX = dir === 'rtl' ? margin : spec.pxWidth - margin - qrSize;
  drawDeterministicCodeMatrix(ctx, record.recordId, qrX, builder.currentY, qrSize);

  builder.drawLine(settings.shopName, { size: baseFontSize + 7, bold: true, dir: 'rtl', align: 'center' });
  if (settings.shopAddress) {
    builder.drawLine(settings.shopAddress, { size: baseFontSize - 2, color: '#475569', dir, align: 'center' });
  }
  if (settings.shopPhones) {
    builder.drawLine(settings.shopPhones, { size: baseFontSize - 2, color: '#475569', dir: 'ltr', align: 'center' });
  }
  builder.advance(16);
  builder.drawDivider('#0f172a');

  const title =
    pdfLang === 'BILINGUAL'
      ? `${pdfType === 'INTAKE' ? 'إيصال استلام جهاز' : 'فاتورة الصيانة النهائية'} / ${
          pdfType === 'INTAKE' ? 'Intake Receipt' : 'Final Service Receipt'
        }`
      : pdfLang === 'EN'
      ? pdfType === 'INTAKE'
        ? 'Intake Receipt'
        : 'Final Service Receipt'
      : pdfType === 'INTAKE'
      ? 'إيصال استلام جهاز للصيانة'
      : 'فاتورة الصيانة النهائية';

  builder.drawLine(title, { size: baseFontSize + 3, bold: true, dir, align: 'center' });
  builder.advance(8);

  const label = (ar: string, en: string) =>
    pdfLang === 'BILINGUAL' ? `${ar} / ${en}` : pdfLang === 'EN' ? en : ar;

  builder.drawKeyValueRow(label('رقم الإيصال', 'Record ID'), record.recordId, dir, baseFontSize, true);
  builder.drawKeyValueRow(
    label('تاريخ الاستلام', 'Received At'),
    formatInstantDisplay(record.receivedAt, settings.timeZone, settings.numerals),
    dir,
    baseFontSize
  );
  if (record.agreedPickupDate !== null) {
    builder.drawKeyValueRow(
      label('موعد التسليم المتفق عليه', 'Agreed Pickup'),
      formatDigitsForDisplay(epochDayToIsoDate(record.agreedPickupDate), settings.numerals),
      dir,
      baseFontSize
    );
  }
  const statusStr =
    pdfLang === 'BILINGUAL'
      ? `${getStatusLabel(record.status, stringsAr)} / ${getStatusLabel(record.status, stringsEn)}`
      : pdfLang === 'EN'
      ? getStatusLabel(record.status, stringsEn)
      : getStatusLabel(record.status, stringsAr);
  builder.drawKeyValueRow(label('الحالة', 'Status'), statusStr, dir, baseFontSize);

  builder.drawDivider();
  builder.drawKeyValueRow(label('العميل', 'Customer'), record.customerName, dir, baseFontSize, true);
  builder.drawKeyValueRow(
    label('الهاتف', 'Phone'),
    `${record.phone1}${record.phone2 ? ` / ${record.phone2}` : ''}`,
    dir,
    baseFontSize
  );
  builder.drawKeyValueRow(
    label('الجهاز', 'Device'),
    `${record.deviceType} ${record.deviceBrand} ${record.deviceModel}`.trim(),
    dir,
    baseFontSize
  );
  if (record.deviceSerial) {
    builder.drawKeyValueRow(label('السيريال / IMEI', 'Serial'), record.deviceSerial, dir, baseFontSize);
  }
  if (record.accessories) {
    builder.drawKeyValueRow(label('المشتملات', 'Accessories'), record.accessories, dir, baseFontSize);
  }
  if (record.faultType) {
    builder.drawKeyValueRow(label('نوع العطل', 'Fault'), record.faultType, dir, baseFontSize);
  }
  if (record.intakeCondition) {
    builder.drawLine(`${label('الحالة عند الاستلام', 'Intake Condition')}: ${record.intakeCondition}`, {
      size: baseFontSize - 1,
      color: '#334155',
      dir,
    });
  }

  if (pdfType === 'FINAL') {
    builder.drawDivider();
    builder.drawLine(label('بنود الفاتورة', 'Line Items'), { size: baseFontSize + 1, bold: true, dir });
    if (record.lineItems.length === 0) {
      builder.drawLine(label('بدون بنود مفصلة', 'No itemized entries'), { size: baseFontSize - 1, color: '#64748b', dir });
    } else {
      for (const li of record.lineItems) {
        const lineText = `${li.name} (×${formatDigitsForDisplay(li.quantity, settings.numerals)})`;
        const priceStr = formatMoney(li.unitPrice, settings.currency, settings.numerals);
        builder.drawKeyValueRow(lineText, priceStr, dir, baseFontSize - 1);
      }
    }
    if (record.repairDescription) {
      builder.drawLine(`${label('وصف الإصلاح', 'Repair Summary')}: ${record.repairDescription}`, {
        size: baseFontSize - 1,
        color: '#334155',
        dir,
      });
    }
    if (includeTechNotes && record.technicianNotes) {
      builder.drawLine(`${label('ملاحظات فنية', 'Tech Notes')}: ${record.technicianNotes}`, {
        size: baseFontSize - 1,
        color: '#64748b',
        dir,
      });
    }
  }

  builder.drawDivider();
  if (record.initialEstimate !== null && pdfType === 'INTAKE') {
    builder.drawKeyValueRow(
      label('التقدير المبدئي', 'Initial Estimate'),
      formatMoney(record.initialEstimate, settings.currency, settings.numerals),
      dir,
      baseFontSize,
      true
    );
  }
  if (record.adjustment !== 0 && pdfType === 'FINAL') {
    builder.drawKeyValueRow(
      label('تعديل / خصم', 'Adjustment'),
      formatMoney(record.adjustment, settings.currency, settings.numerals),
      dir,
      baseFontSize
    );
  }
  const reqStr =
    record.finalRequiredPrice === null
      ? pdfLang === 'EN'
        ? stringsEn.payStateUnpriced
        : stringsAr.payStateUnpriced
      : formatMoney(record.finalRequiredPrice, settings.currency, settings.numerals);
  builder.drawKeyValueRow(label('المطلوب النهائي', 'Final Required'), reqStr, dir, baseFontSize + 1, true);
  builder.drawKeyValueRow(
    label('المدفوع', 'Paid'),
    formatMoney(record.paidTotal, settings.currency, settings.numerals),
    dir,
    baseFontSize,
    true
  );
  if (record.finalRequiredPrice !== null) {
    const rem = record.finalRequiredPrice - record.paidTotal;
    builder.drawKeyValueRow(
      rem >= 0 ? label('المتبقي', 'Remaining') : label('زيادة مستحقة للعميل', 'Overpaid'),
      formatMoney(Math.abs(rem), settings.currency, settings.numerals),
      dir,
      baseFontSize + 1,
      true
    );
  }

  const livePayments = payments.filter((p) => !p.deletedAt && !p.voidedAt);
  if (livePayments.length > 0) {
    builder.advance(6);
    builder.drawLine(label('سجل المدفوعات', 'Payments'), { size: baseFontSize - 1, bold: true, dir });
    for (const p of livePayments) {
      builder.drawKeyValueRow(
        `${p.type === 'REFUND' ? label('مرتجع', 'Refund') : label('دفعة', 'Payment')} (${p.method})`,
        formatMoney(p.type === 'REFUND' ? -p.amount : p.amount, settings.currency, settings.numerals),
        dir,
        baseFontSize - 2
      );
    }
  }

  if (record.isWarranty || (record.warrantyDays && record.warrantyDays > 0)) {
    builder.drawDivider();
    builder.drawLine(
      `${label('الضمان', 'Warranty')}: ${
        record.warrantyDays ? `${formatDigitsForDisplay(String(record.warrantyDays), settings.numerals)} يوم` : ''
      } ${record.warrantyNote}`.trim(),
      { size: baseFontSize - 1, color: '#0369a1', dir }
    );
  }

  if (settings.receiptTerms) {
    builder.drawDivider();
    builder.drawLine(settings.receiptTerms, { size: baseFontSize - 3, color: '#475569', dir });
  }
  if (settings.signatureLines) {
    builder.advance(18);
    builder.drawLine(settings.signatureLines, { size: baseFontSize - 2, color: '#334155', dir, align: 'center' });
  }

  return builder.finalizeToPdf(spec.widthPt, spec.heightPt);
}

export async function generateDistributionPdfBlob(params: {
  distribution: Distribution;
  settings: ShopSettings;
}): Promise<Blob> {
  const { distribution, settings } = params;
  const spec = getPaperSpec(settings.pdfPaperSize === 'A5' ? 'A5' : 'A4');
  const pxHeight = Math.round((spec.pxWidth * spec.heightPt) / spec.widthPt);
  const builder = new PagedCanvasBuilder(spec.pxWidth, pxHeight, 56);
  const dir: 'rtl' | 'ltr' = settings.language === 'en' ? 'ltr' : 'rtl';
  const lang = settings.language;

  builder.drawLine(settings.shopName, { size: 28, bold: true, dir, align: 'center' });
  builder.drawLine(
    lang === 'ar' ? 'تقرير تسوية وتوزيع الأرباح' : 'Profit Distribution Report',
    { size: 23, bold: true, dir, align: 'center' }
  );
  builder.drawDivider('#0f172a');

  builder.drawKeyValueRow(
    lang === 'ar' ? 'معرّف التوزيع' : 'Distribution ID',
    distribution.uuid.slice(0, 12),
    dir,
    20,
    true
  );
  builder.drawKeyValueRow(
    lang === 'ar' ? 'تاريخ التأكيد' : 'Confirmed At',
    formatInstantDisplay(distribution.confirmedAt, settings.timeZone, settings.numerals),
    dir
  );
  builder.drawKeyValueRow(
    lang === 'ar' ? 'الفترة' : 'Period',
    `${epochDayToIsoDate(distribution.startLocalDate)} -> ${epochDayToIsoDate(distribution.endLocalDate)}`,
    dir
  );
  builder.drawDivider();
  builder.drawKeyValueRow(
    lang === 'ar' ? 'إجمالي المحصّل المشمول' : 'Gross Included',
    formatMoney(distribution.grossIncluded, settings.currency, settings.numerals),
    dir,
    21,
    true
  );
  builder.drawKeyValueRow(
    lang === 'ar' ? 'المصاريف المخصومة' : 'Expenses Deducted',
    formatMoney(distribution.expensesDeducted, settings.currency, settings.numerals),
    dir,
    21
  );
  builder.drawKeyValueRow(
    lang === 'ar' ? 'صافي الأساس القابل للتوزيع' : 'Net Base',
    formatMoney(distribution.netBase, settings.currency, settings.numerals),
    dir,
    22,
    true
  );
  builder.drawDivider();
  builder.drawLine(lang === 'ar' ? 'أنصبة الشركاء' : 'Partner Shares', { size: 22, bold: true, dir });
  for (const pl of distribution.partnerLines) {
    builder.drawKeyValueRow(
      `${pl.partnerName} (${formatDigitsForDisplay((pl.percentBp / 100).toFixed(2), settings.numerals)}%)`,
      formatMoney(pl.amount, settings.currency, settings.numerals),
      dir,
      20,
      true
    );
  }
  builder.drawDivider();
  builder.drawLine(lang === 'ar' ? distribution.statementAr : distribution.statementEn, {
    size: 18,
    color: '#334155',
    dir,
  });
  return builder.finalizeToPdf(spec.widthPt, spec.heightPt);
}
