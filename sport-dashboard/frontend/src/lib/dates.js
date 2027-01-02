// Tage sind Texte der Form JJJJ-MM-TT in Ortszeit. toISOString() würde nach UTC umrechnen.
const pad = (n) => String(n).padStart(2, '0')

export const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fromKey = (key) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const timeNow = () => {
  const d = new Date()
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export const addDays = (key, n) => {
  const d = fromKey(key)
  d.setDate(d.getDate() + n)
  return toKey(d)
}
export const mondayOf = (key) => addDays(key, -((fromKey(key).getDay() + 6) % 7))
/** n aufeinanderfolgende Tage, der letzte ist `end`. */
export const lastDays = (end, n) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1))

const format = (options) => {
  const f = new Intl.DateTimeFormat('de-DE', options)
  return (key) => f.format(fromKey(key))
}
export const weekday = format({ weekday: 'long' })
export const weekdayShort = format({ weekday: 'short' })
export const longDate = format({ day: 'numeric', month: 'long', year: 'numeric' })
export const mediumDate = format({ weekday: 'short', day: 'numeric', month: 'short' })
export const shortDate = format({ day: 'numeric', month: 'numeric' })
