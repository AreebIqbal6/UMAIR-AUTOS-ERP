import { toWords } from 'number-to-words';

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  if (safe < 0) return `-Rs ${Math.abs(safe).toLocaleString('en-US')}`;
  return `Rs ${safe.toLocaleString('en-US')}`;
}

export function amountToWordsPkr(amount: number): string {
  const whole = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  if (whole === 0) return 'ZERO RUPEES ONLY';
  return `${toWords(whole).toUpperCase()} RUPEES ONLY`;
}

/**
 * Formats a human-readable amount in words with Pakistani Lakh/Crore shorthand
 * under price/money inputs to catch extra-zero entry mistakes immediately.
 */
export function formatAmountInWordsReadable(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const whole = Math.round(amount);
  if (whole <= 0) return '';
  if (whole > 1_000_000_000_000) {
    return 'Amount too large — please recheck digits';
  }
  const titleWords = toWords(whole)
    .split(/(\s|-)/)
    .map((part) => (part === ' ' || part === '-' ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join('');

  if (whole >= 10_000_000) {
    const crore = (whole / 10_000_000).toFixed(2).replace(/\.00$/, '');
    return `${titleWords} Rupees (${crore} Crore)`;
  }
  if (whole >= 100_000) {
    const lakh = (whole / 100_000).toFixed(2).replace(/\.00$/, '');
    return `${titleWords} Rupees (${lakh} Lakh)`;
  }
  return `${titleWords} Rupees`;
}
