type FileInfo = { id: string; contentType: string }
type PhotoInfo = { fileName: string; description: string }
type PhotoDetails = { name: string; description: string }

export function photoViewer<T extends FileInfo>(files: T[] | null, opened: T | null) {
  const photos = files?.filter(file => file.contentType.startsWith('image/')) ?? []
  const index = opened ? photos.findIndex(file => file.id === opened.id) : -1
  return { photos, index }
}

export function photoDetails(photo: PhotoInfo): PhotoDetails {
  return { name: photo.fileName.replace(/\.[^.]+$/, ''), description: photo.description }
}

export function photoDetailsChanged(photo: PhotoInfo, details: PhotoDetails) {
  const original = photoDetails(photo)
  return details.name !== original.name || details.description !== original.description
}
