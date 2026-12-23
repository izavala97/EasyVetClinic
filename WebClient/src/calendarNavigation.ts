export function preserveDateWithinMonth(currentDate: string, nextMonth: string) {
  const [year, month] = nextMonth.split('-').map(Number)
  const day = Number(currentDate.slice(-2))
  const lastDay = new Date(year, month, 0).getDate()
  return `${nextMonth}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}
