import { useState } from 'react'
import { api } from '../lib/api.js'
import { parseNumber, toInput } from '../lib/format.js'
import { Field, FormError, Modal, useSubmit } from './ui.jsx'

const FIELDS = [
  ['step_goal', 'Schritte pro Tag'],
  ['calorie_goal', 'Essen pro Tag (kcal)'],
  ['water_goal_l', 'Wasser pro Tag (Liter)'],
  ['basal_kcal', 'Grundumsatz (kcal)'],
]

export default function GoalsForm({ settings, onClose, onSaved }) {
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, toInput(settings[k])])))
  const { busy, error, setError, run } = useSubmit()

  function submit(e) {
    e.preventDefault()
    const goals = Object.fromEntries(FIELDS.map(([k]) => [k, parseNumber(form[k], { integer: k !== 'water_goal_l' })]))
    if (Object.values(goals).some((v) => v === null || Number.isNaN(v))) return setError('Bitte in jedes Feld eine Zahl eintragen.')
    run(async () => {
      await api.saveSettings(goals)
      await onSaved()
    })
  }

  return (
    <Modal title="Ziele" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 items-end gap-4">
          {FIELDS.map(([key, label]) => (
            <Field key={key} label={label}>
              <input className="field" inputMode="decimal" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
            </Field>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Trägst du keine verbrannten Kalorien ein, rechnet die App: Grundumsatz plus Trainings plus 0,04 kcal je Schritt.
          Schritte aus Läufen (1.200 je km) zählen dabei nicht doppelt.
        </p>
        <FormError>{error}</FormError>
        <button className="btn-primary w-full" disabled={busy}>Speichern</button>
      </form>
    </Modal>
  )
}
