import { accessGuard } from '../../../../../services/accessSecurity.mjs';
import { amazonRequest, getAmazonConfig } from '../../../../../services/amazonSpApi';
import { readAmazonJson } from '../../../../../services/amazonDataSecurity.mjs';
import { join } from 'node:path';

type ListingsResponse = {
  items: {
    sku: string;
    summaries?: { asin?: string; itemName?: string }[];
    issues?: { code?: string; message?: string; severity?: string; categories?: string[] }[];
  }[];
  pagination?: { nextToken?: string };
};

async function listingSellerId(marketplaceId: string, signal: AbortSignal) {
  const configured = process.env.AMAZON_SELLER_ID?.trim();
  if (configured) return configured;
  const catalog = await readAmazonJson(join(process.cwd(), 'outputs', 'amazon-cdc', 'catalog.json'));
  if (catalog?.marketplaceId !== marketplaceId) return null;
  const skus = [...new Set<string>((catalog.rows ?? []).map((row: Record<string, string>) => row['seller-sku']).filter(Boolean))];
  for (const sku of skus.slice(0, 3)) {
    const params = new URLSearchParams({ MarketplaceId: marketplaceId, ItemCondition: 'New' });
    const { data } = await amazonRequest<{ payload?: { Offers?: { MyOffer?: boolean; SellerId?: string }[] } }>(
      '/products/pricing/v0/listings/' + encodeURIComponent(sku) + '/offers?' + params, { signal },
    );
    const sellerId = data.payload?.Offers?.find(offer => offer.MyOffer === true && offer.SellerId)?.SellerId;
    if (sellerId) return sellerId;
  }
  return null;
}

export async function GET(request: Request) {
  const denied = accessGuard(request, { amazon: true });
  if (denied) return denied;
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const { marketplaceId } = getAmazonConfig();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25000)]);
    const sellerId = await listingSellerId(marketplaceId, signal);
    if (!sellerId) return Response.json({ available: false, rows: [], reasonCode: 'seller_id_missing' }, { headers });
    const rows = new Map<string, object>();
    let partial = false;
    // Amazon accepts continuation tokens with one severity per search.
    for (const severity of ['ERROR', 'WARNING']) {
      const params = new URLSearchParams({ marketplaceIds: marketplaceId, includedData: 'summaries,issues', withIssueSeverity: severity, pageSize: '20' });
      const tokens = new Set<string>();
      for (let page = 0; page < 10; page++) {
        try {
          const { data } = await amazonRequest<ListingsResponse>('/listings/2021-08-01/items/' + encodeURIComponent(sellerId) + '?' + params, { signal });
          if (!Array.isArray(data?.items)) throw Error('Invalid Listings Items response.');
          for (const item of data.items) {
            for (const issue of item.issues ?? []) {
              if (issue.severity !== severity) continue;
              rows.set(JSON.stringify([item.sku, issue.code, issue.message]), { sku: item.sku, asin: item.summaries?.[0]?.asin, product: item.summaries?.[0]?.itemName, ...issue });
            }
          }
          const token = data.pagination?.nextToken;
          if (!token) break;
          if (page === 9 || tokens.has(token)) { partial = true; break; }
          tokens.add(token);
          params.set('pageToken', token);
        } catch (error) {
          if (!rows.size) throw error;
          partial = true;
          break;
        }
      }
    }
    return Response.json({ available: true, rows: [...rows.values()], partial }, { headers });
  } catch {
    return Response.json({ available: false, rows: [], reason: 'Amazon Listings Items issues could not be retrieved. Check the seller ID and Product Listing access.' }, { headers, status: 503 });
  }
}
