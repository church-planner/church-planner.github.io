import { useEffect, useRef, useState } from 'react'

// Twenty worship photos, 7s each (free-to-use photos from Unsplash), in the order they show.
const ORDER = [1, 7, 13, 5, 18, 6, 14, 2, 20, 8, 15, 10, 19, 3, 16, 9, 12, 17, 11, 4]
const STEP = 7000

// The accent colours that go with each photo, in the same order: accent, strong, soft, sun.
const THEME: [string, string, string, string][] = [
  ['#2f5fb3', '#234786', '#e4eaf5', '#86a2d3'],
  ['#8a5a3c', '#68442d', '#f0eae6', '#bb9f8e'],
  ['#994c24', '#73391b', '#f2e8e3', '#c79d86'],
  ['#9c5a08', '#754406', '#f2eadf', '#c69f70'],
  ['#99247c', '#731b5d', '#f2e3ee', '#c786b7'],
  ['#2c5d8f', '#21466b', '#e4eaf0', '#85a1be'],
  ['#994d24', '#733a1b', '#f2e8e3', '#c79d86'],
  ['#b4501a', '#873c14', '#f5e8e1', '#d49a7a'],
  ['#243399', '#1b2673', '#e3e5f2', '#868fc7'],
  ['#0f766e', '#0b5852', '#e0edec', '#74b0ab'],
  ['#995724', '#73411b', '#f2e9e3', '#c7a386'],
  ['#a3274f', '#7a1d3b', '#f3e3e8', '#ca8299'],
  ['#312499', '#251b73', '#e4e3f2', '#8e86c7'],
  ['#6b5a45', '#504434', '#eceae7', '#a99f93'],
  ['#245899', '#1b4273', '#e3e9f2', '#86a3c7'],
  ['#a8501f', '#7e3c17', '#f4e8e2', '#cd9a7d'],
  ['#2446a8', '#1b347e', '#e3e7f4', '#8094cd'],
  ['#6b5a45', '#504434', '#eceae7', '#aea499'],
  ['#8b2fa8', '#68237e', '#f0e4f4', '#bc86cd'],
  ['#9a3d1f', '#742e17', '#f2e6e2', '#c48e7d'],
]

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** One photo. Its fade-and-drift is timed from when the slideshow began, whenever the photo itself is added. */
function Slide({ src, slot, epoch }: { src: string; slot: number; epoch: number }) {
  const [delay] = useState(() => (slot * STEP - (performance.now() - epoch)) / 1000)
  return <span style={{ backgroundImage: `url(${src})`, animationDelay: `${delay}s` }} />
}

/**
 * Worship photos that drift and fade into one another. Only the photo showing, the one leaving and
 * the one coming are on the page: twenty full-screen moving layers at once is more than a large
 * screen's graphics memory holds, and the browser then drops other parts of the page while it paints.
 * The accent colour of the screen follows the photo. With `backdrop` it sits behind the whole app and
 * uses the pre-softened copies of the photos, so nothing has to be blurred while it moves.
 */
export function Slides({ backdrop = false }: { backdrop?: boolean }) {
  const [epoch] = useState(() => performance.now())
  const [at, setAt] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (still()) return
    let timer = 0
    const tick = () => {
      const passed = performance.now() - epoch
      setAt(Math.floor(passed / STEP))
      timer = window.setTimeout(tick, STEP - (passed % STEP) + 20)
    }
    // Timers slow down while the app is hidden: catch up as soon as it is back on screen.
    const wake = () => {
      if (document.hidden) return
      clearTimeout(timer)
      tick()
    }
    tick()
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [epoch])

  useEffect(() => {
    if (still()) return
    const app = ref.current?.closest<HTMLElement>('.app, .auth-photo')
    if (!app) return
    const [accent, strong, soft, sun] = THEME[at % THEME.length]
    app.style.setProperty('--accent', accent)
    app.style.setProperty('--accent-strong', strong)
    app.style.setProperty('--accent-soft', soft)
    app.style.setProperty('--sun', sun)
  }, [at])

  const count = ORDER.length
  const slots = still() ? [0] : [...(at > 0 ? [(at - 1) % count] : []), at % count, (at + 1) % count]
  return (
    <div ref={ref} className={backdrop ? 'slides backdrop no-print' : 'slides'} aria-hidden="true">
      {slots.map((slot) => <Slide key={slot} src={`./slides/${backdrop ? 'soft' : 'worship'}-${ORDER[slot]}.jpg`} slot={slot} epoch={epoch} />)}
    </div>
  )
}
