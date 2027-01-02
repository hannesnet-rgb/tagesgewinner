import { STAGES } from '../lib/colors.js'
import { hours } from '../lib/format.js'

const shares = (night) => {
  const total = STAGES.reduce((sum, s) => sum + (night[s.key] ?? 0), 0)
  return STAGES.map((s) => ({ ...s, seconds: night[s.key] ?? 0, share: total ? (night[s.key] ?? 0) / total : 0 }))
}

/** Ein durchgehender Balken, für die Kachel. */
export function StageStrip({ night }) {
  return (
    <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
      {shares(night).filter((s) => s.share).map((s) => (
        <span key={s.key} style={{ background: s.color, flexGrow: s.share, flexBasis: 0 }} />
      ))}
    </div>
  )
}

/** Stufen: jedes Stadium beginnt dort, wo das vorige endet. Zusammen ergeben sie die ganze Nacht. */
export function StageSteps({ night }) {
  let offset = 0
  return (
    <ul className="space-y-4">
      {shares(night).map((s) => {
        const left = offset
        offset += s.share
        return (
          <li key={s.key}>
            <div className="mb-1.5 flex items-baseline gap-2 text-sm">
              <span className="font-medium">{s.label}</span>
              <span className="tnum ml-auto font-semibold">{hours(s.seconds)}</span>
              <span className="tnum w-11 text-right text-muted">{Math.round(s.share * 100)} %</span>
            </div>
            <div className="h-5 rounded-md bg-[#1b1b21]">
              <div className="h-full min-w-1 rounded-md" style={{ marginLeft: `${left * 100}%`, width: `${s.share * 100}%`, background: s.color }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
