import { Activity, ChevronRight, Dumbbell, Footprints } from 'lucide-react'
import { HeartRateChart } from '../components/charts.jsx'
import HeartZones from '../components/HeartZones.jsx'
import MuscleMap from '../components/MuscleMap.jsx'
import { Card, cardClass, Empty, Loaded, PageHeader, Segmented, Stats } from '../components/ui.jsx'
import { useApi } from '../lib/data.jsx'
import { clock, dayLabel, decimal, humanize, km, longDate, num, pace, time, weekday } from '../lib/format.js'

const FILTERS = [{ value: 'all', label: 'Alle' }, { value: 'run', label: 'Laufen' }, { value: 'gym', label: 'Gym' }]
const ICONS = { run: Footprints, gym: Dumbbell, other: Activity }

function Row({ activity: a }) {
  const Icon = ICONS[a.kind]
  const facts = a.kind === 'run'
    ? [[`${km(a.distance_m)} km`, 'Distanz'], [`${pace(a.duration_s, a.distance_m)} /km`, 'Pace'], [clock(a.duration_s), 'Dauer'], [num(a.avg_hr), 'Ø HF']]
    : [[clock(a.duration_s), 'Dauer'], [`${num(a.calories)} kcal`, 'Energie'], [num(a.avg_hr), 'Ø HF'], [num(a.max_hr), 'Max. HF']]
  return (
    <li>
      <a href={`#/sport/${a.id}`} className={`${cardClass} flex flex-wrap items-center gap-x-4 gap-y-3 p-4 transition-colors hover:border-[#34343d] hover:bg-[#17171c]`}>
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#18264a] text-[#7fb0fb]">
          <Icon size={21} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{a.name ?? humanize(a.type_key ?? 'Aktivität')}</span>
          <span className="text-sm text-muted">{dayLabel(a.date)}, {time(a.start_local)} Uhr</span>
        </span>
        <dl className="tnum order-last grid w-full grid-cols-4 gap-2 md:order-none md:w-md">
          {facts.map(([value, label]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="text-sm font-semibold whitespace-nowrap">{value}</dd>
            </div>
          ))}
        </dl>
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
      </a>
    </li>
  )
}

export function SportPage({ filter, onFilter }) {
  const state = useApi(`/activities?kind=${filter}`)
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4 pt-2">
        <h1 className="text-4xl font-black tracking-[-0.035em] sm:text-5xl">Sport</h1>
        <Segmented label="Sportart" options={FILTERS} value={filter} onChange={onFilter} />
      </header>
      <Loaded state={state}>
        {(items) => items.length
          ? <ul className="space-y-3">{items.map((a) => <Row key={a.id} activity={a} />)}</ul>
          : <Empty>Keine Einheiten gespeichert.</Empty>}
      </Loaded>
    </>
  )
}

function Exercises({ items }) {
  return (
    <Card title="Übungen">
      <ul className="divide-y divide-line">
        {items.map((e, i) => (
          <li key={i} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{e.label}</span>
              {e.exercise && <span className="block truncate text-sm text-muted">{humanize(e.exercise)}</span>}
            </span>
            <span className="tnum text-right text-sm">
              <span className="block font-semibold">{num(e.sets)} Sätze, {num(e.reps)} Wdh.</span>
              <span className="text-muted">{e.max_weight_kg ? `bis ${decimal(e.max_weight_kg, 1)} kg` : 'Ohne Zusatzgewicht'}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function ticksFor(seconds) {
  const step = [300, 600, 900, 1800, 3600].find((s) => seconds / s <= 6) ?? 7200
  return Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step)
}

function Detail({ activity: a }) {
  const duration = a.heart_rate.at(-1)?.offset_s ?? 0
  const gym = a.kind === 'gym'
  const heart = [{ label: 'Ø Herzfrequenz', value: num(a.avg_hr), unit: 'bpm' }, { label: 'Max. Herzfrequenz', value: num(a.max_hr), unit: 'bpm' }]
  const calories = { label: 'Kalorien', value: num(a.calories), unit: 'kcal' }
  const time_ = { label: 'Dauer', value: clock(a.duration_s) }
  const distance = { label: 'Distanz', value: km(a.distance_m), unit: 'km' }
  const stats = a.kind === 'run'
    ? [distance, { label: 'Pace', value: pace(a.duration_s, a.distance_m), unit: 'min/km' }, time_, ...heart, calories]
    : [time_, ...(a.distance_m ? [distance] : []), calories, ...heart]
  return (
    <>
      <PageHeader
        back="#/sport" title={a.name ?? humanize(a.type_key ?? 'Aktivität')}
        subtitle={`${weekday(a.date)}, ${longDate(a.date)}, ${time(a.start_local)} Uhr`}
      />
      <Stats items={stats} />
      <div className={gym ? 'grid gap-4 lg:grid-cols-[5fr_7fr]' : 'space-y-4'}>
        {gym && <Card title="Trainierte Muskeln"><MuscleMap muscles={a.muscles} /></Card>}
        <div className="min-w-0 space-y-4">
          <Card title="Herzfrequenzverlauf">
            <HeartRateChart
              points={a.heart_rate.map((p) => ({ x: p.offset_s, bpm: p.bpm }))}
              domain={[0, duration]} ticks={ticksFor(duration)} formatX={clock}
            />
          </Card>
          <Card title="Herzfrequenz-Zonen"><HeartZones activity={a} /></Card>
        </div>
      </div>
      {a.exercises.length > 0 && <Exercises items={a.exercises} />}
    </>
  )
}

export function ActivityPage({ id }) {
  const state = useApi(`/activities/${id}`)
  if (!state.data) return <><PageHeader back="#/sport" title="Aktivität" /><Loaded state={state} /></>
  return <Detail activity={state.data} />
}
