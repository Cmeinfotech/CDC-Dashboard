'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';

type Product = { sku: string; title?: string; shipped: number };
type ShipmentGroup = 'shipped' | 'pending';
type ShipmentStatus = {
  asOf: string;
  days: { date: string; covered: boolean }[];
  orders: { orderId: string; date: string; age: number; status: string; group: ShipmentGroup; fulfillmentChannel: string }[];
};
type ShipmentHistory = {
  shipmentStatus: ShipmentStatus | null;
  demand: {
    top: Product[] | null;
    slow: Product[] | null;
  } | null;
};

function MovementTable({ title, products }: {
  title: string; products: Product[] | null;
}) {
  return <section className="inventory-overview-card">
    <header className="inventory-section-head"><h2>{title}</h2></header>
    {products?.length ? <table className="account-health-table">
      <thead><tr><th className="detail-text shipment-product-cell" scope="col">Product</th><th scope="col">Units shipped</th></tr></thead>
      <tbody>{products.map(product => <tr key={product.sku}>
        <td className="detail-text shipment-product-cell">{product.title || product.sku}{product.title && <small>{product.sku}</small>}</td>
        <td>{product.shipped.toLocaleString()}</td>
      </tr>)}</tbody>
    </table> : <p className="sales-shipment-message">{products ? 'No matching products.' : 'Saved orders do not cover the full year.'}</p>}
  </section>;
}

const groupLabels = { shipped: 'Shipped', pending: 'Pending / Unshipped' };
const groups = ['shipped', 'pending'] as const;
const shipmentPercent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const formatDate = (date: string) => dateFormat.format(new Date(date + 'T00:00:00Z'));

function shipmentDetailsHref(date: string, asOf: string, group?: ShipmentGroup) {
  const query = new URLSearchParams({ shipmentDate: date, asOf });
  if (group) query.set('shipmentGroup', group);
  return '/amazon/sales-profit/details?' + query;
}

function ShipmentStatusPanel({ data }: { data: ShipmentStatus | null }) {
  return <section className="inventory-overview-card">
    <header className="inventory-section-head">
      <h2>Shipment Status &amp; Pending Order Age</h2>
      <div className="sales-shipment-legend">
        {groups.map(group => <span key={group}>
          <i className={`sales-shipment-bar-${group}`} aria-hidden="true" />{groupLabels[group]}
        </span>)}
      </div>
    </header>
    {!data ? <p className="sales-shipment-message">Saved orders do not cover the selected end date.</p> : <>
      <div className="account-health-table-wrap">
        <table className="account-health-table sales-shipment-status-table">
          <thead><tr><th scope="col">Purchase Date</th><th scope="col">Shipment Status</th></tr></thead>
          <tbody>{data.days.map(({ date, covered }, index) => {
            const counts = { shipped: data.orders.filter(order => order.date === date && order.group === 'shipped').length, pending: data.orders.filter(order => order.date === date && order.group === 'pending').length };
            const total = counts.shipped + counts.pending;
            const percentage = (group: ShipmentGroup) => shipmentPercent.format(counts[group] / total);
            return <tr key={date}>
            <th scope="row">Day {index + 1} - {covered ? <Link className="inventory-detail-link" href={shipmentDetailsHref(date, data.asOf)}>{formatDate(date)}</Link> : formatDate(date)}</th>
            <td>{!covered ? 'N/A' : <div className="sales-shipment-bar" tabIndex={total === 0 ? 0 : undefined}
              aria-label={total === 0 ? 'No shipped or pending orders' : undefined}>
              <div className="sales-shipment-bar-track">
                {groups.filter(group => counts[group] > 0).map(group => {
                  return <Link key={group} href={shipmentDetailsHref(date, data.asOf, group)}
                    className={`sales-shipment-bar-${group}`} style={{ flexGrow: counts[group] }}
                    aria-label={`${formatDate(date)}: ${counts[group]} ${groupLabels[group]} orders (${percentage(group)})`} />;
                })}
              </div>
              <div className="sales-shipment-bar-tooltip" aria-hidden="true">
                {groups.map(group => <span key={group}>{groupLabels[group]}: {counts[group].toLocaleString()}{total > 0 ? ` (${percentage(group)})` : ''}</span>)}
              </div>
            </div>}</td>
          </tr>;
          })}</tbody>
        </table>
      </div>
    </>}
  </section>;
}

function useShipmentHistory(refresh: number, endDate?: string) {
  const query = new URLSearchParams({ previousYear: '1', ...(endDate ? { asOf: endDate } : {}) }).toString();
  const [result, setResult] = useState<{ refresh: number; query: string; data?: ShipmentHistory } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/amazon/inventory-restock?' + query, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Shipment history unavailable');
        const data: ShipmentHistory = await response.json();
        if (!controller.signal.aborted) setResult({ refresh, query, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ refresh, query });
      });
    return () => controller.abort();
  }, [refresh, query]);

  return result?.refresh === refresh && result.query === query ? result : null;
}

export function ShipmentOrderDetails({ date, asOf, group }: { date: string; asOf?: string; group: string | null }) {
  const result = useShipmentHistory(0, asOf);
  const [visibleCount, setVisibleCount] = useState(25);
  const [selectedGroup, setSelectedGroup] = useState<ShipmentGroup | null>(
    group === 'shipped' || group === 'pending' ? group : null,
  );
  const data = result?.data?.shipmentStatus;
  const covered = data?.days.some(day => day.date === date && day.covered);
  const dailyOrders = covered && data ? data.orders.filter(order => order.date === date) : [];
  const orders = selectedGroup ? dailyOrders.filter(order => order.group === selectedGroup) : dailyOrders;
  const showAge = selectedGroup !== 'shipped';

  return <section className="account-health-panel sales-profit-panel">
    <Link className="account-health-back" href="/?page=salesProfit">← Back to Sales &amp; Profit</Link>
    <div className="account-health-head">
      <h2>{selectedGroup ? groupLabels[selectedGroup] : 'Shipment'} Orders{covered && ` · ${formatDate(date)}`}</h2>
      {covered && <div className="sales-shipment-filters" role="group" aria-label="Filter by shipment status">
        {([null, ...groups] as const).map(status => (
          <button key={status ?? 'all'} type="button" className="sales-shipment-count"
            aria-pressed={selectedGroup === status}
            onClick={() => {
              setSelectedGroup(status);
              setVisibleCount(25);
            }}>
            {status ? groupLabels[status] : 'All'}
          </button>
        ))}
      </div>}
    </div>
    {!result ? <p role="status">Loading shipment orders…</p>
      : !result.data ? <p role="alert">Shipment orders could not be loaded.</p>
      : !covered ? <p>Saved orders do not cover this date in the selected seven-day period.</p>
      : !orders.length ? <p>No matching orders for this date.</p>
      : <div className="sales-shipment-order-list">
        <div className="account-health-table-wrap">
          <table className="account-health-table">
            <thead><tr><th scope="col">Amazon Order ID</th><th scope="col">Purchase Date</th><th scope="col">Status</th>
              {showAge && <th scope="col">Pending Age</th>}<th scope="col">Fulfillment Channel</th></tr></thead>
            <tbody>{orders.slice(0, visibleCount).map(order => <tr key={order.orderId}>
              <td>{order.orderId}</td><td>{formatDate(order.date)}</td><td>{order.status}</td>
              {showAge && <td>{order.group === 'pending' ? <span className={`inventory-status${order.age >= 3 ? ' sales-shipment-aged' : order.age >= 1 ? ' inventory-status-warning' : ''}`}>
                {order.age === 0 ? 'Same day' : `${order.age} ${order.age === 1 ? 'day' : 'days'}`}
              </span> : '—'}</td>}<td>{order.fulfillmentChannel || 'Not provided'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {visibleCount < orders.length && <button type="button" className="sales-shipment-count" onClick={() => setVisibleCount(count => count + 25)}>Show more orders</button>}
      </div>}
  </section>;
}

export default function SalesProfitShipmentDemand({ refresh, endDate, fulfillment }: { refresh: number; endDate?: string; fulfillment: ReactNode }) {
  const current = useShipmentHistory(refresh, endDate);
  const history = current?.data;
  return <section className="sales-shipment-history" aria-label="Shipment analytics">
    {!current && <p role="status">Loading shipment history…</p>}
    {current && !history && <p role="status">Shipment history could not be loaded.</p>}
    {history && (
      <div className="inventory-overview-grid">
        <MovementTable title="Top moving products" products={history.demand?.top ?? null} />
        <MovementTable title="Slow / non-moving products" products={history.demand?.slow ?? null} />
      </div>
    )}
    {(history || fulfillment) && <div className="inventory-overview-grid sales-shipment-chart-grid">
      {history && <ShipmentStatusPanel data={history.shipmentStatus} />}
      {fulfillment}
    </div>}
  </section>;
}
