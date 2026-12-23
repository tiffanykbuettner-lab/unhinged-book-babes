// Shrinks a photo in the browser before it's uploaded, so covers stay small
// (a phone photo is ~2-6 MB; a shrunk cover is ~100 KB and looks the same at cover size).

const COVER = { maxWidth: 700, maxHeight: 1050, quality: 0.8 }
export const AVATAR = { maxWidth: 512, maxHeight: 512, quality: 0.82 }

async function decode(file) {
  // createImageBitmap applies the phone's rotation (EXIF) so photos aren't sideways
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { /* fall back below */ }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Returns a smaller JPEG File, or the original file if it can't be shrunk (or is already small).
export async function shrinkImage(file, { maxWidth, maxHeight, quality } = COVER) {
  if (!file || !file.type?.startsWith('image/') || file.type === 'image/gif') return file
  try {
    const image = await decode(file)
    const width = image.width || image.naturalWidth
    const height = image.height || image.naturalHeight
    const scale = Math.min(1, maxWidth / width, maxHeight / height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    context.fillStyle = '#ffffff' // transparent PNGs get a white background in JPEG
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close?.()
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

// Long browser caching: each upload gets a new file name, so it never goes stale.
export const UPLOAD_CACHE = '31536000'
