import { Dumbbell, LayoutGrid } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import Overview from './components/Overview.jsx'
import Sport from './components/Sport.jsx'
import Backup from './components/Backup.jsx'
import { toKey } from './lib/dates.js'
import { store } from './lib/store.js'

const TABS = [
  { id: 'overview', label: 'Übersicht', Icon: LayoutGrid },
  { id: 'sport', label: 'Sport', Icon: Dumbbell },
]

export default function App() {
  const [tab, setTab] = useState(() => (location.hash === '#sport' ? 'sport' : 'overview'))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [today, setToday] = useState(() => toKey(new Date()))

  const reload = useCallback(() => {
    try {
      setData(store.load())
      setError('')
    } catch (e) {
      setError(e.message)
    }
  }, [])

  // Auch nach Mitternacht und nach Einträgen in einem anderen Fenster aktuell bleiben.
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
          <div className="card mb-4 space-y-5 p-5">
            <p role="alert" className="text-sm">{error}</p>
            <Backup today={today} onChanged={reload} />
          </div>
        )}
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
