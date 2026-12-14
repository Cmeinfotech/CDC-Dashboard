import fs from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { amazonFetch, amazonEndpoint, amazonUrl, reportDownloadUrl } from '../services/amazonTransport.mjs';
import { boundedBytes } from '../services/boundedBody.mjs';
import { parseInventoryPlanningReport } from '../services/inventoryRestock.mjs';
import { assertAmazonStorage, purgeExpiredAmazonData } from '../services/amazonDataSecurity.mjs';
import { captureSalesProfitStock } from '../services/salesProfitHistory.mjs';
import { atomicJson, acquireLock, monitorRoot, readJson } from '../services/amazonMonitorStore.mjs';

const envFile = await fs.readFile('.env', 'utf8').catch(error => error.code === 'ENOENT' ? '' : Promise.reject(error));
const config = { ...parseEnv(envFile), ...process.env };
for (const name of ['AMAZON_DATA_KEY', 'AMAZON_MONITOR_DATA_DIR', 'AMAZON_ACCESS_REVOKED', 'AMAZON_DATA_RETENTION_DAYS', 'AMAZON_LWA_CLIENT_ID', 'AMAZON_LWA_CLIENT_SECRET', 'AMAZON_LWA_REFRESH_TOKEN', 'AMAZON_SP_API_REGION', 'AMAZON_SP_API_ENDPOINT', 'AMAZON_MARKETPLACE_ID']) {
  if (config[name]) process.env[name] = config[name];
}

const region = config.AMAZON_SP_API_REGION;
const marketplace = config.AMAZON_MARKETPLACE_ID;
const endpoints = { na: 'https://sellingpartnerapi-na.amazon.com', eu: 'https://sellingpartnerapi-eu.amazon.com', fe: 'https://sellingpartnerapi-fe.amazon.com' };
if (!endpoints[region] || !marketplace || !config.AMAZON_LWA_CLIENT_ID || !config.AMAZON_LWA_CLIENT_SECRET || !config.AMAZON_LWA_REFRESH_TOKEN) {
  throw Error('Set Amazon SP-API credentials, region, and marketplace before pulling FBA inventory.');
}
assertAmazonStorage();

const sourceFolder = path.resolve('outputs', 'amazon-cdc');
const inventoryFile = path.join(sourceFolder, 'inventory.json');
const release = await acquireLock('inventory-pull');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let token;
let tokenExpiresAt = 0;

async function api(resource, init = {}) {
  if (!token || Date.now() >= tokenExpiresAt) {
    const response = await amazonFetch('https://api.amazon.com/auth/o2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: config.AMAZON_LWA_CLIENT_ID, client_secret: config.AMAZON_LWA_CLIENT_SECRET, refresh_token: config.AMAZON_LWA_REFRESH_TOKEN }),
    });
    const body = await response.json();
    if (!response.ok || !body.access_token) throw Error(`Amazon authentication failed (${response.status}).`);
    token = body.access_token;
    tokenExpiresAt = Date.now() + (Number(body.expires_in) - 60) * 1000;
  }
  const response = await amazonFetch(amazonUrl(resource, amazonEndpoint(region)), { ...init, headers: { 'x-amz-access-token': token, 'content-type': 'application/json', 'user-agent': 'CDC-Sales-Dashboard/1.0 (Language=JavaScript)' } });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : null; } catch { throw Error('Amazon returned an invalid inventory response.'); }
  if (!response.ok) {
    const details = body?.errors?.map(item => `${item.code || 'Error'}: ${item.message || 'Request failed'}`).join('; ');
    throw Error(details || `Amazon inventory request failed (${response.status}).`);
  }
  return body;
}

async function pullInventoryPlanning() {
  const reports = '/reports/2021-06-30';
  const { reportId } = await api(`${reports}/reports`, {
    method: 'POST',
    body: JSON.stringify({ reportType: 'GET_FBA_INVENTORY_PLANNING_DATA', marketplaceIds: [marketplace] }),
  });
  if (!reportId) throw Error('Amazon did not return an inventory planning report ID.');
  const deadline = Date.now() + 10 * 60_000;
  let report;
  do {
    report = await api(`${reports}/reports/${encodeURIComponent(reportId)}`);
    if (report.processingStatus === 'DONE') break;
    if (!['IN_QUEUE', 'IN_PROGRESS'].includes(report.processingStatus)) throw Error(`Inventory planning report ${report.processingStatus}.`);
    if (Date.now() >= deadline) throw Error('Inventory planning report timed out.');
    await pause(20_000);
  } while (true);
  if (!report.reportDocumentId) throw Error('Amazon did not return an inventory planning document ID.');
  const document = await api(`${reports}/documents/${encodeURIComponent(report.reportDocumentId)}`);
  const response = await amazonFetch(reportDownloadUrl(document.url));
  if (!response.ok) throw Error(`Inventory planning download failed (${response.status}).`);
  let bytes = Buffer.from(await boundedBytes(response, 64 * 1024 * 1024));
  if (document.compressionAlgorithm === 'GZIP') bytes = gunzipSync(bytes, { maxOutputLength: 128 * 1024 * 1024 });
  const rows = parseInventoryPlanningReport(bytes.toString('utf8'));
  await atomicJson(path.join(sourceFolder, 'inventory-planning.json'), {
    marketplaceId: marketplace, pulledAt: new Date().toISOString(), reportId, rows,
  });
  console.log(`Amazon inventory planning: saved ${rows.length} rows.`);
}

try {
  await purgeExpiredAmazonData(sourceFolder);
  await fs.mkdir(sourceFolder, { recursive: true });
  const inventorySummaries = [];
  let nextToken;
  do {
    const params = new URLSearchParams({ granularityType: 'Marketplace', granularityId: marketplace, marketplaceIds: marketplace, details: 'true' });
    if (nextToken) params.set('nextToken', nextToken);
    const body = await api(`/fba/inventory/v1/summaries?${params}`);
    inventorySummaries.push(...(body.payload?.inventorySummaries || []));
    nextToken = body.pagination?.nextToken;
    if (nextToken) await pause(600);
  } while (nextToken);

  const pulledAt = new Date().toISOString();
  const inventoryData = { marketplaceId: marketplace, pulledAt, payload: { inventorySummaries } };
  await atomicJson(inventoryFile, inventoryData);
  const latest = await readJson(path.join(monitorRoot(),'latest.json'));
  const catalog = latest ? await readJson(path.join(monitorRoot(),'runs',latest.id+'.json')) : null;
  await captureSalesProfitStock(catalog, inventoryData);
  console.log(JSON.stringify({ status: 'complete', dataset: 'FBA inventory', marketplaceId: marketplace, pulledAt, count: inventorySummaries.length }));
  await pullInventoryPlanning().catch(error => {
    console.warn(`Amazon inventory planning pull failed: ${error.message} Previous planning data was preserved.`);
    if (process.argv.includes('--require-planning')) process.exitCode = 1;
  });
} finally {
  await release();
}
