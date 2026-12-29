import { useMemo, useState } from 'react'
import { memoryBackend, type KidsLevel, type KidsPerson } from '../kids'
import { defaultSettings, type Family, type KidsCheckIn } from '../logic/kids'
import { ymd } from '../ui'
import Kids from './Kids'

// Local development only (#/preview-kids): the kids screens with made-up families. Nothing is saved or sent.
const ago = (days: number) => ymd(new Date(Date.now() - days * 86400000))
const born = (yearsAgo: number, daysFromToday: number) => {
  const d = new Date(Date.now() + daysFromToday * 86400000)
  return ymd(new Date(d.getFullYear() - yearsAgo, d.getMonth(), d.getDate()))
}
const family = (name: string, created: string, guardians: [string, string][], children: [string, string, string?, string?][], pickup = ''): Family => ({
  id: name, name, pickup, created,
  guardians: guardians.map(([n, phone]) => ({ name: n, phone })),
  children: children.map(([first, birth, allergies = '', notes = '']) => ({ id: `${name}-${first}`, first, last: name, birth, roomId: '', allergies, notes })),
})
const SAMPLE: Family[] = [
  family('Mwangi', ago(30), [['Grace Mwangi', '(555) 010-1234'], ['Peter Mwangi', '(555) 010-5678']], [['Amani', born(7, 1)], ['Zuri', born(4, 120), 'Peanuts'], ['Baraka', born(1, 200)]], 'Grandmother: Esther Mwangi'),
  family('Johnson', ago(30), [['Danielle Johnson', '(555) 010-2468']], [['Micah', born(9, 90), '', 'Wears glasses'], ['Naomi', born(5, 40)]]),
  family('Okafor', ago(16), [['Chidi Okafor', '(555) 010-1357']], [['Kelechi', born(11, 60), 'Asthma, inhaler in bag'], ['Ife', born(3, 150)]]),
  family('Kabila', ago(0), [['Josephine Kabila', '(555) 010-7781']], [['David', born(8, 75)], ['Sarah', born(8, 75)], ['Joel', born(0, -60)]], 'Aunt: Marie Kabila'),
]
const past = (childId: string, days: number): KidsCheckIn => ({
  id: `${childId}-${days}`, childId, familyId: childId.split('-')[0], date: ago(days), service: '0 09:00', roomId: 'elementary', code: 'PAST',
  inAt: new Date(Date.now() - days * 86400000).toISOString(), outAt: new Date(Date.now() - days * 86400000 + 5400000).toISOString(), outHow: 'code', outBy: '',
})
const HISTORY = [30, 23, 16, 9, 2].flatMap((d) => [past('Mwangi-Amani', d), past('Mwangi-Zuri', d)])
  .concat([30, 23].map((d) => past('Johnson-Micah', d)), [16, 9].map((d) => past('Okafor-Kelechi', d)))

// #/preview-kids/empty shows what a director sees before any family exists.
const EMPTY = location.hash.endsWith('/empty')

export default function KidsPreview() {
  const backend = useMemo(() => memoryBackend({ settings: { ...defaultSettings(), rooms: defaultSettings().rooms.map((r) => (r.id === 'elementary' ? { ...r, capacity: 2 } : r)) }, families: EMPTY ? [] : SAMPLE, checkins: EMPTY ? [] : HISTORY }), [])
  const [people, setPeople] = useState<KidsPerson[]>([
    { id: '1', email: 'director@example.org', name: 'Sample Director', level: 'director' },
    { id: '2', email: 'helper@example.org', name: 'Sample Helper', level: 'volunteer' },
    { id: '3', email: 'singer@example.org', name: null, level: 'none' },
  ])
  const assign = async (target: string, choice: KidsLevel) => { setPeople(people.map((p) => (p.id === target ? { ...p, level: choice } : p))); return '' }
  return <Kids access={{ level: 'director', manage: true, people, assign }} backend={backend} staff="Sample Director" />
}
