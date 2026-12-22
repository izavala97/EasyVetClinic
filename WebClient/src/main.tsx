const response = [window.location.hash.slice(1), window.location.search.slice(1)]
  .map(value => new URLSearchParams(value))
  .some(parameters => parameters.has('state') && (parameters.has('code') || parameters.has('error')))

if (response) {
  // The registered root URI also serves as the MSAL v5 bridge, before React or MSAL starts.
  const { broadcastResponseToMainFrame } = await import('@azure/msal-browser/redirect-bridge')
  try {
    await broadcastResponseToMainFrame()
  } catch (error) {
    console.error('Authentication response could not be processed.', error)
    const { default: i18n } = await import('./i18n')
    const root = document.getElementById('root')
    if (root) root.textContent = i18n.t('Sign-in could not be completed. Reload the page to try again.')
  }
} else {
  await import('./application')
}

export {}
