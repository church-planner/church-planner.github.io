// One small hand-drawn icon set: 24px grid, 1.7 stroke, round joins.
const PATHS = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z',
  people: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  services: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  songs: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  groups: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16.5 11a3 3 0 1 0 0-6M2 20a6 6 0 0 1 12 0M17 14.3a6 6 0 0 1 5 5.7',
  calendar: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4',
  checkins: 'M8.5 12.5l2.5 2.5 4.5-5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  giving: 'M12 20s-7-4.4-7-9.6A4 4 0 0 1 12 8a4 4 0 0 1 7 2.4C19 15.6 12 20 12 20z',
  settings: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
  inbox: 'M4 13l2.5-7.5A2 2 0 0 1 8.4 4h7.2a2 2 0 0 1 1.9 1.5L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 13h4.5a1 1 0 0 1 1 .8 2.5 2.5 0 0 0 5 0 1 1 0 0 1 1-.8H20',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

/** A rising sun behind five lines of music. Each instance has its own clip. */
export function Sunrise({ id }: { id: string }) {
  return (
    <svg className="sunrise" viewBox="0 0 280 240" aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <path d="M36 240V126a102 102 0 0 1 204 0v114Z" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width="280" height="240" fill="#5074dc" />
        <circle cx="133" cy="117" r="80" fill="#8da8ff" />
        <circle cx="133" cy="117" r="53" fill="#ffffff" />
        <path d="M0 182Q108 33 280 166V240H0Z" fill="#2f55d4" />
        <path d="M0 194Q86 191 150 125T280 81V240H0Z" fill="#e6ecfd" />
        <path d="M0 109C145 120 132 200 280 123V240H0Z" fill="#6382e0" />
        <path d="M0 221C80 135 130 237 280 104V240H0Z" fill="#1e3a9f" />
        <path d="M18 206Q156 127 285 217V260H0Z" fill="#152943" />
      </g>
      <g stroke="#d4eaff" fill="none" strokeWidth="1.2">
        <path d="M26 213V126a112 112 0 0 1 224 0v65" opacity=".5"/>
        {[0,1,2,3,4].map(i => <path key={i} opacity=".72" d="M1 207C88 85 133 293 280 124" transform={`translate(0 ${i*7-18})`} />)}
      </g>
      <g fill="#ffffff">
        <path d="M82 58v-29l28-8v27h-3V28l-22 6v24Z" transform="translate(38 128)"/>
        <ellipse cx="116" cy="186" rx="7" ry="5" transform="rotate(-25 116 186)" />
        <ellipse cx="143" cy="176" rx="7" ry="5" transform="rotate(-25 143 176)" />
        <path d="M24 36l3 10 10 3-10 3-3 10-3-10-10-3 10-3zm206-26 2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/>
      </g>
    </svg>
  )
}

export function ChoirMark() {
  return <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" className="choir-mark">
    <path fill="currentColor" d="M2 32V18a16 16 0 0 1 32 0v14Z"/>
    <path d="M9 24v-6m6 9V11m6 13V8m6 15v-8" stroke="var(--navy)" strokeWidth="3" strokeLinecap="round"/>
  </svg>
}
