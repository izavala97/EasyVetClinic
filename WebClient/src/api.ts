export type Dashboard = {
  clinicName: string
  todayAppointments: number
  activePatients: number
  boardingGuests: number
  upcomingAppointments: { id: string; startsAt: string; time: string; patientName: string; reason: string; clinicianName: string }[]
}

export type OperationsToday = {
  date: string
  timeZoneId: string
  currency: string
  activeConsultations: number
  pendingAccounts: number
  outstandingBalance: number
  lowStockProducts: number
  balancesByCurrency: { currency: string; outstandingBalance: number }[]
  consultations: {
    id: string
    patientId: string
    patientName: string
    guardianName: string
    clinicianName: string
    startedAt: string
    status: string
    version: number
    billingAccountId: string | null
  }[]
}

export type Patient = {
  id: string
  guardianId: string
  name: string
  species: string
  breed: string
  sex: string
  weight: string
  guardianName: string
  guardianPhone: string
  color: string
  allergies: string[]
  lastVisit: string
  distinguishingFeatures: string
  dateOfBirth: string | null
  estimatedAgeMonths: number | null
  estimatedAgeRecordedOn: string | null
  photoUrl: string
  isActive: boolean
  guardians: Guardian[]
}

export type Guardian = {
  id: string
  name: string
  phone: string
  alternatePhone: string
  address: string
  phoneCountry: string
  phoneCountryConfirmed: boolean
  addressNeighborhood: string
  addressPostalCode: string
  addressState: string
  addressCountry: string
  identityType: string
  identityNumber: string
  identityDocumentUrl: string
}

export type ClinicProfile = {
  theme: import('./themes').ClinicTheme
  name: string
  description: string | null
  address: string
  addressLocality: string
  defaultCountry: string
  addressNeighborhood: string
  addressPostalCode: string
  addressState: string
  addressCountry: string
  logoUrl: string
  timeZoneId: string
  language: 'en' | 'es'
}

export type CurrentUser = {
  objectId: string
  displayName: string
  clinicId: string | null
  clinicName: string | null
  role: string | null
  isPlatformOwner: boolean
  isSuspended: boolean
  clinics: ClinicMembership[]
}

export type ClinicMembership = { clinicId: string; clinicName: string; role: string; isSuspended: boolean }
export type PlatformClinic = { id: string; name: string; isSuspended: boolean; suspensionReason: string; userCount: number }
export type ClinicUser = { id: string; displayName: string; role: string; isActive: boolean }
export type Invitation = { id: string; email: string; role: string; expiresAt: string; isUsed: boolean; isRevoked: boolean;
  applicantObjectId: string | null; applicantName: string | null }
export type CreatedInvitation = { invitation: Invitation; token: string }

export type ConsultationHistoryItem = {
  id: string
  startedAt: string
  clinicianName: string
  status: 'InProgress' | 'Completed' | 'Cancelled'
  diagnosis: string
}

export type ConsultationListItem = ConsultationHistoryItem & {
  patientId: string
  patientName: string
  guardianName: string
}

export type Consultation = {
  id: string
  patientId: string
  patientName: string
  guardianName: string
  clinicianName: string
  startedAt: string
  status: 'InProgress' | 'Completed' | 'Cancelled'
  chiefComplaint: string
  clinicalNotes: string
  diagnosis: string
  instructions: string
  prescriptionLastUpdatedAt: string | null
  prescriptionItems: PrescriptionItem[]
  version: number
  clinicianTitles: string
  clinicianLicenseNumber: string
  clinicianPhone: string | null
  cancellationReason: string
  draft?: ConsultationDraftSummary | null
}

export type PrescriptionItem = {
  id?: string
  clientKey?: string
  medicationName: string
  presentation: string
  concentration: string
  dosageDirections: string
  sortOrder: number
}

export type ConsultationDraftSummary = {
  content: {
    chiefComplaint: string
    clinicalNotes: string
    diagnosis: string
    instructions: string
    prescriptionItems: PrescriptionItem[]
  }
  baseVersion: number
  version: number
  updatedAt: string
}

export type ScheduleAppointment = {
  id: string
  patientId: string
  patientName: string
  patientActive: boolean
  startsAt: string
  reason: string
  clinicianName: string
  clinicianObjectId: string
  durationMinutes: number
  status: string
  consultationId: string | null
  version: number
}

export type Clinician = {
  objectId: string; displayName: string; professionalTitles: string; licenseNumber: string; canEditCredentials: boolean
  professionalName: string | null; professionalPhone: string | null
}
export type WeightRecord = { id: string; value: number; unit: string; measuredOn: string; recordedBy: string }
export type VaccinationRecord = { id: string; vaccineName: string; brand: string | null; administeredOn: string; nextDueOn: string | null; lotNumber: string; veterinarianName: string }

type AccessTokenProvider = () => Promise<string | null>

let accessTokenProvider: AccessTokenProvider | undefined
let selectedClinicId: string | null = sessionStorage.getItem('selectedClinicId')

export function setSelectedClinicId(clinicId: string | null) {
  selectedClinicId = clinicId
  if (clinicId) sessionStorage.setItem('selectedClinicId', clinicId)
  else sessionStorage.removeItem('selectedClinicId')
}

export function setAccessTokenProvider(provider: AccessTokenProvider | undefined) {
  accessTokenProvider = provider
}

function apiUrl(path: string): string {
  return `${import.meta.env.VITE_API_BASE_URL ?? ''}${path}`
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  if (selectedClinicId) headers.set('X-EasyVet-Clinic-Id', selectedClinicId)
  const accessToken = await accessTokenProvider?.()
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }

  return fetch(apiUrl(path), { ...init, headers })
}

export async function getJson<T>(path: string): Promise<T> {
  const response = await apiFetch(path)
  await ensureSuccess(response)

  return response.json() as Promise<T>
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function ensureSuccess(response: Response): Promise<void> {
  if (response.ok) return
  const body = await response.text()
  let message = `Request failed with status ${response.status}.`
  if (body && response.headers.get('content-type')?.includes('json')) {
    try {
      const problem: unknown = JSON.parse(body)
      if (problem && typeof problem === 'object') {
        const fields = problem as { error?: string; detail?: string; title?: string; errors?: Record<string, string[]> }
        const validationErrors = fields.errors ? Object.values(fields.errors).flat().join(' ') : ''
        message = fields.error ?? fields.detail ?? (validationErrors || fields.title || message)
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
    }
  }
  throw new ApiError(response.status, message)
}