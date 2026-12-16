export const themes = {
  rose:       { label: 'Pastel rose', primary: '#903758', accent: '#ac526d', soft: '#fbe5ed', paper: '#fff9fb' },
  forest:     { label: 'Forest and orange', primary: '#19604c', accent: '#b54b09', soft: '#e3f2e9', paper: '#fafcf7' },
  ocean:      { label: 'Ocean blue', primary: '#174e87', accent: '#00749a', soft: '#e0efff', paper: '#f7fbff' },
  lavender:   { label: 'Lavender and plum', primary: '#573875', accent: '#8553aa', soft: '#eee5fa', paper: '#fcf9ff' },
  terracotta: { label: 'Terracotta and sand', primary: '#873d2d', accent: '#99601d', soft: '#f7e6cd', paper: '#fffbf5' },
}

export type ClinicTheme = keyof typeof themes

export function applyTheme(theme: ClinicTheme = 'forest') {
  if (!Object.hasOwn(themes, theme)) throw new Error('Select a supported clinic theme.')
  const root = document.documentElement
  root.dataset.clinicTheme = theme
  const { primary, accent, soft, paper } = themes[theme]
  root.style.setProperty('--clinic-primary', primary)
  root.style.setProperty('--clinic-accent', accent)
  root.style.setProperty('--clinic-soft', soft)
  root.style.setProperty('--clinic-paper', paper)
}

export function stylePrintWindow(doc: Document) {
  const selected = window.document?.documentElement.dataset.clinicTheme
  const { primary, accent, soft } = Object.entries(themes).find(([id]) => id === selected)?.[1] ?? themes.forest
  const style = doc.createElement('style')
  style.textContent = `body{border-top:4px solid ${accent};print-color-adjust:exact;-webkit-print-color-adjust:exact}
    body h1,body h2,pre::first-line{color:${primary}}body th{color:${primary};background:${soft}}
    button{color:white;background:${primary};padding:10px;border:none;border-radius:6px}`
  doc.head.append(style)
}
