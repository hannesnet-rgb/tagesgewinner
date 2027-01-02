import { Dumbbell, LayoutGrid } from 'lucide-react'

const TABS = [
  { href: '#/', label: 'Übersicht', icon: LayoutGrid, match: false },
  { href: '#/sport', label: 'Sport', icon: Dumbbell, match: true },
]

export default function BottomNav({ sport }) {
  return (
    <nav
      aria-label="Hauptnavigation"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-20 flex -translate-x-1/2 gap-1 rounded-full border border-[#2c2c34] bg-card/85 p-1.5 shadow-[0_12px_40px_rgb(0_0_0/0.6)] backdrop-blur-xl"
    >
      {TABS.map(({ href, label, icon: Icon, match }) => {
        const active = match === sport
        return (
          <a
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={`flex w-36 items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold transition-colors ${
              active ? 'bg-accent-strong text-white' : 'text-muted hover:text-ink'
            }`}
          >
            <Icon size={19} aria-hidden />
            {label}
          </a>
        )
      })}
    </nav>
  )
}
