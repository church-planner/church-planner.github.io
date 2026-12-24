import type { Group, Person } from '../types'

export function choirAccess(groups: Pick<Group,'name'|'memberIds'>[], person?: Pick<Person,'id'|'status'>) {
  return person?.status === 'member' && groups.some(g =>
    ['band','singer','singers','vocals'].includes(g.name.trim().toLowerCase()) && g.memberIds.includes(person.id))
}
