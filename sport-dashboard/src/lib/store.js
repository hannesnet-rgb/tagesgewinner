// Dauerhafter Speicher auf dem Gerät. Jede Änderung liest den Stand frisch, damit zwei offene Fenster sich nicht überschreiben.
import { checkDay, checkSettings, checkWorkout, normalize, toView, withoutDemo } from './data.js'
import { demoState } from './demo.js'

const STORE = 'sport.data'

function write(state) {
  try {
    localStorage.setItem(STORE, JSON.stringify(state))
  } catch {
    throw new Error('Speichern hat nicht geklappt. Der Speicher im Browser ist voll oder gesperrt.')
  }
}

function read() {
  let raw
  try {
    raw = localStorage.getItem(STORE)
  } catch {
    throw new Error('Der Browser sperrt den Speicher. Im privaten Modus funktioniert die App nicht.')
  }
  if (raw === null) {
    const state = demoState(new Date())
    write(state)
    return state
  }
  try {
    return normalize(JSON.parse(raw))
  } catch {
    // Nichts überschreiben: So bleibt die Chance, die Daten zu retten.
    throw new Error('Die gespeicherten Daten sind beschädigt. Lies eine Sicherung ein.')
  }
}

function change(update) {
  const state = read()
  write(update(state) ?? state)
}

export const store = {
  load: () => toView(read()),
  saveDay: (date, log) => change((s) => { s.days[date] = checkDay(log) }),
  deleteDay: (date) => change((s) => { delete s.days[date] }),
  saveWorkout: (id, data) => change((s) => {
    const workout = checkWorkout({ ...data, id: id ?? Math.max(0, ...s.workouts.map((w) => w.id)) + 1 })
    s.workouts = [...s.workouts.filter((w) => w.id !== id), workout]
  }),
  deleteWorkout: (id) => change((s) => { s.workouts = s.workouts.filter((w) => w.id !== id) }),
  saveSettings: (settings) => change((s) => { s.settings = checkSettings(settings) }),
  removeDemo: () => change(withoutDemo),
  exportText: (today) => JSON.stringify({ ...read(), lastExport: today }, null, 1),
  markExported: (today) => change((s) => { s.lastExport = today }),
  replace: write,
}
