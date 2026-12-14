'use client';
import { ChartNoAxesCombined } from 'lucide-react';

type Props = { columns: string[]; rows: (string | number | null)[][]; interval: string };

const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortMonth = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function axisPeriod(period: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) return shortDay.format(new Date(`${period}T00:00:00Z`));
  if (/^\d{4}-\d{2}$/.test(period)) return shortMonth.format(new Date(`${period}-01T00:00:00Z`));
  const weekStart = period.match(/^(\d{2}) ([A-Za-z]{3}) \d{4} – /);
  return weekStart ? `${weekStart[2]} ${Number(weekStart[1])}` : period;
}

export default function SalesProfitTrendChart({ columns, rows, interval }: Props) {
  const periodIndex = columns.indexOf('Period');
  const profitIndex = columns.indexOf('Provisional Profit (USD)');
  const data = rows.map(row => ({
    period: String(row[periodIndex] ?? ''),
    value: row[profitIndex] == null || row[profitIndex] === '' ? null : Number(row[profitIndex]),
  }));
  const values = data.map(point => point.value).filter((value): value is number => value != null && Number.isFinite(value));
  if (!values.length) return <section className="sales-profit-trend-chart"><h3>No provisional profit trend data for this range.</h3></section>;

  const width = 900, height = 320, left = 76, right = 22, top = 22, bottom = 50;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  let min = Math.min(0, ...values), max = Math.max(0, ...values);
  if (min === max) { min -= 1; max += 1; }
  const x = (index: number) => data.length <= 1 ? left + plotWidth / 2 : left + index * plotWidth / (data.length - 1);
  const y = (value: number) => top + (max - value) / (max - min) * plotHeight;
  const points = data.flatMap((point, index) => point.value == null || !Number.isFinite(point.value) ? [] : [`${x(index)},${y(point.value)}`]).join(' ');
  const ticks = Array.from({ length: 5 }, (_, i) => max - (max - min) * i / 4);
  const lastIndex = data.length - 1;
  const labelCount = Math.min(data.length, 7);
  const labelIndices = Array.from({ length: labelCount }, (_, index) =>
    Math.round(index * lastIndex / Math.max(1, labelCount - 1)));
  const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

  return <section className="sales-profit-trend-chart" aria-label={`${interval} provisional profit trend chart`}>
    <header>
      <div><span className="sales-fulfillment-icon"><ChartNoAxesCombined size={16} aria-hidden="true" /></span><h3>{interval} Provisional Profit Trend</h3></div>
      <span className="sales-profit-trend-legend"><i />Provisional profit</span>
    </header>
    <p>Calculated as net sales minus estimated handling charges. Actual total profit needs product cost and other cost data.</p>
    <div className="sales-profit-trend-scroll">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${data.length} ${interval.toLowerCase()} provisional profit points`}>
        {ticks.map((tick, index) => <g key={index}>
          <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className="sales-profit-trend-grid" />
          <text x={left - 10} y={y(tick) + 4} textAnchor="end" className="sales-profit-trend-axis">${compact.format(tick)}</text>
        </g>)}
        <polyline points={points} fill="none" className="sales-profit-trend-line" />
        {data.map((point, index) => point.value == null || !Number.isFinite(point.value) ? null : <circle key={`${point.period}-${index}`} cx={x(index)} cy={y(point.value)} r="3.5" className="sales-profit-trend-point"><title>{`${point.period}: ${currency.format(point.value)}`}</title></circle>)}
        {labelIndices.map(index => (
          <text key={index} x={x(index)} y={height - 18}
            textAnchor={lastIndex === 0 ? 'middle' : index === 0 ? 'start' : index === lastIndex ? 'end' : 'middle'}
            className="sales-profit-trend-axis sales-profit-trend-date">
            <title>{data[index].period}</title>
            {axisPeriod(data[index].period)}
          </text>
        ))}
      </svg>
    </div>
  </section>;
}
