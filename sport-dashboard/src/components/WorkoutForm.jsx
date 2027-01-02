import { useState } from 'react'
import { timeNow } from '../lib/dates.js'
import { parseNumber, toInput } from '../lib/format.js'
import { SPORTS } from '../lib/sports.js'
import { store } from '../lib/store.js'
import { Field, FormError, Modal, useSubmit } from './ui.jsx'

const MUSCLES = ['Brust', 'Rücken', 'Schultern', 'Arme', 'Beine', 'Gesäß', 'Bauch']
const split = (text) => (text ?? '').split(',').map((s) => s.trim()).filter(Boolean)

function toForm(w, today, sport) {
  const { factor = 1 } = SPORTS[w?.sport ?? sport]
  return {
    sport: w?.sport ?? sport,
    title: w?.title ?? '',
    date: w?.started_at.slice(0, 10) ?? today,
    time: w?.started_at.slice(11, 16) ?? timeNow(),
    duration: toInput(w?.duration_min),
    distance: toInput(w?.distance_m == null ? null : w.distance_m / factor),
    calories: toInput(w?.calories),
    hr: toInput(w?.avg_hr),
    muscles: split(w?.muscle_groups),
    note: w?.note ?? '',
  }
}

export default function WorkoutForm({ workout, today, defaultSport = 'running', onClose, onSaved }) {
  const [form, setForm] = useState(() => toForm(workout, today, defaultSport))
  const { busy, error, setError, run } = useSubmit()
  const sport = SPORTS[form.sport]
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  // Eigene Muskelgruppen aus älteren Einträgen bleiben wählbar.
  const muscles = [...new Set([...MUSCLES, ...split(workout?.muscle_groups)])]

  // Beim Wechsel zwischen km und m ergibt die alte Zahl keinen Sinn mehr.
  const changeSport = (key) => setForm((f) => ({
    ...f, sport: key, distance: SPORTS[key].unit === SPORTS[f.sport].unit ? f.distance : '',
  }))
  const toggleMuscle = (m) => setForm((f) => ({
    ...f, muscles: f.muscles.includes(m) ? f.muscles.filter((x) => x !== m) : [...f.muscles, m],
  }))

  function submit(e) {
    e.preventDefault()
    const distance = sport.unit ? parseNumber(form.distance, { integer: sport.unit === 'm' }) : null
    const data = {
      sport: form.sport,
      title: form.title.trim() || sport.label,
      started_at: `${form.date}T${form.time}`,
      duration_min: parseNumber(form.duration, { integer: true }),
      distance_m: distance === null ? null : Math.round(distance * sport.factor),
      calories: parseNumber(form.calories, { integer: true }),
      avg_hr: parseNumber(form.hr, { integer: true }),
      muscle_groups: form.sport === 'gym' && form.muscles.length ? form.muscles.join(', ') : null,
      note: form.note.trim() || null,
    }
    if (Object.values(data).some(Number.isNaN)) return setError('Bitte nur Zahlen eingeben, zum Beispiel 45 oder 7,5.')
    if (!data.duration_min) return setError('Bitte die Dauer in Minuten eintragen.')
    if (data.distance_m === 0) return setError('Die Distanz muss größer als 0 sein.')
    run(async () => {
      store.saveWorkout(workout?.id, data)
      await onSaved()
    })
  }

  return (
    <Modal title={workout ? 'Training bearbeiten' : 'Training eintragen'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div role="group" aria-label="Sportart" className="grid grid-cols-4 gap-2">
          {Object.entries(SPORTS).map(([key, { label, Icon }]) => (
            <button
              key={key} type="button" aria-pressed={form.sport === key} onClick={() => changeSport(key)}
              className={`flex flex-col items-center gap-1.5 rounded-xl border py-3 text-[11px] font-medium transition-colors sm:text-xs ${form.sport === key ? 'border-accent-bright bg-accent text-white' : 'border-line bg-page text-muted hover:text-white'}`}
            >
              <Icon size={20} /> {label}
            </button>
          ))}
        </div>
        <Field label="Titel">
          <input className="field" maxLength={120} placeholder={sport.example} value={form.title} onChange={set('title')} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Datum"><input type="date" required max={today} className="field" value={form.date} onChange={set('date')} /></Field>
          <Field label="Uhrzeit"><input type="time" required className="field" value={form.time} onChange={set('time')} /></Field>
          <Field label="Dauer (Minuten)"><input className="field" inputMode="numeric" required value={form.duration} onChange={set('duration')} /></Field>
          {sport.unit && (
            <Field label={`Distanz (${sport.unit})`}>
              <input className="field" inputMode={sport.unit === 'm' ? 'numeric' : 'decimal'} placeholder={sport.unit === 'm' ? '1500' : '7,5'} value={form.distance} onChange={set('distance')} />
            </Field>
          )}
          <Field label="Verbrannt (kcal)"><input className="field" inputMode="numeric" value={form.calories} onChange={set('calories')} /></Field>
          <Field label="Ø Herzfrequenz (optional)"><input className="field" inputMode="numeric" value={form.hr} onChange={set('hr')} /></Field>
        </div>
        {form.sport === 'gym' && (
          <div role="group" aria-label="Muskelgruppen">
            <p className="mb-2 text-xs font-medium text-muted">Muskelgruppen (optional)</p>
            <div className="flex flex-wrap gap-2">
              {muscles.map((m) => (
                <button
                  key={m} type="button" aria-pressed={form.muscles.includes(m)} onClick={() => toggleMuscle(m)}
                  className={`h-9 rounded-full border px-3.5 text-sm transition-colors ${form.muscles.includes(m) ? 'border-accent-bright bg-accent text-white' : 'border-line bg-page text-muted hover:text-white'}`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        )}
        <Field label={form.sport === 'gym' ? 'Übungen und Notizen (optional)' : 'Notiz (optional)'}>
          <textarea className="field h-24 py-2.5" maxLength={2000} value={form.note} onChange={set('note')}
            placeholder={form.sport === 'gym' ? 'Bankdrücken 4x8 mit 70 kg' : ''} />
        </Field>
        <FormError>{error}</FormError>
        <button className="btn-primary w-full" disabled={busy}>Speichern</button>
      </form>
    </Modal>
  )
}
