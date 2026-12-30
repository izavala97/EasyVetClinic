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
  const [selected, setSelected] = useState<File[]>([])
  const [preview, setPreview] = useState('')
  const [savedName, setSavedName] = useState('')
  const [savedCount, setSavedCount] = useState(0)
  const [failedName, setFailedName] = useState('')
  const [batch, setBatch] = useState(false)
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
    setSelected([])
    setPhotoName('')
    setPreview('')
    setError('')
    setFailedName('')
    setBatch(false)
  }

  function choose(chosen: File[]) {
    resetUpload()
    setOpened(null)
    setSavedName('')
    setSavedCount(0)
    setBatch(chosen.length > 1)
    if (chosen.some(file => file.size === 0 || file.size > 10 * 1024 * 1024)) {
      setError('Choose a non-empty file up to 10 MB.')
      return
    }
    if (picker && chosen.some(file => !['image/jpeg', 'image/png'].includes(file.type))) {
      setError('Choose a JPEG or PNG photo.')
      return
    }
    setSelected(chosen)
    if (chosen.length === 1 && chosen[0].type.startsWith('image/')) setPreview(URL.createObjectURL(chosen[0]))
  }

  async function upload() {
    setBusy(true)
    setError('')
    setFailedName('')
    let completed = 0
    try {
      for (const file of selected) {
        const body = new FormData()
        body.append('file', file)
        body.append('photoName', batch ? file.name.replace(/\.[^.]+$/, '') : photoName)
        try {
          const response = await apiFetch(endpoint, { method: 'POST', body })
          await ensureSuccess(response)
          const saved: Attachment = await response.json()
          completed++
          setFiles(current => [saved, ...(current ?? [])])
          setSavedCount(count => count + 1)
          if (picker) picker.insert(saved.id, saved.fileName, true)
          else setSavedName(saved.fileName)
        } catch (cause) {
          setFailedName(file.name)
          throw cause
        }
      }
      resetUpload()
      showSuccess(t(batch ? 'Files saved.' : 'File saved.'))
    } catch (cause) {
      setSelected(current => current.slice(completed))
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
        multiple={!picker && mode !== 'camera'}
        capture={mode === 'camera' ? 'environment' : undefined} onChange={event => {
        const chosen = Array.from(event.target.files ?? [])
        if (chosen.length) choose(chosen)
        event.target.value = ''
      }} />
    </label>
  }

  const uploadControls = <>
    {canUpload && selected.length === 0 && picker?.mode !== 'fileLink' && <div>
      <div className="photo-actions">
        {source(t("Take photo"), <Camera size={19} />, 'camera')}
        {source(t("Choose from gallery"), <Image size={19} />, 'gallery')}
        {!picker && source(t("Add file"), <FileText size={19} />, 'file')}
      </div>
      <small>{picker ? t("New photo (JPEG or PNG, up to 10 MB)") : t("Select one or more files (JPEG, PNG or PDF, up to 10 MB each).")}</small>
    </div>}
    {selected.length > 0 && <form className="upload-confirm" onSubmit={event => { event.preventDefault(); void upload() }}>
      {preview && <img src={preview} alt={selected[0].name} />}
      {selected.length === 1 ? <strong>{selected[0].name}</strong> : <>
        <strong>{t("Files selected: {{count}}", { count: String(selected.length) })}</strong>
        <ul>{selected.map((file, index) => <li key={`${file.name}-${index}`}>{file.name}</li>)}</ul>
      </>}
      {!batch && selected.length === 1 && selected[0].type.startsWith('image/') && <label>{t("Photo name (defaults to upload date)")}
        <input value={photoName} disabled={busy} maxLength={195} onChange={event => setPhotoName(event.target.value)} />
      </label>}
      <small>{selected.length === 1 ? t("This file will be saved in the patient's Files tab.") : t("Files will be saved individually in the patient's Files tab.")}</small>
      <div className="form-actions">
        <button className="primary-action" disabled={busy || !!failedName}>{picker ? t("Save and insert photo") : selected.length === 1 ? t("Save file") : t("Save files")}</button>
        <button className="secondary-action" type="button" disabled={busy} onClick={resetUpload}>{t("Cancel")}</button>
      </div>
    </form>}
    {failedName && <div className="notice error" role="alert">{t("Upload stopped at {{name}}. Cancel and refresh the page to check saved files before retrying; the failed upload may have been saved.", { name: failedName })}</div>}
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {savedCount > 0 && <p role="status">{t("Files saved in this selection: {{count}}", { count: String(savedCount) })}</p>}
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
        {selected.length === 0 && <>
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
    {savedName && savedCount === 1 && <p role="status">{t("Saved in patient files: {{name}}", { name: savedName })}</p>}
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
    {selected.length === 0 && files?.map(file => <div key={file.id} className="photo-actions"><button className="attachment-row" disabled={busy} onClick={() => void open(file)}>
      {file.contentType.startsWith('image/') ? <Image size={20} /> : <FileText size={20} />}
      <span><strong>{file.fileName}</strong><small>{new Date(file.uploadedAt).toLocaleDateString(i18n.language)} · {file.uploadedBy} · {Math.ceil(file.size / 1024)} KB</small></span>
    </button>
    </div>)}
  </section>
}
