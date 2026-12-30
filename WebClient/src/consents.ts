import type { ClinicProfile, Guardian, Patient } from './api.ts'
import { formattedAddress, phoneWithCountry } from './contactDetails.ts'
import { boardingNights, type ConsentForm } from './forms.ts'
import { translate } from './i18n.ts'
import { patientAge } from './printing.ts'

export type Signature = number[][]
export type ConsentContent = {
  documentType: string
  templateVersion: number
  language: ClinicProfile['language']
  clauses: string
  clinicName: string
  clinicDescription: string | null
  clinicAddress: string
  theme: ClinicProfile['theme']
  logo: string | null
  guardianId: string
  fields: Record<string, string>
  additionalInformation: string
  representative: string
  acknowledged: boolean
  guardianSignature: Signature | null
  clinicSignature: Signature | null
}
export type ConsentSummary = {
  id: string
  documentType: string
  version: number
  guardianName: string
  isSigned: boolean
  issuedAt: string
  recordedBy: string
}
export type ConsentDetail = {
  summary: ConsentSummary
  content: ConsentContent
  approvedClauses: boolean
  fingerprint: string
}

export function guardianFields(patient: Patient, guardian: Guardian, form: ConsentForm) {
  return {
    Guardian: guardian.name ?? patient.guardianName,
    Phone: phoneWithCountry(guardian.phone ?? patient.guardianPhone, guardian.phoneCountry, guardian.phoneCountryConfirmed),
    ...(form.id !== 'privacy-policy' && { Address: formattedAddress(guardian) }),
    ...(form.fields.includes('Identity number') && { 'Identity number': guardian.identityNumber }),
  }
}

export function consentFields(patient: Patient, guardian: Guardian, form: ConsentForm, date: string): Record<string, string> {
  return {
    Date: date, Patient: patient.name,
    ...(form.id !== 'privacy-policy' && {
      Species: translate(patient.species), Breed: patient.breed, Sex: translate(patient.sex),
      Color: patient.color, Weight: patient.weight, Age: patientAge(patient, date),
    }),
    ...guardianFields(patient, guardian, form),
    ...Object.fromEntries(form.fields.filter(key => key !== 'Identity number').map(key => [key, ''])),
  }
}

export function changeConsentField(fields: Record<string, string>, key: string, value: string) {
  const updated = { ...fields, [key]: value }
  if ('Nights' in fields && (key === 'Admission date' || key === 'Departure date')) {
    updated.Nights = boardingNights(updated['Admission date'], updated['Departure date'])?.toString() ?? ''
  }
  return updated
}

export function visibleSignature(strokes: Signature) {
  return strokes.some(stroke => {
    for (let i = 2; i < stroke.length; i += 2) {
      if (Math.abs(stroke[i] - stroke[0]) + Math.abs(stroke[i + 1] - stroke[1]) >= 10) return true
    }
    return false
  })
}
