export function canRecordCare(role?: string | null) {
  return role === 'Veterinarian' || role === 'SuperAdmin'
}

export function roleLabel(role: string) {
  if (role === 'ClinicAdmin') return 'Clinic administrator'
  if (role === 'Staff') return 'Reception'
  return role
}
