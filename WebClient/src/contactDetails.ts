import { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js'
import i18n from './i18n.ts'
import type { Patient } from './api'

const countries = getCountries()

export function countryOptions() {
  const names = new Intl.DisplayNames([i18n.language], { type: 'region' })
  return countries.map(code => ({ code, name: names.of(code) ?? code, callingCode: getCountryCallingCode(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language))
}

export function phoneWithCountry(phone: string, country: string, confirmed: boolean) {
  if (!phone || !confirmed || !countries.includes(country as CountryCode)) return phone
  return `+${getCountryCallingCode(country as CountryCode)} ${phone}`
}

export function primaryGuardianPhone(patient: Patient) {
  const guardian = patient.guardians.find(item => item.id === patient.guardianId)
  return phoneWithCountry(patient.guardianPhone, guardian?.phoneCountry ?? '', guardian?.phoneCountryConfirmed ?? false)
}

export function formattedAddress(value: { address: string; addressNeighborhood?: string; addressLocality?: string; addressPostalCode?: string; addressState?: string; addressCountry?: string }) {
  const country = value.addressCountry ? new Intl.DisplayNames([i18n.language], { type: 'region' }).of(value.addressCountry) : ''
  return [value.address, value.addressNeighborhood, value.addressLocality, value.addressPostalCode, value.addressState, country].filter(Boolean).join(', ')
}
