import i18n from './i18n.ts'

export function formatAllergies(allergies: string[]) {
  if (!allergies.length) return i18n.t('Unknown / not assessed')
  if (allergies.length === 1 && /^no known allergies\.?$/i.test(allergies[0])) return i18n.t('No known allergies')
  return allergies.join(', ')
}

export function formatMoney(value: number, currency = 'MXN') {
  return new Intl.NumberFormat(i18n.language, { style: 'currency', currency }).format(value)
}

export function formatDateTime(value: Date, timeZone?: string) {
  return new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(value)
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(`${value}T12:00:00`))
}
