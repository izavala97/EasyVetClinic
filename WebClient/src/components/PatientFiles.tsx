import { useEffect, useRef, useState } from 'react'
import { Camera, ChevronLeft, ChevronRight, Download, FileText, Image, Trash2, X } from 'lucide-react'
import { apiFetch, ensureSuccess, getJson } from '../api'
import { useTranslation } from '../useTranslation'
import i18n from '../i18n'
import { NotePhoto } from './ClinicalNotes'
import type { AttachmentPicker } from './RichField'
import { ProfilePhotoEditor } from './ProfilePhotoEditor'
import { useSuccessBanner } from '../successBanner'
import { photoDetails, photoDetailsChanged, photoViewer } from '../patientFiles'

type Attachment = {
  id: string
  fileName: string
  contentType: string
  size: number
  uploadedAt: string
  uploadedBy: string
  description: string
}

function FileDialog({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog ref={dialog} className="photo-picker file-dialog" aria-label={t("File viewer")}
    onCancel={event => { event.preventDefault(); onClose() }}>
    {children}
  </dialog>
}

function Thumbnail({ path, name }: { path: string; name: string }) {
  const frame = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!frame.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true)
        observer.disconnect()
      }
    })
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [])
  return <span className="photo-thumbnail" ref={frame}>{visible && <NotePhoto path={path} name={name} />}</span>
}

export function PatientFiles({ patientId, canUpload, canDelete, onPortrait, portrait, picker }: {
  patientId: string
  portrait: string
  picker?: { mode: AttachmentPicker['mode']; insert: (id: string, name: string, uploaded: boolean) => void; close: () => void }
  canUpload: boolean
  canDelete: boolean
  onPortrait: (url: string) => void
}) {
  const { t } = useTranslation()
  const showSuccess = useSuccessBanner()
  const endpoint = `/api/patients/${patientId}/files`
  const [files, setFiles] = useState<Attachment[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [photoName, setPhotoName] = useState('')
  const [selected, setSelected] = useState<File>()
  const [preview, setPreview] = useState('')
  const [savedName, setSavedName] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const [opened, setOpened] = useState<{ file: Attachment; url: string } | null>(null)
  const [photoEdits, setPhotoEdits] = useState({ name: '', description: '' })
  const [portraitSource, setPortraitSource] = useState<Blob>()

  useEffect(() => {
    let active = true
    void getJson<Attachment[]>(endpoint).then(items => { if (active) setFiles(items) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Files could not be loaded.') })
    return () => { active = false }
  }, [endpoint])

  const openedUrl = opened?.url
  useEffect(() => () => { if (openedUrl) URL.revokeObjectURL(openedUrl) }, [openedUrl])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    element.showModal()
    return () => element.close()
  }, [])

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function resetUpload() {
    setSelected(undefined)
    setPhotoName('')
    setPreview('')
    setError('')
  }

  function choose(file: File) {
    resetUpload()
    setOpened(null)
    setSavedName('')
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      setError('Choose a non-empty file up to 10 MB.')
      return
    }
    if (picker && !['image/jpeg', 'image/png'].includes(file.type)) {
      setError('Choose a JPEG or PNG photo.')
      return
    }
    setSelected(file)
    if (file.type.startsWith('image/')) setPreview(URL.createObjectURL(file))
  }

  async function upload(file: File) {
    const body = new FormData()
    body.append('file', file)
    body.append('photoName', photoName)
    setBusy(true)
    setError('')
    try {
      const response = await apiFetch(endpoint, { method: 'POST', body })
      await ensureSuccess(response)
      const saved: Attachment = await response.json()
      setFiles(current => [saved, ...(current ?? [])])
      resetUpload()
      if (picker) picker.insert(saved.id, saved.fileName, true)
      else setSavedName(saved.fileName)
      showSuccess(t('File saved.'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Upload failed.')
    } finally { setBusy(false) }
  }

  async function changePhoto(file: Attachment, details?: { name: string; description: string }) {
    const url = `${endpoint}/${file.id}`
    if (!details && !window.confirm(t("Delete {{name}}? Links in clinical notes will no longer work.", { name: file.fileName }))) return
    setBusy(true)
    setSavedName('')
    setError('')
    try {
      if (!details) {
        await ensureSuccess(await apiFetch(url, { method: 'DELETE' }))
        window.dispatchEvent(new CustomEvent('photo-deleted', { detail: url }))
        setFiles(current => current?.filter(item => item.id !== file.id) ?? null)
        if (portrait === url) onPortrait('')
      } else {
        const response = await apiFetch(`${url}/name`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details),
        })
        await ensureSuccess(response)
        const updated: Attachment = await response.json()
        setFiles(current => current?.map(item => item.id === file.id ? updated : item) ?? null)
        setOpened(current => current?.file.id === file.id ? { ...current, file: updated } : current)
        setPhotoEdits(photoDetails(updated))
        showSuccess(t('File details saved.'))
      }
      if (!details && opened?.file.id === file.id) setOpened(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'File update failed.')
    } finally { setBusy(false) }
  }

  async function open(file: Attachment) {
    setBusy(true)
    setError('')
    try {
      const response = await apiFetch(`${endpoint}/${file.id}`)
      await ensureSuccess(response)
      setOpened({ file, url: URL.createObjectURL(await response.blob()) })
      setPhotoEdits(photoDetails(file))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'File could not be opened.')
    } finally { setBusy(false) }
  }

  async function setPortrait(file: Attachment) {
    setBusy(true)
    setError('')
    try {
      const url = `${endpoint}/${file.id}`
      const response = await apiFetch(url)
      await ensureSuccess(response)
      setPortraitSource(await response.blob())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Profile photo could not be updated.')
    } finally { setBusy(false) }
  }

  async function savePortrait(photo: File) {
    const body = new FormData()
    body.append('file', photo)
    const response = await apiFetch(`/api/patients/${patientId}/portrait`, { method: 'POST', body })
    await ensureSuccess(response)
    const saved: Attachment = await response.json()
    setFiles(current => [saved, ...(current ?? [])])
    onPortrait(`${endpoint}/${saved.id}`)
    setPortraitSource(undefined)
    setOpened(null)
    showSuccess(t('Profile photo saved.'))
  }

  function source(label: string, icon: React.ReactNode, mode: 'camera' | 'gallery' | 'file') {
    return <label className="secondary-action file-source">
      {icon}{label}
      <input type="file" disabled={busy || !files} accept={mode === 'file' ? 'application/pdf,image/jpeg,image/png' : 'image/jpeg,image/png'}
        capture={mode === 'camera' ? 'environment' : undefined} onChange={event => {
        const file = event.target.files?.[0]
        if (file) choose(file)
        event.target.value = ''
      }} />
    </label>
  }

  const uploadControls = <>
    {canUpload && !selected && picker?.mode !== 'fileLink' && <div>
      <div className="photo-actions">
        {source(t("Take photo"), <Camera size={19} />, 'camera')}
        {source(t("Choose from gallery"), <Image size={19} />, 'gallery')}
        {!picker && source(t("Add file"), <FileText size={19} />, 'file')}
      </div>
      <small>{picker ? t("New photo (JPEG or PNG, up to 10 MB)") : t("Add a photo or document (JPEG, PNG or PDF, up to 10 MB)")}</small>
    </div>}
    {selected && <form className="upload-confirm" onSubmit={event => { event.preventDefault(); void upload(selected) }}>
      {preview && <img src={preview} alt={selected.name} />}
      <strong>{selected.name}</strong>
      {selected.type.startsWith('image/') && <label>{t("Photo name (defaults to upload date)")}
        <input value={photoName} disabled={busy} maxLength={195} onChange={event => setPhotoName(event.target.value)} />
      </label>}
      <small>{t("This file will be saved in the patient's Files tab.")}</small>
      <div className="form-actions">
        <button className="primary-action" disabled={busy}>{picker ? t("Save and insert photo") : t("Save file")}</button>
        <button className="secondary-action" type="button" disabled={busy} onClick={resetUpload}>{t("Cancel")}</button>
      </div>
    </form>}
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {(busy || (!files && !error)) && <p role="status">{t("Loading...")}</p>}
  </>

  if (picker) {
    const linking = picker.mode === 'fileLink'
    const title = linking ? t("Link file") : t("Insert photo")
    const choices = linking ? files : files?.filter(file => file.contentType.startsWith('image/'))
    return <dialog className="photo-picker" ref={dialog} aria-label={title}
      onCancel={event => { event.preventDefault(); if (!busy) picker.close() }}>
      <div className="patient-files" aria-busy={busy}>
        <div className="panel-heading"><h2>{title}</h2>
          <button className="secondary-action" disabled={busy} onClick={picker.close}>{t("Close")}</button>
        </div>
        {uploadControls}
        {!selected && <>
          <strong>{linking ? t("Choose a file from the patient's record") : t("Choose a photo from the patient's files")}</strong>
          {choices?.length === 0 && <p>{linking ? t("No files attached yet.") : t("No photos yet.")}</p>}
          {choices?.map(file => <button key={file.id} className="attachment-row" disabled={busy}
            onClick={() => picker.insert(file.id, file.fileName, false)}>
            {file.contentType.startsWith('image/') ? <Thumbnail path={`${endpoint}/${file.id}`} name={file.fileName} /> : <FileText size={20} />}
            <span>{file.fileName}<small>{new Date(file.uploadedAt).toLocaleDateString(i18n.language)}</small></span>
          </button>)}
        </>}
      </div>
    </dialog>
  }

  const { photos, index: photoIndex } = photoViewer(files, opened?.file ?? null)
  const photoChanged = !!opened && photoDetailsChanged(opened.file, photoEdits)
  const confirmPhotoChanges = () => !photoChanged || window.confirm(t("Discard unsaved file details?"))
  const closeFile = () => { if (!busy && confirmPhotoChanges()) setOpened(null) }

  return <section className="panel patient-files" aria-busy={busy}>
    {portraitSource && <ProfilePhotoEditor file={portraitSource} onCancel={() => setPortraitSource(undefined)} onSave={savePortrait} />}
    <h2>{t("Photos and files")}</h2>
    {uploadControls}
    {savedName && <p role="status">{t("Saved in patient files: {{name}}", { name: savedName })}</p>}
    {opened && <FileDialog onClose={closeFile}>
      <div className="file-viewer">
        <div className="file-viewer-header"><h2>{opened.file.fileName}</h2>
          <button type="button" className="icon-button" disabled={busy} aria-label={t("Close")} onClick={closeFile}><X size={20} /></button>
        </div>
        {photoIndex >= 0 ? <>
          <div className="file-viewer-image"><img src={opened.url} alt={opened.file.fileName} /></div>
          <div className="file-viewer-navigation">
            <button type="button" className="secondary-action" disabled={busy || photoIndex === 0} onClick={() => { if (confirmPhotoChanges()) void open(photos[photoIndex - 1]) }}><ChevronLeft size={18} />{t("Previous photo")}</button>
            <span aria-live="polite">{t("Photo {{current}} of {{total}}", { current: String(photoIndex + 1), total: String(photos.length) })}</span>
            <button type="button" className="secondary-action" disabled={busy || photoIndex === photos.length - 1} onClick={() => { if (confirmPhotoChanges()) void open(photos[photoIndex + 1]) }}>{t("Next photo")}<ChevronRight size={18} /></button>
          </div>
        </> : <iframe className="file-viewer-document" src={opened.url} title={opened.file.fileName} />}
        {canDelete ? <form key={opened.file.id} className="file-viewer-form" onSubmit={event => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          void changePhoto(opened.file, { name: String(form.get('name')), description: String(form.get('description')) })
        }}>
          <label>{photoIndex >= 0 ? t("Photo name (defaults to upload date)") : t("File name (without extension)")}<input name="name" maxLength={195} value={photoEdits.name} onChange={event => setPhotoEdits(current => ({ ...current, name: event.target.value }))} disabled={busy} /></label>
          {photoIndex < 0 && <small>{t("Leave the name blank to keep the current file name.")}</small>}
          <label>{t("Description")}<textarea aria-label={t("Description")} name="description" maxLength={1000} value={photoEdits.description} onChange={event => setPhotoEdits(current => ({ ...current, description: event.target.value }))} disabled={busy} /></label>
          <button className="secondary-action" disabled={busy}>{t("Save changes")}</button>
        </form> : opened.file.description && <p className="file-viewer-description">{opened.file.description}</p>}
        {error && <div className="notice error" role="alert">{t(error)}</div>}
        <div className="form-actions">
          <a className="secondary-action" href={opened.url} download={opened.file.fileName}><Download size={18} />{t("Download")}</a>
          {canDelete && photoIndex >= 0 && <button className="secondary-action" type="button" disabled={busy} onClick={() => { if (confirmPhotoChanges()) void setPortrait(opened.file) }}>{t("Use as profile photo")}</button>}
          {canDelete && <button className="secondary-action" type="button" disabled={busy} onClick={() => void changePhoto(opened.file)}><Trash2 size={18} />{t("Delete file")}</button>}
        </div>
      </div>
    </FileDialog>}
    {files?.length === 0 && <p className="empty-state">{t("No files attached yet.")}</p>}
    {!selected && files?.map(file => <div key={file.id} className="photo-actions"><button className="attachment-row" disabled={busy} onClick={() => void open(file)}>
      {file.contentType.startsWith('image/') ? <Image size={20} /> : <FileText size={20} />}
      <span><strong>{file.fileName}</strong><small>{new Date(file.uploadedAt).toLocaleDateString(i18n.language)} · {file.uploadedBy} · {Math.ceil(file.size / 1024)} KB</small></span>
    </button>
    </div>)}
  </section>
}
