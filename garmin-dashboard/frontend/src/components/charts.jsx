import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { ACCENT, AXIS, GRID } from '../lib/colors.js'
import { dayLabel, shortDate } from '../lib/format.js'
import { Empty } from './ui.jsx'

const axis = { stroke: GRID, tick: { fill: AXIS, fontSize: 12 }, tickLine: false }
const yAxis = { ...axis, axisLine: false, width: 50 }
const margin = { top: 8, right: 10, bottom: 0, left: 0 }

function TooltipBox({ active, payload, label, title, rows }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-[#34343d] bg-raised px-3 py-2 text-sm shadow-xl">
      <p className="text-muted">{title(label)}</p>
      {rows(payload[0].payload).map((row) => (
        <p key={row.label ?? row.value} className="tnum flex items-center gap-2 font-semibold">
          {row.color && <span className="size-2.5 rounded-[3px]" style={{ background: row.color }} />}
          {row.label && <span className="font-normal text-muted">{row.label}</span>}
          <span className="ml-auto">{row.value}</span>
        </p>
      ))}
    </div>
  )
}

/** Pulsverlauf. x ist eine Zahl (Minuten oder Sekunden), formatX macht daraus Text. */
export function HeartRateChart({ points, domain, ticks, formatX, height = 260, bare = false }) {
  if (points.length < 2) {
    return <Empty className={bare ? 'h-full' : undefined}>Noch keine Herzfrequenzdaten.</Empty>
  }
  const id = bare ? 'hr-bare' : 'hr-full'
  const values = points.map((p) => p.bpm)
  const spread = Math.max(...values) - Math.min(...values)
  const step = spread > 75 ? 20 : 10
  const low = Math.floor((Math.min(...values) - 2) / step) * step
  const high = Math.ceil((Math.max(...values) + 2) / step) * step
  const yTicks = Array.from({ length: (high - low) / step + 1 }, (_, i) => low + i * step)
  return (
    <ResponsiveContainer width="100%" height={bare ? '100%' : height} minWidth={0}>
      <AreaChart data={points} margin={bare ? { top: 4, right: 0, bottom: 0, left: 0 } : margin} accessibilityLayer={!bare}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={ACCENT} stopOpacity={0.28} />
            <stop offset="1" stopColor={ACCENT} stopOpacity={0} />
          </linearGradient>
        </defs>
        {!bare && <CartesianGrid vertical={false} stroke={GRID} />}
        <XAxis dataKey="x" type="number" domain={domain} ticks={ticks} tickFormatter={formatX} hide={bare} {...axis} />
        <YAxis domain={[low, high]} ticks={yTicks} hide={bare} {...yAxis} />
        {!bare && (
          <Tooltip
            cursor={{ stroke: AXIS, strokeWidth: 1 }}
            content={<TooltipBox title={formatX} rows={(p) => [{ value: `${p.bpm} bpm` }]} />}
          />
        )}
        <Area
          dataKey="bpm" type="monotone" stroke={ACCENT} strokeWidth={2} fill={`url(#${id})`} isAnimationActive={false}
          activeDot={bare ? false : { r: 5, fill: ACCENT, stroke: '#141418', strokeWidth: 2 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/**
 * Trend über Tage, als Linie oder Balken.
 * series mit mehreren Einträgen ergibt gestapelte Balken; scale rechnet für die Achse um.
 */
export function TrendChart({ rows, series, format, kind = 'line', scale = 1, reference, domain = ['auto', 'auto'], ticks, axisFormat }) {
  const data = rows.map((row) => ({ ...row, ...Object.fromEntries(series.map((s) => [`_${s.key}`, row[s.key] == null ? null : row[s.key] / scale])) }))
  if (!data.some((row) => series.some((s) => row[`_${s.key}`] != null))) return <Empty>Keine Werte in diesem Zeitraum.</Empty>

  const Chart = kind === 'line' ? LineChart : BarChart
  const tooltip = (row) =>
    series.map((s) => ({ label: series.length > 1 ? s.label : null, color: series.length > 1 ? s.color : null, value: format(row[s.key]) }))
  return (
    <ResponsiveContainer width="100%" height={260} minWidth={0}>
      <Chart data={data} margin={margin} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={28} {...axis} />
        <YAxis domain={domain} ticks={ticks} tickFormatter={axisFormat} allowDecimals={false} {...yAxis} />
        <Tooltip
          cursor={kind === 'line' ? { stroke: AXIS, strokeWidth: 1 } : { fill: '#ffffff0a' }}
          content={<TooltipBox title={dayLabel} rows={tooltip} />}
        />
        {series.map((s, i) =>
          kind === 'line' ? (
            <Line
              key={s.key} dataKey={`_${s.key}`} type="linear" stroke={s.color ?? ACCENT} strokeWidth={2} connectNulls
              isAnimationActive={false} dot={data.length <= 31 ? { r: 4, fill: ACCENT, stroke: '#141418', strokeWidth: 2 } : false}
              activeDot={{ r: 5, fill: ACCENT, stroke: '#141418', strokeWidth: 2 }}
            />
          ) : (
            <Bar
              key={s.key} dataKey={`_${s.key}`} stackId="a" fill={s.color ?? ACCENT} maxBarSize={24} isAnimationActive={false}
              radius={i === series.length - 1 ? [4, 4, 0, 0] : 0} stroke="#141418" strokeWidth={series.length > 1 ? 1 : 0}
            />
          ),
        )}
        {reference && (
          <ReferenceLine
            y={reference.value / scale} stroke={AXIS} strokeWidth={1.5} strokeDasharray="6 4"
          />
        )}
      </Chart>
    </ResponsiveContainer>
  )
}

/** Dieselben Werte als Tabelle, zugeklappt. */
export function DataTable({ rows, columns }) {
  return (
    <details className="mt-4 text-sm">
      <summary className="w-fit cursor-pointer text-muted hover:text-ink">Werte als Tabelle</summary>
      <div className="mt-3 max-h-72 overflow-auto">
        <table className="tnum w-full text-left">
          <thead className="sticky top-0 bg-card text-muted">
            <tr>
              <th className="py-1.5 pr-4 font-medium">Tag</th>
              {columns.map((c) => <th key={c.label} className="py-1.5 pr-4 font-medium">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.toReversed().map((row) => (
              <tr key={row.date} className="border-t border-line">
                <td className="py-1.5 pr-4 whitespace-nowrap">{dayLabel(row.date)}</td>
                {columns.map((c) => <td key={c.label} className="py-1.5 pr-4 whitespace-nowrap">{c.value(row)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
