import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDays, lastDays, mondayOf } from './dates.js'
import { duration, parseNumber, toInput } from './format.js'
import { averageBeforeToday, streak, weeklyTotals } from './stats.js'

test('Datumsrechnung über Monats-, Jahres- und Zeitumstellungsgrenzen', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2027-03-28', 1), '2027-03-29')
  assert.equal(addDays('2026-10-25', 1), '2026-10-26')
  assert.equal(mondayOf('2027-01-03'), '2026-12-28')
  assert.equal(mondayOf('2027-01-04'), '2027-01-04')
  assert.deepEqual(lastDays('2027-01-01', 2), ['2026-12-31', '2027-01-01'])
})

test('Zahleneingaben in deutscher Schreibweise', () => {
  assert.equal(parseNumber('8.500', { integer: true }), 8500)
  assert.equal(parseNumber('8500', { integer: true }), 8500)
  assert.ok(Number.isNaN(parseNumber('8,5', { integer: true })))
  assert.equal(parseNumber('5,25'), 5.25)
  assert.equal(parseNumber('5.25'), 5.25)
  assert.equal(parseNumber('0'), 0)
  assert.equal(parseNumber(' '), null)
  assert.ok(Number.isNaN(parseNumber('-3')))
  assert.equal(toInput(5.2), '5,2')
  assert.equal(toInput(null), '')
})

test('Dauer', () => {
  assert.equal(duration(45), '45 min')
  assert.equal(duration(120), '2 h')
  assert.equal(duration(125), '2 h 5 min')
})

const day = (steps, workout_count = 0) => ({ steps, workout_count })

test('Serie überspringt einen offenen heutigen Tag', () => {
  const days = new Map([
    ['2027-01-02', day(100)],
    ['2027-01-01', day(10000)],
    ['2026-12-31', day(null, 1)],
    ['2026-12-30', day(9999)],
  ])
  assert.equal(streak(days, 10000, '2027-01-02'), 2)
  assert.equal(streak(days, 9999, '2027-01-02'), 3)
  assert.equal(streak(new Map(), 10000, '2027-01-02'), 0)
})

test('Wochensummen', () => {
  const w = (started_at, duration_min, distance_m) => ({ started_at, duration_min, distance_m })
  const totals = weeklyTotals(
    [w('2027-01-02T07:00:00', 30, 5000), w('2026-12-28T00:00:00', 60, null), w('2026-12-27T23:59:00', 20, 800), w('2026-01-01T08:00:00', 99, 1)],
    '2027-01-02', 2,
  )
  assert.deepEqual(totals, [
    { week: '2026-12-21', minutes: 20, metres: 800, count: 1 },
    { week: '2026-12-28', minutes: 90, metres: 5000, count: 2 },
  ])
})

test('Mittelwert lässt heute und Lücken weg', () => {
  const days = new Map([['2027-01-02', day(1)], ['2027-01-01', day(8000)], ['2026-12-31', day(null)], ['2026-12-30', day(6000)]])
  assert.equal(averageBeforeToday(days, '2027-01-02', 7, (d) => d.steps), 7000)
  assert.equal(averageBeforeToday(new Map(), '2027-01-02', 7, (d) => d.steps), null)
})
