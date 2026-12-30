import type { Language } from './i18n.ts'
import { consentForms, documentTypes } from './forms.ts'

export const templateTypes = [
  ...documentTypes,
  { id: 'medical-report', label: 'Medical report' },
] as const

const clinicalDefaults = {
  en: {
    'health-certificate': `**Clinical declaration — complete after examination**
Examination date, time and location: ____________________
Purpose of certificate and destination requirements, if applicable: ____________________
Relevant history and records reviewed: ____________________
Clinical findings, including any signs relevant to contagious or zoonotic disease: ____________________
Clinical conclusion, limitations and any travel recommendations supported by this examination: ____________________
This certificate reflects only the findings and verified records documented at the stated examination. It is not a guarantee of future health or automatic authorization for travel. The veterinarian must verify any destination-specific tests, treatments, identification and official certification requirements before signing.`,
    'medical-report': `1. **Purpose and sources.** Record the purpose of this report, consultation date, relevant history, examination findings and any supporting records. Distinguish guardian-reported information from findings directly observed by the veterinarian.
2. **Assessment.** Record relevant diagnostic tests and results, working or confirmed diagnosis, differential diagnoses and clinical limitations. Do not treat unperformed tests or unverified statements as established findings.
3. **Care and follow-up.** Describe procedures performed, treatment actually prescribed, response if known, prognosis, home-care instructions, warning signs and the follow-up or referral plan in the corresponding sections.
4. **Scope.** This report summarizes the documented care at the stated time. It does not guarantee an outcome or replace reassessment if the patient's condition changes. The responsible veterinarian must review and complete the clinical details before signing.`,
  },
  es: {
    'health-certificate': `**Declaración clínica — completar después de la exploración**
Fecha, hora y lugar de la exploración: ____________________
Finalidad del certificado y requisitos del destino, si aplica: ____________________
Antecedentes y registros verificados: ____________________
Hallazgos clínicos, incluidos signos relevantes de enfermedades contagiosas o zoonóticas: ____________________
Conclusión clínica, limitaciones y recomendaciones de viaje sustentadas en esta exploración: ____________________
Este certificado refleja únicamente los hallazgos y registros verificados en la exploración indicada. No garantiza la salud futura ni autoriza automáticamente un viaje. El médico veterinario debe revisar las pruebas, tratamientos, identificación y certificaciones oficiales que exija el destino antes de firmar.`,
    'medical-report': `1. **Finalidad y fuentes.** Registrar el propósito del informe, fecha de consulta, antecedentes, hallazgos de exploración y registros de apoyo. Distinguir la información proporcionada por el tutor de los hallazgos observados directamente por el médico veterinario.
2. **Valoración.** Registrar pruebas diagnósticas y resultados relevantes, diagnóstico presuntivo o confirmado, diagnósticos diferenciales y limitaciones clínicas. No presentar pruebas no realizadas ni información no verificada como hechos establecidos.
3. **Atención y seguimiento.** Describir en los apartados correspondientes los procedimientos realizados, el tratamiento realmente prescrito, la respuesta conocida, el pronóstico, los cuidados en casa, los signos de alarma y el seguimiento o referencia.
4. **Alcance.** Este informe resume la atención documentada en el momento indicado. No garantiza un resultado ni sustituye una nueva valoración si cambia la condición del paciente. El médico responsable debe revisar y completar los datos clínicos antes de firmar.`,
  },
}

export function genericDocumentClauses(type: string, language: Language): string {
  if (type === 'health-certificate' || type === 'medical-report') return clinicalDefaults[language][type]
  const form = consentForms.find(item => item.id === type)
  if (!form) throw new Error(`Unsupported document template: ${type}`)
  return form[language].join('\n')
}

export function documentClauses(template: { clauses: string } | undefined, type: string, language: Language): string {
  return template?.clauses.trim() ? template.clauses : genericDocumentClauses(type, language)
}
