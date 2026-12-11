import type { CurrencyConfig, LineItem, NumeralsMode, PaymentEntry, PaymentState, ServiceRecord } from './types';

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function normalizeDigitsToAscii(input: string): string {
  let out = '';
  for (const ch of input) {
    const arIdx = ARABIC_INDIC_DIGITS.indexOf(ch);
    if (arIdx !== -1) {
      out += String(arIdx);
      continue;
    }
    const faIdx = PERSIAN_DIGITS.indexOf(ch);
    if (faIdx !== -1) {
      out += String(faIdx);
      continue;
    }
    out += ch;
  }
  return out;
}

export function formatDigitsForDisplay(text: string, mode: NumeralsMode): string {
  if (mode !== 'ARABIC_INDIC') return text;
  return text.replace(/[0-9]/g, (d) => ARABIC_INDIC_DIGITS[Number(d)] ?? d);
}

/**
 * Parses Western, Arabic-Indic (٠-٩), Persian (۰-۹) digits and Arabic separators (٫ decimal, ٬ thousands)
 * into integer minor units. Never throws on user input; returns null if invalid.
 */
export function parseMoneyInput(
  raw: string,
  decimals: 0 | 1 | 2 | 3,
  allowNegative = false
): number | null {
  if (typeof raw !== 'string') return null;
  let cleaned = normalizeDigitsToAscii(raw).trim();
  if (!cleaned) return null;

  // Strip spaces and Arabic/Western thousands separators
  cleaned = cleaned.replace(/[\s,٬]/g, '');
  // Replace Arabic decimal separator with '.'
  cleaned = cleaned.replace(/٫/g, '.');

  let negative = false;
  if (cleaned.startsWith('-') || cleaned.startsWith('−')) {
    if (!allowNegative) return null;
    negative = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  if (!/^\d+(\.\d*)?$/.test(cleaned) && !/^\.\d+$/.test(cleaned)) {
    return null;
  }

  const parts = cleaned.split('.');
  const wholeStr = parts[0] || '0';
  const fracStr = parts[1] || '';

  if (fracStr.length > decimals && decimals === 0 && Number(fracStr) !== 0) {
    // Round or reject? Let's accept up to 3 decimal digits and round HALF_UP to currency decimals
  }

  const scale = 10 ** decimals;
  const whole = Number(wholeStr);
  if (!Number.isSafeInteger(whole)) return null;

  // Compute fractional minor units with HALF_UP rounding
  const padded = fracStr.padEnd(decimals + 1, '0');
  const mainFracStr = decimals > 0 ? padded.slice(0, decimals) : '0';
  const nextDigit = Number(padded[decimals] ?? '0');

  let minor = whole * scale + Number(mainFracStr);
  if (nextDigit >= 5) {
    minor += 1;
  }

  if (!Number.isSafeInteger(minor)) return null;
  const signed = negative ? -minor : minor;
  return Object.is(signed, -0) ? 0 : signed;
}

/**
 * Parses decimal quantity string (e.g., "1", "2.5", "١٫٥") cleanly.
 */
export function parseDecimalQuantity(raw: string): string | null {
  let cleaned = normalizeDigitsToAscii(raw).trim().replace(/[\s,٬]/g, '').replace(/٫/g, '.');
  if (!cleaned) return null;
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return cleaned;
}

/**
 * Computes unitPrice (integer minor units) * quantity (decimal string) with HALF_UP rounding to integer minor units.
 */
export function computeLineItemTotal(unitPrice: number, quantityStr: string): number {
  const safePrice = Math.trunc(unitPrice);
  const cleaned = normalizeDigitsToAscii(quantityStr).trim().replace(/٫/g, '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return 0;

  const [wholePart, fracPart = ''] = cleaned.split('.');
  const fracScale = 10 ** fracPart.length;
  const qtyScaled = BigInt(wholePart) * BigInt(fracScale) + BigInt(fracPart || '0');
  const priceBig = BigInt(safePrice);
  const scaleBig = BigInt(fracScale);

  const product = priceBig * qtyScaled;
  const absProduct = product < 0n ? -product : product;
  const quotient = absProduct / scaleBig;
  const remainder = absProduct % scaleBig;
  const rounded = remainder * 2n >= scaleBig ? quotient + 1n : quotient;
  const result = product < 0n ? -Number(rounded) : Number(rounded);
  return Object.is(result, -0) ? 0 : result;
}

export interface MoneyParts {
  isNegative: boolean;
  numeric: string;
  symbol: string;
  symbolPosition: CurrencyConfig['symbolPosition'];
}

export function formatMoneyParts(
  minorUnits: number,
  currency: CurrencyConfig,
  numerals: NumeralsMode = 'WESTERN',
  includeSymbol = true
): MoneyParts {
  const negative = minorUnits < 0;
  const abs = Math.abs(Math.trunc(minorUnits));
  const scale = 10 ** currency.decimals;
  const whole = Math.floor(abs / scale);
  const frac = abs % scale;

  const wholeFormatted = whole.toLocaleString('en-US');
  const numStr =
    currency.decimals > 0
      ? `${wholeFormatted}.${String(frac).padStart(currency.decimals, '0')}`
      : wholeFormatted;

  const sign = negative ? '-' : '';
  const numeric = formatDigitsForDisplay(`${sign}${numStr}`, numerals);
  return {
    isNegative: negative,
    numeric,
    symbol: includeSymbol ? currency.symbol : '',
    symbolPosition: currency.symbolPosition,
  };
}

export function formatMoney(
  minorUnits: number,
  currency: CurrencyConfig,
  numerals: NumeralsMode = 'WESTERN',
  includeSymbol = true
): string {
  const parts = formatMoneyParts(minorUnits, currency, numerals, includeSymbol);
  if (!parts.symbol) return parts.numeric;
  return parts.symbolPosition === 'BEFORE'
    ? `${parts.symbol} ${parts.numeric}`
    : `${parts.numeric} ${parts.symbol}`;
}

export function formatMinorToInput(
  minorUnits: number,
  decimals: 0 | 1 | 2 | 3
): string {
  const negative = minorUnits < 0;
  const abs = Math.abs(Math.trunc(minorUnits));
  const scale = 10 ** decimals;
  const whole = Math.floor(abs / scale);
  const frac = abs % scale;
  const sign = negative ? '-' : '';
  if (decimals === 0) return `${sign}${whole}`;
  // Trim trailing zeroes only if fractional part isn't needed? Keeping fixed decimals is clearer for editing currency
  return `${sign}${whole}.${String(frac).padStart(decimals, '0')}`;
}

/**
 * Parses percentage string like "33.33" into basis points (3333). 100% = 10000 bp.
 */
export function parsePercentToBasisPoints(raw: string): number | null {
  const cleaned = normalizeDigitsToAscii(raw).trim().replace(/[\s,٬%]/g, '').replace(/٫/g, '.');
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [w, f = ''] = cleaned.split('.');
  const bp = Number(w) * 100 + Number(f.padEnd(2, '0'));
  if (!Number.isSafeInteger(bp) || bp < 0 || bp > 10000) return null;
  return bp;
}

export function formatBasisPoints(bp: number, numerals: NumeralsMode = 'WESTERN'): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  const str = `${whole}.${String(frac).padStart(2, '0')}%`;
  return formatDigitsForDisplay(str, numerals);
}

export function computeRecordPricing(
  lineItems: Pick<LineItem, 'unitPrice' | 'quantity'>[],
  adjustment: number,
  hasExplicitPrice: boolean
): { linesSum: number; finalRequiredPrice: number | null } {
  const linesSum = lineItems.reduce(
    (sum, item) => sum + computeLineItemTotal(item.unitPrice, item.quantity),
    0
  );
  if (lineItems.length === 0 && adjustment === 0 && !hasExplicitPrice) {
    return { linesSum: 0, finalRequiredPrice: null };
  }
  return {
    linesSum,
    finalRequiredPrice: linesSum + Math.trunc(adjustment),
  };
}

export function computePaidTotal(payments: PaymentEntry[], recordUuid: string): number {
  let sum = 0;
  for (const p of payments) {
    if (p.recordUuid !== recordUuid || p.deletedAt !== null || p.voidedAt !== null) {
      continue;
    }
    sum += p.type === 'PAYMENT' ? p.amount : -p.amount;
  }
  return sum;
}

export function computePaymentState(
  finalRequiredPrice: number | null,
  paidTotal: number
): PaymentState {
  if (finalRequiredPrice === null) return 'UNPRICED';
  const remaining = finalRequiredPrice - paidTotal;
  if (remaining < 0) return 'OVERPAID';
  if (remaining === 0) return 'PAID';
  if (paidTotal <= 0) return 'UNPAID';
  return 'PARTIAL';
}

export function isRecordOverdue(record: ServiceRecord, todayLocalDate: number): boolean {
  if (record.deletedAt !== null) return false;
  if (record.status === 'DELIVERED' || record.status === 'CANCELLED') return false;
  if (record.agreedPickupDate === null) return false;
  return record.agreedPickupDate < todayLocalDate;
}
