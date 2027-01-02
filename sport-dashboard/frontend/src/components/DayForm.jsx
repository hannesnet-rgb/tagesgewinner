import { useState } from 'react'
import { api } from '../lib/api.js'
import { parseNumber, toInput } from '../lib/format.js'
import { DeleteButton, Field, FormError, Modal, useSubmit } from './ui.jsx'

const toForm = (day) => ({
  steps: toInput(day?.steps),
  calories_eaten: toInput(day?.calories_eaten),
  calories_burned: toInput(day?.calories_burned),
  water_l: toInput(day?.water_l),
  note: day?.note ?? '',
})

export default function DayForm({ date: initialDate, days, today, onClose, onSaved }) {
  const [date, setDate] = useState(initialDate)
  const [form, setForm] = useState(() => toForm(days.get(initialDate)))
  const { busy, error, setError, run } = useSubmit()
  const day = days.get(date)
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  function changeDate(e) {
    const next = e.target.value
    if (!next) return
    setDate(next)
    setForm(toForm(days.get(next)))
  }

  function submit(e) {
    e.preventDefault()
    const log = {
      steps: parseNumber(form.steps, { integer: true }),
      calories_eaten: parseNumber(form.calories_eaten, { integer: true }),
      calories_burned: parseNumber(form.calories_burned, { integer: true }),
      water_l: parseNumber(form.water_l),
      note: form.note.trim() || null,
    }
    const values = Object.values(log)
    if (values.some(Number.isNaN)) return setError('Bitte nur Zahlen eingeben, zum Beispiel 8500 oder 1,5.')
    if (values.every((v) => v === null)) return setError('Bitte mindestens einen Wert eintragen.')
    run(async () => {
      await api.saveDay(date, log)
      await onSaved()
    })
  }

  return (
    <Modal title={date === today ? 'Heute eintragen' : 'Tag bearbeiten'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Datum">
          <input type="date" className="field" value={date} max={today} onChange={changeDate} required />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Schritte">
            <input className="field" inputMode="numeric" placeholder="8500" value={form.steps} onChange={set('steps')} autoFocus />
          </Field>
          <Field label="Gegessen (kcal)">
            <input className="field" inputMode="numeric" placeholder="2100" value={form.calories_eaten} onChange={set('calories_eaten')} />
          </Field>
          <Field label="Wasser (Liter)">
            <input className="field" inputMode="decimal" placeholder="1,5" value={form.water_l} onChange={set('water_l')} />
          </Field>
          <Field label="Verbrannt (kcal)" hint="Leer lassen: wird geschätzt">
            <input className="field" inputMode="numeric" placeholder={day ? `etwa ${day.burned_effective}` : 'automatisch'} value={form.calories_burned} onChange={set('calories_burned')} />
          </Field>
        </div>
        <Field label="Notiz">
          <textarea className="field h-20 py-2.5" maxLength={2000} value={form.note} onChange={set('note')} />
        </Field>
        <FormError>{error}</FormError>
        <div className="flex gap-3">
          {day?.has_log && (
            <DeleteButton key={date} disabled={busy} onDelete={() => run(async () => { await api.deleteDay(date); await onSaved() })} />
          )}
          <button className="btn-primary flex-1" disabled={busy}>Speichern</button>
        </div>
      </form>
    </Modal>
  )
}
