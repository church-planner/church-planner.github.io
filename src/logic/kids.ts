// Kids check-in: the rules, kept apart from the screens so they can be tested.

export interface KidsRoom {
  id: string
  name: string
  min: number
  max: number
  /** Most children the room takes; 0 or missing means no limit. */
  capacity?: number
}
/** A weekly service: day 0 is Sunday, time is 24-hour HH:MM. */
export interface KidsService { id: string; day: number; time: string }
export interface KidsSettings { rooms: KidsRoom[]; services: KidsService[]; labelMode: 'roll' | 'sheet' }
export interface Guardian { name: string; phone: string }
export interface Child {
  id: string
  first: string
  last: string
  /** YYYY-MM-DD. */
  birth: string
  /** A room chosen for this child; empty means "by age". */
  roomId: string
  allergies: string
  notes: string
}
export interface Family {
  id: string
  name: string
  guardians: Guardian[]
  /** Other adults allowed to pick up, in the parent's words. */
  pickup: string
  /** Day the family was registered, YYYY-MM-DD. */
  created: string
  children: Child[]
}
export interface KidsCheckIn {
  id: string
  childId: string
  familyId: string
  date: string
  /** "<day> <HH:MM>" of the service, or "special". */
  service: string
  roomId: string
  /** Printed on the child's tag and on the parent's tag: they must match at pickup. */
  code: string
  inAt: string
  outAt: string
  /** How the child was released: by the tag's code, or to a named adult whose ID was checked. */
  /** Who was signed in on the device that checked the child in ('kiosk' on a screen locked for parents) and out. */
  inBy?: string
  outStaff?: string
  /** How the child left. 'mistake' is a check-in that was undone: it is kept in the database but never shown or counted. */
  outHow: '' | 'code' | 'id' | 'mistake'
  outBy: string
}
export interface KidsData { settings: KidsSettings; families: Family[]; checkins: KidsCheckIn[] }

export const defaultSettings = (): KidsSettings => ({
  rooms: [
    { id: 'nursery', name: 'Nursery', min: 0, max: 2 },
    { id: 'preschool', name: 'Preschool', min: 3, max: 5 },
    { id: 'elementary', name: 'Elementary', min: 6, max: 10 },
    { id: 'preteens', name: 'Preteens', min: 11, max: 12 },
  ],
  services: [
    { id: 'sun-1', day: 0, time: '09:00' },
    { id: 'sun-2', day: 0, time: '11:00' },
  ],
  labelMode: 'roll',
})

export const digits = (s: string) => (s || '').replace(/\D/g, '')

/** Age in whole months on a day, or null when the birth date is missing, malformed or in the future. */
export function ageMonths(birth: string, on: string): number | null {
  const ok = /^\d{4}-\d{2}-\d{2}$/
  if (!ok.test(birth || '') || !ok.test(on)) return null
  const [by, bm, bd] = birth.split('-').map(Number)
  const [y, m, d] = on.split('-').map(Number)
  const months = (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0)
  return months < 0 ? null : months
}

/** A child's room: the one chosen for them, otherwise the first whose ages fit. */
export function roomFor(child: Pick<Child, 'birth' | 'roomId'>, rooms: KidsRoom[], on: string): KidsRoom | null {
  const fixed = rooms.find((r) => r.id === child.roomId)
  if (fixed) return fixed
  const months = ageMonths(child.birth, on)
  if (months === null) return null
  const years = Math.floor(months / 12)
  return rooms.find((r) => years >= r.min && years <= r.max) ?? null
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
/** Four characters, leaving out the ones that are easy to misread (0 O 1 I L). Never one already in use today. */
export function makeCode(taken: Set<string>, random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  for (;;) {
    const code = [...random(4)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!taken.has(code)) return code
  }
}

export const serviceKey = (s: Pick<KidsService, 'day' | 'time'>) => `${s.day} ${s.time}`

/** The services to offer at check-in and the one to preselect: the one starting next, or still running. */
export function serviceChoices(services: KidsService[], weekday: number, minutes: number): { list: string[]; pick: string } {
  const start = (s: KidsService) => Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3))
  const today = services.filter((s) => s.day === weekday).sort((a, b) => start(a) - start(b))
  const current = today.find((s) => start(s) + 75 >= minutes) ?? today[today.length - 1]
  return {
    list: [...(today.length ? today : services).map(serviceKey), 'special'],
    pick: current ? serviceKey(current) : 'special',
  }
}

/** Families matching what a parent typed: a family, parent or child name, or part of a phone number. */
export function matchFamilies(families: Family[], query: string, limit = 8): Family[] {
  const text = query.trim().toLocaleLowerCase()
  const num = digits(query)
  if (text.length < 2) return []
  return families
    .filter((f) => {
      const hay = [f.name, ...f.guardians.map((g) => g.name), ...f.children.map((c) => `${c.first} ${c.last}`)].join(' ').toLocaleLowerCase()
      return hay.includes(text) || (num.length >= 3 && f.guardians.some((g) => digits(g.phone).includes(num)))
    })
    .slice(0, limit)
}

/** Tidies a family typed into the form and says what is still missing ('' when it can be saved). */
export function cleanFamily(draft: Family, today: string): { family: Family; problem: '' | 'name' | 'guardian' | 'child' } {
  const name = draft.name.trim()
  const family: Family = {
    ...draft,
    name,
    pickup: draft.pickup.trim(),
    guardians: draft.guardians.map((g) => ({ name: g.name.trim(), phone: g.phone.trim() })).filter((g) => g.name || g.phone),
    children: draft.children.map((c) => ({ ...c, first: c.first.trim(), last: c.last.trim() || name, allergies: c.allergies.trim(), notes: c.notes.trim() })),
  }
  const first = family.guardians[0]
  const problem = !name ? 'name'
    : !first || !first.name || digits(first.phone).length < 7 ? 'guardian'
    : !family.children.length || family.children.some((c) => !c.first || ageMonths(c.birth, today) === null) ? 'child'
    : ''
  return { family, problem }
}

/** Splits pasted spreadsheet text into rows of cells: tabs (copied from a spreadsheet), commas or semicolons, with "quoted" cells. */
export function splitRows(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? ''
  const count = (ch: string) => first.split(ch).length - 1
  const sep = count('\t') ? '\t' : count(';') > count(',') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const endRow = () => { row.push(cell.trim()); cell = ''; if (row.some((c) => c)) rows.push(row); row = [] }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && !cell.trim()) quoted = true
    else if (ch === sep) { row.push(cell.trim()); cell = '' }
    else if (ch === '\n') endRow()
    else if (ch !== '\r') cell += ch
  }
  endRow()
  return rows
}

/** A birth date as typed in a spreadsheet: 2019-03-14, or 3/14/2019 (14/3/2019 when dayFirst). Empty when it is not a real date. */
export function readDate(value: string, dayFirst = false): string {
  const v = value.trim()
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v)
  let parts = m ? [+m[1], +m[2], +m[3]] : null
  if (!parts && (m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v))) parts = dayFirst ? [+m[3], +m[2], +m[1]] : [+m[3], +m[1], +m[2]]
  if (!parts) return ''
  const [y, mo, d] = parts
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return ''
  return date.toISOString().slice(0, 10)
}

/** True when the birth dates in a pasted list can only be day-first (a first number above 12 and never a second one). */
export function looksDayFirst(text: string): boolean {
  let first = false, second = false
  for (const row of splitRows(text)) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}$/.exec(row[4] ?? '')
    if (m) { if (+m[1] > 12) first = true; if (+m[2] > 12) second = true }
  }
  return first && !second
}

export const IMPORT_COLUMNS = ['Family name', 'Parent or guardian', 'Mobile phone', 'Child first name', 'Birth date', 'Allergies or medical needs'] as const

/**
 * Families from a spreadsheet with one row per child, in the IMPORT_COLUMNS order. Rows with the same family
 * name and phone become one family. A family whose phone is already registered is skipped, not doubled.
 * `bad` lists the spreadsheet rows (1-based) that could not be used.
 */
export function readFamilies(text: string, existing: Family[], today: string, newId: () => string, dayFirst = false) {
  const rows = splitRows(text)
  const header = rows.length && !/\d{4}/.test(rows[0][4] ?? '') && !/\d{3}/.test(rows[0][2] ?? '') ? 1 : 0
  const byKey = new Map<string, Family>()
  const bad: number[] = []
  rows.slice(header).forEach((cells, i) => {
    const [name = '', parent = '', phone = '', first = '', birth = '', allergies = ''] = cells
    const born = readDate(birth, dayFirst)
    if (!name || !parent || digits(phone).length < 7 || !first || !born || ageMonths(born, today) === null) return void bad.push(i + header + 1)
    const key = `${name.toLocaleLowerCase()}|${digits(phone)}`
    // No `created` day: a family brought in from a list is not a first-time visitor when it first checks in.
    const family = byKey.get(key) ?? { id: newId(), name, pickup: '', created: '', guardians: [{ name: parent, phone }], children: [] }
    if (!family.children.some((c) => c.first.toLocaleLowerCase() === first.toLocaleLowerCase() && c.birth === born))
      family.children.push({ id: newId(), first, last: name, birth: born, roomId: '', allergies, notes: '' })
    byKey.set(key, family)
  })
  const all = [...byKey.values()]
  const families = all.filter((f) => !sameFamily(existing, f))
  return { families, skipped: all.length - families.length, bad, children: families.reduce((n, f) => n + f.children.length, 0) }
}

/** True when the child's birthday falls within a few days of the given day, either side. */
export function birthdayNear(birth: string, on: string, days = 3): boolean {
  if (ageMonths(birth, on) === null) return false
  const [, m, d] = birth.split('-').map(Number)
  const [y, om, od] = on.split('-').map(Number)
  const day = Date.UTC(y, om - 1, od)
  return [y - 1, y, y + 1].some((year) => Math.abs(Date.UTC(year, m - 1, d) - day) <= days * 86400000)
}

const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** Children who came in the weeks before, but not in the last `weeks` weeks: the ones to call. Longest away first. */
export function missedLately(data: Pick<KidsData, 'families' | 'checkins'>, today: string, weeks = 3) {
  const last = new Map<string, string>()
  for (const c of data.checkins) if (c.date <= today && c.date > (last.get(c.childId) ?? '')) last.set(c.childId, c.date)
  const cutoff = addDays(today, -weeks * 7)
  const out: { child: Child; family: Family; last: string }[] = []
  for (const family of data.families)
    for (const child of family.children) {
      const seen = last.get(child.id)
      if (seen && seen <= cutoff) out.push({ child, family, last: seen })
    }
  return out.sort((a, b) => a.last.localeCompare(b.last))
}

/** The most recent days with check-ins, newest first: how many children came and how many families were new. */
export function recentDays(data: Pick<KidsData, 'families' | 'checkins'>, limit = 8) {
  const days = new Map<string, { children: Set<string>; families: Set<string> }>()
  for (const c of data.checkins) {
    const day = days.get(c.date) ?? { children: new Set<string>(), families: new Set<string>() }
    day.children.add(c.childId)
    day.families.add(c.familyId)
    days.set(c.date, day)
  }
  return [...days].sort((a, b) => b[0].localeCompare(a[0])).slice(0, limit).map(([date, day]) => ({
    date,
    children: day.children.size,
    firstTime: data.families.filter((f) => f.created === date && day.families.has(f.id)).length,
  }))
}

/** A family already registered with one of these phone numbers, so a parent is not registered twice. */
export function sameFamily(families: Family[], draft: Family): Family | undefined {
  const phones = draft.guardians.map((g) => digits(g.phone)).filter((p) => p.length >= 7)
  if (!phones.length) return undefined
  return families.find((f) => f.id !== draft.id && f.guardians.some((g) => phones.includes(digits(g.phone))))
}

/** Check-ins that really happened: the ones undone as a mistake are left out. */
export const realCheckIns = (rows: KidsCheckIn[]) => rows.filter((r) => r.outHow !== 'mistake')

/** The check-in a child still has open today, if any. */
export const openCheckIn = (checkins: KidsCheckIn[], childId: string, today: string) =>
  checkins.find((c) => c.childId === childId && c.date === today && !c.outAt)

/**
 * The rows that check these children in. Brothers and sisters share one code, including
 * those checked in earlier at the same service; children already in are left alone.
 */
export function checkInRows(
  data: KidsData, family: Family, childIds: Set<string>, service: string, today: string, nowIso: string,
  newId: () => string, random?: (n: number) => Uint8Array,
): KidsCheckIn[] {
  const todays = data.checkins.filter((c) => c.date === today)
  const code = todays.find((c) => c.familyId === family.id && c.service === service && !c.outAt)?.code
    ?? makeCode(new Set(todays.map((c) => c.code)), random)
  const rows: KidsCheckIn[] = []
  for (const child of family.children) {
    const room = roomFor(child, data.settings.rooms, today)
    if (!childIds.has(child.id) || !room || openCheckIn(data.checkins, child.id, today)) continue
    rows.push({ id: newId(), childId: child.id, familyId: family.id, date: today, service, roomId: room.id, code, inAt: nowIso, outAt: '', outHow: '', outBy: '' })
  }
  return rows
}
