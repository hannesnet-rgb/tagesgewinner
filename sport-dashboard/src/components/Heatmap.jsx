import { useState } from 'react'
import { addDays, fromKey, longDate, mondayOf } from '../lib/dates.js'
import { int } from '../lib/format.js'
import { isActive, reachedSteps, streak } from '../lib/stats.js'
import { Segmented } from './ui.jsx'

const STYLES = ['bg-raised text-zinc-400', 'bg-accent-deep text-white', 'bg-accent-bright text-white']
const LEGEND = ['Keins', 'Training oder Schrittziel', 'Beides']

function describe(day) {
  if (!day) return 'kein Eintrag'
  const parts = [`${day.steps == null ? 'keine' : int(day.steps)} Schritte`]
  if (day.workout_count) parts.push(`${day.workout_count} Training, ${day.workout_minutes} Minuten`)
  return parts.join(', ')
}

export default function Heatmap({ days, settings, today, onSelect }) {
  const [weeks, setWeeks] = useState(5)
  const goal = settings.step_goal
  const first = addDays(mondayOf(today), -7 * (weeks - 1))
  const keys = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i))
  const active = keys.filter((k) => isActive(days.get(k), goal)).length
  const current = streak(days, goal, today)

  return (
    <section className="card col-span-2 p-4 sm:p-5 md:col-span-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-muted">Aktive Tage</h2>
          <p className="mt-1 text-2xl font-bold tracking-tight">
            {current} {current === 1 ? 'Tag' : 'Tage'} <span className="text-sm font-normal text-muted">in Folge, {active} in {weeks} Wochen</span>
          </p>
        </div>
        <Segmented
          label="Zeitraum" value={weeks} onChange={setWeeks}
          options={[{ value: 5, label: '5 Wochen' }, { value: 12, label: '12 Wochen' }]}
        />
      </div>
      <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-xs">
        {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => <span key={d} className="pb-1 text-zinc-500">{d}</span>)}
        {keys.map((k) => {
          const day = days.get(k)
          const date = fromKey(k).getDate()
          if (k > today) return <span key={k} className="grid h-9 place-items-center rounded-lg border border-line text-zinc-600">{date}</span>
          const level = (day?.workout_count > 0) + reachedSteps(day, goal)
          const text = `${longDate(k)}: ${describe(day)}`
          return (
            <button
              key={k} type="button" title={text} aria-label={text} onClick={() => onSelect(k)}
              className={`h-9 rounded-lg font-medium tabular-nums transition hover:brightness-125 ${STYLES[level]} ${k === today ? 'ring-2 ring-white' : ''}`}
            >
              {date}
            </button>
          )
        })}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
        {LEGEND.map((label, i) => (
          <span key={label} className="flex items-center gap-2"><i className={`size-3 rounded ${STYLES[i]}`} /> {label}</span>
        ))}
      </div>
    </section>
  )
}
