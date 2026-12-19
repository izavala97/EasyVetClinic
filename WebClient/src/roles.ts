import type { ClinicUser, CurrentUser, PlatformClinic } from './api'

export function canRecordCare(role?: string | null) {
  return role === 'Veterinarian' || role === 'SuperAdmin'
}

export function canEditCompletedConsultation(role?: string | null) {
  return canRecordCare(role) || role === 'ClinicAdmin'
}

export function canManagePatientFiles(role?: string | null) {
  return canRecordCare(role) || role === 'ClinicAdmin'
}

export function roleLabel(role: string) {
  if (role === 'ClinicAdmin') return 'Clinic administrator'
  if (role === 'Staff') return 'Reception'
  return role
}

export function canManageCommerce(user?: CurrentUser | null) {
  return user?.role === 'ClinicAdmin' || user?.role === 'SuperAdmin' || user?.isPlatformOwner === true
}

export function invitationRole(users: ClinicUser[]) {
  return users.some(user => user.isActive && user.role === 'ClinicAdmin') ? 'Staff' : 'ClinicAdmin'
}

export function updatedClinicAccess(clinics: PlatformClinic[], id: string, isSuspended: boolean, reason: string) {
  return clinics.map(clinic => clinic.id === id
    ? { ...clinic, isSuspended, suspensionReason: isSuspended ? reason.trim() : '' }
    : clinic)
}
