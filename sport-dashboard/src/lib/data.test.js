import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { emptyState, normalize, toView } from './data.js'
import { demoState } from './demo.js'
import { store } from './store.js'

const memory = new Map()
globalThis.localStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) }
beforeEach(() => { memory.clear(); store.replace(emptyState()) })

const run = {
  started_at: '2027-01-02T07:10', sport: 'running', title: 'Morgenlauf', duration_min: 30, distance_m: 5000,
  calories: 360, avg_hr: null, muscle_groups: null, note: null,
}

test('Tageswerte werden ersetzt und gelöscht', () => {
  store.saveDay('2027-01-02', { steps: 5000, calories_eaten: 1800 })
  store.saveDay('2027-01-02', { steps: 6000, water_l: 1.5, note: ' ok ' })
  const day = store.load().days.get('2027-01-02')
  assert.deepEqual([day.steps, day.calories_eaten, day.water_l, day.note], [6000, null, 1.5, 'ok'])
  store.deleteDay('2027-01-02')
  assert.equal(store.load().days.size, 0)
})

test('Verbrannte Kalorien: Schätzung ohne doppelte Laufschritte, eigener Wert geht vor', () => {
  store.saveWorkout(undefined, run)
  store.saveDay('2027-01-02', { steps: 10000 })
  let day = store.load().days.get('2027-01-02')
  assert.equal(day.burned_effective, 2270) // 1750 + (10000 - 6000) * 0,04 + 360
  store.saveDay('2027-01-02', { calories_burned: 0 })
  day = store.load().days.get('2027-01-02')
  assert.equal(day.burned_effective, 0)
  assert.equal(day.burned_is_estimate, false)
})

test('Trainings anlegen, ändern, löschen', () => {
  store.saveWorkout(undefined, run)
  store.saveWorkout(undefined, { ...run, sport: 'gym', started_at: '2027-01-03T18:00', muscle_groups: 'Brust' })
  const [gym, first] = store.load().workouts
  assert.deepEqual([gym.sport, gym.distance_m, gym.muscle_groups], ['gym', null, 'Brust'])
  store.saveWorkout(first.id, { ...run, duration_min: 45 })
  assert.equal(store.load().workouts.length, 2)
  assert.equal(store.load().workouts[1].duration_min, 45)
  store.deleteWorkout(first.id)
  assert.deepEqual(store.load().workouts.map((w) => w.id), [gym.id])
})

test('Ungültige Werte werden abgelehnt und ändern nichts', () => {
  for (const bad of [{ sport: 'yoga' }, { duration_min: 0 }, { duration_min: null }, { title: ' ' }, { distance_m: -1 }, { avg_hr: 400 },
    { started_at: '2027-02-30T07:10' }, { started_at: '2027-01-02T25:00' }]) {
    assert.throws(() => store.saveWorkout(undefined, { ...run, ...bad }), Error, JSON.stringify(bad))
  }
  assert.throws(() => store.saveDay('2027-01-02', { steps: 1.5 }))
  assert.throws(() => store.saveSettings({ step_goal: 0, calorie_goal: 1, water_goal_l: 1, basal_kcal: 1 }))
  assert.equal(store.load().workouts.length, 0)
})

test('Erster Start zeigt Beispiele, danach nie wieder', () => {
  memory.clear()
  assert.equal(store.load().days.size, 30)
  store.removeDemo()
  assert.equal(store.load().days.size, 0)
  assert.equal(store.load().hasDemo, false)
})

test('Beispiele löschen lässt eigene und bearbeitete Einträge stehen', () => {
  store.replace(demoState(new Date(2027, 0, 2, 20)))
  store.saveWorkout(undefined, { ...run, title: 'Eigener' })
  const edited = store.load().workouts.find((w) => w.demo)
  store.saveWorkout(edited.id, { ...run, title: 'Bearbeitet' })
  store.saveDay('2027-01-01', { steps: 1234 })
  store.removeDemo()
  const view = store.load()
  assert.deepEqual(view.workouts.map((w) => w.title).sort(), ['Bearbeitet', 'Eigener'])
  assert.equal(view.days.get('2027-01-01').steps, 1234)
})

test('Beispiele: 30 Tage, alle Sportarten, nichts in der Zukunft', () => {
  for (const [now, text] of [[new Date(2027, 0, 2, 0, 5), '2027-01-02T00:05'], [new Date(2027, 0, 4, 20), '2027-01-04T20:00']]) {
    const state = normalize(demoState(now))
    assert.equal(toView(state).days.size, 30)
    assert.equal(new Set(state.workouts.map((w) => w.sport)).size, 4)
    assert.ok(state.workouts.every((w) => w.started_at <= text))
    assert.ok(state.workouts.some((w) => w.started_at.startsWith(text.slice(0, 10))))
  }
})

test('Sicherung: hin und zurück, falsche Dateien werden abgelehnt', () => {
  store.saveWorkout(undefined, run)
  const copy = JSON.parse(store.exportText('2027-01-02'))
  assert.equal(normalize(copy).lastExport, '2027-01-02')
  assert.deepEqual(normalize(copy).workouts, [{ id: 1, ...run }])
  for (const bad of [null, {}, { ...copy, app: 'taeglich' }, { ...copy, version: 2 }, { ...copy, days: { x: {} } },
    { ...copy, workouts: [copy.workouts[0], copy.workouts[0]] }, { ...copy, settings: {} }]) assert.throws(() => normalize(bad))
})

test('Beschädigte Daten werden gemeldet, nicht überschrieben', () => {
  memory.set('sport.data', '{kaputt')
  assert.throws(() => store.load(), /beschädigt/)
  assert.throws(() => store.saveDay('2027-01-02', { steps: 1 }), /beschädigt/)
  assert.equal(memory.get('sport.data'), '{kaputt')
})
