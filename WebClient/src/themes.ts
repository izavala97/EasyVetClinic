export const themes = {
  rose:       { label: 'Pastel rose', primary: '#863557', accent: '#006961', soft: '#fbe4ed', paper: '#f7f6fa' },
  forest:     { label: 'Forest and orange', primary: '#145342', accent: '#a83e08', soft: '#dfefe4', paper: '#f5f7f4' },
  ocean:      { label: 'Ocean blue', primary: '#183e70', accent: '#006d82', soft: '#dcecff', paper: '#f4f7fb' },
  lavender:   { label: 'Lavender and plum', primary: '#513377', accent: '#a12a59', soft: '#ece4fc', paper: '#f7f6fb' },
  terracotta: { label: 'Terracotta and sand', primary: '#8b3924', accent: '#315284', soft: '#f9e7cf', paper: '#faf7f2' },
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
    button{color:white;background:${accent};padding:10px;border:none;border-radius:6px}`
  doc.head.append(style)
}
