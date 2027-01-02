// Beispieldaten für die letzten 30 Tage. Jeder Eintrag trägt demo: true und lässt sich so gezielt entfernen.
import { addDays, fromKey, toKey } from './dates.js'
import { emptyState } from './data.js'

const NOTES = ['Gut geschlafen', 'Viel gesessen', 'Abends essen gegangen', 'Beine noch müde', 'Früh im Bett']
const PLAN = ['long_run', 'upper', 'run', 'swim', 'lower', null, 'ride'] // Sonntag bis Samstag
const GYM = {
  upper: ['Oberkörper B', 'Brust, Rücken, Schultern', 'Bankdrücken 4x8 mit 70 kg\nRudern 4x10 mit 55 kg\nSchulterdrücken 3x10 mit 18 kg'],
  lower: ['Beine und Rumpf', 'Beine, Gesäß, Bauch', 'Kniebeugen 4x8 mit 85 kg\nRumänisches Kreuzheben 3x10 mit 70 kg\nPlank 3x60 s'],
}

/** Zufall mit festem Startwert, damit die Beispiele immer gleich aussehen. */
function random(seed) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const between = (a, b) => a + next() * (b - a)
  return { next, between, int: (a, b) => Math.floor(between(a, b + 1)), pick: (list) => list[Math.floor(next() * list.length)] }
}

const pad = (n) => String(n).padStart(2, '0')
const km = (value) => Math.round(value * 10) * 100 // auf 100 m genau

function makeWorkout(r, kind) {
  const at = (hour) => `${pad(hour)}:${r.pick(['00', '10', '15', '30', '45'])}`
  if (kind === 'run' || kind === 'long_run') {
    const long = kind === 'long_run'
    const metres = km(long ? r.between(10, 13) : r.between(5, 7.5))
    return {
      sport: 'running', title: long ? 'Langer Lauf' : 'Morgenlauf', time: at(long ? 9 : 7), distance_m: metres,
      duration_min: Math.round(metres / 1000 * r.between(5.3, 5.9)), calories: Math.round(metres * 0.072), avg_hr: r.int(142, 158),
    }
  }
  if (kind === 'swim') {
    const metres = r.pick([1200, 1500, 1800, 2000])
    const minutes = Math.round(metres / 100 * r.between(2.1, 2.4))
    return {
      sport: 'swimming', title: 'Bahnen im Hallenbad', time: at(18), distance_m: metres, duration_min: minutes,
      calories: Math.round(minutes * 9.5), avg_hr: r.int(128, 142), note: 'Kraul und Brust im Wechsel',
    }
  }
  if (kind === 'ride') {
    const metres = km(r.between(28, 48))
    const minutes = Math.round(metres / 1000 / r.between(24, 27) * 60)
    return {
      sport: 'cycling', title: 'Radtour am Fluss', time: at(14), distance_m: metres, duration_min: minutes,
      calories: Math.round(minutes * 8.8), avg_hr: r.int(126, 140),
    }
  }
  const [title, muscle_groups, note] = GYM[kind]
  const minutes = r.int(55, 75)
  return { sport: 'gym', title, time: at(17), duration_min: minutes, calories: Math.round(minutes * 6.2), avg_hr: r.int(108, 124), muscle_groups, note }
}

export function demoState(now) {
  const r = random(7)
  const state = emptyState()
  const today = toKey(now)
  for (let ago = 29; ago >= 0; ago -= 1) {
    const date = addDays(today, -ago)
    let kind = PLAN[fromKey(date).getDay()]
    if (r.next() < 0.1) kind = null
    if (ago === 0) kind = 'run'
    let steps = r.int(6200, 12200)
    let burn = 0
    if (kind) {
      const { time, ...workout } = makeWorkout(r, kind)
      let start = time
      if (ago === 0) {
        // Der heutige Lauf darf nicht in der Zukunft liegen.
        const latest = Math.max(0, now.getHours() * 60 + now.getMinutes() - workout.duration_min)
        const planned = Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
        const minute = Math.min(planned, latest)
        start = `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`
      }
      state.workouts.push({
        id: state.workouts.length + 1, started_at: `${date}T${start}`, distance_m: null, muscle_groups: null, note: null, ...workout, demo: true,
      })
      burn = workout.calories
      if (workout.sport === 'running') steps += Math.round(workout.distance_m * 0.9)
    }
    const eaten = Math.round((r.int(1950, 2450) + burn * 0.45) / 10) * 10
    state.days[date] = {
      steps: ago ? steps : 8420,
      calories_eaten: ago ? eaten : 1640,
      calories_burned: null,
      water_l: ago ? r.pick([1.75, 2, 2.25, 2.5, 2.75, 3]) : 1.5,
      note: ago && r.next() < 0.25 ? r.pick(NOTES) : null,
      demo: true,
    }
  }
  return state
}
