import definitions from './consentForms.json' with { type: 'json' }

export const consentForms = Object.entries(definitions).map(([id, definition]) => ({ id, ...definition }))
export type ConsentForm = typeof consentForms[number]

export const documentTypes = [
  { id: 'health-certificate', label: 'Health certificate' },
  ...consentForms,
] as const

export function formPath(patientId: string, type: string) {
  return `/patients/${patientId}/${type === 'health-certificate' ? type : `forms/${type}`}`
}

export function boardingNights(admission: string, departure: string) {
  const start = Date.parse(`${admission}T00:00:00Z`)
  const end = Date.parse(`${departure}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null
  return (end - start) / 86400000
}

export function boardingDatesAreComplete(admission: string, departure: string) {
  return !!admission && !!departure && boardingNights(admission, departure) !== null
}
