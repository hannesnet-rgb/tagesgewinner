import { LogOut, RefreshCw, TriangleAlert } from 'lucide-react'
import { useSync } from '../lib/data.jsx'
import { useSession } from './LoginGate.jsx'
import { longDate, parseDay, shiftDay, weekday } from '../lib/format.js'

// Gezeichnete Bergkette: fester Zufall, damit sie bei jedem Laden gleich aussieht.
function ridge(seed, base, height, roughness) {
  let state = seed
  const random = () => ((state = (state * 16807) % 2147483647) / 2147483647) - 0.5
  let points = [random(), 0.4 + random(), random(), 0.5 + random(), random()]
  let spread = 0.62
  for (let round = 0; round < 6; round++) {
    points = points.flatMap((p, i) => (i < points.length - 1 ? [p, (p + points[i + 1]) / 2 + random() * spread] : [p]))
    spread *= roughness
  }
  const step = 1200 / (points.length - 1)
  const line = points.map((p, i) => `${(i * step).toFixed(1)} ${(base - p * height).toFixed(1)}`).join('L')
  return `M0 400L${line}L1200 400Z`
}
const RIDGES = [
  { d: ridge(4711, 215, 150, 0.52), fill: 'url(#far)' },
  { d: ridge(90210, 275, 115, 0.52), fill: 'url(#mid)' },
  { d: ridge(1337, 335, 80, 0.55), fill: '#0b1020' },
]

function Mountains() {
  return (
    <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" aria-hidden>
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0a0d18" />
          <stop offset="0.6" stopColor="#1a3369" />
          <stop offset="1" stopColor="#3d65b0" />
        </linearGradient>
        <linearGradient id="far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a5c9f" />
          <stop offset="1" stopColor="#1f3a73" />
        </linearGradient>
        <linearGradient id="mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d335f" />
          <stop offset="1" stopColor="#111d3a" />
        </linearGradient>
      </defs>
      <rect width="1200" height="400" fill="url(#sky)" />
      {RIDGES.map((r) => <path key={r.d} d={r.d} fill={r.fill} />)}
    </svg>
  )
}

function syncText(lastSync) {
  if (!lastSync) return 'Noch nie synchronisiert'
  const day = lastSync.slice(0, 10)
  const now = new Date()
  const today = shiftDay(`${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`, 0)
  const isToday = parseDay(day).getTime() === parseDay(today).getTime()
  return `Synchronisiert ${isToday ? '' : `am ${longDate(day)} `}um ${lastSync.slice(11, 16)} Uhr`
}

export default function Hero({ date }) {
  const { status, offline, running, refresh } = useSync()
  const { canSignOut, signOut } = useSession()
  const problem = offline ? 'Backend nicht erreichbar' : status?.error
  return (
    <header className="relative flex min-h-64 flex-col justify-end overflow-hidden rounded-2xl border border-line sm:min-h-80">
      <Mountains />
      <div className="absolute inset-0 bg-linear-to-t from-bg via-bg/45 to-transparent" />
      {canSignOut && (
        <button
          type="button"
          onClick={signOut}
          className="absolute top-3 right-3 z-10 flex min-h-11 items-center gap-2 rounded-full border border-white/15 bg-bg/50 px-4 text-sm font-medium text-zinc-200 transition-colors hover:bg-bg/80 sm:top-5 sm:right-5"
        >
          <LogOut size={16} aria-hidden />
          Abmelden
        </button>
      )}
      <div className="relative p-5 sm:p-8">
        <p className="font-medium text-zinc-200 sm:text-lg">{longDate(date)}</p>
        <h1 className="-ml-0.5 text-[clamp(2.75rem,12.5vw,7.5rem)] leading-[0.95] font-black tracking-[-0.045em] uppercase">
          {weekday(date)}
        </h1>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 text-sm">
          <button
            type="button"
            onClick={refresh}
            disabled={running}
            className="flex items-center gap-2 rounded-full bg-accent-strong px-4 py-2.5 font-semibold text-white transition-colors hover:bg-[#1d4fd0] disabled:cursor-wait disabled:opacity-70"
          >
            <RefreshCw size={16} className={running ? 'animate-spin' : ''} aria-hidden />
            {running ? 'Aktualisiert …' : 'Jetzt aktualisieren'}
          </button>
          {status && (
            <span className="text-zinc-300" role="status">
              {syncText(status.last_sync)}
              {status.demo && ' · Demo-Daten'}
            </span>
          )}
          {problem && (
            <span className="flex items-center gap-1.5 text-amber-300" role="alert">
              <TriangleAlert size={16} className="shrink-0" aria-hidden />
              {problem}
            </span>
          )}
        </div>
      </div>
    </header>
  )
}
