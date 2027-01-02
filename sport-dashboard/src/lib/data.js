// Datenmodell ohne Zugriff auf den Browser: prüfen, rechnen, Sicherungen lesen.
import { fromKey, toKey } from './dates.js'

export const KCAL_PER_STEP = 0.04
export const STEPS_PER_RUNNING_KM = 1200
const SPORT_KEYS = ['running', 'swimming', 'gym', 'cycling']
const DEFAULT_SETTINGS = { step_goal: 10000, calorie_goal: 2400, water_goal_l: 2.5, basal_kcal: 1750 }

/** state = { app, version, days: { [Datum]: Tageswerte }, workouts: [], settings } */
export const emptyState = () => ({ app: 'sport', version: 1, days: {}, workouts: [], settings: { ...DEFAULT_SETTINGS }, lastExport: null })

const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && toKey(fromKey(v)) === v

function number(value, label, min, max, { integer = true, required = false } = {}) {
  if (value == null && !required) return null
  if (typeof value !== 'number' || !(value >= min && value <= max) || (integer && !Number.isInteger(value))) {
    throw new Error(`${label}: erlaubt ist ${min.toLocaleString('de-DE')} bis ${max.toLocaleString('de-DE')}.`)
  }
  return value
}

const text = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null)
const demo = (raw) => (raw.demo === true ? { demo: true } : {})

export function checkDay(raw) {
  return {
    steps: number(raw.steps, 'Schritte', 0, 200000),
    calories_eaten: number(raw.calories_eaten, 'Gegessen', 0, 20000),
    calories_burned: number(raw.calories_burned, 'Verbrannt', 0, 20000),
    water_l: number(raw.water_l, 'Wasser', 0, 20, { integer: false }),
    note: text(raw.note, 2000),
    ...demo(raw),
  }
}

export function checkWorkout(raw) {
  if (!SPORT_KEYS.includes(raw.sport)) throw new Error('Unbekannte Sportart.')
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d$/.exec(raw.started_at)
  if (!match || !isDay(match[1])) throw new Error('Datum oder Uhrzeit ist ungültig.')
  const title = text(raw.title, 120)
  if (!title) throw new Error('Der Titel fehlt.')
  const gym = raw.sport === 'gym'
  return {
    id: number(raw.id, 'Nummer', 1, Number.MAX_SAFE_INTEGER - 1, { required: true }),
    started_at: raw.started_at,
    sport: raw.sport,
    title,
    duration_min: number(raw.duration_min, 'Dauer', 1, 1440, { required: true }),
    distance_m: gym ? null : number(raw.distance_m, 'Distanz in Metern', 1, 1000000, { integer: false }),
    calories: number(raw.calories, 'Verbrannt', 0, 20000),
    avg_hr: number(raw.avg_hr, 'Herzfrequenz', 30, 250),
    muscle_groups: gym ? text(raw.muscle_groups, 2000) : null,
    note: text(raw.note, 2000),
    ...demo(raw),
  }
}

export function checkSettings(raw) {
  const required = true
  return {
    step_goal: number(raw.step_goal, 'Schritte pro Tag', 1, 200000, { required }),
    calorie_goal: number(raw.calorie_goal, 'Essen pro Tag', 1, 20000, { required }),
    water_goal_l: number(raw.water_goal_l, 'Wasser pro Tag', 0.1, 20, { required, integer: false }),
    basal_kcal: number(raw.basal_kcal, 'Grundumsatz', 0, 10000, { required }),
  }
}

/** Prüft gespeicherte Daten und Sicherungsdateien vollständig. */
export function normalize(raw) {
  if (raw?.app !== 'sport' || !Array.isArray(raw.workouts) || !raw.days || typeof raw.days !== 'object') {
    throw new Error('Das ist keine Sicherung dieser App.')
  }
  if (raw.version !== 1) throw new Error('Die Sicherung stammt aus einer neueren Version der App.')
  const days = {}
  for (const [key, day] of Object.entries(raw.days)) {
    if (!isDay(key)) throw new Error('Die Sicherung enthält ein ungültiges Datum.')
    days[key] = checkDay(day ?? {})
  }
  const workouts = raw.workouts.map((w) => checkWorkout(w ?? {}))
  if (new Set(workouts.map((w) => w.id)).size !== workouts.length) throw new Error('Die Sicherung enthält doppelte Trainings.')
  return {
    app: 'sport', version: 1, days, workouts, settings: checkSettings(raw.settings ?? {}),
    lastExport: isDay(raw.lastExport) ? raw.lastExport : null,
  }
}

function summarizeDay(date, log, workouts, basal) {
  const workoutKcal = workouts.reduce((sum, w) => sum + (w.calories ?? 0), 0)
  // Schritte aus Läufen stecken schon in den Trainingskalorien.
  const runningKm = workouts.reduce((sum, w) => sum + (w.sport === 'running' ? w.distance_m ?? 0 : 0), 0) / 1000
  const otherSteps = Math.max(0, (log?.steps ?? 0) - runningKm * STEPS_PER_RUNNING_KM)
  const burned = log?.calories_burned ?? null
  return {
    date,
    has_log: !!log,
    steps: log?.steps ?? null,
    calories_eaten: log?.calories_eaten ?? null,
    calories_burned: burned,
    water_l: log?.water_l ?? null,
    note: log?.note ?? null,
    burned_effective: burned ?? Math.round(basal + otherSteps * KCAL_PER_STEP + workoutKcal),
    burned_is_estimate: burned === null,
    workout_count: workouts.length,
    workout_minutes: workouts.reduce((sum, w) => sum + w.duration_min, 0),
  }
}

/** Aufbereitung für die Oberfläche: Tage als Map, Trainings mit dem neuesten zuerst. */
export function toView(state) {
  const byDay = new Map()
  for (const w of state.workouts) {
    const key = w.started_at.slice(0, 10)
    byDay.set(key, [...(byDay.get(key) ?? []), w])
  }
  const keys = new Set([...Object.keys(state.days), ...byDay.keys()])
  return {
    days: new Map([...keys].map((k) => [k, summarizeDay(k, state.days[k], byDay.get(k) ?? [], state.settings.basal_kcal)])),
    workouts: [...state.workouts].sort((a, b) => (a.started_at < b.started_at ? 1 : a.started_at > b.started_at ? -1 : b.id - a.id)),
    settings: state.settings,
    lastExport: state.lastExport,
    hasDemo: state.workouts.some((w) => w.demo) || Object.values(state.days).some((d) => d.demo),
  }
}

export const withoutDemo = (state) => ({
  ...state,
  days: Object.fromEntries(Object.entries(state.days).filter(([, d]) => !d.demo)),
  workouts: state.workouts.filter((w) => !w.demo),
})
