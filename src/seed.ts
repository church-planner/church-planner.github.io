import { emptyDB } from './store'
import type { DB } from './types'
import { ymd } from './ui'

const dayOffset = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return ymd(d)
}

const nextSunday = () => {
  const d = new Date()
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7))
  return ymd(d)
}

/** Example data so a new user can see how each module works. */
export function sampleDB(): DB {
  const p = (id: string, firstName: string, lastName: string, household: string, birthdate = '') => ({
    id,
    firstName,
    lastName,
    email: `${firstName.toLowerCase()}@example.com`,
    phone: '',
    birthdate,
    status: 'member' as const,
    household,
    notes: '',
  })
  const sunday = nextSunday()
  return {
    ...emptyDB(),
    churchName: 'Grace Community Church',
    people: [
      p('p1', 'Daniel', 'Okafor', 'Okafor'),
      p('p2', 'Ruth', 'Okafor', 'Okafor'),
      p('p3', 'Micah', 'Okafor', 'Okafor', '2019-04-12'),
      p('p4', 'Sarah', 'Lindqvist', 'Lindqvist'),
      p('p5', 'James', 'Mwangi', 'Mwangi'),
      p('p6', 'Esther', 'Mwangi', 'Mwangi', '2021-09-30'),
      { ...p('p7', 'Tom', 'Reyes', 'Reyes'), status: 'visitor' },
    ],
    songs: [
      { id: 's1', title: 'Amazing Grace', author: 'John Newton', key: 'G', bpm: '72', ccli: '', notes: '' },
      { id: 's2', title: 'Be Thou My Vision', author: 'Traditional Irish', key: 'D', bpm: '96', ccli: '', notes: '' },
      { id: 's3', title: 'It Is Well', author: 'Horatio Spafford', key: 'C', bpm: '68', ccli: '', notes: '' },
    ],
    teams: [
      { id: 't1', name: 'Worship', positions: ['Leader', 'Vocals', 'Keys', 'Guitar', 'Drums'] },
      { id: 't2', name: 'Tech', positions: ['Sound', 'Slides', 'Livestream'] },
      { id: 't3', name: 'Hospitality', positions: ['Greeter', 'Usher'] },
    ],
    plans: [
      {
        id: 'pl1',
        date: sunday,
        time: '10:00',
        title: 'Sunday Worship',
        series: 'Advent',
        items: [
          { id: 'i1', type: 'header', title: 'Gathering', minutes: 0, notes: '' },
          { id: 'i2', type: 'item', title: 'Welcome & announcements', minutes: 5, notes: '' },
          { id: 'i3', type: 'song', title: 'Amazing Grace', songId: 's1', minutes: 5, notes: '' },
          { id: 'i4', type: 'song', title: 'Be Thou My Vision', songId: 's2', minutes: 4, notes: '' },
          { id: 'i5', type: 'header', title: 'Word', minutes: 0, notes: '' },
          { id: 'i6', type: 'item', title: 'Scripture reading', minutes: 3, notes: 'Luke 2:1–14' },
          { id: 'i7', type: 'item', title: 'Sermon', minutes: 30, notes: '' },
          { id: 'i8', type: 'song', title: 'It Is Well', songId: 's3', minutes: 5, notes: '' },
        ],
        assignments: [
          { id: 'a1', personId: 'p4', teamId: 't1', position: 'Leader', status: 'confirmed' },
          { id: 'a2', personId: 'p1', teamId: 't1', position: 'Guitar', status: 'pending' },
          { id: 'a3', personId: 'p5', teamId: 't2', position: 'Sound', status: 'pending' },
        ],
      },
    ],
    groups: [
      {
        id: 'g1',
        name: 'Wednesday Bible Study',
        description: 'Working through the Gospel of Luke.',
        meetingDay: 'Wednesday 7:00 PM',
        location: 'Room 2',
        leaderId: 'p2',
        memberIds: ['p1', 'p2', 'p4', 'p5'],
        sessions: [{ id: 'gs1', date: dayOffset(-4), presentIds: ['p1', 'p2', 'p5'] }],
      },
    ],
    events: [
      { id: 'e1', title: 'Youth Night', date: dayOffset(5), start: '18:30', end: '20:30', room: 'Hall', description: '' },
      { id: 'e2', title: 'Choir Rehearsal', date: dayOffset(3), start: '19:00', end: '20:30', room: 'Sanctuary', description: '' },
    ],
    funds: [
      { id: 'general', name: 'General Fund' },
      { id: 'missions', name: 'Missions' },
    ],
    donations: [
      { id: 'd1', personId: 'p1', fundId: 'general', amount: 150, date: dayOffset(-7), method: 'Bank transfer', note: '' },
      { id: 'd2', personId: 'p4', fundId: 'general', amount: 80, date: dayOffset(-7), method: 'Cash', note: '' },
      { id: 'd3', personId: 'p5', fundId: 'missions', amount: 200, date: dayOffset(-2), method: 'Check', note: '' },
      { id: 'd4', personId: '', fundId: 'general', amount: 45, date: dayOffset(-2), method: 'Cash', note: 'Loose offering' },
    ],
  }
}
