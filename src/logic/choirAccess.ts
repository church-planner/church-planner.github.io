import type { Group, Person } from '../types'

/** Pages everyone may open. The rest are for the band, the singers and AVL. */
export const OPEN_PAGES = ['', 'services', 'people', 'groups']

/** In the band, the singers or AVL: these people see the whole app. Everyone else sees only the open pages. */
export function choirAccess(groups: Pick<Group,'name'|'memberIds'>[], person?: Pick<Person,'id'|'status'>) {
  return person?.status === 'member' && groups.some(g =>
    ['band','singer','singers','vocals','avl'].includes(g.name.trim().toLowerCase()) && g.memberIds.includes(person.id))
}
