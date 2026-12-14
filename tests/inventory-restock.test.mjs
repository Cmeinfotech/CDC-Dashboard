import assert from 'node:assert/strict';
import test from 'node:test';
import { historicalRestockSales, inventoryRows, parseInventoryPlanningReport, restockRecommendation, rollingInventoryDemand } from '../services/inventoryRestock.mjs';

test('inventory planning joins Amazon recommendations by marketplace, SKU and ASIN', () => {
  const rows = parseInventoryPlanningReport('\uFEFFsku\tasin\tRecommended ship-in quantity\trecommended-action\r\none\tA\t0\tGoToRestock\r\ntwo\tB\t\tNoExcessInventory\r\n');
  const catalog = { marketplaceId: 'US', products: [
    { sku: 'one', asin: 'A', listing: { fulfillment: 'FBA' } },
    { sku: 'two', asin: 'different', listing: { fulfillment: 'FBA' } },
  ] };
  const result = inventoryRows(catalog, null, { marketplaceId: 'US', rows });
  assert.equal(result[0].recommendedShipIn, 0);
  assert.equal(result[0].recommendedAction, 'GoToRestock');
  assert.equal(result[1].recommendedAction, undefined);
  assert.equal(rows[1].recommendedShipIn, null);
  assert.equal(inventoryRows(catalog, null, { marketplaceId: 'CA', rows })[0].recommendedAction, undefined);
});

test('suggests target stock minus the trigger at or below the threshold', () => {
  assert.deepEqual(restockRecommendation(10, 100), { quantity: 75, trigger: 10, needed: true, orderQuantity: 65 });
  assert.equal(restockRecommendation(0, 100).orderQuantity, 65);
  assert.equal(restockRecommendation(11, 100).orderQuantity, 0);
  assert.equal(restockRecommendation(20, 100, 20).orderQuantity, 55);
  assert.deepEqual(restockRecommendation(2, 15), { quantity: 11, trigger: 2, needed: true, orderQuantity: 9 });
  assert.equal(restockRecommendation(5, null).orderQuantity, null);
  assert.equal(restockRecommendation(null, 15).orderQuantity, null);
  assert.equal(restockRecommendation(0, 15, 80).orderQuantity, 0);
  assert.equal(restockRecommendation(0, 0).orderQuantity, 0);
});

test('historical sales use matching SKUs and calendar periods and distinguish missing coverage from zero units', () => {
  const stock = [{ sku: 'one', asin: 'A' }, { sku: 'two', asin: 'A' }];
  const order = (date, quantity, fields = {}) => ({ sku: 'one', asin: 'A', 'purchase-date': date, quantity, 'order-status': 'Shipped', ...fields });
  const report = { coverageStart: '2024-01-01', coverageEnd: '2024-12-31', rows: [
    order('2024-02-29', 15), order('2024-03-01', 8), order('2024-02-01', 9, { 'item-status': 'Cancelled' }),
    order('2024-02-02', 9, { asin: 'B' }), order('2024-02-03', 9, { 'order-status': 'Pending' }),
  ] };
  const history = historicalRestockSales(stock, report, '2025-02');
  assert.equal(history.periodEnd, '2024-02-29');
  assert.deepEqual(history.rows.map(row => row.periodUnits), [15, 0]);
  const partial = historicalRestockSales(stock, { ...report, coverageStart: '2024-02-02' }, '2025-02');
  assert.deepEqual(partial.rows.map(row => row.periodUnits), [null, null]);
});

test('restock uses the full planning month even when annual sales coverage is incomplete', () => {
  const stock = [{ sku: 'one', asin: 'A' }];
  const report = { coverageStart: '2024-01-01', coverageEnd: '2026-11-23', rows: [
    { sku: 'one', 'purchase-date': '2026-01-12', quantity: 15 },
    { sku: 'one', 'purchase-date': '2026-02-02', quantity: 10 },
    { sku: 'one', 'purchase-date': '2026-02-03', quantity: 3 },
  ] };
  const plan = historicalRestockSales(stock, report, '2027-02');
  assert.equal(plan.rows[0].periodUnits, 13);
  assert.deepEqual(restockRecommendation(0, plan.rows[0].periodUnits), {
    quantity: 10, trigger: 1, needed: true, orderQuantity: 9,
  });
});

test('inventory joins seller SKUs, deduplicates FBA summaries and preserves unavailable stock', () => {
  const catalog = { marketplaceId: 'US', products: [
    { sku: 'one', asin: 'A', listing: { fulfillment: 'AFN', quantity: 88 } },
    { sku: 'two', asin: 'A', listing: { fulfillment: 'AFN', quantity: 0 } },
    { sku: 'three', asin: 'A', listing: { fulfillment: 'MFN', quantity: 0 } },
  ] };
  const summary = { sellerSku: 'one', fnSku: 'X', condition: 'New', inventoryDetails: {
    fulfillableQuantity: 5, inboundWorkingQuantity: 2, inboundShippedQuantity: 3,
    inboundReceivingQuantity: 4, reservedQuantity: { totalReservedQuantity: 1 },
  } };
  const rows = inventoryRows(catalog, { marketplaceId: 'US', payload: { inventorySummaries: [summary, summary] } });
  assert.deepEqual(rows.map(row => [row.sku, row.available, row.inbound, row.reserved]), [
    ['one', 5, 9, 1], ['three', 0, null, null], ['two', null, null, null],
  ]);
});

test('rolling demand uses inclusive covered windows, shipped items and distinct cancelled orders', () => {
  const stock = [{ sku: 'one', asin: 'A', available: 4 }, { sku: 'two', asin: 'B', available: 6 }];
  const order = (date, fields = {}) => ({ sku: 'one', asin: 'A', 'purchase-date': date, quantity: 3, 'order-status': 'Shipped', ...fields });
  const cancelled = order('2026-04-30', { 'order-status': 'Cancelled', 'amazon-order-id': 'cancel-1' });
  const report = { coverageStart: '2026-01-01', coverageEnd: '2026-04-30', rows: [
    order('2026-04-24'), order('2026-04-23'), order('2026-03-01'), order('2026-05-01'),
    order('2026-04-30', { 'item-status': 'Unshipped' }), cancelled, cancelled,
  ] };
  const now = new Date('2026-05-01T00:00:00Z');
  const demand = rollingInventoryDemand(stock, report, now);
  assert.equal(demand.asOf, '2026-04-30');
  assert.deepEqual(demand.windows, [
    { days: 7, shipped: 3, cancelled: 1 }, { days: 60, shipped: 6, cancelled: 1 }, { days: 90, shipped: 9, cancelled: 1 },
  ]);
  assert.deepEqual(demand.top.map(row => [row.sku, row.t90]), [['one', 9]]);
  assert.deepEqual(demand.slow.map(row => [row.sku, row.t30]), [['two', 0]]);
  const partial = rollingInventoryDemand(stock, { ...report, coverageStart: '2026-04-20' }, now);
  assert.equal(partial.windows[1].shipped, null);
  assert.equal(partial.top, null);
  assert.equal(partial.slow, null);
  const selectedEnd = new Date('2026-04-30T00:00:00Z');
  const selected = rollingInventoryDemand(stock, report, selectedEnd, '2026-04-24');
  assert.deepEqual(selected.selectedRange, { shipped: 3, cancelled: 1 });
  assert.deepEqual(rollingInventoryDemand(stock, report, selectedEnd, '2026-04-23').selectedRange, { shipped: 6, cancelled: 1 });
  assert.deepEqual(rollingInventoryDemand(stock, report, now, '2026-04-24').selectedRange, { shipped: null, cancelled: null });
  assert.deepEqual(selected.windows, demand.windows);
});

test('previous-year demand ranks full-year shipments and anchors rolling windows to December 31', () => {
  const stock = [{ sku: 'quiet', available: 4 }, { sku: 'slow', available: 6 }, { sku: 'out', available: 0 }];
  const order = (sku, date, quantity, status = 'Shipped') => ({ sku, 'purchase-date': date, quantity, 'order-status': status });
  const report = { coverageStart: '2025-01-01', coverageEnd: '2026-01-01', rows: [
    order('historical', '2025-01-01', 20), order('slow', '2025-12-02', 4),
    order('slow', '2025-12-31', 1), order('quiet', '2025-12-31', 9, 'Cancelled'),
    order('quiet', '2026-01-01', 10),
  ] };
  const end = new Date('2025-12-31T00:00:00Z');
  const result = rollingInventoryDemand(stock, report, end, '2025-01-01', true);
  assert.deepEqual(result.top.map(row => [row.sku, row.shipped]), [['historical', 20], ['slow', 5]]);
  assert.deepEqual(result.slow.map(row => [row.sku, row.shipped]), [['quiet', 0], ['slow', 5]]);
  assert.deepEqual(result.windows.map(({ days, shipped }) => [days, shipped]), [[7, 1], [30, 5], [60, 5], [90, 5]]);
  const partial = rollingInventoryDemand(stock, { ...report, coverageStart: '2025-12-02' }, end, '2025-01-01', true);
  assert.equal(partial.top, null);
  assert.equal(partial.slow, null);
  assert.deepEqual(partial.windows.map(({ shipped }) => shipped), [1, 5, null, null]);
});
