import React from 'react';
import { formatAmountInWordsReadable } from '../utils/currency';

interface AmountInWordsHintProps {
  value: string | number;
  className?: string;
  prefix?: string;
}

export const AmountInWordsHint: React.FC<AmountInWordsHintProps> = ({
  value,
  className = '',
  prefix,
}) => {
  const numeric = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
  const words = formatAmountInWordsReadable(numeric);
  if (!words) return null;

  return (
    <div
      aria-live="polite"
      className={`text-[10.5px] font-medium text-[var(--brand-crimson)] mt-0.5 leading-snug ${className}`.trim()}
    >
      {prefix ? `${prefix}: ` : ''}
      {words}
    </div>
  );
};
