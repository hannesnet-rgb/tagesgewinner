import { Flame } from 'lucide-react'
import { dayLabel, monthLabel } from '../lib/format.js'
import { Card, Legend } from './ui.jsx'

const TRAINING = '#3b82f6'
const GOAL = '#1e40af'
const NONE = '#232329'

const describe = (day) =>
  [
    dayLabel(day.date),
    day.activities ? `Training, ${day.minutes} min` : null,
    day.goal ? 'Schrittziel erreicht' : null,
    !day.activities && !day.goal ? 'kein Training' : null,
  ].filter(Boolean).join(' · ')

export default function ActivityCalendar({ data, className }) {
  const weeks = []
  for (let i = 0; i < data.days.length; i += 7) weeks.push(data.days.slice(i, i + 7))
  return (
    <Card
      title="Aktivität"
      className={className}
      aside={
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <Flame size={17} className="text-accent" aria-hidden />
          {data.streak} {data.streak === 1 ? 'Tag' : 'Tage'} in Folge
        </span>
      }
    >
      <div className="flex gap-2">
        <div className="grid grid-rows-7 gap-1 pt-5 text-[11px] leading-none text-muted" aria-hidden>
          {['Mo', '', 'Mi', '', 'Fr', '', 'So'].map((d, i) => <span key={i} className="flex items-center">{d}</span>)}
        </div>
        <div className="grid flex-1 auto-cols-fr grid-flow-col gap-1">
          {weeks.map((week, i) => {
            const month = monthLabel(week[0].date)
            return (
              <div key={week[0].date} className="grid min-w-0 grid-cols-1 content-start gap-1">
                <span className="h-4 text-[11px] leading-none whitespace-nowrap text-muted">
                  {i === 0 || month !== monthLabel(weeks[i - 1][0].date) ? month : ''}
                </span>
                {week.map((day) => (
                  <span
                    key={day.date}
                    role="img"
                    aria-label={describe(day)}
                    title={describe(day)}
                    className="h-5 rounded-[5px] hover:ring-2 hover:ring-white/50"
                    style={{ background: day.activities ? TRAINING : day.goal ? GOAL : NONE }}
                  />
                ))}
              </div>
            )
          })}
        </div>
      </div>
      <div className="mt-4">
        <Legend items={[{ label: 'Training', color: TRAINING }, { label: 'Nur Schrittziel', color: GOAL }, { label: 'Keins von beiden', color: NONE }]} />
      </div>
    </Card>
  )
}
