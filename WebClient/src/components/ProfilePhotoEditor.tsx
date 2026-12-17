import { useEffect, useRef, useState } from 'react'
import { encodeProfilePhoto } from '../profilePhoto'
import { useTranslation } from '../useTranslation'

export function ProfilePhotoEditor({ file, onSave, onCancel }: {
  file: Blob
  onSave: (photo: File) => void | Promise<void>
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<HTMLImageElement>()
  const [x, setX] = useState(50)
  const [y, setY] = useState(50)
  const [zoom, setZoom] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    let active = true
    const url = URL.createObjectURL(file)
    const loaded = new Image()
    loaded.onload = () => { if (active) setImage(loaded) }
    loaded.onerror = () => { if (active) setError('Choose a valid JPEG or PNG photo.') }
    loaded.src = url
    return () => { active = false; URL.revokeObjectURL(url) }
  }, [file])

  useEffect(() => {
    if (!image) return
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const side = Math.min(image.naturalWidth, image.naturalHeight) / zoom
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 400, 400)
    context.drawImage(image, (image.naturalWidth - side) * x / 100, (image.naturalHeight - side) * y / 100,
      side, side, 0, 0, 400, 400)
  }, [image, x, y, zoom])

  async function save() {
    if (!image || busy) return
    setBusy(true); setError('')
    try { await onSave(await encodeProfilePhoto(image, x, y, zoom)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The photo could not be processed.') }
    finally { setBusy(false) }
  }

  return <dialog className="photo-picker profile-photo-editor" ref={dialog} aria-label={t("Crop profile photo")}
    onCancel={event => { event.preventDefault(); if (!busy) onCancel() }}>
    <h2>{t("Crop profile photo")}</h2>
    <p>{t("Adjust the frame. The profile photo will be saved at up to 1024 x 1024 pixels and 250 KB.")}</p>
    <canvas ref={canvas} width={400} height={400} aria-label={t("Profile photo preview")} />
    <fieldset disabled={busy || !image}>
      <label>{t("Zoom")}<input type="range" min={1} max={4} step={0.05} value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label>
      <label>{t("Horizontal position")}<input type="range" min={0} max={100} value={x} onChange={event => setX(Number(event.target.value))} /></label>
      <label>{t("Vertical position")}<input type="range" min={0} max={100} value={y} onChange={event => setY(Number(event.target.value))} /></label>
    </fieldset>
    {error && <p className="notice error" role="alert">{t(error)}</p>}
    {busy && <p role="status">{t("Processing photo...")}</p>}
    <div className="form-actions">
      <button className="primary-action" type="button" disabled={busy || !image} onClick={() => void save()}>{t("Use cropped photo")}</button>
      <button className="secondary-action" type="button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>
    </div>
  </dialog>
}
