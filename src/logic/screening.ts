// Persistent flags. Keep the bit positions stable across translations and releases.
export const consent = 1
export const identity = 2
export const approval = 128
export const prerequisites = approval - 1

export function toggleStep(steps: number, flag: number) {
  if (steps & flag) return steps & ~flag & prerequisites
  if (flag === approval && steps !== prerequisites) return steps
  if (flag !== consent && !(steps & consent)) return steps
  return steps | flag
}
