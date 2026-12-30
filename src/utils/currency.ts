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
