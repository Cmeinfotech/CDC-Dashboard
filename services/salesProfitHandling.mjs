export const DEFAULT_HANDLING_RATE = 2;
export const HANDLING_RATE_PARAM = 'handlingPerUnit';
export const COGS_RATE_PARAM = 'estimatedCogsPercent';

export function parseCogsPercent(value) {
  const rate = parseHandlingRate(value);
  return rate !== null && rate <= 100 ? rate : null;
}

export function parseHandlingRate(value) {
  if (typeof value !== 'string' || !/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(value.trim())) return null;
  const rate = Number(value);
  return Number.isSafeInteger(Math.round(rate * 100)) ? rate : null;
}

export function formatHandlingRate(rate) {
  return rate.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 });
}
