import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { normalize } from '../lib/data.js'
import { longDate } from '../lib/dates.js'
import { int } from '../lib/format.js'
import { store } from '../lib/store.js'
import { FormError, useSubmit } from './ui.jsx'

async function exportFile(today) {
  const file = new File([store.exportText(today)], `sport-sicherung-${today}.json`, { type: 'application/json' })
  // Auf dem iPhone führt das Teilen-Menü zu „In Dateien sichern“.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (e) {
      if (e.name === 'AbortError') return false
    }
  }
  const url = URL.createObjectURL(file)
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return true
}

export default function Backup({ today, lastExport, onChanged }) {
  const input = useRef(null)
  const [incoming, setIncoming] = useState(null)
  const { busy, error, run } = useSubmit()

  const save = () => run(async () => {
    if (!(await exportFile(today))) return
    store.markExported(today)
    onChanged()
  })
  const pick = (e) => {
    const [file] = e.target.files
    e.target.value = ''
    if (!file) return
    setIncoming(null)
    run(async () => {
      let raw
      try {
        raw = JSON.parse(await file.text())
      } catch {
        throw new Error('Die Datei ist nicht lesbar.')
      }
      setIncoming(normalize(raw))
    })
  }
  const replace = () => run(async () => {
    store.replace(incoming)
    setIncoming(null)
    onChanged()
  })

  return (
    <section>
      <h3 className="text-sm font-semibold">Sicherung</h3>
      <p className="mt-1 mb-3 text-xs leading-relaxed text-muted">
        Deine Daten liegen nur auf diesem Gerät. {lastExport ? `Zuletzt gesichert am ${longDate(lastExport)}.` : 'Bisher nicht gesichert.'}
      </p>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={pick} />
      {incoming ? (
        <div className="space-y-3 rounded-xl border border-line bg-page p-4 text-sm">
          <p>
            Die Datei enthält {int(Object.keys(incoming.days).length)} Tage und {int(incoming.workouts.length)} Trainings.
            Sie ersetzt alles, was jetzt in der App steht.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-quiet" onClick={() => setIncoming(null)}>Abbrechen</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={replace}>Ersetzen</button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn-quiet px-2" disabled={busy} onClick={save}><Download size={16} /> Sichern</button>
          <button type="button" className="btn-quiet px-2" disabled={busy} onClick={() => input.current.click()}><Upload size={16} /> Einlesen</button>
        </div>
      )}
      <div className="mt-3"><FormError>{error}</FormError></div>
    </section>
  )
}
