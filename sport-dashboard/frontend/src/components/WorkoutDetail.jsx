import { Pencil } from 'lucide-react'
import { api } from '../lib/api.js'
import { longDate, weekday } from '../lib/dates.js'
import { duration, int } from '../lib/format.js'
import { distance, SPORTS } from '../lib/sports.js'
import { DeleteButton, FormError, Modal, useSubmit } from './ui.jsx'

export default function WorkoutDetail({ workout: w, onClose, onEdit, onDeleted }) {
  const { label, Icon, tempo } = SPORTS[w.sport]
  const { busy, error, run } = useSubmit()
  const date = w.started_at.slice(0, 10)
  const stats = [
    ['Dauer', duration(w.duration_min)],
    w.distance_m && ['Distanz', distance(w)],
    w.distance_m && tempo?.(w),
    w.calories != null && ['Verbrannt', `${int(w.calories)} kcal`],
    w.avg_hr && ['Ø Herzfrequenz', `${w.avg_hr} bpm`],
  ].filter(Boolean)

  return (
    <Modal title={w.title} onClose={onClose}>
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent"><Icon size={22} /></span>
        <div>
          <p className="font-medium">{label}</p>
          <p className="text-sm text-muted">{weekday(date)}, {longDate(date)}, {w.started_at.slice(11, 16)} Uhr</p>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3">
        {stats.map(([name, value]) => (
          <div key={name} className="rounded-xl border border-line bg-page p-3">
            <dt className="text-xs text-muted">{name}</dt>
            <dd className="mt-1 text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {w.muscle_groups && (
        <div className="mt-5">
          <h3 className="text-xs font-medium text-muted">Muskelgruppen</h3>
          <p className="mt-1 text-sm">{w.muscle_groups}</p>
        </div>
      )}
      {w.note && (
        <div className="mt-5">
          <h3 className="text-xs font-medium text-muted">{w.sport === 'gym' ? 'Übungen und Notizen' : 'Notiz'}</h3>
          <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-line">{w.note}</p>
        </div>
      )}
      <div className="mt-6 space-y-3">
        <FormError>{error}</FormError>
        <div className="flex gap-3">
          <DeleteButton disabled={busy} onDelete={() => run(async () => { await api.deleteWorkout(w.id); await onDeleted() })} />
          <button type="button" className="btn-primary flex-1" onClick={onEdit}><Pencil size={16} /> Bearbeiten</button>
        </div>
      </div>
    </Modal>
  )
}
