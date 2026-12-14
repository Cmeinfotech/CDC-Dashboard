import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../dist/server/index.js';
import { authEnv, testToken } from './security-fixture.mjs';
Object.assign(process.env, authEnv, { APP_ORIGIN: 'https://dashboard.test', SECURITY_DEPLOYMENT_VERIFIED: 'true' });
const render = (pathname, authorized = true) => worker(new Request(`https://dashboard.test${pathname}`, { headers: { accept: 'text/html', ...(authorized ? { cookie: `cdc_session=${testToken()}` } : {}) } }), { ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} });

test('inventory and restock planner render for a signed-in user', async () => {
 for (const path of ['/amazon/inventory', '/amazon/inventory?view=restock']) {
  const response = await render(path);
  assert.equal(response.status, 200, path);
  const html = await response.text();
  assert.match(html, /Export Excel/);
  assert.doesNotMatch(html, /This page couldn’t load|validRates is not defined/);
 }
});

test('production middleware blocks anonymous pages and every private API', async () => {
 for (const pathname of ['/', '/amazon/monitor']) {
  const response = await render(pathname, false);
  assert.equal(response.status, 307, pathname);
  const destination = new URL(response.headers.get('location'), 'https://dashboard.test');
  assert.equal(destination.pathname, '/login');
  assert.equal(destination.searchParams.get('next'), pathname);
 }
 for (const pathname of ['/api/amazon/preview', '/api/amazon/tracking-catalog', '/api/amazon/product?asin=B000000001', '/api/amazon/status', '/api/amazon/monitor', '/api/dashboard', '/api/uploads', '/api/tracking']) {
  const response = await render(pathname, false);
  assert.equal(response.status, 401, pathname);
  assert.deepEqual(await response.json(), { error: 'Dashboard sign-in is required.' });
 }
});
test('production dashboard renders CDC navigation without starter placeholders', async () => {
 const response = await render('/'); assert.equal(response.status, 200); const html = await response.text();
 assert.match(html, /CDC Sales Analytics/);
 assert.match(html, /aria-label="Sales Analytics"/);
 assert.match(html, /aria-label="Sales &amp; Profit"/);
 assert.doesNotMatch(html, /Your site is taking shape|Building your site/);
});
test('legacy monitor route redirects signed-in users to CDC tracking', async () => {
 const response = await render('/amazon/monitor');
 assert.equal(response.status, 200);
 assert.match(await response.text(), /<meta\b[^>]*http-equiv="refresh"[^>]*content="\d+;url=\/\?page=tracking"/i);
});
test('sales and profit detail links render the selected sheet in the initial HTML', async () => {
 const response = await render('/amazon/sales-profit/details?sheet=Total+Orders&metric=Cancelled+Orders&filter=cancelled&startDate=2026-09-01&endDate=2026-10-01');
 assert.equal(response.status, 200);
 assert.match(await response.text(), /<h2>Total Orders<\/h2>/);
});


