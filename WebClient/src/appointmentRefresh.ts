export class AppointmentRefreshError extends Error {
  readonly originalError: unknown

  constructor(originalError: unknown) {
    super('Appointment was created, but the schedule refresh failed.')
    this.name = 'AppointmentRefreshError'
    this.originalError = originalError
  }
}

export async function refreshAppointments<T>(refresh: () => Promise<T>) {
  try {
    return await refresh()
  } catch (error) {
    throw new AppointmentRefreshError(error)
  }
}
