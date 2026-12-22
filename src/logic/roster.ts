import type { Assignment, Plan, Team } from '../types'

export interface Slot {
  position: string
  /** Everyone asked for this role, including people who declined. */
  people: Assignment[]
  /** True when nobody who is still coming holds this role. */
  open: boolean
}
export interface TeamRoster {
  teamId: string
  name: string
  slots: Slot[]
}

/**
 * A service's schedule laid out role by role: every role of every team, with who holds it,
 * so a role nobody has taken (or that someone declined) shows up as an open spot.
 */
export function rotationTeams(plan: Pick<Plan, 'assignments'> & { micTeam?: string }, teams: Team[]) {
  return teams.map(team => team.id === plan.micTeam || plan.assignments.some(a => a.teamId === team.id && /^Mic [1-6]$/.test(a.position))
    ? { ...team, name: 'Singers', positions: Array.from({length: 6}, (_, i) => 'Mic ' + (i+1)), optional: [] }
    : team)
}

export function roster(plan: Pick<Plan, 'assignments'>, teams: Team[]): TeamRoster[] {
  const out: TeamRoster[] = rotationTeams(plan, teams).map((team) => {
    const mine = plan.assignments.filter((a) => a.teamId === team.id)
    // A role filled only now and then shows up only on the services where someone holds it.
    const positions = team.positions.filter((p) => !team.optional?.includes(p) || mine.some((a) => a.position === p))
    for (const a of mine) if (!positions.includes(a.position)) positions.push(a.position)
    return {
      teamId: team.id,
      name: team.name,
      slots: positions.map((position) => {
        const people = mine.filter((a) => a.position === position)
        return { position, people, open: !people.some((a) => a.status !== 'declined') }
      }),
    }
  })
  // People scheduled under a team that has since been deleted are still shown.
  const orphans = plan.assignments.filter((a) => !teams.some((t) => t.id === a.teamId))
  if (orphans.length) {
    const positions = [...new Set(orphans.map((a) => a.position))]
    out.push({
      teamId: '',
      name: '',
      slots: positions.map((position) => {
        const people = orphans.filter((a) => a.position === position)
        return { position, people, open: !people.some((a) => a.status !== 'declined') }
      }),
    })
  }
  return out.filter((t) => t.slots.length > 0)
}

export const openSpots = (teams: TeamRoster[]) => teams.reduce((n, t) => n + t.slots.filter((s) => s.open).length, 0)
