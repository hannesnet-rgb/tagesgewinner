import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { int } from '../lib/format.js'

const BLUE = '#3b82f6'
const GREY = '#a1a1aa'
const axis = { tick: { fill: '#8b8b95', fontSize: 11 }, tickLine: false, axisLine: false }
const xAxis = { ...axis, interval: 'preserveStartEnd', minTickGap: 14, tickMargin: 8 }
const yAxis = { ...axis, width: 46, tickFormatter: int }
const margin = { top: 20, right: 6, bottom: 0, left: 0 }
const grid = <CartesianGrid vertical={false} stroke="#232329" />

function ChartTooltip({ active, payload, rows }) {
  if (!active || !payload?.length) return null
  const point = payload[0].payload
  return (
    <div className="rounded-xl border border-line bg-raised px-3 py-2 text-xs shadow-xl">
      <p className="mb-1 font-medium text-white">{point.title}</p>
      {rows(point).map(([label, value]) => (
        <p key={label} className="flex justify-between gap-4 text-muted">
          {label} <span className="font-medium text-white tabular-nums">{value}</span>
        </p>
      ))}
    </div>
  )
}

/** Balken für eine Reihe. data: { label, title, value } */
export function Bars({ data, goal, rows, tickFormatter = int, height = 220, label }) {
  return (
    <div>
      {goal && (
        <p className="flex items-center gap-2 text-xs text-muted">
          <i className="w-4 border-t-2 border-dashed border-zinc-300" /> Ziel {int(goal)}
        </p>
      )}
      <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={margin}>
          {grid}
          <XAxis dataKey="label" {...xAxis} />
          <YAxis {...yAxis} tickFormatter={tickFormatter} />
          <Tooltip cursor={{ fill: '#ffffff0a' }} content={<ChartTooltip rows={rows} />} />
          <Bar dataKey="value" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          {goal && <ReferenceLine y={goal} stroke="#d4d4d8" strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain" />}
        </BarChart>
      </ResponsiveContainer>
      </div>
    </div>
  )
}

/** Gegessen als blaue Fläche, verbrannt als graue Linie. */
export function CalorieLines({ data, rows, label }) {
  return (
    <div>
      <div className="mb-2 flex gap-5 text-xs text-muted">
        <span className="flex items-center gap-2"><i className="h-0.5 w-4 rounded bg-accent-bright" /> Gegessen</span>
        <span className="flex items-center gap-2"><i className="h-0.5 w-4 rounded bg-muted" /> Verbrannt</span>
      </div>
      <div role="img" aria-label={label} className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={margin}>
            {grid}
            <XAxis dataKey="label" {...xAxis} />
            <YAxis {...yAxis} />
            <Tooltip cursor={{ stroke: '#52525b' }} content={<ChartTooltip rows={rows} />} />
            <Line dataKey="burned" stroke={GREY} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Area dataKey="eaten" stroke={BLUE} strokeWidth={2} fill={BLUE} fillOpacity={0.1} isAnimationActive={false}
              dot={data.length <= 7 && { r: 4, fill: BLUE, fillOpacity: 1, stroke: '#141418', strokeWidth: 2 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
