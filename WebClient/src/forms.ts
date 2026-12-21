export const documentTypes = [
  { id: 'health-certificate', label: 'Health certificate', fields: [] },
  { id: 'hospitalization', label: 'Hospitalization authorization', fields: ['Reason', 'Admission date', 'Laboratory tests (yes/no)', 'Estimated cost'] },
  { id: 'surgical-consent', label: 'Surgical consent', fields: ['Secondary guardian and contact', 'Procedure', 'Preoperative tests (yes/no)', 'Estimated cost'] },
  { id: 'grooming', label: 'Grooming consent', fields: ['Services', 'Anxiety or aggression', 'Health conditions', 'Groomer observations', 'Service time', 'Price'] },
  { id: 'euthanasia', label: 'Euthanasia consent', fields: ['Identity number', 'Reason', 'Aftercare arrangements'] },
  { id: 'boarding-contract', label: 'Boarding contract', fields: ['Identity number', 'Caregiver', 'Guarantor and contact', 'Other pets', 'Food and portions', 'Admission date', 'Departure date', 'Nights', 'Nightly rate', 'Advance payment'] },
  { id: 'discharge', label: 'Voluntary discharge', fields: ['Diagnosis', 'Recommendations', 'Discharge date'] },
] as const

export function formPath(patientId: string, type: string) {
  return `/patients/${patientId}/${type === 'health-certificate' ? type : `forms/${type}`}`
}
