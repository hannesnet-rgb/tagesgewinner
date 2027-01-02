import { Activity, ChevronRight, Droplets, Flame, Footprints } from 'lucide-react'
import { useState } from 'react'
import { addDays, lastDays, mondayOf, weekdayShort } from '../lib/dates.js'
import { dec, duration, int } from '../lib/format.js'
import { SPORTS } from '../lib/sports.js'
import { store } from '../lib/store.js'
import DayForm from './DayForm.jsx'
import Heatmap from './Heatmap.jsx'
import Hero from './Hero.jsx'
import SettingsModal from './SettingsModal.jsx'
import TrendModal from './TrendModal.jsx'
import { FormError, Progress, useSubmit } from './ui.jsx'

const Label = ({ Icon, children, more }) => (
  <span className="flex items-center gap-2 text-sm font-medium text-muted">
    <Icon size={16} className="text-accent-bright" /> {children}
    {more && <ChevronRight size={16} className="ml-auto text-zinc-500" />}
  </span>
)

const Figure = ({ value, unit, small }) => (
  <span className={`block ${small ? 'text-2xl sm:text-4xl' : 'text-4xl'} font-bold tracking-tight`}>
    {value} <span className="text-sm font-normal sm:text-base tracking-normal text-muted">{unit}</span>
  </span>
)

const tile = 'card flex min-w-0 flex-col gap-4 p-4 text-left sm:p-5 md:col-span-2'

/** Sieben kleine Balken als Vorschau auf das Diagramm. */
function WeekBars({ days, today, goal, field }) {
  const keys = lastDays(today, 7)
  const max = Math.max(goal, ...keys.map((k) => days.get(k)?.[field] ?? 0))
  return (
    <span aria-hidden="true" className="mt-auto grid grid-cols-7 gap-1 sm:gap-2">
      {keys.map((k) => (
        <span key={k} className="flex flex-col items-center gap-1.5 text-[11px] text-zinc-500">
          <span className="flex h-14 w-full items-end justify-center">
            <span className={`w-full max-w-5 rounded-t ${k === today ? 'bg-accent-bright' : 'bg-accent-deep'}`}
              style={{ height: `${((days.get(k)?.[field] ?? 0) / max) * 100}%` }} />
          </span>
          {weekdayShort(k)}
        </span>
      ))}
    </span>
  )
}

function CalorieTile({ day, settings, onClick }) {
  const eaten = day?.calories_eaten ?? 0
  const burned = day?.burned_effective ?? settings.basal_kcal
  const left = settings.calorie_goal - eaten
  const balance = eaten - burned
  const cells = [
    [day && !day.burned_is_estimate ? 'Verbrannt' : 'Verbrannt (geschätzt)', `${int(burned)} kcal`],
    [balance > 0 ? 'Überschuss' : 'Defizit', `${int(Math.abs(balance))} kcal`],
  ]
  return (
    <button type="button" onClick={onClick} className={`${tile} col-span-2 transition-colors hover:border-zinc-600`}>
      <Label Icon={Flame} more>Kalorien</Label>
      <Figure value={int(eaten)} unit={`/ ${int(settings.calorie_goal)} kcal`} />
      <span className="block space-y-2">
        <Progress value={eaten} goal={settings.calorie_goal} label="Kalorienziel" />
        <span className="block text-xs text-muted">{left >= 0 ? `Noch ${int(left)} kcal bis zum Ziel` : `${int(-left)} kcal über dem Ziel`}</span>
      </span>
      <span className="mt-auto grid grid-cols-2 gap-3 border-t border-line pt-4">
        {cells.map(([label, value]) => (
          <span key={label}>
            <span className="block text-xs text-muted">{label}</span>
            <span className="mt-1 block font-semibold tabular-nums">{value}</span>
          </span>
        ))}
      </span>
    </button>
  )
}

function StepTile({ days, today, goal, onClick }) {
  const steps = days.get(today)?.steps ?? 0
  return (
    <button type="button" onClick={onClick} className={`${tile} col-span-2 transition-colors hover:border-zinc-600`}>
      <Label Icon={Footprints} more>Schritte</Label>
      <Figure value={int(steps)} unit={`/ ${int(goal)}`} />
      <span className="block space-y-2">
        <Progress value={steps} goal={goal} label="Schrittziel" />
        <span className="block text-xs text-muted">{steps >= goal ? 'Ziel erreicht' : `Noch ${int(goal - steps)} Schritte bis zum Ziel`}</span>
      </span>
      <WeekBars field="steps" days={days} today={today} goal={goal} />
    </button>
  )
}

function ActivityTile({ workouts, today, onOpenSport }) {
  const monday = mondayOf(today)
  const end = addDays(monday, 7)
  const week = workouts.filter((w) => w.started_at >= monday && w.started_at < end)
  const ofToday = week.filter((w) => w.started_at.startsWith(today))
  const total = (list) => list.reduce((sum, w) => sum + w.duration_min, 0)
  return (
    <button type="button" onClick={onOpenSport} className={`${tile} transition-colors hover:border-zinc-600`}>
      <Label Icon={Activity} more>Aktivität</Label>
      <span className="block">
        <span className="block text-2xl font-bold tracking-tight sm:text-4xl">{duration(total(week))}</span>
        <span className="mt-2 block text-xs text-muted">{week.length} {week.length === 1 ? 'Training' : 'Trainings'} diese Woche</span>
      </span>
      <span className="mt-auto block border-t border-line pt-4">
        <span className="block text-xs text-muted">Heute{ofToday.length > 0 && `, ${duration(total(ofToday))}`}</span>
        {ofToday.length === 0 && <span className="mt-2 block text-sm">Noch kein Training</span>}
        {ofToday.slice(0, 3).map((w) => {
          const { Icon } = SPORTS[w.sport]
          return (
            <span key={w.id} className="mt-2 flex items-center gap-2 text-sm font-medium">
              <Icon size={16} className="shrink-0 text-accent-bright" /> <span className="truncate">{w.title}</span>
              <span className="ml-auto hidden shrink-0 font-normal text-muted sm:inline">{duration(w.duration_min)}</span>
            </span>
          )
        })}
        {ofToday.length > 3 && <span className="mt-2 block text-xs text-muted">und {ofToday.length - 3} weitere</span>}
      </span>
    </button>
  )
}

function WaterTile({ days, today, goal, reload }) {
  const day = days.get(today)
  const { busy, error, run } = useSubmit()
  const water = day?.water_l ?? 0
  const add = (amount) => run(async () => {
    store.saveDay(today, {
      steps: day?.steps ?? null,
      calories_eaten: day?.calories_eaten ?? null,
      calories_burned: day?.calories_burned ?? null,
      note: day?.note ?? null,
      water_l: Math.round((water + amount) * 100) / 100,
    })
    await reload()
  })
  return (
    <section className={tile}>
      <Label Icon={Droplets}>Wasser</Label>
      <Figure value={dec(water)} small unit={`/ ${dec(goal)} l`} />
      <Progress value={water} goal={goal} label="Wasserziel" />
      <FormError>{error}</FormError>
      <WeekBars field="water_l" days={days} today={today} goal={goal} />
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {[0.25, 0.5].map((amount) => (
          <button key={amount} type="button" disabled={busy || water + amount > 20} onClick={() => add(amount)} className="btn-quiet px-2">
            +{dec(amount)}<span className="-ml-1 hidden sm:inline"> l</span><span className="sr-only sm:hidden">Liter</span>
          </button>
        ))}
      </div>
    </section>
  )
}

export default function Overview({ data, today, reload, onOpenSport }) {
  const { days, workouts, settings } = data
  const [trend, setTrend] = useState(null)
  const [editDate, setEditDate] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const demo = useSubmit()
  const day = days.get(today)

  return (
    <>
      <Hero today={today} note={day?.note} onAdd={() => setEditDate(today)} onSettings={() => setSettingsOpen(true)} />
      {data.hasDemo && (
        <section className="card mt-3 flex flex-wrap items-center justify-between gap-3 p-4 text-sm sm:mt-4">
          <p className="min-w-0 flex-1 basis-48 text-muted">Du siehst Beispieldaten. Eigene Einträge bleiben beim Löschen erhalten.</p>
          <button type="button" className="btn-quiet" onClick={() => demo.run(async () => { store.removeDemo(); await reload() })}>Beispiele löschen</button>
          <FormError>{demo.error}</FormError>
        </section>
      )}
      <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:gap-4 md:grid-cols-6">
        <CalorieTile day={day} settings={settings} onClick={() => setTrend('calories')} />
        <StepTile days={days} today={today} goal={settings.step_goal} onClick={() => setTrend('steps')} />
        <ActivityTile workouts={workouts} today={today} onOpenSport={onOpenSport} />
        <WaterTile days={days} today={today} goal={settings.water_goal_l} reload={reload} />
        <Heatmap days={days} settings={settings} today={today} onSelect={setEditDate} />
      </div>
      {trend && (
        <TrendModal metric={trend} days={days} settings={settings} today={today} onClose={() => setTrend(null)} onEdit={setEditDate} />
      )}
      {editDate && (
        <DayForm
          date={editDate} days={days} today={today} onClose={() => setEditDate(null)}
          onSaved={async () => { await reload(); setEditDate(null) }}
        />
      )}
      {settingsOpen && (
        <SettingsModal
          key={JSON.stringify(settings)} settings={settings} lastExport={data.lastExport} today={today} onChanged={reload} onClose={() => setSettingsOpen(false)}
          onSaved={async () => { await reload(); setSettingsOpen(false) }}
        />
      )}
    </>
  )
}
