const pageSize = 50

export async function loadPatientPage<T>(query: string, page: number, get: (path: string) => Promise<T[]>) {
  const parameters = new URLSearchParams({ query, skip: String(page * pageSize), take: String(pageSize + 1) })
  const records = await get(`/api/patients?${parameters}`)
  return { patients: records.slice(0, pageSize), hasNext: records.length > pageSize }
}
