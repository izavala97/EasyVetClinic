export function estimatedAgeFromForm(form: FormData) {
  const years = String(form.get('estimatedAgeYears') ?? '')
  const months = String(form.get('estimatedAgeMonths') ?? '')
  return years === '' && months === '' ? null : Number(years || 0) * 12 + Number(months || 0)
}
