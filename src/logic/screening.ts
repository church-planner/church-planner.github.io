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
