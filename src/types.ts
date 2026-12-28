export type PersonStatus = 'member' | 'visitor' | 'inactive'

export interface Person {
  id: string
  firstName: string
  lastName: string
  email: string
  phone: string
  birthdate: string
  /** Optional. */
  sex?: 'female' | 'male' | ''
  /** A small square JPEG as a data URL (about 240px), so it syncs with the person and costs nothing to host. */
  photo?: string
  status: PersonStatus
  household: string
  notes: string
  /** Days this person cannot serve, YYYY-MM-DD. They set these themselves. */
  unavailable?: string[]
  /** Choir section: Soprano, Alto, Tenor or Bass. Empty for non-singers. */
  voice?: string
  /** Instrument played, if any. */
  instrument?: string
}

export interface Song {
  artist?: string
  cover?: string
  id: string
  title: string
  author: string
  key: string
  bpm: string
  ccli: string
  notes: string
  /** Who leads the song, and its time signature (e.g. 4/4). */
  lead?: string
  timeSignature?: string
  /** Where to listen: a Spotify, Apple Music, YouTube or other web link. */
  link?: string
  /** The words, typed or pasted in by an administrator. */
  lyrics?: string
}

export interface Team {
  id: string
  name: string
  positions: string[]
  /** Roles filled only now and then: they are not an open spot when nobody holds them. */
  optional?: string[]
  /** Who usually takes a role (role name → person id). A new plan starts with them in it. */
  usual?: Record<string, string>
  /** Standing roles (role name → person id): the monthly schedule gives them to that person on every Sunday it creates. */
  always?: Record<string, string>
}

export interface PlanItem {
  id: string
  type: 'song' | 'item' | 'header'
  title: string
  songId?: string
  minutes: number
  notes: string
  /** The person who leads this song or this part of the service. */
  leadId?: string
}

export type AssignmentStatus = 'pending' | 'confirmed' | 'declined'

export interface Assignment {
  id: string
  personId: string
  teamId: string
  position: string
  status: AssignmentStatus
}

/** An extra time tied to a service: a rehearsal, prayer time, sound check… */
export interface PlanTime {
  id: string
  label: string
  date: string
  start: string
  end: string
}

export interface Plan {
  /** Overrides the default required roles for selected teams on this service only. */
  requiredRoles?: Record<string, string[]>
  micTeam?: string
  id: string
  date: string
  /** Service start, 24-hour HH:MM; empty when not decided yet. */
  time: string
  /** Optional service end and the time the team must arrive, both HH:MM. */
  endTime?: string
  callTime?: string
  title: string
  series: string
  items: PlanItem[]
  assignments: Assignment[]
  /** Rehearsals and other times people need to remember for this service. */
  times?: PlanTime[]
}

export interface GroupSession {
  id: string
  date: string
  presentIds: string[]
}

export interface Group {
  /** Not part of the choir (the preachers): its members are left out of contributions and attendance. */
  outsideChoir?: boolean
  id: string
  name: string
  description: string
  meetingDay: string
  location: string
  leaderId: string
  memberIds: string[]
  sessions: GroupSession[]
}

export interface ChurchEvent {
  id: string
  title: string
  date: string
  start: string
  end: string
  room: string
  description: string
}

export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused'

/** One person's attendance at one rehearsal or service. */
export interface CheckIn {
  id: string
  /** The plan (service) or calendar event (rehearsal) this belongs to. */
  sessionId: string
  kind: 'service' | 'rehearsal'
  eventName: string
  date: string
  personId: string
  status: AttendanceStatus
}

export interface Fund {
  id: string
  name: string
}

export interface Donation {
  id: string
  personId: string
  fundId: string
  amount: number
  date: string
  method: string
  note: string
}

/** A message in the choir-wide chat. Written by the server (post_message), never by the client. */
export interface Message {
  id: string
  text: string
  /** Author's name as it was when posted. */
  by: string
  /** Author's account id. */
  uid: string
  /** ISO time, UTC. */
  at: string
  /** Id of the first message of the thread this replies to. */
  replyTo?: string
}

export interface Announcement {
  id: string
  title: string
  body: string
  /** Day it was posted, YYYY-MM-DD. */
  date: string
  pinned: boolean
}

export interface Playlist {
  id: string
  title: string
  spotifyId: string
  /** Set instead of spotifyId when the playlist lives on YouTube. */
  youtubeId?: string
  cover?: string
}

export interface DB {
  playlists: Playlist[]
  /** Links to the church's social pages, shown in the footer. */
  socials: import('./logic/socials').Socials
  churchName: string
  currency: string
  /** IANA zone, e.g. Africa/Kigali; reminders are timed against it. */
  timezone: string
  reminders: boolean
  /** Email everyone 24 hours before each rehearsal. On unless set to false. */
  practiceReminders?: boolean
  people: Person[]
  songs: Song[]
  teams: Team[]
  plans: Plan[]
  groups: Group[]
  events: ChurchEvent[]
  checkins: CheckIn[]
  announcements: Announcement[]
  messages: Message[]
  funds: Fund[]
  donations: Donation[]
}
