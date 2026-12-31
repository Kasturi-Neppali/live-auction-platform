/** All amounts travel as integer paise. These helpers are the only place that converts. */
const full = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const withPaise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });

/** ₹1,23,456 (Indian digit grouping). Shows paise only when the amount has them. */
export function formatINR(paise: number): string {
  return paise % 100 === 0 ? full.format(paise / 100) : withPaise.format(paise / 100);
}

/** ₹1.2L / ₹3.4Cr for chart axes. */
export function formatINRCompact(paise: number): string {
  return compact.format(paise / 100);
}

export const rupeesToPaise = (rupees: number) => Math.round(rupees * 100);
export const paiseToRupees = (paise: number) => paise / 100;

/** Parses user input like "1,25,000" or "125000.50" into paise; null if invalid. */
export function parseRupeeInput(value: string): number | null {
  const cleaned = value.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const paise = Math.round(Number(cleaned) * 100);
  return Number.isSafeInteger(paise) ? paise : null;
}
