import React from 'react';
import { formatMoneyParts } from '../domain/money';
import type { CurrencyConfig, NumeralsMode } from '../domain/types';

export const MoneyText: React.FC<{
  amount: number;
  currency: CurrencyConfig;
  numerals: NumeralsMode;
  includeSymbol?: boolean;
  className?: string;
}> = ({ amount, currency, numerals, includeSymbol = true, className = '' }) => {
  const parts = formatMoneyParts(amount, currency, numerals, includeSymbol);

  return (
    <span className={`inline-flex items-baseline gap-1 font-mono-num ${className}`.trim()}>
      {parts.symbol && parts.symbolPosition === 'BEFORE' && <span>{parts.symbol}</span>}
      <bdi dir="ltr">{parts.numeric}</bdi>
      {parts.symbol && parts.symbolPosition === 'AFTER' && <span>{parts.symbol}</span>}
    </span>
  );
};
