import { BatteryMedium, Brain, Footprints, HeartPulse, Moon } from 'lucide-react'
import ActivityCalendar from '../components/ActivityCalendar.jsx'
import { HeartRateChart } from '../components/charts.jsx'
import Hero from '../components/Hero.jsx'
import { StageStrip } from '../components/SleepStages.jsx'
import { Legend, Loaded, Tile, Value } from '../components/ui.jsx'
import { STAGES } from '../lib/colors.js'
import { useApi } from '../lib/data.jsx'
import { dayLabel, hours, minutesOfDay, num, time } from '../lib/format.js'

const stressText = (v) => (v == null ? 'Noch keine Daten' : v <= 25 ? 'Ruhe' : v <= 50 ? 'Niedrig' : v <= 75 ? 'Mittel' : 'Hoch')

function Meter({ value, max }) {
  return (
    <div className="h-2 rounded-full bg-[#26324d]" aria-hidden>
      <div className="h-full rounded-full bg-accent" style={{ width: `${max ? Math.min(100, ((value ?? 0) / max) * 100) : 0}%` }} />
    </div>
  )
}

/** Sieben schmale Balken, der heutige hervorgehoben. */
function WeekBars({ week, field, max }) {
  const top = max ?? Math.max(1, ...week.map((d) => d[field] ?? 0))
  return (
    <div className="flex h-12 items-end justify-between gap-1.5" aria-hidden>
      {week.map((d, i) => (
        <span
          key={d.date}
          className={`max-w-6 flex-1 rounded-t-[3px] ${i === week.length - 1 ? 'bg-accent' : 'bg-[#2f3f63]'}`}
          style={{ height: `${Math.max(4, ((d[field] ?? 0) / top) * 100)}%` }}
        />
      ))}
    </div>
  )
}

function Tiles({ data }) {
  const { day, sleep, week } = data
  const calendar = useApi('/calendar?weeks=12').data
  const points = data.heart_rate.map((p) => ({ x: minutesOfDay(p.time), bpm: p.bpm }))
  const latest = data.heart_rate.at(-1)
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <Tile href="#/herz" icon={HeartPulse} title="Herzfrequenz" className="col-span-2 lg:row-span-2">
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Value unit="bpm" size="text-5xl">{num(latest?.bpm)}</Value>
            <p className="mt-1 text-sm text-muted">{latest ? `Zuletzt um ${latest.time} Uhr` : 'Heute noch keine Daten'}</p>
          </div>
          <dl className="tnum flex gap-5 text-sm">
            {[['Ruhe', day?.resting_hr], ['Min', day?.min_hr], ['Max', day?.max_hr]].map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted">{label}</dt>
                <dd className="text-lg font-semibold">{num(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="mt-4 h-36 min-h-36 flex-1">
          <HeartRateChart bare points={points} domain={[0, 1440]} />
        </div>
      </Tile>

      <Tile href="#/schlaf" icon={Moon} title="Schlaf" className="col-span-2">
        {sleep ? (
          <>
            <div className="mt-3 flex items-end justify-between gap-3">
              <div>
                <Value size="text-4xl">{hours(sleep.total_s)}</Value>
                <p className="mt-1 text-sm text-muted">
                  {sleep.date === data.date ? 'Letzte Nacht' : `Nacht auf ${dayLabel(sleep.date)}`}, {time(sleep.start_local)} bis {time(sleep.end_local)}
                </p>
              </div>
              <div className="text-right">
                <Value size="text-4xl">{num(sleep.score)}</Value>
                <p className="mt-1 text-sm text-muted">Score</p>
              </div>
            </div>
            <div className="mt-auto space-y-3 pt-5">
              <StageStrip night={sleep} />
              <Legend items={STAGES} />
            </div>
          </>
        ) : (
          <p className="my-auto py-8 text-sm text-muted">Noch keine Schlafdaten für heute oder gestern.</p>
        )}
      </Tile>

      <Tile href="#/schritte" icon={Footprints} title="Schritte">
        <div className="mt-3"><Value>{num(day?.steps)}</Value></div>
        <p className="mt-1 mb-4 text-sm text-muted">{day?.step_goal ? `Ziel ${num(day.step_goal)}` : 'Kein Ziel gesetzt'}</p>
        <div className="mt-auto space-y-4">
          <WeekBars week={week} field="steps" />
          <Meter value={day?.steps} max={day?.step_goal} />
        </div>
      </Tile>

      <Tile href="#/stress" icon={Brain} title="Stress">
        <div className="mt-3"><Value>{num(day?.stress_avg)}</Value></div>
        <p className="mt-1 mb-4 text-sm text-muted">{stressText(day?.stress_avg)}</p>
        <div className="mt-auto space-y-4">
          <WeekBars week={week} field="stress_avg" />
          <Meter value={day?.stress_avg} max={100} />
        </div>
      </Tile>

      <Tile href="#/body-battery" icon={BatteryMedium} title="Body Battery" className="col-span-2 lg:col-span-1">
        <div className="mt-3"><Value size="text-5xl">{num(day?.body_battery_latest)}</Value></div>
        <p className="mt-1 mb-4 text-sm text-muted">
          Heute {num(day?.body_battery_min)} bis {num(day?.body_battery_max)}
        </p>
        <div className="mt-auto space-y-4">
          <WeekBars week={week} field="body_battery_max" max={100} />
          <Meter value={day?.body_battery_latest} max={100} />
        </div>
      </Tile>

      {calendar && <ActivityCalendar data={calendar} className="col-span-2 lg:col-span-3" />}
    </div>
  )
}

export default function Overview() {
  const state = useApi('/overview')
  return <Loaded state={state}>{(data) => <><Hero date={data.date} /><Tiles data={data} /></>}</Loaded>
}
