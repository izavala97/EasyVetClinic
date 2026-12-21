import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { InteractionStatus } from '@azure/msal-browser'
import { MsalProvider, useMsal } from '@azure/msal-react'
import { ApiError, type CurrentUser, getJson, setAccessTokenProvider, setSelectedClinicId } from './api'
import { canLeaveWorkspace } from './navigationGuard'
import { apiScope, AuthenticationContext, type AuthenticationContextValue, msalInstance } from './auth'
import { createAccessTokenProvider } from './authSession'

export function AuthenticationProvider({ children }: { children: ReactNode }) {
  if (import.meta.env.DEV) {
    return <DevelopmentAuthenticatedApplication>{children}</DevelopmentAuthenticatedApplication>
  }

  if (!msalInstance) {
    return <AuthenticationContext.Provider value={{
      configured: false,
      isLoading: false,
      currentUser: null,
      error: 'Authentication is not configured for this environment.',
      signIn: async () => undefined,
      signOut: async () => undefined,
      refreshCurrentUser: async () => undefined,
      selectClinic: async () => undefined,
    }}>{children}</AuthenticationContext.Provider>
  }

  return <MsalProvider instance={msalInstance}><AuthenticatedApplication>{children}</AuthenticatedApplication></MsalProvider>
}

function DevelopmentAuthenticatedApplication({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  function refreshCurrentUser(previousClinicId?: string | null) {
    return getJson<CurrentUser>('/api/me').then(user => {
      setSelectedClinicId(user.clinicId)
      setCurrentUser(user)
      setError(null)
    }).catch((cause: unknown) => {
      if (previousClinicId !== undefined) setSelectedClinicId(previousClinicId)
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) setCurrentUser(null)
      setError('Your local clinic account could not be verified by the API.')
    }).finally(() => setIsLoading(false))
  }

  useEffect(() => {
    setAccessTokenProvider(undefined)
    void refreshCurrentUser()
  }, [])

  return <AuthenticationContext.Provider value={{
    configured: true,
    isLoading,
    currentUser,
    error,
    signIn: refreshCurrentUser,
    signOut: async () => undefined,
    refreshCurrentUser,
    selectClinic: async (clinicId) => {
      if (!canLeaveWorkspace()) return
      setIsLoading(true)
      setSelectedClinicId(clinicId)
      await refreshCurrentUser(currentUser?.clinicId ?? null)
    },
  }}>{children}</AuthenticationContext.Provider>
}

function AuthenticatedApplication({ children }: { children: ReactNode }) {
  const { instance, accounts, inProgress } = useMsal()
  const [ready, setReady] = useState(false)
  if (!ready && inProgress === InteractionStatus.None) setReady(true)
  if (!ready) return <AuthenticationContext.Provider value={{
    configured: true, isLoading: true, currentUser: null, error: null,
    signIn: async () => undefined, signOut: async () => undefined,
    refreshCurrentUser: async () => undefined, selectClinic: async () => undefined,
  }}>{children}</AuthenticationContext.Provider>
  const account = instance.getActiveAccount() ?? accounts[0] ?? null
  return <AccountSession key={account?.homeAccountId} account={account}>{children}</AccountSession>
}

function AccountSession({ account, children }: { account: import('@azure/msal-browser').AccountInfo | null; children: ReactNode }) {
  const { instance } = useMsal()
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null)
  const [isLoading, setIsLoading] = useState(!!account)
  const [error, setError] = useState<string | null>(null)
  const tokenProvider = useMemo(() => account ? createAccessTokenProvider(instance, account, apiScope) : undefined, [instance, account])

  function refreshCurrentUser(previousClinicId?: string | null) {
    return getJson<CurrentUser>('/api/me').then(user => {
      setSelectedClinicId(user.clinicId)
      setCurrentUser(user)
      setError(null)
    }).catch((cause: unknown) => {
      if (previousClinicId !== undefined) setSelectedClinicId(previousClinicId)
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) setCurrentUser(null)
      setError('Your account could not be verified by the clinic service.')
    }).finally(() => setIsLoading(false))
  }

  useEffect(() => {
    if (!account) return
    if (!instance.getActiveAccount()) instance.setActiveAccount(account)
    setAccessTokenProvider(tokenProvider)
    return () => setAccessTokenProvider(undefined)
  }, [account, instance, tokenProvider])

  const signedIn = !!account
  useEffect(() => {
    if (signedIn) void refreshCurrentUser()
  }, [signedIn])

  const value: AuthenticationContextValue = {
    configured: true,
    isLoading,
    currentUser,
    error,
    signIn: async () => {
      try {
        if (account) {
          if (!currentUser) setIsLoading(true)
          await refreshCurrentUser()
        } else {
          await instance.loginRedirect({ scopes: [apiScope] })
        }
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Sign-in could not be started.')
      }
    },
    signOut: async () => {
      if (!canLeaveWorkspace()) return
      setSelectedClinicId(null)
      await instance.logoutRedirect({ account: account ?? undefined })
    },
    refreshCurrentUser: async () => {
      if (!currentUser) setIsLoading(true)
      await refreshCurrentUser()
    },
    selectClinic: async (clinicId) => {
      if (!canLeaveWorkspace()) return
      setIsLoading(true)
      setSelectedClinicId(clinicId)
      await refreshCurrentUser(currentUser?.clinicId ?? null)
    },
  }

  return <AuthenticationContext.Provider value={value}>{children}</AuthenticationContext.Provider>
}
