import { amazonRequest } from './amazonSpApi.ts';
import { toFinancialEvent } from './accountHealthFinancialEvents.mjs';

const newestFirst = (a, b) => (b.dateFiled ?? '').localeCompare(a.dateFiled ?? '');
const day = 86_400_000;
const source = 'SP-API Finances API · GuaranteeClaimEventList';

export async function pullAccountHealthClaims({ startDate, endDate, onProgress } = {}) {
  const latest = Date.now() - 3 * 60_000;
  const oldest = new Date(latest);
  oldest.setUTCFullYear(oldest.getUTCFullYear() - 2);
  const before = endDate ? Math.min(latest, Date.parse(endDate) + day) : latest;
  const defaultStart = new Date(before);
  defaultStart.setUTCFullYear(defaultStart.getUTCFullYear() - 1);
  defaultStart.setUTCHours(0, 0, 0, 0);
  const requestedStart = startDate ? Date.parse(startDate) : defaultStart.getTime();
  const after = Math.max(oldest.getTime(), requestedStart);
  if (!(after < before)) return { available: false, events: [], reason: 'The selected dates are outside the available Amazon financial history.' };

  const reportingRange = { startDate: new Date(after).toISOString().slice(0, 10), endDate: new Date(before - 1).toISOString().slice(0, 10) };
  const events = [], chargebacks = [];
  let pagesLoaded = 0;
  const snapshot = () => ({
    available: true, events: [...events].sort(newestFirst), chargebacks: [...chargebacks].sort(newestFirst),
    reportingRange, pagesLoaded, source,
  });

  try {
    for (let end = before; end > after;) {
      const start = Math.max(after, end - 180 * day);
      const query = new URLSearchParams({ MaxResultsPerPage: '100', PostedAfter: new Date(start).toISOString(), PostedBefore: new Date(end).toISOString() });
      const seenTokens = new Set();
      let nextToken;
      do {
        if (nextToken) query.set('NextToken', nextToken);
        await new Promise(resolve => setTimeout(resolve, 2100));
        const response = await amazonRequest(`/finances/v0/financialEvents?${query}`);
        const payload = response.data?.payload;
        const financialEvents = payload?.FinancialEvents;
        nextToken = payload?.NextToken;
        if (!payload || typeof payload !== 'object' || (financialEvents && typeof financialEvents !== 'object')) {
          throw Error('Amazon returned an invalid financial events page.');
        }
        if (nextToken && seenTokens.has(nextToken)) throw Error('Amazon repeated a financial events page. Results are incomplete.');
        if (nextToken) seenTokens.add(nextToken);
        for (const event of financialEvents?.GuaranteeClaimEventList ?? []) events.push(toFinancialEvent(event));
        for (const event of financialEvents?.ChargebackEventList ?? []) chargebacks.push(toFinancialEvent(event));
        pagesLoaded++;
        if (nextToken || start > after) await onProgress?.({ ...snapshot(), truncated: true });
      } while (nextToken);
      end = start;
    }
    return requestedStart < after
      ? { ...snapshot(), truncated: true, coverageLimited: true, reason: 'Part of the selected range is older than the available Amazon financial history.' }
      : snapshot();
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Amazon claim events could not be loaded.';
    return pagesLoaded ? { ...snapshot(), truncated: true, reason } : { available: false, events: [], reason };
  }
}
