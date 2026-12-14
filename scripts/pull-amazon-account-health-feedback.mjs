import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { amazonRequest, getAmazonConfig } from '../services/amazonSpApi.ts';
import { reportDownloadUrl } from '../services/amazonTransport.mjs';
import { boundedBytes } from '../services/boundedBody.mjs';
import { parseAmazonTsv } from '../services/amazonTsv.mjs';
import { acquireLock, atomicJson, monitorRoot, readJson } from '../services/amazonMonitorStore.mjs';

for (const [key, value] of Object.entries(parseEnv(await readFile('.env', 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '';
  throw error;
})))) if (process.env[key] == null) process.env[key] = value;
const root = monitorRoot();
const statusFile = join(root, 'account-health-feedback-progress.json');
const release = await acquireLock('account-health-feedback');
const reportType = 'GET_SELLER_FEEDBACK_DATA';
const reports = '/reports/2021-06-30/reports';
let progress;
try {
  const { marketplaceId } = getAmazonConfig();
  const previous = await readJson(statusFile);
  const pending = previous?.marketplaceId === marketplaceId && ['IN_QUEUE', 'IN_PROGRESS'].includes(previous.status);
  const end = new Date(Date.now() - 180_000);
  const start = new Date(end.getTime() - 90 * 86400_000);
  const created = pending ? previous : (await amazonRequest(reports, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reportType, marketplaceIds: [marketplaceId], dataStartTime: start.toISOString(), dataEndTime: end.toISOString() }),
  })).data;
  if (!created?.reportId) throw Error('Amazon did not return a feedback report ID.');
  progress = { reportId: created.reportId, marketplaceId, status: 'IN_QUEUE' };
  await atomicJson(statusFile, progress);
  const deadline = Date.now() + 10 * 60_000;
  let report;
  while (Date.now() < deadline) {
    report = (await amazonRequest(reports + '/' + encodeURIComponent(created.reportId))).data;
    progress.status = report.processingStatus;
    await atomicJson(statusFile, progress);
    if (progress.status === 'DONE') break;
    if (!['IN_QUEUE', 'IN_PROGRESS'].includes(progress.status)) throw Error('Amazon feedback report ' + progress.status + '.');
    await new Promise(resolve => setTimeout(resolve, 15_000));
  }
  if (!report?.reportDocumentId) throw Error('Amazon feedback document is unavailable.');
  const { data: document } = await amazonRequest('/reports/2021-06-30/documents/' + encodeURIComponent(report.reportDocumentId));
  const response = await fetch(reportDownloadUrl(document.url), { redirect: 'error', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw Error('Amazon feedback document download failed.');
  let bytes = Buffer.from(await boundedBytes(response, 16 * 1024 * 1024));
  if (document.compressionAlgorithm === 'GZIP') bytes = gunzipSync(bytes, { maxOutputLength: 32 * 1024 * 1024 });
  const text = bytes.toString('utf8');
  const columns = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0].toLowerCase().replaceAll('"', '').split('\t');
  if (!['date', 'rating', 'order id'].every(column => columns.includes(column))) throw Error('Unexpected Amazon feedback report columns.');
  const rows = parseAmazonTsv(text).map(row => {
    const fields = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.trim().toLowerCase(), value]));
    const date = new Date(fields.date);
    return { date: Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null, rating: Number(fields.rating), comment: fields.comments, response: fields['your response'], orderId: fields['order id'] };
  }).filter(row => Number.isInteger(row.rating) && row.rating >= 1 && row.rating <= 3);
  const capturedAt = new Date().toISOString();
  await atomicJson(join(root, 'account-health-feedback.json'), { available: true, rows, capturedAt, reportType, marketplaceId });
  await atomicJson(statusFile, { ...progress, capturedAt });
  console.log(JSON.stringify({ status: 'complete', rows: rows.length, capturedAt }));
} catch (error) {
  await atomicJson(statusFile, { ...progress, error: error.message, failedAt: new Date().toISOString() });
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await release();
}
