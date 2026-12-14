function lazyTable(tables,name,build) { Object.defineProperty(tables,name,{enumerable:true,configurable:true,get(){const value=build();Object.defineProperty(tables,name,{value,enumerable:true,configurable:true});return value;}}); }
import { financePeriodSummary } from './salesProfitFinanceSummary.mjs';
import { matchRefundedOrderRecords } from './refundOrderMatching.mjs';
import { salesProfitMetricLogic } from './salesProfitMetricLogic.mjs';
import { COGS_RATE_PARAM, DEFAULT_HANDLING_RATE, HANDLING_RATE_PARAM, formatHandlingRate, parseCogsPercent, parseHandlingRate } from './salesProfitHandling.mjs';
const DAY = 86400000;
const numeric = value => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
const sum = values => values.length && values.some(value => value == null) ? null : values.reduce((a, b) => a + b, 0);
const add = (...values) => values.some(value => value == null) ? null : values.reduce((a, b) => a + b, 0);
const round = value => value == null ? null : Math.round(value * 100) / 100;
const date = value => String(value || '').slice(0, 10);
const cancelled = row => /cancel/i.test(row['order-status'] || '');
const id = row => row['amazon-order-id'];
const quantity = row => numeric(row.quantity ?? row['quantity-purchased']);
// Blank optional charge columns in an Amazon flat-file report mean no reported charge.
const amount = (row, key) => key !== 'item-price' && Object.hasOwn(row, key) && row[key] === '' ? 0 : numeric(row[key]);
export function summarizeSalesProfitRows(rows) {
  const grouped = new Map();
  for (const row of rows) { if (!id(row)) continue; if (!grouped.has(id(row))) grouped.set(id(row), []); grouped.get(id(row)).push(row); }
  const total = rows.filter(row => Boolean(id(row))).length;
  const cancellations = rows.filter(row => id(row) && cancelled(row)).length;
  const usd = rows.filter(row => !cancelled(row) && row.currency === 'USD');
  const units = sum(rows.filter(row => row.currency === 'USD').map(quantity));
  const sales = sum(usd.map(row => amount(row, 'item-price')));
  const shipping = sum(usd.map(row => amount(row, 'shipping-price')));
  const promotions = sum(usd.map(row => add(amount(row, 'item-promotion-discount'), amount(row, 'ship-promotion-discount'))));
  const taxes = sum(usd.map(row => add(amount(row, 'item-tax'), amount(row, 'shipping-tax'), Object.hasOwn(row, 'gift-wrap-tax') ? amount(row, 'gift-wrap-tax') : 0)));
  const revenue = add(sales, shipping, promotions == null ? null : -promotions);
  return { total, cancellations, actual: total - cancellations, pending: new Set(rows.filter(row => /pending/i.test(row['order-status'] || '')).map(id)).size, units, sales, shipping, promotions, taxes, revenue, distinct: grouped.size, usdOrders: new Set(usd.map(id)).size, lines: rows.length };
}
const salesColumns = ['Period', 'Orders Placed', 'Cancelled Orders', 'Pending Orders', 'Units Sold (USD)', 'Ordered Sales (USD)', 'Shipping (USD)', 'Promotions (USD)', 'Taxes Collected (USD)', 'Gross Billed (USD)', 'Revenue After Promotions (USD)', 'USD Order Count', 'Order Lines'];
function salesRows(rows, key) {
  const groups = new Map();
  for (const row of rows) { const period = key(row); if (!groups.has(period)) groups.set(period, []); groups.get(period).push(row); }
  const displayPeriod = period => {
    const match = String(period).match(/^(\d{4}-\d{2}-\d{2})\|(\d{4}-\d{2}-\d{2})$/);
    if (!match) return period;
    const formatDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    return `${formatDate(match[1])} – ${formatDate(match[2])}`;
  };
  return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([period, lines]) => { const s = summarizeSalesProfitRows(lines); return [displayPeriod(period), s.total, s.cancellations, s.pending, s.units, round(s.sales), round(s.shipping), round(s.promotions), round(s.taxes), round(add(s.revenue, s.taxes)), round(s.revenue), s.usdOrders, s.lines]; });
}
function weeklyPeriod(row) {
  const start = new Date(`${date(row['purchase-date'])}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return `${start.toISOString().slice(0, 10)}|${end.toISOString().slice(0, 10)}`;
}
function profitTrendTable(rows, key, handlingPerUnit) {
  const groups = new Map();
  for (const row of rows) {
    const period = key(row);
    if (!groups.has(period)) groups.set(period, []);
    groups.get(period).push(row);
  }
  const displayPeriod = period => {
    const range = String(period).match(/^(\d{4}-\d{2}-\d{2})\|(\d{4}-\d{2}-\d{2})$/);
    if (range) {
      const formatDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
      return `${formatDate(range[1])} – ${formatDate(range[2])}`;
    }
    return period;
  };
  return {
    columns: ['Period', 'Net Sales (USD)', 'Units Sold (USD)', 'Handling Charges (Estimated USD)', 'Provisional Profit (USD)'],
    rows: [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([period, lines]) => {
      const summary = summarizeSalesProfitRows(lines);
      const handlingCharges = summary.units == null ? null : round(summary.units * handlingPerUnit);
      const provisionalProfit = summary.revenue == null || handlingCharges == null ? null : round(summary.revenue - handlingCharges);
      return [displayPeriod(period), round(summary.revenue), summary.units, handlingCharges, provisionalProfit];
    }),
  };
}
const orderFields = ['amazon-order-id', 'purchase-date', 'order-status', 'fulfillment-channel', 'sku', 'asin', 'product-name', 'quantity', 'currency', 'item-price', 'shipping-price', 'item-tax', 'shipping-tax', 'item-promotion-discount', 'ship-promotion-discount', 'gift-wrap-price', 'gift-wrap-tax'];
const orderColumns = ['Amazon Order ID', 'Purchase Date (UTC)', 'Order Status', 'Fulfillment Channel', 'SKU', 'ASIN', 'Product Name', 'Quantity', 'Currency', 'Item Price', 'Shipping Price', 'Item Tax', 'Shipping Tax', 'Item Promotion Discount', 'Ship Promotion Discount', 'Gift Wrap Price', 'Gift Wrap Tax'];
export function liveSalesProfit(report, finance, inventory, params, now = new Date(), { ordersOnly = false, orderProductAsins = null } = {}) {
  const end = params.get('endDate') || now.toISOString().slice(0, 10);
  const start = params.get('startDate') || new Date(Date.parse(end) - 29 * DAY).toISOString().slice(0, 10);
  const duration = Date.parse(end) - Date.parse(start) + DAY;
  const previousEnd = new Date(Date.parse(start) - DAY).toISOString().slice(0, 10);
  const previousStart = new Date(Date.parse(start) - duration).toISOString().slice(0, 10);
  const all = report?.rows || [];
  const inRange = (rows, a, b) => rows.filter(row => {
    if (row['sales-channel'] !== 'Amazon.com') return false;
    const purchased = date(row['purchase-date']);
    return purchased >= a && purchased <= b;
  });
  const product = params.get('product')?.trim().toUpperCase();
  const singleProduct = params.get('singleProduct') === '1';
  const normalize = value => String(value || '').trim().toUpperCase();
  const matchesProduct = row => (!orderProductAsins || orderProductAsins.has(normalize(row.asin)))
    && (!product || normalize(row.asin) === product);
  const scopedRows = source => {
    if (!singleProduct) return source.filter(matchesProduct);
    const productsByOrder = new Map();
    for (const row of source) {
      if (!id(row)) continue;
      const products = productsByOrder.get(id(row)) ?? new Set();
      products.add(normalize(row.asin));
      productsByOrder.set(id(row), products);
    }
    return source.filter(row => {
      const products = productsByOrder.get(id(row));
      return matchesProduct(row) && products?.size === 1 && !products.has('');
    });
  };
  const currentRange = inRange(all, start, end);
  const rows = scopedRows(currentRange).sort((a, b) => String(b['purchase-date']).localeCompare(String(a['purchase-date'])));
  const coverageStart = date(report?.coverageStart || report?.start), coverageEnd = date(report?.coverageEnd || report?.end);
  const covered = (a, b) => Boolean(report && coverageStart && coverageEnd && coverageStart <= a && coverageEnd >= b);
  const currentCovered = covered(start, end), previousCovered = covered(previousStart, previousEnd);
  const currentPartial = !currentCovered && currentRange.length > 0;
  const context = { period: `${start} – ${end}`, previousPeriod: `${previousStart} – ${previousEnd}`, importedAt: report?.pulledAt, coverage: { startDate: coverageStart, endDate: coverageEnd, currentCovered, currentPartial, previousCovered } };
  const toOrderRows = source => source.map(row => orderFields.map(field => field === 'quantity' ? quantity(row) : row[field] ?? null));
  const previousRange = inRange(all, previousStart, previousEnd);
  const previousRows = scopedRows(previousRange);
  const current = summarizeSalesProfitRows(rows), previous = summarizeSalesProfitRows(previousRows);
  const metrics = [];
  const push = (label, a, b, currentAvailable = currentCovered || currentPartial, previousAvailable = previousCovered && !currentPartial) => metrics.push({ label, current: currentAvailable && a != null ? typeof a === 'string' ? a : /Margin|per Order|per Unit|%/.test(label) ? a : round(a) : 'Unavailable', previous: previousAvailable && b != null ? typeof b === 'string' ? b : /Margin|per Order|per Unit|%/.test(label) ? b : round(b) : 'Unavailable' });
  for (const [label, field] of [['Total Orders', 'total'], ['Orders Before Refunds', 'actual'], ['Cancelled Orders', 'cancellations'], ['Units Sold', 'units'], ['Ordered Sales (Gross)', 'sales'], ['Shipping Charged', 'shipping'], ['Promotions', 'promotions'], ['Taxes Collected', 'taxes'], ['Revenue After Promotions (USD)', 'revenue']]) push(label, current[field], previous[field]);
  const scopedRefunds = (rangeRows, selectedRows, from, to) => {
    const result = matchRefundedOrderRecords(rangeRows, finance, from, to);
    if (!product && !singleProduct && !orderProductAsins) return result;
    const included = new Set(selectedRows);
    return { ...result,
      refundedRows: result.refundedRows.filter(row => included.has(row)),
      actualRows: result.actualRows.filter(row => included.has(row)),
      matchedRows: result.matchedRows.filter(row => included.has(row)),
    };
  };
  const matchedCurrent = scopedRefunds(currentRange, rows, start, end);
  const matchedPrevious = scopedRefunds(previousRange, previousRows, previousStart, previousEnd);
  if (ordersOnly) {
    const refunded = new Set(matchedCurrent.matchedRows);
    const rowsWithType = rows.map(row => [...orderFields.map(field => field === 'quantity' ? quantity(row) : row[field] ?? null), cancelled(row) ? 'Cancelled' : !matchedCurrent.available ? 'Unclassified' : refunded.has(row) ? 'Refund / Return' : 'Actual']);
    return { ...context, notes: [matchedCurrent.available ? '' : matchedCurrent.reason].filter(Boolean), tables: { 'Total Orders': { columns: [...orderColumns, 'Order Type'], rows: rowsWithType } } };
  }
  const currentActual = matchedCurrent.available ? matchedCurrent.actualRows.length : null;
  const previousActual = matchedPrevious.available ? matchedPrevious.actualRows.length : null;
  push('Actual Orders', currentActual, previousActual);
  push('Refund / Return Orders', matchedCurrent.available ? matchedCurrent.refundedRows.length : null, matchedPrevious.available ? matchedPrevious.refundedRows.length : null);
  push('Units per Order', currentActual && current.units != null ? current.units / currentActual : null, previousActual && previous.units != null ? previous.units / previousActual : null);
  push('Units per Order (Before Refunds)', current.actual && current.units != null ? current.units / current.actual : null, previous.actual && previous.units != null ? previous.units / previous.actual : null);
  push('Revenue per Unit', current.units ? current.revenue / current.units : null, previous.units ? previous.revenue / previous.units : null);
  for (const [label, pattern] of [['FBA orders', /^(Amazon|AFN|FBA)$/i], ['FBM orders', /^(Merchant|MFN|FBM)$/i]]) {
    const count = lines => lines.filter(row => id(row) && pattern.test(row['fulfillment-channel'] || '')).length;
    push(label, count(rows), count(previousRows));
  }
  // Reference workbook assumption is explicit, separate from verified full costs/profit.
  const handlingPerUnit = parseHandlingRate(params.get(HANDLING_RATE_PARAM)) ?? DEFAULT_HANDLING_RATE;
  const previousHandlingPerUnit = parseHandlingRate(params.get('previousHandlingPerUnit')) ?? handlingPerUnit;
  const handling = (s, rate = handlingPerUnit) => s.units == null ? null : round(s.units * rate);
  const provisionalProfit = (s, rate = handlingPerUnit) => add(s.revenue, handling(s, rate) == null ? null : -handling(s, rate));
  push('Handling Charges', handling(current), handling(previous, previousHandlingPerUnit));
  push('Included Estimated Cost', handling(current), handling(previous, previousHandlingPerUnit));
  push('Provisional Profit', provisionalProfit(current), provisionalProfit(previous, previousHandlingPerUnit));
  push('Provisional Profit Margin', current.revenue ? provisionalProfit(current) / current.revenue : null, previous.revenue ? provisionalProfit(previous, previousHandlingPerUnit) / previous.revenue : null);
  for (const label of ['Total Cost', 'Total Profit', 'Profit Margin']) push(label, null, null);
  const summaryOnly = params.get('_summary') === '1';
  const tables = { metrices_logic: { columns: ['KPI', 'Formula', 'Source fields / input', 'Notes'], rows: salesProfitMetricLogic.map(row => row[0] === 'Handling Charges' ? [...row.slice(0, 3), `Estimated at ${formatHandlingRate(handlingPerUnit)}/unit.`] : row) } };
  if (!summaryOnly) {
  lazyTable(tables, 'Actual Order Records', () => ({ available: currentCovered && matchedCurrent.available, columns: orderColumns, rows: toOrderRows(matchedCurrent.actualRows) }));
  lazyTable(tables, 'Refunded Order Records', () => ({ available: currentCovered && matchedCurrent.available, columns: orderColumns, rows: toOrderRows(matchedCurrent.available ? matchedCurrent.refundedRows : matchedCurrent.matchedRows) }));
  lazyTable(tables, 'Total Orders', () => ({ columns: orderColumns, rows: toOrderRows(rows) }));
  lazyTable(tables, 'Daily Sales', () => ({ columns: salesColumns, rows: salesRows(rows, row => date(row['purchase-date'])) }));
  lazyTable(tables, 'Monthly Sales', () => ({ columns: salesColumns, rows: salesRows(rows, row => date(row['purchase-date']).slice(0, 7)) }));
  lazyTable(tables, 'Weekly Sales', () => ({ columns: salesColumns, rows: salesRows(rows, weeklyPeriod) }));
  lazyTable(tables, 'Daily Profit Trend', () => profitTrendTable(rows, row => date(row['purchase-date']), handlingPerUnit));
  lazyTable(tables, 'Weekly Profit Trend', () => profitTrendTable(rows, weeklyPeriod, handlingPerUnit));
  lazyTable(tables, 'Monthly Profit Trend', () => profitTrendTable(rows, row => date(row['purchase-date']).slice(0, 7), handlingPerUnit));
  const products = new Map();
  for (const row of rows.filter(row => row.currency === 'USD')) { const key = JSON.stringify([row.asin, row.sku]); if (!products.has(key)) products.set(key, []); products.get(key).push(row); }
  tables.Product_Performance = { columns: ['ASIN', 'SKU', 'Product Name', 'Units Sold', 'Ordered Sales (USD)', 'Shipping (USD)', 'Promotions (USD)', 'Revenue After Promotions (USD)', 'Product Cost', 'Handling Cost (Estimated USD)', 'Provisional Profit (USD)'], rows: [...products.values()].map(lines => { const s = summarizeSalesProfitRows(lines); return [lines[0].asin, lines[0].sku, lines[0]['product-name'], s.units, round(s.sales), round(s.shipping), round(s.promotions), round(s.revenue), null, handling(s), round(add(s.revenue, handling(s) == null ? null : -handling(s)))]; }) };
  }
  const listingRows = (inventory?.products || []).filter(matchesProduct);
  if (!summaryOnly) {
  tables.Listing_Snapshots = { columns: ['Snapshot Date', 'SKU', 'ASIN', 'Product Name', 'Listing Status', 'Quantity', 'Fulfillment Channel', 'Quantity Source', 'Stock Updated At'], rows: listingRows.map(row => [inventory.capturedAt, row.sku, row.asin, row.title, Array.isArray(row.listing?.status) ? row.listing.status.join(', ') : row.listing?.status, row.listing?.quantity, row.listing?.fulfillment, row.stockSource, row.stockCapturedAt]) };
  for (const [name, monthly] of [['Daily Product Sales', false], ['Monthly Product Sales', true]]) {
    const groups = new Map();
    for (const row of rows.filter(row => !cancelled(row) && row.currency === 'USD')) {
      const period = date(row['purchase-date']).slice(0, monthly ? 7 : 10);
      const key = JSON.stringify([period, row.asin, row.sku]);
      if (!groups.has(key)) groups.set(key, { period, lines: [] });
      groups.get(key).lines.push(row);
    }
    lazyTable(tables, name, () => ({ columns: [monthly ? 'Month' : 'Date', 'ASIN', 'SKU', 'Product Name', 'Units Sold', 'Order Lines', 'Item Sales (USD)', 'Shipping (USD)', 'Item Tax (USD)', 'Shipping Tax (USD)', 'Promotions (USD)', 'Gross Billed (USD)', 'Revenue After Promotions (USD)', 'Distinct Orders'], rows: [...groups.values()].map(({ period, lines }) => { const s = summarizeSalesProfitRows(lines); return [period, lines[0].asin, lines[0].sku, lines[0]['product-name'], s.units, lines.length, round(s.sales), round(s.shipping), round(sum(lines.map(row => amount(row, 'item-tax')))), round(sum(lines.map(row => amount(row, 'shipping-tax')))), round(s.promotions), round(add(s.revenue, s.taxes)), round(s.revenue), s.distinct]; }) }));
  }
  }
  const isActive = row => (Array.isArray(row.listing?.status) ? row.listing.status : [row.listing?.status]).some(status => /^active$/i.test(status || ''));
  const activeRows = listingRows.filter(isActive);
  const active = activeRows.length;
  const knownStock = activeRows.every(row => numeric(row.listing?.quantity) != null);
  const inStock = activeRows.filter(row => numeric(row.listing?.quantity) > 0).length;
  const outOfStock = activeRows.filter(row => numeric(row.listing?.quantity) === 0).length;
  const previousListingRows = (inventory?.previousSnapshot?.products || []).filter(matchesProduct);
  const previousActiveRows = previousListingRows.filter(isActive);
  const previousStockAvailable = Boolean(inventory?.previousSnapshot) && previousActiveRows.every(row => numeric(row.listing?.quantity) != null);
  const previousInStock = previousActiveRows.filter(row => numeric(row.listing?.quantity) > 0).length;
  const previousOutOfStock = previousActiveRows.filter(row => numeric(row.listing?.quantity) === 0).length;
  const currentStockAvailable = Boolean(inventory?.products);
  push('Active & In-Stock Listings', inStock, previousInStock, currentStockAvailable && knownStock, previousStockAvailable);
  push('Active & Out-of-Stock Listings', outOfStock, previousOutOfStock, currentStockAvailable && knownStock, previousStockAvailable);
  push('In-Stock % of Active', active ? inStock / active : null, previousActiveRows.length ? previousInStock / previousActiveRows.length : null, currentStockAvailable && knownStock, previousStockAvailable);
  push('Active Listings', active, previousActiveRows.length, currentStockAvailable, Boolean(inventory?.previousSnapshot));
  for (const [label, channel] of [
    ['Active FBA Listings', /^(AMAZON.*|AFN|FBA)$/i],
    ['Active FBM Listings', /^(DEFAULT|MERCHANT|MFN|FBM)$/i],
    ['Active Listings with Unknown Fulfillment', /^(?!(?:AMAZON.*|AFN|FBA|DEFAULT|MERCHANT|MFN|FBM)$)/i],
  ]) {
    const count = records => records.filter(row => channel.test(row.listing?.fulfillment || '')).length;
    push(label, count(activeRows), count(previousActiveRows), currentStockAvailable, Boolean(inventory?.previousSnapshot));
  }
  push('Inactive Listings', listingRows.length - active, previousListingRows.length - previousActiveRows.length, currentStockAvailable, Boolean(inventory?.previousSnapshot));
  const selectedOrderIds = new Set();
  if (!summaryOnly && orderProductAsins) {
    const otherOrderIds = new Set();
    for (const row of all) {
      const orderId = id(row);
      if (!orderId) continue;
      const matching = row['sales-channel'] === 'Amazon.com' && matchesProduct(row);
      (matching ? selectedOrderIds : otherOrderIds).add(orderId);
    }
    for (const orderId of otherOrderIds) selectedOrderIds.delete(orderId);
  }
  if (!summaryOnly) {
  const eventOrderId = event => event.relatedIdentifiers?.find(item => item.relatedIdentifierName === 'ORDER_ID')?.relatedIdentifierValue;
  const events = (finance?.transactions || []).filter(event => (!orderProductAsins || selectedOrderIds.has(eventOrderId(event))) && event.sellingPartnerMetadata?.marketplaceId === (report?.marketplaceId || finance?.marketplaceId) && date(event.postedDate) >= start && date(event.postedDate) <= end);
  lazyTable(tables, 'Financial Transactions', () => ({ columns: ['Transaction ID', 'Posted Date', 'Type', 'Status', 'Order ID', 'Marketplace', 'Currency', 'Amount'], rows: events.map(event => [event.transactionId, event.postedDate, event.transactionType, event.transactionStatus, eventOrderId(event), event.sellingPartnerMetadata?.marketplaceId, (event.refundAmount || event.totalAmount)?.currencyCode, (event.refundAmount || event.totalAmount)?.currencyAmount]) }));
  lazyTable(tables, 'Refund Transactions', () => ({ ...tables['Financial Transactions'], rows: tables['Financial Transactions'].rows.filter(row => /refund/i.test(String(row[2]))) }));
  lazyTable(tables, 'Financial Breakdown', () => {
  const breakdown = [];
  function leaves(nodes, event, prefix = '') {
    for (const node of nodes || []) { const path = prefix ? `${prefix} / ${node.breakdownType}` : node.breakdownType; if (node.breakdowns?.length) leaves(node.breakdowns, event, path); else breakdown.push([event.transactionId, event.postedDate, event.transactionType, event.transactionStatus, path, node.breakdownAmount?.currencyCode, node.breakdownAmount?.currencyAmount]); }
  }
  for (const event of events) leaves(event.breakdowns, event);
  return { columns: ['Transaction ID', 'Posted Date', 'Type', 'Status', 'Breakdown', 'Currency', 'Amount'], rows: breakdown };
  });
  }
  const financeSummary = (a,b) => financePeriodSummary(finance,a,b,report?.marketplaceId || finance?.marketplaceId);
  const currentFinance = financeSummary(start, end), previousFinance = financeSummary(previousStart, previousEnd);
  push('Amazon Fees (Posted USD)', currentFinance.fees, previousFinance.fees, !product && !singleProduct && !orderProductAsins, !product && !singleProduct && !orderProductAsins);
  push('Refunds (Posted USD)', currentFinance.refunds, previousFinance.refunds, !product && !singleProduct && !orderProductAsins, !product && !singleProduct && !orderProductAsins);
  const cogsPercent = parseCogsPercent(params.get(COGS_RATE_PARAM));
  if (!product && !singleProduct && !orderProductAsins) {
    const periodProfit = (sales, a, b, rate) => {
      const { fees, refunds } = financePeriodSummary(finance, a, b, report?.marketplaceId || finance?.marketplaceId, { netRefunds: true });
      return add(provisionalProfit(sales, rate), fees, refunds);
    };
    const currentBeforeCogs = currentCovered ? periodProfit(current, start, end, handlingPerUnit) : null;
    const previousBeforeCogs = previousCovered ? periodProfit(previous, previousStart, previousEnd, previousHandlingPerUnit) : null;
    push('Period Profit Before Product Cost', currentBeforeCogs, previousBeforeCogs);
    push('Period Profit Margin Before Product Cost',
      currentBeforeCogs != null && current.revenue ? currentBeforeCogs / current.revenue : null,
      previousBeforeCogs != null && previous.revenue ? previousBeforeCogs / previous.revenue : null);
    if (cogsPercent !== null) {
      const estimate = (sales, beforeCogs) => beforeCogs == null || sales.revenue == null ? null : beforeCogs - round(sales.revenue * cogsPercent / 100);
      const currentEstimate = estimate(current, currentBeforeCogs), previousEstimate = estimate(previous, previousBeforeCogs);
      push('Estimated Period Profit', currentEstimate, previousEstimate);
      push('Estimated Period Profit Margin', currentEstimate != null && current.revenue ? currentEstimate / current.revenue : null, previousEstimate != null && previous.revenue ? previousEstimate / previous.revenue : null);
    }
  }
  if (!summaryOnly && finance?.rawEvents) lazyTable(tables, 'Legacy Financial Events', () => ({ columns: ['Event Type', 'Posted Date', 'Marketplace', 'Order ID', 'Returned Source Fields', 'Source Part'], rows: finance.rawEvents.flatMap(({ type, event }) => {
    if (orderProductAsins && !selectedOrderIds.has(event.AmazonOrderId)) return [];
    const posted = date(event.PostedDate);
    if (posted && (posted < start || posted > end)) return [];
    const raw = JSON.stringify(event), parts = Math.max(1, Math.ceil(raw.length / 30000));
    return Array.from({ length: parts }, (_, index) => [type, event.PostedDate || null, event.MarketplaceName || 'Account-level / unspecified', event.AmazonOrderId || null, raw.slice(index * 30000, (index + 1) * 30000), (index + 1) + '/' + parts]);
  }) }));
  if (!summaryOnly && inventory?.history?.rows) {
    lazyTable(tables, 'Inventory Ledger History', () => {
      const columns = [...new Set(inventory.history.rows.flatMap(row => Object.keys(row)))];
      const rows = inventory.history.rows.filter(row => {
        if (orderProductAsins && !orderProductAsins.has(normalize(row.ASIN ?? row.asin))) return false;
        const match = /^(\d{2})\/(\d{4})$/.exec(row.Date || '');
        if (!match) return false;
        const month = `${match[2]}-${match[1]}`;
        return month >= start.slice(0, 7) && month <= end.slice(0, 7);
      });
      return { columns, rows: rows.map(row => columns.map(column => row[column] ?? null)) };
    });
  }
  const notes = ['Total Orders counts order records containing amazon-order-id, matching COUNT in the supplied metric logic. Cancelled Orders counts cancelled records. These are order-item record counts, not distinct order IDs.', 'Actual Orders = Total Orders - Cancelled Orders - Refund/Return Orders. Order ID + seller SKU match purchase-period records to refund item events observed through the latest complete finance pull. Each source record is excluded only once, including partial refunds. Ambiguous multi-line matches remain unavailable. These as-of counts can change with later refunds; they do not represent final lifetime returns. Orders Before Refunds is shown separately.', 'USD units sum selected-period quantities. Monetary sales use non-cancelled USD rows on Amazon.com; currencies are never added together. Net Sales = Ordered Sales + Shipping - both promotion discounts.', 'Taxes sum item tax + shipping tax + gift-wrap tax when returned. Gift-wrap tax is not present in some source reports, so the displayed taxes are the reported tax components. Taxes are excluded from profit.', `Handling Charges = USD Units x ${formatHandlingRate(handlingPerUnit)}/unit. Included Estimated Cost includes handling only. Provisional Profit = Net Sales - estimated handling; excludes product costs, other client costs, fees and refunds.`, 'Actual Total Cost = Product Cost + Handling + Other Client Costs. Actual Total Profit = Net Sales - Amazon Fees - Refunds - Total Cost. Missing costs/finance data are not assumed to be zero.', 'Stock uses FBA fulfillable inventory joined by seller SKU for Amazon-fulfilled listings, and listing quantity for merchant-fulfilled listings. Stock snapshot: ' + (inventory?.inventoryPulledAt || inventory?.capturedAt || 'Unavailable'), 'Posted financial amounts are reported separately from purchase-date sales and are not silently combined into cohort profit. Listing counts use the latest saved snapshot within each period. Product filters apply to order cohorts and ASIN listing matches. Posted account-wide finance totals are unavailable for a product-filtered cohort.'];
  if (!matchedCurrent.available) notes.push('Current refund matching: ' + matchedCurrent.reason);
  notes.push('Period Profit Before Product Cost combines purchase-date net sales with Amazon fees and refunds posted during the selected dates, plus estimated handling as a deduction. It requires full saved order and finance coverage. It excludes product costs and other client costs.');
  if (cogsPercent !== null) notes.push(`Estimated Period Profit also deducts estimated product cost of ${cogsPercent}% of net sales in both periods. Other client costs are excluded.`);
  if (!matchedPrevious.available) notes.push('Previous refund matching: ' + matchedPrevious.reason);
  if (inventory?.previousSnapshot) notes.push('Previous stock comparison uses archived FBA quantities dated ' + inventory.previousSnapshot.inventoryPulledAt + ' with listing status dated ' + inventory.previousSnapshot.capturedAt + '.');
  if (currentPartial) notes.unshift(`Partial totals for ${start} – ${end} use only saved Amazon orders. Order-based comparisons are unavailable until coverage is complete.`);
  else if (!currentCovered) notes.unshift(`No saved Amazon orders are available for ${start} – ${end}.`);
  if (!previousCovered) notes.push('Previous-period order coverage is incomplete; comparison values are unavailable.');
  if (finance?.rawEvents) notes.push('Finance source: authorized v0 fallback. Posted USD fee/refund summaries include dated Amazon.com events only. Account-level or undated events remain in Legacy Financial Events and are not assigned an invented date or marketplace. Legacy shipment net totals are not returned; component amounts are in Financial Breakdown. Refund amounts use customer charge/promotion adjustments, excluding fee adjustments.');
  if (!finance) notes.push('Financial transactions have not been pulled yet.');
  else if (date(finance.start) > start || date(finance.end) < end) notes.push('Financial transaction coverage is incomplete for the selected dates.');
  return { ...context, listingSnapshotAt: inventory?.capturedAt, previousListingSnapshotAt: inventory?.previousSnapshot?.capturedAt, source: 'Amazon SP-API', notes, metrics, tables, assumptions: { handlingPerUnit, currency: 'USD' } };
}



