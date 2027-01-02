const whole = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 })
const decimal = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })

export const int = (n) => whole.format(n)
export const dec = (n) => decimal.format(n)

export function duration(minutes) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (!h) return `${m} min`
  return m ? `${h} h ${m} min` : `${h} h`
}

/**
 * Liest eine Eingabe in deutscher Schreibweise. Leer ergibt null, Unlesbares NaN.
 * Ganze Zahlen dürfen Tausenderpunkte haben, Kommazahlen Komma oder Punkt.
 */
export function parseNumber(text, { integer = false } = {}) {
  const s = String(text ?? '').trim()
  if (!s) return null
  if (integer) return /^(\d+|\d{1,3}(\.\d{3})+)$/.test(s) ? Number(s.replaceAll('.', '')) : NaN
  return /^\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN
}

export const toInput = (n) => (n == null ? '' : String(n).replace('.', ','))
