const dayMs = 86_400_000;
const dateOnly = value => String(value || '').slice(0, 10);

export function salesProfitShipmentStatus(report, endDate) {
  const first = dateOnly(report?.coverageStart || report?.start);
  const last = dateOnly(report?.coverageEnd || report?.end);
  const asOf = endDate || last;
  const end = Date.parse(asOf);
  if (!first || !last || !Number.isFinite(end) || asOf < first || asOf > last || !Array.isArray(report?.rows)) return null;

  const days = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(end - offset * dayMs).toISOString().slice(0, 10);
    return { date, covered: date >= first };
  });
  const orders = new Map();
  for (const row of report.rows) {
    if (row['sales-channel'] !== 'Amazon.com') continue;
    const orderId = row['amazon-order-id'];
    const date = dateOnly(row['purchase-date']);
    const age = (end - Date.parse(date)) / dayMs;
    if (!orderId || orders.has(orderId) || !Number.isInteger(age) || age < 0 || age >= 7) continue;
    const status = String(row['order-status'] || '').trim();
    const group = /^(pending(?:availability)?|unshipped|partially[ -]?shipped)$/i.test(status)
      ? 'pending'
      : /^shipped(?:\s|$)/i.test(status) ? 'shipped' : null;
    if (group) orders.set(orderId, {
      orderId, date, age, status, group,
      fulfillmentChannel: String(row['fulfillment-channel'] || '').trim(),
    });
  }
  return { asOf, days, orders: [...orders.values()].sort((a, b) => b.age - a.age || a.orderId.localeCompare(b.orderId)) };
}
