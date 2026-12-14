import { join } from 'node:path';
import { stat } from 'node:fs/promises';
import { accessGuard } from '../../../../../services/accessSecurity.mjs';
import { monitorRoot, readJson } from '../../../../../services/amazonMonitorStore.mjs';

export async function GET(request: Request) {
  const denied = accessGuard(request, { amazon: true });
  if (denied) return denied;
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const progressPath = join(monitorRoot(), 'account-health-feedback-progress.json');
    const [data, progress] = await Promise.all([
      readJson(join(monitorRoot(), 'account-health-feedback.json')),
      readJson(progressPath),
    ]);
    const processing = !progress?.error && ['IN_QUEUE', 'IN_PROGRESS'].includes(progress?.status);
    const progressFile = processing ? await stat(progressPath).catch(() => null) : null;
    const pending = Boolean(progressFile && Date.now() - progressFile.mtimeMs < 12 * 60_000);
    const error = progress?.error || (processing && !pending ? 'The feedback pull expired. Use Pull latest from Amazon to retry.' : undefined);
    return Response.json({ ...(data || { available: false, rows: [] }), error, pending }, { headers });
  } catch {
    return Response.json({ available: false, rows: [], error: 'Saved Amazon feedback could not be read.' }, { headers, status: 503 });
  }
}
