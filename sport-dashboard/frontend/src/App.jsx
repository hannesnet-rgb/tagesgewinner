import { Dumbbell, LayoutGrid } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import Overview from './components/Overview.jsx'
import Sport from './components/Sport.jsx'
import { api } from './lib/api.js'
import { toKey } from './lib/dates.js'

const TABS = [
  { id: 'overview', label: 'Übersicht', Icon: LayoutGrid },
  { id: 'sport', label: 'Sport', Icon: Dumbbell },
]

export default function App() {
  const [tab, setTab] = useState(() => (location.hash === '#sport' ? 'sport' : 'overview'))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [today, setToday] = useState(() => toKey(new Date()))

  const reload = useCallback(async () => {
    try {
      setData(await api.loadAll())
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [])

  // Auch nach Mitternacht und nach Einträgen auf einem anderen Gerät aktuell bleiben.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return
      setToday(toKey(new Date()))
      reload()
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [reload])

  function openTab(id) {
    setTab(id)
    history.replaceState(null, '', id === 'sport' ? '#sport' : location.pathname)
    window.scrollTo(0, 0)
  }

  return (
    <>
      <main className="mx-auto max-w-6xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-32 sm:px-6">
        {error && (
          <div role="alert" className="card mb-4 flex items-center justify-between gap-4 p-4 text-sm">
            {error} <button type="button" className="btn-quiet shrink-0" onClick={reload}>Erneut versuchen</button>
          </div>
        )}
        {!data && !error && <p className="py-32 text-center text-sm text-muted">Lädt</p>}
        {data && tab === 'overview' && <Overview data={data} today={today} reload={reload} onOpenSport={() => openTab('sport')} />}
        {data && tab === 'sport' && <Sport data={data} today={today} reload={reload} />}
      </main>
      <nav aria-label="Hauptnavigation" className="fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 mx-auto flex w-fit gap-1 rounded-full border border-line bg-card/85 p-1.5 shadow-2xl shadow-black backdrop-blur-xl">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => openTab(id)}
            className={`flex h-12 w-36 items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors ${tab === id ? 'bg-accent text-white' : 'text-muted hover:text-white'}`}
          >
            <Icon size={19} /> {label}
          </button>
        ))}
      </nav>
    </>
  )
}
