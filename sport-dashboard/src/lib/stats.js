import { addDays, lastDays, mondayOf } from './dates.js'

export const reachedSteps = (day, goal) => (day?.steps ?? 0) >= goal
export const isActive = (day, goal) => !!day && (day.workout_count > 0 || reachedSteps(day, goal))

/** Aktive Tage in Folge. Ein noch offener heutiger Tag bricht die Serie nicht. */
export function streak(days, goal, today) {
  let key = isActive(days.get(today), goal) ? today : addDays(today, -1)
  let count = 0
  while (isActive(days.get(key), goal)) {
    count += 1
    key = addDays(key, -1)
  }
  return count
}

/** Summen je Kalenderwoche (ab Montag), die letzte ist die laufende. */
export function weeklyTotals(workouts, today, weeks) {
  const first = addDays(mondayOf(today), -7 * (weeks - 1))
  const totals = Array.from({ length: weeks }, (_, i) => ({
    week: addDays(first, i * 7), minutes: 0, metres: 0, count: 0,
  }))
  const byWeek = new Map(totals.map((t) => [t.week, t]))
  for (const w of workouts) {
    const t = byWeek.get(mondayOf(w.started_at.slice(0, 10)))
    if (!t) continue
    t.minutes += w.duration_min
    t.metres += w.distance_m ?? 0
    t.count += 1
  }
  return totals
}

/** Mittelwert der vorhandenen Werte ohne heute, weil der Tag noch läuft. */
export function averageBeforeToday(days, today, n, pick) {
  const values = lastDays(today, n).slice(0, -1).map((k) => days.get(k)).filter(Boolean).map(pick)
    .filter((v) => v != null)
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}
