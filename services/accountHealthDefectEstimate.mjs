export function accountHealthOdrRange(snapshot) {
  const metrics = snapshot?.performanceMetrics?.find(item => item.marketplaceId === snapshot.marketplaceId)?.metrics;
  const odr = metrics?.find(item => item.category === 'orderDefectRate')?.value;
  const windows = [odr?.afn?.reportingDateRange, odr?.mfn?.reportingDateRange].filter(Boolean);
  const starts = windows.map(window => window.reportingDateFrom?.slice(0, 10)).filter(Boolean).sort();
  const ends = windows.map(window => window.reportingDateTo?.slice(0, 10)).filter(Boolean).sort();
  return { startDate: starts[0] || '', endDate: ends.at(-1) || '' };
}

export function accountHealthDefectEstimate(financial, feedback, report, from = '', to = '') {
  const evidence = new Map();
  const add = (orderId, source) => {
    if (!orderId) return;
    if (!evidence.has(orderId)) evidence.set(orderId, new Set());
    evidence.get(orderId).add(source);
  };
  for (const event of financial?.events || []) add(event.orderId, 'A-to-z financial event');
  for (const event of financial?.chargebacks || []) add(event.orderId, 'Chargeback financial event');
  for (const row of feedback?.rows || []) if (row.rating === 1 || row.rating === 2) add(row.orderId, 'Negative seller feedback');
  const coverageStart = String(report?.coverageStart || report?.start || '').slice(0, 10);
  const coverageEnd = String(report?.coverageEnd || report?.end || '').slice(0, 10);
  const matchedOrders = new Set();
  const rows = [];
  for (const order of report?.rows || []) {
    const orderId = order['amazon-order-id'];
    const sources = evidence.get(orderId);
    if (!sources || order['sales-channel'] !== 'Amazon.com') continue;
    matchedOrders.add(orderId);
    const date = String(order['purchase-date'] || '').slice(0, 10);
    if (!date || from && date < from || to && date > to) continue;
    rows.push({ orderId, date, sources: [...sources].join(', '), asin: order.asin, sku: order.sku, product: order['product-name'], channel: order['fulfillment-channel'] });
  }
  return {
    rows,
    from,
    to,
    distinctOrders: new Set(rows.map(row => row.orderId)).size,
    unmatchedOrders: evidence.size - matchedOrders.size,
    missingSources: [
      ...(!financial?.available || financial.truncated ? ['Complete A-to-z financial events'] : []),
      ...(!financial?.available || financial.truncated || financial.chargebackPartial || !Array.isArray(financial.chargebacks) ? ['Complete chargeback financial events'] : []),
      ...(!feedback?.available ? ['Seller feedback report'] : []),
      ...(!coverageStart || !coverageEnd || from && coverageStart > from || to && coverageEnd < to ? ['Orders report coverage'] : []),
    ],
  };
}
