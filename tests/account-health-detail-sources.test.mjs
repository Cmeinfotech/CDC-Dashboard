import assert from 'node:assert/strict';
import test from 'node:test';
import { accountHealthDefectEstimate } from '../services/accountHealthDefectEstimate.mjs';
import { accountHealthOpenOrders } from '../services/accountHealthOpenOrders.mjs';

test('estimated defects deduplicate order evidence, exclude neutral feedback, and flag missing sources', () => {
  const financial = { available: true, events: [{ orderId: 'match' }], chargebacks: [{ orderId: 'match' }, { orderId: 'missing' }] };
  const feedback = { available: true, rows: [{ rating: 3, orderId: 'neutral' }, { rating: 2, orderId: 'match' }] };
  const order = id => ({ 'amazon-order-id': id, 'purchase-date': '2026-11-15', 'sales-channel': 'Amazon.com', asin: 'ASIN' });
  const report = { start: '2026-11-01', end: '2026-11-30', rows: [order('match'), order('match'), order('neutral')] };
  const result = accountHealthDefectEstimate(financial, feedback, report, '2026-11-01', '2026-11-30');
  assert.equal(result.rows.length, 2);
  assert.equal(result.distinctOrders, 1);
  assert.equal(result.unmatchedOrders, 1);
  assert.match(result.rows[0].sources, /A-to-z.*Chargeback.*Negative/);
  assert.deepEqual(result.missingSources, []);
  assert.ok(accountHealthDefectEstimate(financial, null, report).missingSources.includes('Seller feedback report'));
});

test('Orders API output keeps Amazon deadlines and ignores closed or FBA orders across pages', async () => {
  const deadline = '2026-11-29T00:00:00Z';
  const make = (orderId, fulfilledBy, fulfillmentStatus) => ({ orderId, fulfillment: { fulfilledBy, fulfillmentStatus, shipByWindow: { latestDateTime: deadline } } });
  const calls = [];
  const result = await accountHealthOpenOrders({ marketplaceId: 'marketplace', request: async path => {
    calls.push(path);
    return { data: calls.length === 1 ? { orders: [make('open', 'MERCHANT', 'UNSHIPPED'), make('fba', 'AMAZON', 'UNSHIPPED')], pagination: { nextToken: 'page-two' } } : { orders: [make('closed', 'MERCHANT', 'SHIPPED'), make('partial', 'MERCHANT', 'PARTIALLY_SHIPPED')] } };
  } });
  assert.match(calls[1], /paginationToken=page-two/);
  assert.deepEqual(result.orders.map(row => [row.orderId, row.latestShipDate]), [['open', deadline], ['partial', deadline]]);
});
