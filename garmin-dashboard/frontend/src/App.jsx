import { useEffect, useState } from 'react'
import BottomNav from './components/BottomNav.jsx'
import LoginGate from './components/LoginGate.jsx'
import { SyncProvider, useRoute } from './lib/data.jsx'
import { BatteryPage, HeartPage, SleepPage, StepsPage, StressPage } from './pages/Details.jsx'
import Overview from './pages/Overview.jsx'
import { ActivityPage, SportPage } from './pages/Sport.jsx'

const PAGES = { herz: HeartPage, schlaf: SleepPage, schritte: StepsPage, stress: StressPage, 'body-battery': BatteryPage }

export default function App() {
  const [section, id] = useRoute()
  const [filter, setFilter] = useState('all')
  useEffect(() => {
    window.scrollTo(0, 0) // ohne Rückgabe: neuere Browser liefern hier ein Promise
  }, [section, id])

  const sport = section === 'sport'
  const Page = PAGES[section] ?? Overview
  return (
    <LoginGate>
      <SyncProvider>
        <main className="mx-auto max-w-6xl space-y-4 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-32 sm:px-6">
          {!sport ? <Page /> : id ? <ActivityPage key={id} id={id} /> : <SportPage filter={filter} onFilter={setFilter} />}
        </main>
        <BottomNav sport={sport} />
      </SyncProvider>
    </LoginGate>
  )
}
