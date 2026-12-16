import { createContext, useContext } from 'react'
import { BrowserCacheLocation, PublicClientApplication } from '@azure/msal-browser'
import type { CurrentUser } from './api'

const tenantId = import.meta.env.VITE_ENTRA_TENANT_ID
const clientId = import.meta.env.VITE_ENTRA_CLIENT_ID
const authorityHost = import.meta.env.VITE_ENTRA_AUTHORITY?.replace(/\/+$/, '')
export const apiScope = import.meta.env.VITE_ENTRA_API_SCOPE
const authority = authorityHost && tenantId ? `${authorityHost}/${tenantId}` : undefined

export const msalInstance = tenantId && clientId && authority && apiScope
  ? new PublicClientApplication({
      auth: {
        clientId,
        authority,
        knownAuthorities: [new URL(authority).host],
        redirectUri: window.location.origin,
        postLogoutRedirectUri: window.location.origin,
      },
      cache: { cacheLocation: BrowserCacheLocation.LocalStorage },
    })
  : null

export type AuthenticationContextValue = {
  configured: boolean
  isLoading: boolean
  currentUser: CurrentUser | null
  error: string | null
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  refreshCurrentUser: () => Promise<void>
  selectClinic: (clinicId: string | null) => Promise<void>
}

export const AuthenticationContext = createContext<AuthenticationContextValue | null>(null)

export async function initializeAuthentication() {
  if (window.location.pathname === '/invite' && window.location.hash.startsWith('#token=')) {
    sessionStorage.setItem('clinicInvitation', window.location.hash.slice('#token='.length))
    window.history.replaceState(null, '', '/invite')
  }
  await msalInstance?.initialize()
}

export function useAuthentication() {
  const value = useContext(AuthenticationContext)
  if (!value) throw new Error('AuthenticationProvider is required.')
  return value
}
