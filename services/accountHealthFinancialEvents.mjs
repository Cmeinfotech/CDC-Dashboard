export function claimsCacheName(startDate, endDate) {
  return startDate || endDate ? `account-health-claims_${startDate}_${endDate}` : 'account-health-claims';
}

function amountFor(event) {
    const lines = [
        ...(event.OrderChargeAdjustmentList ?? []).map(charge => charge.ChargeAmount),
        ...(event.ShipmentItemAdjustmentList ?? []).flatMap(item => (item.ItemChargeAdjustmentList ?? []).map(charge => charge.ChargeAmount)),
    ].filter((amount) => typeof amount?.CurrencyAmount === 'number' && Boolean(amount.CurrencyCode));
    const currencies = [...new Set(lines.map(line => line.CurrencyCode))];
    if (!lines.length || currencies.length !== 1)
        return { amount: null, currency: currencies.length ? 'Mixed currencies' : null };
    return { amount: Math.abs(lines.reduce((sum, line) => sum + line.CurrencyAmount, 0)), currency: currencies[0] };
}
export function toFinancialEvent(event) {
    const amount = amountFor(event);
    return { dateFiled: event.PostedDate ?? null, orderId: event.AmazonOrderId ?? null, amount: amount.amount, currency: amount.currency };
}

export function claimsFromSavedFinance(finance, startDate, endDate) {
  if (!startDate || !endDate || finance?.marketplaceId !== 'ATVPDKIKX0DER'
    || finance.source !== 'Amazon Finances v0 (authorized fallback)' || !Array.isArray(finance.rawEvents)) return null;
  const from = Date.parse(startDate);
  const until = Date.parse(endDate) + 86_400_000;
  if (!(Date.parse(finance.start) <= from && Date.parse(finance.end) >= until
    && Date.parse(finance.pulledAt) >= until + 2 * 86_400_000)) return null;

  const events = [], chargebacks = [];
  for (const { type, event } of finance.rawEvents) {
    if (type !== 'GuaranteeClaimEventList' && type !== 'ChargebackEventList') continue;
    const posted = Date.parse(event?.PostedDate);
    if (!Number.isFinite(posted)) return null;
    if (posted < from || posted >= until) continue;
    (type === 'GuaranteeClaimEventList' ? events : chargebacks).push(toFinancialEvent(event));
  }
  for (const rows of [events, chargebacks]) rows.sort((a, b) => b.dateFiled.localeCompare(a.dateFiled));
  return { available: true, events, chargebacks, capturedAt: finance.pulledAt, reportingRange: { startDate, endDate }, source: 'Saved SP-API Finances v0 · GuaranteeClaimEventList' };
}

export function withSavedChargebacks(claims, finance) {
  if (Array.isArray(claims?.chargebacks) || !Array.isArray(finance?.rawEvents) || finance.marketplaceId !== 'ATVPDKIKX0DER') return claims;
  const chargebacks = finance.rawEvents
    .filter(({ type, event }) => type === 'ChargebackEventList' && event?.MarketplaceName === 'Amazon.com')
    .map(({ event }) => toFinancialEvent(event));
  return {
    ...(claims || { available: false, events: [] }),
    chargebacks,
    chargebackPartial: true,
    chargebackRange: { startDate: finance.start?.slice(0, 10), endDate: finance.end?.slice(0, 10) },
  };
}
