import { accessGuard } from '../../../../../services/accessSecurity.mjs';
import { monitorRoot, readJson } from '../../../../../services/amazonMonitorStore.mjs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { claimsCacheName, claimsFromSavedFinance, withSavedChargebacks } from '../../../../../services/accountHealthFinancialEvents.mjs';

export async function GET(request: Request) {
  const denied = accessGuard(request, { amazon: true }); if (denied) return denied;
  const headers = { 'Cache-Control': 'no-store' };
  const params = new URL(request.url).searchParams;
  const startDate = params.get('startDate') || '';
  const endDate = params.get('endDate') || '';
  if ([startDate, endDate].some(date => date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(date).toJSON()?.slice(0, 10) !== date))
    || (startDate && endDate && startDate > endDate)) {
    return Response.json({ available: false, events: [], reason: 'Invalid claims date range.' }, { status: 400, headers });
  }
  const cacheName = claimsCacheName(startDate, endDate);
  try {
    const root = monitorRoot();
    const lock = await readJson(join(root, `${cacheName}.lock`));
    let running = false;
    if (lock) { try { process.kill(lock.pid, 0); running = true; } catch { /* Finished pull. */ } }
    const [cached, report] = await Promise.all([
      readJson(join(root, `${cacheName}.json`)),
      readJson(join(root, 'account-health.json')),
    ]);
    const capturedAt = Date.parse(cached?.capturedAt);
    const settledHistoricalRange = endDate && cached?.available && (!cached.truncated || cached.coverageLimited)
      && cached.reportingRange?.endDate === endDate && capturedAt - Date.parse(endDate) >= 3 * 86_400_000;
    const refreshAfter = settledHistoricalRange ? 86_400_000 : 15 * 60_000;
    const stale = !Number.isFinite(capturedAt) || Date.now() - capturedAt > refreshAfter;
    const refresh = !cached || stale || (!cached.reason && (!Array.isArray(cached.chargebacks) || cached.truncated || (!settledHistoricalRange && capturedAt < Date.parse(report?.capturedAt ?? ''))));
    const useSavedFinance = Boolean(startDate && endDate && (running || refresh));
    const finance = useSavedFinance || !Array.isArray(cached?.chargebacks)
      ? await readJson(join(root, 'sales-profit-finances.json')) : null;
    const savedClaims = useSavedFinance ? claimsFromSavedFinance(finance, startDate, endDate) : null;
    if (savedClaims) return Response.json({ ...savedClaims, pending: false }, { headers });
    if (!running && refresh) {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, [join(process.cwd(), 'scripts/pull-amazon-account-health-claims.mjs'), startDate, endDate], { cwd: process.cwd(), env: process.env, detached: true, windowsHide: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => { child.unref(); resolve(); });
      });
      running = true;
    }
    const data = withSavedChargebacks(cached, finance);
    return Response.json({ ...(data ?? { available: false, events: [] }), pending: running }, { headers });
  } catch {
    return Response.json({ available: false, events: [], reason: 'Amazon claims pull could not start. Please try again.' }, { headers });
  }
}
