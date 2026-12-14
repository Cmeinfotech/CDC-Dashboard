import fs from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { join } from 'node:path';
import { monitorRoot, atomicJson, acquireLock } from '../services/amazonMonitorStore.mjs';
import { pullAccountHealthClaims } from '../services/accountHealthClaims.mjs';
import { claimsCacheName } from '../services/accountHealthFinancialEvents.mjs';

const env = parseEnv(await fs.readFile('.env', 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
}));
for (const [key, value] of Object.entries(env)) if (!process.env[key]) process.env[key] = value;
const [startDate = '', endDate = ''] = process.argv.slice(2);
if ([startDate, endDate].some(date => date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) throw Error('Invalid claims date range.');
const cacheName = claimsCacheName(startDate, endDate);
const cachePath = join(monitorRoot(), `${cacheName}.json`);
const release = await acquireLock(cacheName);
try {
  const save = data => atomicJson(cachePath, { ...data, capturedAt: new Date().toISOString() });
  const data = await pullAccountHealthClaims({ startDate, endDate, onProgress: save });
  await save(data);
  console.log(JSON.stringify({ available: data.available, count: data.events.length, chargebackCount: data.chargebacks?.length, truncated: data.truncated, reason: data.reason }));
  if (!data.available) process.exitCode = 1;
} finally { await release(); }
