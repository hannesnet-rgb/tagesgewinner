import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { DataTable, HeartRateChart, TrendChart } from '../components/charts.jsx'
import { StageSteps } from '../components/SleepStages.jsx'
import { Card, Empty, Legend, Loaded, PageHeader, Segmented, Stats } from '../components/ui.jsx'
import { STAGES } from '../lib/colors.js'
import { useApi } from '../lib/data.jsx'
import { average, clock, dayLabel, hours, minutesOfDay, num, shiftDay, time } from '../lib/format.js'

const ranges = (...days) => days.map((d) => ({ value: d, label: `${d} Tage` }))

/** Trend eines Tageswertes mit umschaltbarem Zeitraum. */
function DailyTrend({ title, field, format, options = [7, 30, 90], ...chart }) {
  const [days, setDays] = useState(30)
  const state = useApi(`/daily?days=${days}`)
  return (
    <Card title={title} aside={<Segmented label="Zeitraum" options={ranges(...options)} value={days} onChange={setDays} />}>
      <Loaded state={state}>
        {(rows) => (
          <>
            <p className="mb-4 text-sm text-muted">
              Durchschnitt <span className="font-semibold text-ink">{format(average(rows.map((r) => r[field])))}</span>
              {chart.reference && `, gestrichelt: ${chart.reference.label}`}
            </p>
            <TrendChart rows={rows} series={[{ key: field }]} format={format} {...chart} />
            <DataTable rows={rows} columns={[{ label: title, value: (r) => format(r[field]) }]} />
          </>
        )}
      </Loaded>
    </Card>
  )
}

function DayPicker({ day, today, onChange }) {
  const button = 'grid size-9 place-items-center rounded-full border border-line bg-bg transition-colors hover:bg-raised disabled:opacity-35'
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={button} aria-label="Vorheriger Tag" onClick={() => onChange(shiftDay(day, -1))}>
        <ChevronLeft size={18} />
      </button>
      <span className="min-w-24 text-center text-sm font-medium">{day === today ? 'Heute' : dayLabel(day)}</span>
      <button type="button" className={button} aria-label="Nächster Tag" disabled={day >= today} onClick={() => onChange(shiftDay(day, 1))}>
        <ChevronRight size={18} />
      </button>
    </div>
  )
}

const formatMinutes = (x) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(Math.round(x % 60)).padStart(2, '0')}`

function HeartDay({ today }) {
  const [day, setDay] = useState(today)
  const state = useApi(`/heart-rate/${day}`)
  return (
    <>
      <Loaded state={state}>
        {(d) => (
          <Stats
            items={[
              { label: 'Ruhepuls', value: num(d.resting_hr), unit: 'bpm' },
              { label: 'Niedrigster', value: num(d.min_hr), unit: 'bpm' },
              { label: 'Höchster', value: num(d.max_hr), unit: 'bpm' },
            ]}
          />
        )}
      </Loaded>
      <Card title="Tagesverlauf" aside={<DayPicker day={day} today={today} onChange={setDay} />}>
        <Loaded state={state}>
          {(d) => (
            <HeartRateChart
              points={d.points.map((p) => ({ x: minutesOfDay(p.time), bpm: p.bpm }))}
              domain={[0, 1440]} ticks={[0, 360, 720, 1080, 1440]} formatX={formatMinutes}
            />
          )}
        </Loaded>
      </Card>
    </>
  )
}

export function HeartPage() {
  const overview = useApi('/overview')
  return (
    <>
      <PageHeader back="#/" title="Herzfrequenz" />
      <Loaded state={overview}>{(data) => <HeartDay key={data.date} today={data.date} />}</Loaded>
      <DailyTrend
        title="Ruheherzfrequenz" field="resting_hr" format={(v) => `${num(v)} bpm`}
        domain={[(min) => Math.floor(min - 2), (max) => Math.ceil(max + 2)]}
      />
    </>
  )
}

function Nights({ nights }) {
  const [picked, setPicked] = useState(null)
  const index = picked == null ? nights.length - 1 : nights.findIndex((n) => n.date === picked)
  const night = nights[index]
  if (!night) return <Empty>Noch keine Schlafdaten.</Empty>
  return (
    <>
      <Stats
        items={[
          { label: 'Schlafdauer', value: hours(night.total_s) },
          { label: 'Score', value: num(night.score), unit: 'von 100' },
          { label: 'Eingeschlafen', value: time(night.start_local), unit: 'Uhr' },
          { label: 'Aufgewacht', value: time(night.end_local), unit: 'Uhr' },
        ]}
      />
      <Card
        title="Schlafstadien"
        aside={
          <label className="text-sm text-muted">
            Nacht auf{' '}
            <select
              value={night.date}
              onChange={(e) => setPicked(e.target.value)}
              className="ml-1 rounded-full border border-line bg-bg px-3 py-2 font-medium text-ink"
            >
              {nights.toReversed().map((n) => <option key={n.date} value={n.date}>{dayLabel(n.date)}</option>)}
            </select>
          </label>
        }
      >
        <StageSteps night={night} />
        <p className="mt-4 text-sm text-muted">Anteile an der ganzen Nacht, nicht die zeitliche Abfolge.</p>
      </Card>
    </>
  )
}

export function SleepPage() {
  const [days, setDays] = useState(30)
  const state = useApi('/sleep?days=30')
  return (
    <>
      <PageHeader back="#/" title="Schlaf" />
      <Loaded state={state}>
        {(nights) => {
          const end = nights.at(-1)?.date
          const rows = end ? nights.filter((n) => n.date > shiftDay(end, -days)) : []
          return (
            <>
              <Nights nights={nights} />
              <Card title="Schlafdauer" aside={<Segmented label="Zeitraum" options={ranges(7, 30)} value={days} onChange={setDays} />}>
                <div className="mb-4 flex flex-wrap justify-between gap-3">
                  <p className="text-sm text-muted">
                    Durchschnitt <span className="font-semibold text-ink">{hours(average(rows.map((r) => r.total_s)))}</span>, ohne Wachphasen
                  </p>
                  <Legend items={STAGES} />
                </div>
                <TrendChart
                  kind="bar" rows={rows} series={STAGES} format={hours} scale={3600}
                  domain={[0, 10]} ticks={[0, 2, 4, 6, 8, 10]} axisFormat={(v) => `${v} h`}
                />
                <DataTable
                  rows={rows}
                  columns={[
                    { label: 'Dauer', value: (r) => hours(r.total_s) },
                    { label: 'Score', value: (r) => num(r.score) },
                    ...STAGES.map((s) => ({ label: s.label, value: (r) => clock(r[s.key] == null ? null : r[s.key] / 60) })),
                  ]}
                />
              </Card>
            </>
          )
        }}
      </Loaded>
    </>
  )
}

export function StepsPage() {
  const goal = useApi('/overview').data?.day?.step_goal
  return (
    <>
      <PageHeader back="#/" title="Schritte" />
      <DailyTrend title="Schritte pro Tag" field="steps" format={num} kind="bar" domain={[0, 'auto']} axisFormat={num}
        reference={goal ? { value: goal, label: `Ziel ${num(goal)}` } : undefined} />
      <DailyTrend title="Kalorien pro Tag" field="calories_total" format={(v) => `${num(v)} kcal`} kind="bar" domain={[0, 'auto']} axisFormat={num} />
    </>
  )
}

export function StressPage() {
  return (
    <>
      <PageHeader back="#/" title="Stress" subtitle="Bis 25 Ruhe, bis 50 niedrig, bis 75 mittel, darüber hoch" />
      <DailyTrend title="Durchschnittlicher Stress" field="stress_avg" format={num} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} />
    </>
  )
}

export function BatteryPage() {
  return (
    <>
      <PageHeader back="#/" title="Body Battery" />
      <DailyTrend title="Höchstwert des Tages" field="body_battery_max" format={num} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} />
      <DailyTrend title="Tiefstwert des Tages" field="body_battery_min" format={num} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} />
    </>
  )
}
