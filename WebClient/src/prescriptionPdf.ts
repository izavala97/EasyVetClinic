import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import regularFont from 'pdfmake/fonts/Roboto/Roboto-Regular.ttf?url'
import boldFont from 'pdfmake/fonts/Roboto/Roboto-Medium.ttf?url'
import type { ClinicProfile, Consultation, Patient } from './api'
import { apiFetch, ensureSuccess } from './api'
import { noteBlocks, noteTokens } from './notes'
import { canPrintPrescription, patientAge, prescriptionHeader } from './printing'
import { clinicDateTime } from './schedule'
import { themes } from './themes'
import i18n from './i18n'
import { formattedAddress, phoneWithCountry } from './contactDetails'

async function resourceData(path: string) {
  const response = path.startsWith('/api/') ? await apiFetch(path) : await fetch(path, { credentials: 'omit' })
  await ensureSuccess(response)
  const blob = await response.blob()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The prescription image could not be loaded.'))
    reader.onerror = () => reject(new Error('The prescription image could not be loaded.'))
    reader.readAsDataURL(blob)
  })
}

async function noteContent(text: string, patientId: string): Promise<Content[]> {
  const content: Content[] = []
  for (const block of noteBlocks(text)) {
    for (const [index, line] of block.lines.entries()) {
      const tokens = noteTokens(line)
      const prefix = block.kind === 'ol' ? `${block.start + index}. ` : block.kind === 'ul' ? '• ' : ''
      content.push({ text: [{ text: prefix }, ...tokens.map(token => ({ text: token.text, bold: token.bold }))], margin: [0, 0, 0, 5] })
      for (const token of tokens.filter(token => token.photo))
        content.push({ image: await resourceData(`/api/patients/${patientId}/files/${token.photo}`), fit: [450, 260], margin: [0, 0, 0, 8] })
    }
  }
  return content
}

export async function prescriptionPdf(visit: Consultation, clinic: ClinicProfile, patient: Patient): Promise<Blob> {
  if (visit.status !== 'Completed' || !canPrintPrescription(visit)) throw new Error('Finalize clinical care before printing a prescription.')
  const [pdfModule, normal, bold] = await Promise.all([import('pdfmake/build/pdfmake'), resourceData(regularFont), resourceData(boldFont)])
  const pdfMake = pdfModule.default
  pdfMake.addVirtualFileSystem({ 'Roboto-Regular.ttf': normal.slice(normal.indexOf(',') + 1), 'Roboto-Medium.ttf': bold.slice(bold.indexOf(',') + 1) })
  pdfMake.addFonts({ Roboto: { normal: 'Roboto-Regular.ttf', bold: 'Roboto-Medium.ttf', italics: 'Roboto-Regular.ttf', bolditalics: 'Roboto-Medium.ttf' } })
  pdfMake.setUrlAccessPolicy(() => false)
  const t = i18n.t.bind(i18n)
  const header = prescriptionHeader(clinic, visit)
  const missing = t('Not recorded')
  const title = (text: string): Content => ({ text, style: 'heading' })
  const field = (label: string, value: string | null | undefined): Content => ({ text: [{ text: `${label.replace(/:$/, '')}: `, bold: true }, value || missing], margin: [0, 0, 0, 4] })
  const guardian = patient.guardians.find(item => item.id === patient.guardianId)
  const content: Content[] = []
  if (header.logo) content.push({ image: await resourceData(header.logo), fit: [75, 75], margin: [0, 0, 0, 8] })
  content.push({ text: header.clinicName, style: 'title' })
  if (header.description) content.push({ text: header.description })
  if (header.address) content.push({ text: header.address })
  content.push(field(t('Date'), header.date), title(t('Veterinary prescription')), field(t('Patient'), patient.name),
    field(t('Species'), t(patient.species)), field(t('Breed'), patient.breed), field(t('Sex'), t(patient.sex || 'Unknown')),
    field(t('Age'), patientAge(patient, clinicDateTime(visit.startedAt, clinic.timeZoneId).date)),
    field(t('Latest weight:'), patient.weight), field(t('Color'), patient.color), field(t('Guardian'), patient.guardianName),
    field(t('Phone'), phoneWithCountry(patient.guardianPhone, guardian?.phoneCountry ?? '', guardian?.phoneCountryConfirmed ?? false)))
  if (guardian && formattedAddress(guardian)) content.push(field(t('Address'), formattedAddress(guardian)))
  content.push(title(t('Diagnosis')), ...await noteContent(visit.diagnosis || missing, patient.id))
  if (visit.prescriptionItems.length) {
    content.push(title(t('Medication directions')))
    visit.prescriptionItems.forEach((item, index) => {
      content.push({ stack: [
        { text: `${index + 1}. ${item.medicationName}`, bold: true },
        { text: [item.presentation, item.concentration].filter(Boolean).join(' · ') },
        { text: item.dosageDirections, margin: [0, 4, 0, 10] },
      ], unbreakable: true })
    })
  }
  content.push(title(t('Home care and follow-up')), ...await noteContent(visit.instructions || t('No additional instructions.'), patient.id),
    title(t('Treating clinician')), field(t('Veterinarian'), header.clinician), field(t('Professional license'), header.license),
    field(t('Professional phone'), header.phone), { text: t('Veterinarian signature'), margin: [0, 40, 0, 0] })
  const definition: TDocumentDefinitions = {
    info: { title: t('Veterinary prescription'), author: clinic.name },
    pageSize: 'A4', pageMargins: [40, 40, 40, 40], defaultStyle: { font: 'Roboto', fontSize: 10 },
    styles: { title: { fontSize: 20, bold: true, color: themes[clinic.theme].primary, margin: [0, 0, 0, 8] },
      heading: { fontSize: 13, bold: true, color: themes[clinic.theme].primary, margin: [0, 12, 0, 6] } },
    content,
    footer: (page, pages) => ({ text: `${page} / ${pages}`, alignment: 'center', fontSize: 9 }),
  }
  return pdfMake.createPdf(definition).getBlob()
}
