/** The server accepts a chat picture of at most about 500 KB as text; stay safely under it. */
export const PHOTO_LIMIT = 470_000

/** The largest size that keeps a picture's shape within `max` pixels on its longer side. */
export function fit(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/**
 * Shrinks a chosen photo, on the device, to a JPEG small enough to send in chat.
 * The original file never leaves the phone; only the shrunken copy is sent.
 */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    for (const [side, quality] of [[1280, 0.82], [1280, 0.7], [1024, 0.7], [800, 0.65], [640, 0.6]] as const) {
      const { width, height } = fit(picture.width, picture.height, side)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const pen = canvas.getContext('2d')!
      // A see-through picture would turn black as a JPEG: give it a white page.
      pen.fillStyle = '#fff'
      pen.fillRect(0, 0, width, height)
      pen.drawImage(picture, 0, 0, width, height)
      const url = canvas.toDataURL('image/jpeg', quality)
      if (url.startsWith('data:image/jpeg') && url.length <= PHOTO_LIMIT) return url
    }
  } finally {
    picture.close()
  }
  throw new Error('too large')
}
