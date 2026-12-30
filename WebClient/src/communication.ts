import { apiFetch, ensureSuccess, getJson } from './api'
import type { ConsentContent, ConsentDetail } from './consents'

export type DocumentTemplate = { documentType: string; clauses: string; version: number; updatedAt: string | null }
export type WhatsAppSettings = {
  phoneNumberId: string; templateLanguage: string; prescriptionTemplate: string; confirmationTemplate: string
  reminderTemplate: string; enabled: boolean; appointmentConfirmations: boolean; appointmentReminders: boolean
  version: number; credentialsConfigured: boolean; simulated: boolean
}
export type WhatsAppConsent = { phone: string; allowed: boolean; evidence: string; version: number; updatedAt: string | null }
export type WhatsAppRecipient = { guardianId: string; name: string; phone: string; eligible: boolean; reason: string | null }
export type WhatsAppDelivery = { id: string; kind: string; guardianId: string; phone: string; status: string; error: string | null; createdAt: string; scheduledFor: string }

export async function saveCommunication(path: string, value: object): Promise<Response> {
  const response = await apiFetch(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })
  await ensureSuccess(response)
  return response
}

export function getDocumentTemplates() { return getJson<DocumentTemplate[]>('/api/clinic/document-templates') }

export async function issueConsent(patientId: string, id: string, content: ConsentContent): Promise<ConsentDetail> {
  const response = await apiFetch(`/api/patients/${patientId}/consents`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, content }),
  })
  await ensureSuccess(response)
  return response.json()
}

export function getConsent(patientId: string, id: string) {
  return getJson<ConsentDetail>(`/api/patients/${patientId}/consents/${id}`)
}
