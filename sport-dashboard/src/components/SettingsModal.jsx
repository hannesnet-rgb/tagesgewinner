import { useState } from 'react'
import { parseNumber, toInput } from '../lib/format.js'
import { store } from '../lib/store.js'
import Backup from './Backup.jsx'
import { Field, FormError, Modal, useSubmit } from './ui.jsx'

const FIELDS = [
  ['step_goal', 'Schritte pro Tag'],
  ['calorie_goal', 'Essen pro Tag (kcal)'],
  ['water_goal_l', 'Wasser pro Tag (Liter)'],
  ['basal_kcal', 'Grundumsatz (kcal)'],
]

export default function SettingsModal({ settings, lastExport, today, onClose, onSaved, onChanged }) {
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map(([k]) => [k, toInput(settings[k])])))
  const { busy, error, setError, run } = useSubmit()

  function submit(e) {
    e.preventDefault()
    const goals = Object.fromEntries(FIELDS.map(([k]) => [k, parseNumber(form[k], { integer: k !== 'water_goal_l' })]))
    if (Object.values(goals).some((v) => v === null || Number.isNaN(v))) return setError('Bitte in jedes Feld eine Zahl eintragen.')
    run(async () => {
      store.saveSettings(goals)
      await onSaved()
    })
  }

  return (
    <Modal title="Einstellungen" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <h3 className="text-sm font-semibold">Ziele</h3>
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
        <button className="btn-primary w-full" disabled={busy}>Ziele speichern</button>
      </form>
      <hr className="my-6 border-line" />
      <Backup today={today} lastExport={lastExport} onChanged={onChanged} />
    </Modal>
  )
}
