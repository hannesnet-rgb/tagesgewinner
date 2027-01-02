import { ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { addDays, mediumDate, shortDate } from '../lib/dates.js'
import { dec, duration, int } from '../lib/format.js'
import { distance, SPORTS } from '../lib/sports.js'
import { weeklyTotals } from '../lib/stats.js'
import { Bars } from './charts.jsx'
import { Segmented } from './ui.jsx'
import WorkoutDetail from './WorkoutDetail.jsx'
import WorkoutForm from './WorkoutForm.jsx'

const FILTERS = [['all', 'Alle'], ...Object.entries(SPORTS).map(([key, s]) => [key, s.label])]

function WeeklyChart({ workouts, filter, today }) {
  const [wanted, setMetric] = useState('time')
  const [weeks, setWeeks] = useState(6)
  const metric = filter === 'gym' ? 'time' : wanted
  const metres = filter === 'swimming'
  const showDistance = (m) => (metres ? `${int(m)} m` : `${dec(Math.round(m / 100) / 10)} km`)
  const totals = weeklyTotals(workouts, today, weeks)
  const current = totals.at(-1)
  const data = totals.map((t) => ({
    ...t,
    label: shortDate(t.week),
    title: `${shortDate(t.week)} bis ${shortDate(addDays(t.week, 6))}`,
    value: metric === 'time' ? t.minutes / 60 : t.metres / (metres ? 1 : 1000),
  }))
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-medium text-muted">{metric === 'time' ? 'Trainingszeit' : 'Distanz'} diese Woche</h2>
          <p className="mt-1 text-3xl font-bold tracking-tight">{metric === 'time' ? duration(current.minutes) : showDistance(current.metres)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented label="Messwert" value={metric} onChange={setMetric}
            options={[{ value: 'time', label: 'Zeit' }, { value: 'distance', label: 'Distanz', disabled: filter === 'gym' }]} />
          <Segmented label="Zeitraum" value={weeks} onChange={setWeeks}
            options={[{ value: 6, label: '6 Wochen' }, { value: 12, label: '12 Wochen' }]} />
        </div>
      </div>
      <p className="mt-4 text-xs text-zinc-500">{metric === 'time' ? 'Stunden' : metres ? 'Meter' : 'Kilometer'} pro Woche, Beschriftung: Montag</p>
      <Bars
        height={190} data={data} tickFormatter={dec}
        label={`${metric === 'time' ? 'Trainingszeit' : 'Distanz'} der letzten ${weeks} Wochen`}
        rows={(p) => [
          ['Zeit', duration(p.minutes)],
          ...(filter === 'gym' ? [] : [['Distanz', showDistance(p.metres)]]),
          ['Trainings', p.count],
        ]}
      />
    </section>
  )
}

function WorkoutRow({ workout: w, today, onClick }) {
  const { label, Icon } = SPORTS[w.sport]
  const date = w.started_at.slice(0, 10)
  const facts = [duration(w.duration_min), w.distance_m && distance(w), w.calories != null && `${int(w.calories)} kcal`].filter(Boolean)
  return (
    <li>
      <button type="button" onClick={onClick} className="card flex w-full items-center gap-4 p-4 text-left transition-colors hover:border-zinc-600">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent-bright"><Icon size={20} aria-label={label} /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate font-semibold">{w.title}</span>
            <span className="shrink-0 text-xs text-muted">{date === today ? 'Heute' : mediumDate(date)}</span>
          </span>
          <span className="mt-1 block truncate text-sm text-muted">{facts.join(' · ')}</span>
        </span>
        <ChevronRight size={18} className="hidden shrink-0 text-zinc-500 sm:block" />
      </button>
    </li>
  )
}

export default function Sport({ data, today, reload }) {
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(30)
  const [openId, setOpenId] = useState(null)
  const [form, setForm] = useState(null) // { workout } oder {} für neu
  const shown = filter === 'all' ? data.workouts : data.workouts.filter((w) => w.sport === filter)
  const open = data.workouts.find((w) => w.id === openId)

  return (
    <>
      <header className="flex items-center justify-between gap-4 pt-2 pb-5">
        <h1 className="text-4xl font-extrabold tracking-tighter sm:text-5xl">Sport</h1>
        <button type="button" className="btn-primary" onClick={() => setForm({})}><Plus size={18} /> Training eintragen</button>
      </header>
      <div role="group" aria-label="Nach Sportart filtern" className="-mx-4 mb-4 flex gap-1.5 sm:gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none]">
        {FILTERS.map(([key, label]) => (
          <button
            key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setLimit(30) }}
            className={`h-10 shrink-0 rounded-full border px-2.5 text-[13px] sm:px-4 sm:text-sm font-medium transition-colors ${filter === key ? 'border-accent bg-accent text-white' : 'border-line bg-card text-muted hover:text-white'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <WeeklyChart workouts={shown} filter={filter} today={today} />
      <h2 className="mt-7 mb-3 text-sm font-medium text-muted">{shown.length} {shown.length === 1 ? 'Training' : 'Trainings'}</h2>
      {shown.length === 0 && <p className="card p-8 text-center text-sm text-muted">Hier ist noch nichts eingetragen.</p>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {shown.slice(0, limit).map((w) => <WorkoutRow key={w.id} workout={w} today={today} onClick={() => setOpenId(w.id)} />)}
      </ul>
      {shown.length > limit && (
        <button type="button" className="btn-quiet mt-4 w-full" onClick={() => setLimit(limit + 30)}>Ältere anzeigen</button>
      )}
      {open && (
        <WorkoutDetail
          workout={open} onClose={() => setOpenId(null)} onEdit={() => setForm({ workout: open })}
          onDeleted={async () => { await reload(); setOpenId(null) }}
        />
      )}
      {form && (
        <WorkoutForm
          workout={form.workout} today={today} defaultSport={filter === 'all' ? undefined : filter}
          onClose={() => setForm(null)}
          onSaved={async () => { await reload(); setForm(null) }}
        />
      )}
    </>
  )
}
