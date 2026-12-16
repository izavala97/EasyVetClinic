import { useEffect, useState } from 'react'
import { Download, FileText, Image } from 'lucide-react'
import { apiFetch, ensureSuccess, getJson } from '../api'
import { useTranslation } from '../useTranslation'
import i18n from '../i18n'

type Attachment = {
  id: string
  fileName: string
  contentType: string
  size: number
  uploadedAt: string
  uploadedBy: string
}

export function PatientFiles({ patientId, canUpload, onPortrait }: {
  patientId: string
  canUpload: boolean
  onPortrait: (url: string) => void
}) {
  const { t } = useTranslation()
  const endpoint = `/api/patients/${patientId}/files`
  const [files, setFiles] = useState<Attachment[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState<{ file: Attachment; url: string } | null>(null)

  useEffect(() => {
    let active = true
    void getJson<Attachment[]>(endpoint).then(items => { if (active) setFiles(items) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Files could not be loaded.') })
    return () => { active = false }
  }, [endpoint])

  useEffect(() => () => { if (opened) URL.revokeObjectURL(opened.url) }, [opened])

  async function upload(file: File) {
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      setError('Choose a non-empty file up to 10 MB.')
      return
    }
    const body = new FormData()
    body.append('file', file)
    setBusy(true)
    setError('')
    try {
      const response = await apiFetch(endpoint, { method: 'POST', body })
      await ensureSuccess(response)
      const saved: Attachment = await response.json()
      setFiles(current => [saved, ...(current ?? [])])
      setOpened({ file: saved, url: URL.createObjectURL(file) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Upload failed.')
    } finally { setBusy(false) }
  }

  async function open(file: Attachment) {
    setBusy(true)
    setError('')
    try {
      const response = await apiFetch(`${endpoint}/${file.id}`)
      await ensureSuccess(response)
      setOpened({ file, url: URL.createObjectURL(await response.blob()) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'File could not be opened.')
    } finally { setBusy(false) }
  }

  async function setPortrait(file: Attachment) {
    setBusy(true)
    setError('')
    try {
      const url = `${endpoint}/${file.id}`
      await ensureSuccess(await apiFetch(`${url}/portrait`, { method: 'PUT' }))
      onPortrait(url)
      setOpened(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Profile photo could not be updated.')
    } finally { setBusy(false) }
  }

  return <section className="panel patient-files" aria-busy={busy}>
    <h2>{t("Photos and files")}</h2>
    {canUpload && <label>{t("Add a photo or document (JPEG, PNG or PDF, up to 10 MB)")}
      <input type="file" disabled={busy || !files} accept="image/jpeg,image/png,application/pdf" onChange={event => {
        const file = event.target.files?.[0]
        if (file) void upload(file)
        event.target.value = ''
      }} />
    </label>}
    {error && <div className="notice error" role="alert">{t(error)}</div>}
    {(busy || (!files && !error)) && <p role="status">{t("Loading...")}</p>}
    {opened && <div className="file-preview">
      {opened.file.contentType.startsWith('image/') && <img src={opened.url} alt={opened.file.fileName} />}
      <a className="secondary-action" href={opened.url} download={opened.file.fileName}><Download size={18} />{opened.file.fileName}</a>
      {canUpload && opened.file.contentType.startsWith('image/') &&
        <button className="primary-action" disabled={busy} onClick={() => void setPortrait(opened.file)}>{t("Use as profile photo")}</button>}
      <button className="secondary-action" onClick={() => setOpened(null)}>{t("Close")}</button>
    </div>}
    {files?.length === 0 && <p className="empty-state">{t("No files attached yet.")}</p>}
    {files?.map(file => <button key={file.id} className="attachment-row" disabled={busy} onClick={() => void open(file)}>
      {file.contentType.startsWith('image/') ? <Image size={20} /> : <FileText size={20} />}
      <span><strong>{file.fileName}</strong><small>{new Date(file.uploadedAt).toLocaleDateString(i18n.language)} · {file.uploadedBy} · {Math.ceil(file.size / 1024)} KB</small></span>
    </button>)}
  </section>
}
