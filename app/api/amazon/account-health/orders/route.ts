import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { accessGuard } from '../../../../../services/accessSecurity.mjs';
import { readAmazonJson } from '../../../../../services/amazonDataSecurity.mjs';
import { readJson, monitorRoot } from '../../../../../services/amazonMonitorStore.mjs';
import { accountHealthOrders } from '../../../../../services/accountHealthOrders.mjs';
import { accountHealthOpenOrders } from '../../../../../services/accountHealthOpenOrders.mjs';
import { accountHealthDefectEstimate } from '../../../../../services/accountHealthDefectEstimate.mjs';
import { claimsCacheName, withSavedChargebacks } from '../../../../../services/accountHealthFinancialEvents.mjs';
import { isAmazonConfigured } from '../../../../../services/amazonSpApi';

async function running() {
  const lock = await readJson(join(monitorRoot(), 'orders-history.lock'));
  if (!lock?.pid) return false;
  try { process.kill(lock.pid, 0); return true; } catch { return false; }
}
export async function GET(request: Request) {
  const denied = accessGuard(request, { amazon: true }); if (denied) return denied;
  if (request.headers.get('x-cdc-account-id') === 'nana-jewellers') return Response.json({ error: 'CDC only.' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const start = params.get('startDate') || '', end = params.get('endDate') || '';
  const orderIds = params.getAll('orderId');
  if (orderIds.length > 100 || orderIds.some(id => !/^\d{3}-\d{7}-\d{7}$/.test(id))) return Response.json({ error: 'Invalid Amazon order IDs.' }, { status: 400 });
  if ([start, end].some(date => date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) || start && end && start > end) return Response.json({ error: 'Invalid date range.' }, { status: 400 });
  try {
    if (params.get('view') === 'open-fbm') {
      const result = await accountHealthOpenOrders();
      return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
    }
    const [report, pulling] = await Promise.all([readAmazonJson(join(process.cwd(), 'outputs', 'amazon-cdc', 'order-report.json')), running()]);
    if (params.get('view') === 'defect-estimate') {
      const [financial, feedback, finance] = await Promise.all([
        readJson(join(monitorRoot(), `${claimsCacheName(start, end)}.json`)).then(saved =>
          saved?.available || (!start && !end) ? saved : readJson(join(monitorRoot(), 'account-health-claims.json'))),
        readJson(join(monitorRoot(), 'account-health-feedback.json')),
        readJson(join(monitorRoot(), 'sales-profit-finances.json')),
      ]);
      return Response.json(accountHealthDefectEstimate(withSavedChargebacks(financial, finance), feedback, report, start, end), { headers: { 'Cache-Control': 'no-store' } });
    }
    const progress = await readAmazonJson(join(process.cwd(), 'outputs', 'amazon-cdc', 'order-history-status.json'));
    return Response.json({ ...accountHealthOrders(report, start, end, params.get('channel') || '', orderIds), running: pulling, pullFailed: !pulling && progress?.status === 'failed' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: params.get('view') === 'open-fbm' ? 'Open FBM orders could not be retrieved from the Amazon Orders API.' : 'Saved Amazon orders could not be read. Retry or pull the latest orders.' }, { status: 503 }); }
}
export async function POST(request: Request) {
  const denied = accessGuard(request, { amazon: true }); if (denied) return denied;
  if (request.headers.get('x-cdc-account-id') === 'nana-jewellers') return Response.json({ error: 'CDC only.' }, { status: 403 });
  if (!isAmazonConfigured()) return Response.json({ error: 'Amazon credentials are not configured.' }, { status: 503 });
  try {
    if (!await running()) await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [join(process.cwd(), 'scripts', 'pull-amazon-orders-history.mjs')], { cwd: process.cwd(), env: process.env, detached: true, windowsHide: true, stdio: 'ignore' });
      child.once('error', reject); child.once('spawn', () => { child.unref(); resolve(); });
    });
    return Response.json({ running: true }, { status: 202 });
  } catch { return Response.json({ error: 'Could not start the Amazon order pull.' }, { status: 500 }); }
}
