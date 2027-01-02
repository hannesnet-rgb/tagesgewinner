import { Plus, Settings2 } from 'lucide-react'
import { longDate, weekday } from '../lib/dates.js'

const Landscape = () => (
  <svg aria-hidden="true" viewBox="0 0 1200 320" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#0b0d14" />
        <stop offset="0.65" stopColor="#14264d" />
        <stop offset="1" stopColor="#1f3f7e" />
      </linearGradient>
      <radialGradient id="glow" cx="0.74" cy="0.62" r="0.42">
        <stop offset="0" stopColor="#60a5fa" stopOpacity="0.5" />
        <stop offset="1" stopColor="#60a5fa" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0.35" stopColor="#0a0a0c" stopOpacity="0" />
        <stop offset="1" stopColor="#0a0a0c" stopOpacity="0.85" />
      </linearGradient>
    </defs>
    <rect width="1200" height="320" fill="url(#sky)" />
    <rect width="1200" height="320" fill="url(#glow)" />
    <path fill="#1b2f5a" d="M0 232 90 190 170 214 290 138 352 176 430 150 560 222 650 180 742 108 800 152 858 126 990 206 1080 168 1200 218V320H0Z" />
    <path fill="#12203f" d="M0 262 130 214 220 242 340 190 470 254 600 216 720 248 850 178 935 226 1040 196 1200 256V320H0Z" />
    <path fill="#0c1324" d="M0 286C150 250 260 282 400 272S640 240 790 270 1040 246 1200 280V320H0Z" />
    <rect width="1200" height="320" fill="url(#fade)" />
  </svg>
)

export default function Hero({ today, note, onAdd, onSettings }) {
  return (
    <header className="relative isolate flex min-h-60 flex-col justify-between overflow-hidden rounded-2xl border border-line p-5 sm:min-h-72 sm:p-8">
      <div className="absolute inset-0 -z-10"><Landscape /></div>
      <button type="button" onClick={onSettings} aria-label="Einstellungen und Sicherung" className="grid size-11 place-items-center self-end rounded-full bg-black/35 backdrop-blur hover:bg-black/55">
        <Settings2 size={18} />
      </button>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[clamp(2.25rem,11vw,5.5rem)] leading-none font-extrabold tracking-tighter uppercase">{weekday(today)}</h1>
          <p className="mt-2 text-zinc-300">{longDate(today)}</p>
          {note && <p className="mt-1 line-clamp-2 max-w-md text-sm text-zinc-400">{note}</p>}
        </div>
        <button type="button" onClick={onAdd} className="btn-primary"><Plus size={18} /> Heute eintragen</button>
      </div>
    </header>
  )
}
