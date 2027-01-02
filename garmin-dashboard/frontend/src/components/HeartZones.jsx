import { ZONES } from '../lib/colors.js'
import { clock } from '../lib/format.js'
import { Empty } from './ui.jsx'

export default function HeartZones({ activity }) {
  const rows = ZONES.map((z) => ({ ...z, seconds: activity[`zone${z.zone}_s`] ?? 0 }))
  const total = rows.reduce((sum, z) => sum + z.seconds, 0)
  if (!total) return <Empty>Keine Zonendaten für diese Einheit.</Empty>
  const longest = Math.max(...rows.map((z) => z.seconds))
  return (
    <ul className="space-y-3.5">
      {rows.toReversed().map((z) => (
        <li key={z.zone}>
          <div className="mb-1.5 flex items-baseline gap-2 text-sm">
            <span className="font-medium">Zone {z.zone}</span>
            <span className="text-muted">{z.label}</span>
            <span className="tnum ml-auto font-semibold">{clock(z.seconds)}</span>
            <span className="tnum w-11 text-right text-muted">{Math.round((z.seconds / total) * 100)} %</span>
          </div>
          <div className="h-3.5 rounded-r-[4px] bg-[#1b1b21]">
            <div className="h-full rounded-r-[4px]" style={{ width: `${(z.seconds / longest) * 100}%`, background: z.color }} />
          </div>
        </li>
      ))}
    </ul>
  )
}
