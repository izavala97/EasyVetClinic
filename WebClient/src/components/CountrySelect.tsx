import { countryOptions } from '../contactDetails'

export function CountrySelect({ value, defaultValue, name, label, onChange, callingCode = false }: {
  value?: string; defaultValue?: string; name?: string; label: string; onChange?: (value: string) => void; callingCode?: boolean
}) {
  return <select name={name} aria-label={label} value={value} defaultValue={defaultValue} onChange={event => onChange?.(event.target.value)}>
    {countryOptions().map(country => <option value={country.code} key={country.code}>
      {country.name}{callingCode ? ` (+${country.callingCode})` : ''}
    </option>)}
  </select>
}
