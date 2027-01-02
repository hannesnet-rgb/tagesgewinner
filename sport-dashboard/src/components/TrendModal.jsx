import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { lastDays, mediumDate, shortDate, weekdayShort } from '../lib/dates.js'
import { int } from '../lib/format.js'
import { averageBeforeToday, reachedSteps } from '../lib/stats.js'
import { Bars, CalorieLines } from './charts.jsx'
import { Modal, Segmented } from './ui.jsx'

const kcal = (v) => (v == null ? 'k. A.' : `${int(v)} kcal`)
const steps = (v) => (v == null ? 'k. A.' : int(v))

const Stat = ({ label, value }) => (
  <div className="rounded-xl border border-line bg-page p-3">
    <p className="text-xs text-muted">{label}</p>
    <p className="mt-1 font-semibold tabular-nums">{value}</p>
  </div>
)

export default function TrendModal({ metric, days, settings, today, onClose, onEdit }) {
  const [range, setRange] = useState(7)
  const keys = lastDays(today, range)
  const average = (pick) => averageBeforeToday(days, today, range, pick)
  const base = (key) => ({ label: range === 7 ? weekdayShort(key) : shortDate(key), title: mediumDate(key) })
  const isSteps = metric === 'steps'

  const goalDays = keys.filter((k) => reachedSteps(days.get(k), settings.step_goal)).length
  const stats = isSteps
    ? [['Ø pro Tag', steps(average((d) => d.steps))], ['Ziel erreicht', `${goalDays} von ${range} Tagen`]]
    : [['Ø gegessen', kcal(average((d) => d.calories_eaten))], ['Ø verbrannt', kcal(average((d) => d.burned_effective))]]

  return (
    <Modal wide title={isSteps ? 'Schritte' : 'Kalorien'} onClose={onClose}>
      <Segmented
        label="Zeitraum" value={range} onChange={setRange}
        options={[{ value: 7, label: '7 Tage' }, { value: 30, label: '30 Tage' }]}
      />
      <div className="my-4 grid grid-cols-2 gap-3">
        {stats.map(([label, value]) => <Stat key={label} label={label} value={value} />)}
      </div>
      {isSteps ? (
        <Bars
          label={`Schritte der letzten ${range} Tage`}
          data={keys.map((k) => ({ ...base(k), value: days.get(k)?.steps ?? null }))}
          goal={settings.step_goal}
          rows={(p) => [['Schritte', steps(p.value)], ['Ziel', int(settings.step_goal)]]}
        />
      ) : (
        <CalorieLines
          label={`Gegessene und verbrannte Kalorien der letzten ${range} Tage`}
          data={keys.map((k) => ({ ...base(k), eaten: days.get(k)?.calories_eaten ?? null, burned: days.get(k)?.burned_effective ?? null }))}
          rows={(p) => [['Gegessen', kcal(p.eaten)], ['Verbrannt', kcal(p.burned)]]}
        />
      )}
      <p className="mt-2 text-xs text-zinc-500">Durchschnitte ohne den heutigen Tag.</p>
      <ul className="mt-4 divide-y divide-line border-t border-line">
        {[...keys].reverse().map((k) => {
          const day = days.get(k)
          return (
            <li key={k}>
              <button type="button" onClick={() => onEdit(k)} className="flex w-full items-center gap-3 py-3 text-left text-sm hover:bg-raised">
                <span className="w-24 shrink-0 text-muted">{k === today ? 'Heute' : mediumDate(k)}</span>
                <span className="flex-1 font-medium tabular-nums">
                  {isSteps ? steps(day?.steps) : kcal(day?.calories_eaten)}
                </span>
                {!isSteps && day && <span className="text-xs text-muted tabular-nums">{kcal(day.burned_effective)} verbrannt</span>}
                <Pencil size={14} className="shrink-0 text-zinc-500" aria-label="Bearbeiten" />
              </button>
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}
