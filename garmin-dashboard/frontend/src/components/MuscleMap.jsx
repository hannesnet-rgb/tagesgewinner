import { Legend } from './ui.jsx'

const PRIMARY = '#3b82f6'
const SECONDARY = '#1e3f8f'
const IDLE = '#303038'
const BODY = '#1f1f26'

const NAMES = {
  chest: 'Brust', shoulders: 'Schultern', biceps: 'Bizeps', triceps: 'Trizeps', forearms: 'Unterarme',
  abs: 'Bauch', obliques: 'Seitlicher Bauch', quads: 'Oberschenkel vorn', hamstrings: 'Oberschenkel hinten',
  glutes: 'Gesäß', calves: 'Waden', lats: 'Latissimus', traps: 'Trapez', lower_back: 'Unterer Rücken',
  adductors: 'Adduktoren',
}

// Gezeichnet ist je die linke Körperhälfte bis zur Mittellinie x = 100, die rechte wird gespiegelt.
const OUTLINE =
  'M100 50L91 50C91 64 88 69 78 73C61 77 49 84 45 99C42 113 42 130 38 146C33 162 27 182 23 199C18 206 15 215 19 222C24 227 31 221 33 212C40 196 47 173 53 153C57 140 59 128 61 120C64 140 69 154 69 168C66 184 61 197 60 214C59 244 65 268 69 286C66 306 67 328 73 348C75 362 75 372 73 380C66 388 62 395 69 397L88 397C92 392 90 378 90 366C93 344 97 320 95 296C96 270 98 246 99 224L100 224Z'
const SHOULDER = 'M77 76C62 78 51 86 48 99C47 106 48 111 51 114C60 109 68 96 77 76Z'
const ARM = 'M51 117C46 121 44 132 43 144C47 150 53 148 56 140C59 130 60 119 58 112C56 113 53 115 51 117Z'
const FOREARM = 'M42 148C36 160 30 180 27 196C30 201 35 200 37 196C44 182 50 166 53 151C49 153 45 152 42 148Z'

const FRONT = [
  ['traps', 'M91 62C90 68 86 72 79 75L97 79L97 66Z'],
  ['shoulders', SHOULDER],
  ['chest', 'M98.5 82L80 79C72 87 66 97 63 106C68 118 85 122 98.5 116Z'],
  ['biceps', ARM],
  ['forearms', FOREARM],
  ['obliques', 'M64 120C66 132 70 146 71 160C71 171 74 182 81 190L82 125C76 124 69 123 64 120Z'],
  ['abs', 'M85 123L98.5 121L98.5 138L85 138Z'],
  ['abs', 'M85 141L98.5 141L98.5 157L85 157Z'],
  ['abs', 'M85 160L98.5 160L98.5 176L85 176Z'],
  ['abs', 'M85 179L98.5 179L98.5 213C91 205 86 194 85 179Z'],
  ['quads', 'M69 190C63 206 62 228 66 250C68 266 72 278 78 280C86 280 90 268 91 252C93 236 92 222 87 212C80 206 73 198 69 190Z'],
  ['adductors', 'M92 214C96 219 98 226 98 232C97 248 95 262 93 271C95 250 96 232 92 214Z'],
  ['calves', 'M71 292C68 310 71 332 77 350C82 340 80 312 79 292Z'],
  ['calves', 'M84 292C86 312 86 332 84 350C90 338 94 314 92 294Z'],
]
const BACK = [
  ['traps', 'M98.5 54L92 57C91 68 86 73 78 76C87 84 93 97 98.5 124Z'],
  ['shoulders', SHOULDER],
  ['lats', 'M76 84C69 95 65 108 65 118C67 136 73 150 82 160C90 153 96 142 97 131C92 107 85 90 76 84Z'],
  ['triceps', ARM],
  ['forearms', FOREARM],
  ['lower_back', 'M98.5 136C96 148 91 156 84 163C82 172 82 180 84 187L98.5 193Z'],
  ['glutes', 'M81 190C70 194 64 204 63 216C66 232 83 236 97 228L98.5 198C92 196 87 193 81 190Z'],
  ['hamstrings', 'M65 235C65 252 68 268 73 282C80 287 88 285 92 279C95 262 97 248 97 235C86 241 74 241 65 235Z'],
  ['calves', 'M70 291C66 310 70 334 77 349C82 344 81 314 79 290Z'],
  ['calves', 'M83 290C85 314 84 344 85 349C91 336 95 312 92 292Z'],
]

function Figure({ shapes, label, colorOf }) {
  const half = (
    <>
      <path d={OUTLINE} fill={BODY} />
      {shapes.map(([muscle, d], i) => (
        <path key={i} d={d} fill={colorOf(muscle)} stroke="#141418" strokeWidth="1.2" strokeLinejoin="round">
          <title>{NAMES[muscle]}</title>
        </path>
      ))}
    </>
  )
  return (
    <figure className="min-w-0 flex-1">
      <svg viewBox="10 4 180 400" className="mx-auto block h-80 max-w-full sm:h-96" role="img" aria-label={label}>
        <ellipse cx="100" cy="30" rx="15" ry="20" fill={BODY} />
        <g>{half}</g>
        <g transform="matrix(-1 0 0 1 200 0)">{half}</g>
      </svg>
      <figcaption className="mt-2 text-center text-sm text-muted">{label}</figcaption>
    </figure>
  )
}

export default function MuscleMap({ muscles }) {
  const colorOf = (m) => (muscles.primary.includes(m) ? PRIMARY : muscles.secondary.includes(m) ? SECONDARY : IDLE)
  const list = (keys) => keys.map((k) => NAMES[k]).join(', ')
  return (
    <>
      <div className="flex justify-center gap-2">
        <Figure shapes={FRONT} label="Vorderseite" colorOf={colorOf} />
        <Figure shapes={BACK} label="Rückseite" colorOf={colorOf} />
      </div>
      <div className="mt-5">
        <Legend items={[{ label: 'Hauptmuskeln', color: PRIMARY }, { label: 'Mittrainiert', color: SECONDARY }]} />
      </div>
      {muscles.primary.length > 0 ? (
        <p className="mt-3 text-sm text-muted">
          <span className="text-ink">{list(muscles.primary)}</span>
          {muscles.secondary.length > 0 && <>, dazu {list(muscles.secondary)}</>}
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted">Für diese Einheit sind in Garmin keine Übungen erfasst.</p>
      )}
    </>
  )
}
