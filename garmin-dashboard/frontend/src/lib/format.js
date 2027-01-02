const number = new Intl.NumberFormat('de-DE')
const DASH = '–'

// 'YYYY-MM-DD' als lokales Datum. new Date(text) würde Mitternacht UTC annehmen.
export const parseDay = (iso) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const shiftDay = (iso, by) => {
  const d = parseDay(iso)
  d.setDate(d.getDate() + by)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}

const dateFormat = (options) => {
  const f = new Intl.DateTimeFormat('de-DE', options)
  return (iso) => f.format(parseDay(iso))
}
export const weekday = dateFormat({ weekday: 'long' })
export const longDate = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' })
export const shortDate = dateFormat({ day: 'numeric', month: 'numeric' })
export const dayLabel = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' })
export const monthLabel = dateFormat({ month: 'short' })

export const num = (v) => (v == null ? DASH : number.format(Math.round(v)))
export const decimal = (v, digits = 2) =>
  v == null ? DASH : v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const km = (meters) => (meters ? decimal(meters / 1000) : DASH)

/** 27000 → „7 h 30 min“ */
export const hours = (seconds) => {
  if (seconds == null) return DASH
  const min = Math.round(seconds / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}

/** 2712 → „45:12“, ab einer Stunde „1:05:12“ */
export const clock = (seconds) => {
  if (seconds == null) return DASH
  const s = Math.round(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`
}

export const pace = (seconds, meters) => (seconds && meters ? clock(seconds / (meters / 1000)) : DASH)
export const time = (iso) => (iso ? iso.slice(11, 16) : DASH)

export const average = (values) => {
  const known = values.filter((v) => v != null)
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null
}

/** BARBELL_BENCH_PRESS → „Barbell bench press“ */
export const humanize = (key) => {
  const text = key.replaceAll('_', ' ').toLowerCase()
  return text[0].toUpperCase() + text.slice(1)
}

export const minutesOfDay = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
