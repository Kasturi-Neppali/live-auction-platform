/** All money is stored as integer paise (1 INR = 100 paise). */
export const MAX_PAISE = 100_000_000_00; // ₹10 crore cap keeps arithmetic far from float limits.

export function isValidPaise(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_PAISE;
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

export function formatINR(paise: number): string {
  return inr.format(paise / 100);
}
