import { parseAmazonTsv } from './amazonTsv.mjs';

function units(value) {
  if (value == null || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function availableInventoryCost(rows, costs, marketplaceId) {
  if (!marketplaceId || costs?.marketplaceId !== marketplaceId || costs.currency !== 'USD' || !costs.unitCostBySku) return null;
  let total = 0;
  let hasStockData = false;
  for (const { sku, available } of rows) {
    if (available == null) continue;
    hasStockData = true;
    if (available === 0) continue;
    const unitCost = Object.hasOwn(costs.unitCostBySku, sku) ? costs.unitCostBySku[sku] : null;
    if (!Number.isFinite(unitCost) || unitCost < 0) return null;
    total += available * unitCost;
  }
  return hasStockData && Number.isFinite(total) ? total : null;
}

export function parseInventoryPlanningReport(text) {
  const [header, ...lines] = text.split(/\r?\n/);
  const normalized = header.toLowerCase().replaceAll('recommended ship-in quantity', 'recommended-ship-in-quantity');
  const fields = normalized.replace(/^\uFEFF/, '').split('\t').map(field => field.replace(/^"|"$/g, ''));
  if (!fields.includes('sku') || !fields.includes('asin') ||
    !fields.some(field => ['recommended-action', 'recommended-ship-in-quantity'].includes(field))) {
    throw Error('Amazon inventory planning report is missing recommendation columns.');
  }
  return parseAmazonTsv([normalized, ...lines].join('\n')).filter(row => row.sku && row.asin).map(row => ({
    sku: row.sku, asin: row.asin,
    recommendedShipIn: units(row['recommended-ship-in-quantity']),
    recommendedAction: row['recommended-action']?.trim() || null,
  }));
}

export function inventoryRows(catalog, inventory, planning = null) {
  const validInventory = inventory && (!catalog?.marketplaceId || catalog.marketplaceId === inventory.marketplaceId);
  const details = new Map();
  const seen = new Set();
  const add = (first, second) => first == null || second == null ? null : first + second;
  for (const item of validInventory ? inventory.payload?.inventorySummaries ?? [] : []) {
    if (!item.sellerSku) continue;
    const key = JSON.stringify([item.sellerSku, item.fnSku, item.condition]);
    if (seen.has(key)) continue;
    seen.add(key);
    const detail = item.inventoryDetails;
    const row = details.get(item.sellerSku) ?? {
      sku: item.sellerSku, asin: item.asin, title: item.productName,
      available: 0, inbound: 0, reserved: 0, fulfillment: 'FBA', listingStatus: '',
    };
    const inbound = [detail?.inboundWorkingQuantity, detail?.inboundShippedQuantity, detail?.inboundReceivingQuantity].map(units);
    row.available = add(row.available, units(detail?.fulfillableQuantity));
    row.inbound = add(row.inbound, inbound.reduce(add, 0));
    row.reserved = add(row.reserved, units(detail?.reservedQuantity?.totalReservedQuantity));
    details.set(row.sku, row);
  }

  for (const product of catalog?.products ?? []) {
    if (!product.sku) continue;
    const fba = /^(AMAZON.*|AFN|FBA)$/i.test(product.listing?.fulfillment || '');
    const stock = fba ? details.get(product.sku) : null;
    details.set(product.sku, {
      sku: product.sku, asin: product.asin || stock?.asin, title: product.title || stock?.title, brand: product.attributes?.brand ?? null,
      available: fba ? stock?.available ?? null : units(product.listing?.quantity),
      inbound: stock?.inbound ?? null, reserved: stock?.reserved ?? null,
      fulfillment: fba ? 'FBA' : product.listing?.fulfillment || '',
      listingStatus: [product.listing?.status].flat().filter(Boolean).join(', '),
    });
  }
  const marketplace = catalog?.marketplaceId || inventory?.marketplaceId;
  const recommendations = new Map();
  for (const row of marketplace && planning?.marketplaceId === marketplace ? planning.rows ?? [] : []) {
    const key = JSON.stringify([row.sku, row.asin]);
    const previous = recommendations.get(key);
    recommendations.set(key, !recommendations.has(key) || (previous &&
      previous.recommendedShipIn === row.recommendedShipIn && previous.recommendedAction === row.recommendedAction) ? row : null);
  }
  return [...details.values()].map(row => {
    const recommendation = row.fulfillment === 'FBA' && recommendations.get(JSON.stringify([row.sku, row.asin]));
    return recommendation ? { ...row, recommendedShipIn: recommendation.recommendedShipIn, recommendedAction: recommendation.recommendedAction } : row;
  }).sort((a, b) => a.sku.localeCompare(b.sku));
}

function previousYearPeriod(month) {
  const year = Number(month.slice(0, 4)) - 1;
  const number = Number(month.slice(5));
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const prefix = `${year}-${month.slice(5)}`;
  return { periodStart: `${prefix}-01`, periodEnd: `${prefix}-${lastDay}` };
}

export function historicalRestockSales(rows, report, month) {
  const periods = previousYearPeriod(month);
  const { periodStart, periodEnd } = periods;
  const covers = (start, end) => Array.isArray(report?.rows)
    && String(report.coverageStart || report.start || '').slice(0, 10) <= start
    && Boolean(report.coverageStart || report.start)
    && String(report.coverageEnd || report.end || '').slice(0, 10) >= end;
  const periodCovered = covers(periodStart, periodEnd);
  const demand = new Map(rows.map(row => [row.sku, { asin: row.asin, periodUnits: periodCovered ? 0 : null }]));
  for (const order of periodCovered ? report.rows : []) {
    const date = String(order['purchase-date'] || '').slice(0, 10);
    if (date < periodStart || date > periodEnd || /cancel|pending|unshipped/i.test(`${order['order-status']} ${order['item-status']}`)) continue;
    const product = demand.get(order.sku);
    if (!product || (product.asin && order.asin && product.asin !== order.asin)) continue;
    const quantity = units(order.quantity ?? order['quantity-purchased']);
    if (product.periodUnits != null) {
      product.periodUnits = quantity == null ? null : product.periodUnits + quantity;
    }
  }
  return { ...periods, periodCovered, rows: rows.map(row => ({ ...row, periodUnits: demand.get(row.sku).periodUnits })) };
}

export function rollingInventoryDemand(rows, report, now = new Date(), startDate, annual = false) {
  const end = String(report?.coverageEnd || report?.end || '').slice(0, 10);
  const first = String(report?.coverageStart || report?.start || '').slice(0, 10);
  if (!first || !Array.isArray(report?.rows) || !Number.isFinite(Date.parse(end))) return null;
  const asOf = [end, now.toISOString().slice(0, 10)].sort()[0];
  const requestedEnd = now.toISOString().slice(0, 10);
  if (annual && end < requestedEnd) return null;
  const selected = startDate && { start: startDate, shipped: 0, cancelled: new Set() };
  const selectedCovered = selected && first <= startDate && requestedEnd <= end;
  const daysBefore = days => new Date(Date.parse(asOf) - (days - 1) * 86400000).toISOString().slice(0, 10);
  const windows = (annual ? [7, 30, 60, 90] : [7, 60, 90]).map(days => ({
    days, start: daysBefore(days), shipped: 0, cancelled: new Set(),
  }));
  const start30 = daysBefore(30);
  const daysBefore60 = daysBefore(60);
  const start90 = daysBefore(90);
  const shipmentWindows = selectedCovered ? [...windows, selected] : windows;
  const earliest = selectedCovered && startDate < start90 ? startDate : start90;
  const products = new Map(rows.map(row => [row.sku, { ...row, t7: 0, t30: 0, t60: 0, t90: 0 }]));
  for (const order of report.rows) {
    const date = String(order['purchase-date'] || '').slice(0, 10);
    if (date < earliest || date > asOf) continue;
    const status = String(order['order-status'] || '');
    if (/^cancel/i.test(status)) {
      if (order['amazon-order-id']) {
        for (const window of shipmentWindows) if (date >= window.start) window.cancelled.add(order['amazon-order-id']);
      }
      continue;
    }
    const itemStatus = String(order['item-status'] || '');
    if (itemStatus ? !/^shipped(?:\s|$)/i.test(itemStatus) : !/^shipped(?:\s|$)/i.test(status)) continue;
    const quantity = units(order['quantity-shipped'] ?? order.quantity ?? order['quantity-purchased']);
    if (quantity == null) continue;
    for (const window of shipmentWindows) if (date >= window.start) window.shipped += quantity;
    if (annual && selectedCovered && date >= startDate && order.sku) {
      if (!products.has(order.sku)) products.set(order.sku, {
        sku: order.sku, asin: order.asin, title: order['product-name'], t7: 0, t30: 0, t60: 0, t90: 0,
      });
      const product = products.get(order.sku);
      if (!product.asin || !order.asin || product.asin === order.asin) product.yearShipped = (product.yearShipped ?? 0) + quantity;
    }
    if (date < start90) continue;
    const product = products.get(order.sku);
    if (!product || (product.asin && order.asin && product.asin !== order.asin)) continue;
    product.t90 += quantity;
    if (date >= windows[0].start) product.t7 += quantity;
    if (date >= start30) product.t30 += quantity;
    if (date >= daysBefore60) product.t60 += quantity;
  }
  const windowsSummary = windows.map(({ days, start, shipped, cancelled }) => ({
    days, shipped: first <= start ? shipped : null, cancelled: first <= start ? cancelled.size : null,
  }));
  if (annual) {
    const ranked = selectedCovered ? [...products.values()].map(({ sku, title, available, yearShipped = 0 }) => ({
      sku, title, available, shipped: yearShipped,
    })) : null;
    return {
      asOf,
      windows: windowsSummary,
      top: ranked?.filter(row => row.shipped > 0).sort((a, b) => b.shipped - a.shipped || a.sku.localeCompare(b.sku)).slice(0, 5) ?? null,
      slow: ranked?.filter(row => row.available > 0 && row.shipped <= 5)
        .sort((a, b) => a.shipped - b.shipped || b.available - a.available || a.sku.localeCompare(b.sku)).slice(0, 5) ?? null,
    };
  }
  return {
    asOf,
    ...(selected && { selectedRange: {
      shipped: selectedCovered ? selected.shipped : null,
      cancelled: selectedCovered ? selected.cancelled.size : null,
    } }),
    bySku: new Map([...products].map(([sku, row]) => [sku, {
      t7: first <= windows[0].start ? row.t7 : null,
      t30: first <= start30 ? row.t30 : null,
      t60: first <= daysBefore60 ? row.t60 : null,
      t90: first <= start90 ? row.t90 : null,
    }])),
    windows: windowsSummary,
    top: first <= start90
      ? [...products.values()].filter(row => row.t90 > 0).sort((a, b) => b.t90 - a.t90).slice(0, 5) : null,
    slow: first <= start30
      ? [...products.values()].filter(row => row.available > 0 && row.t30 <= 5)
        .sort((a, b) => a.t30 - b.t30 || b.t90 - a.t90 || b.available - a.available).slice(0, 5) : null,
  };
}

export const restockTargetRate = 75;
export const defaultRestockTriggerRate = 10;

export function restockRecommendation(available, periodUnits, triggerRate = defaultRestockTriggerRate) {
  const quantity = periodUnits == null ? null : Math.round(periodUnits * restockTargetRate / 100);
  const trigger = periodUnits == null ? null : Math.round(periodUnits * triggerRate / 100);
  const needed = available == null || trigger == null ? null : available <= trigger;
  const orderQuantity = needed == null ? null : needed ? Math.max(0, quantity - trigger) : 0;
  return { quantity, trigger, needed, orderQuantity };
}
