import { Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

/** Natives <dialog>: Fokusfang, Escape und Ebene über allem kommen vom Browser. */
export function Modal({ title, onClose, children, wide = false }) {
  const ref = useRef(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    document.documentElement.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.documentElement.style.overflow = ''
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose() }}
      className={`mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-full overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-card text-white backdrop:bg-black/70 backdrop:backdrop-blur-sm sm:my-auto sm:rounded-2xl ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}`}
    >
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
        <header className="mb-5 flex items-center justify-between gap-4">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Schließen" className="-m-2 rounded-full p-2 text-muted hover:text-white">
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Segmented({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl border border-line bg-page p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          className={`h-8 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors ${o.value === value ? 'bg-accent text-white' : 'text-muted hover:text-white'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, hint, className = '', children }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
    </label>
  )
}

export function Progress({ value, goal, label }) {
  const percent = Math.min(100, (value / goal) * 100)
  return (
    <div
      role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}
      className="h-2 overflow-hidden rounded-full bg-accent/20"
    >
      <div className="h-full rounded-full bg-accent-bright transition-[width] duration-500" style={{ width: `${percent}%` }} />
    </div>
  )
}

export const FormError = ({ children }) =>
  children ? <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{children}</p> : null

/** Löscht erst beim zweiten Tippen. */
export function DeleteButton({ onDelete, disabled }) {
  const [armed, setArmed] = useState(false)
  return (
    <button
      type="button" disabled={disabled}
      onClick={() => (armed ? onDelete() : setArmed(true))}
      onBlur={() => setArmed(false)}
      className={`btn-quiet ${armed ? 'border-red-500/50 text-red-300' : 'text-muted'}`}
    >
      <Trash2 size={16} /> {armed ? 'Wirklich löschen?' : 'Löschen'}
    </button>
  )
}

/** Führt eine Aktion aus und merkt sich Fehler und Wartezustand. */
export function useSubmit() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}
