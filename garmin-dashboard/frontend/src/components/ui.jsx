import { ArrowLeft, ChevronRight } from 'lucide-react'

export const cardClass = 'rounded-2xl border border-line bg-card'

export function Card({ title, aside, children, className = '' }) {
  return (
    <section className={`${cardClass} min-w-0 p-5 ${className}`}>
      {(title || aside) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h2 className="font-semibold">{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

export function Tile({ href, icon: Icon, title, children, className = '' }) {
  return (
    <a
      href={href}
      className={`${cardClass} group flex min-w-0 flex-col p-4 transition-colors hover:border-[#34343d] hover:bg-[#17171c] sm:p-5 ${className}`}
    >
      <span className="flex items-center gap-2 text-sm font-medium text-muted">
        <Icon size={17} className="shrink-0 text-accent" aria-hidden />
        {title}
        <ChevronRight size={16} className="ml-auto shrink-0 opacity-50 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
      {children}
    </a>
  )
}

export function Value({ children, unit, size = 'text-3xl' }) {
  return (
    <span className={`${size} font-bold tracking-tight whitespace-nowrap`}>
      {children}
      {unit && <span className="ml-1 text-sm font-medium tracking-normal text-muted">{unit}</span>}
    </span>
  )
}

export function Stats({ items }) {
  return (
    <dl className={`grid gap-3 ${items.length === 3 ? 'grid-cols-3' : 'grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]'}`}>
      {items.map(({ label, value, unit }) => (
        <div key={label} className={`${cardClass} min-w-0 p-3 sm:p-4`}>
          <dt className="text-sm text-muted">{label}</dt>
          <dd className="mt-1">
            <Value unit={unit} size="text-2xl">
              {value}
            </Value>
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-full border border-line bg-bg p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
            option.value === value ? 'bg-accent-strong text-white' : 'text-muted hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function PageHeader({ back, title, subtitle }) {
  return (
    <header className="flex items-center gap-4 pt-2">
      <a
        href={back}
        aria-label="Zurück"
        className="grid size-11 shrink-0 place-items-center rounded-full border border-line bg-card transition-colors hover:bg-raised"
      >
        <ArrowLeft size={20} />
      </a>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      </div>
    </header>
  )
}

export function Empty({ children, className = 'h-48' }) {
  return <div className={`grid place-items-center px-4 text-center text-sm text-muted ${className}`}>{children}</div>
}

/** Zeigt Laden, Fehler oder Inhalt. */
export function Loaded({ state, children }) {
  if (state.data) return children(state.data)
  return (
    <Empty className="min-h-72">
      {state.error ? `Daten konnten nicht geladen werden (${state.error.message}).` : 'Lädt …'}
    </Empty>
  )
}

export function Legend({ items }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted">
      {items.map(({ label, color }) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: color }} />
          {label}
        </li>
      ))}
    </ul>
  )
}
