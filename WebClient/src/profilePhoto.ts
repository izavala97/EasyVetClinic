export async function encodeProfilePhoto(image: HTMLImageElement, x: number, y: number, zoom: number): Promise<File> {
  const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom
  const left = (image.naturalWidth - side) * x / 100
  const top = (image.naturalHeight - side) * y / 100
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Photo processing is not available in this browser.')
  for (let size = Math.max(1, Math.min(1024, Math.floor(side))); size >= 1; size = Math.floor(size * 0.75)) {
    canvas.width = canvas.height = size
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, size, size)
    context.drawImage(image, left, top, side, side, 0, 0, size, size)
    for (const quality of [0.85, 0.7, 0.55, 0.4]) {
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        result => result ? resolve(result) : reject(new Error('The photo could not be processed.')), 'image/jpeg', quality))
      if (blob.size <= 250 * 1024) return new File([blob], 'profile-photo.jpg', { type: 'image/jpeg' })
    }
  }
  throw new Error('The photo could not be reduced to 250 KB.')
}
