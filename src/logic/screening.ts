// Persistent flags. Keep the bit positions stable across translations and releases.
export const consent = 1
export const identity = 2
export const approval = 128
export const prerequisites = approval - 1

export function toggleStep(steps: number, flag: number, held = false) {
  // Older records may have remaining checks after consent was removed.
  if (!(steps & consent)) return flag === consent ? consent : steps
  if (flag === consent) return 0
  if (flag === approval && held) return steps
  if (steps & flag) return steps & ~flag & prerequisites
  if (flag === approval && steps !== prerequisites) return steps
  return steps | flag
}

export function reviewChange(steps: number, held: boolean) {
  return { steps: steps & prerequisites, held: !held }
}

export type Activity = {
  action?: 'step' | 'dual_on' | 'dual_off' | 'first' | 'second' | 'cancel'
  cancelled?: boolean
  actor: string
  email: string | null
  at: string
  before: number
  after: number
  review: boolean | null
}

export function approvalRemoved(event: Activity) {
  return !!(event.before & approval) && !(event.after & approval)
}

// One action can affect several steps, including an automatic loss of approval.
export function matchesActivity(event: Activity, filter: number) {
  if (filter === -1) return event.review != null
  if (filter === approval && (event.cancelled || (event.action && event.action !== 'step'))) return true
  return !filter || !!((event.before ^ event.after) & filter)
}
