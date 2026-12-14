import { amazonRequest, getAmazonConfig } from './amazonSpApi.ts';

export async function accountHealthOpenOrders({ now = new Date(), request = amazonRequest, marketplaceId = getAmazonConfig().marketplaceId } = {}) {
  const since = new Date(now.getTime() - 180 * 86400_000).toISOString();
  const params = new URLSearchParams({
    marketplaceIds: marketplaceId, createdAfter: since, fulfilledBy: 'MERCHANT',
    fulfillmentStatuses: 'UNSHIPPED,PARTIALLY_SHIPPED', includedData: 'FULFILLMENT',
  });
  const orders = new Map();
  const tokens = new Set();
  for (let page = 0; page < 20; page++) {
    const { data } = await request('/orders/2026-01-01/orders?' + params, { signal: AbortSignal.timeout(10_000) });
    if (!Array.isArray(data?.orders)) throw Error('Amazon Orders API returned an unexpected response.');
    for (const order of data.orders) {
      const fulfillment = order.fulfillment;
      if (!order.orderId || fulfillment?.fulfilledBy !== 'MERCHANT' || !['UNSHIPPED', 'PARTIALLY_SHIPPED'].includes(fulfillment.fulfillmentStatus)) continue;
      orders.set(order.orderId, {
        orderId: order.orderId,
        status: fulfillment.fulfillmentStatus,
        orderDate: order.createdTime,
        latestShipDate: fulfillment.shipByWindow?.latestDateTime,
        earliestDeliveryDate: fulfillment.deliverByWindow?.earliestDateTime,
        latestDeliveryDate: fulfillment.deliverByWindow?.latestDateTime,
      });
    }
    const token = data.pagination?.nextToken;
    if (!token) return { available: true, since, orders: [...orders.values()] };
    if (tokens.has(token)) throw Error('Amazon returned a repeated Orders pagination token.');
    tokens.add(token);
    params.set('paginationToken', token);
  }
  return { available: true, since, orders: [...orders.values()], partial: true };
}
