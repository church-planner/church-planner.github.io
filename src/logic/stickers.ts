/** A sticker made in an earlier version of the app. They are still shown in old messages. */
export type Sticker = {
  image:string
  caption:string
  effect:'clip'|'still'|'bounce'|'tilt'|'pulse'
  ms:number
}
