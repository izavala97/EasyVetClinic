import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, createRoutesFromElements, Route, RouterProvider } from 'react-router-dom'
import { AuthenticationProvider } from './AuthenticationProvider'
import { initializeAuthentication } from './auth'
import { applyTheme } from './themes'
import { ClinicLanguage } from './ClinicLanguage'
import { SuccessBannerProvider } from './components/SuccessBannerProvider'
import i18n from './i18n'
import './index.css'
import App from './App.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { RegistrationPage } from './pages/RegistrationPage.tsx'

applyTheme()
await initializeAuthentication()

const router = createBrowserRouter(createRoutesFromElements(
        <Route element={<App />} hydrateFallbackElement={<p role="status">{i18n.t('Loading...')}</p>}>
          <Route index element={<DashboardPage />} />
          <Route path="patients" lazy={async () => ({ Component: (await import('./pages/PatientsPage')).PatientsPage })} />
          <Route path="patients/new" element={<RegistrationPage mode="patient" />} />
          <Route path="patients/:patientId" lazy={async () => ({ Component: (await import('./pages/PatientDetailPage')).PatientDetailPage })} />
          <Route path="patients/:patientId/health-certificate" lazy={async () => ({ Component: (await import('./pages/HealthCertificatePage')).HealthCertificatePage })} />
          <Route path="patients/:patientId/forms/:formId" lazy={async () => ({ Component: (await import('./pages/DocumentDraftPage')).DocumentDraftPage })} />
          <Route path="patients/:patientId/consents/:versionId" lazy={async () => ({ Component: (await import('./pages/ConsentVersionPage')).ConsentVersionPage })} />
          <Route path="consultations/:consultationId/report" lazy={async () => ({ Component: (await import('./pages/DocumentDraftPage')).DocumentDraftPage })} />
          <Route path="guardians" lazy={async () => ({ Component: (await import('./pages/GuardiansPage')).GuardiansPage })} />
          <Route path="guardians/new" element={<RegistrationPage key="guardian" mode="guardian" />} />
          <Route path="consultations/:consultationId" lazy={async () => ({ Component: (await import('./pages/ConsultationPage')).ConsultationPage })} />
          <Route path="consultations/:consultationId/prescription" lazy={async () => ({ Component: (await import('./pages/PrescriptionPage')).PrescriptionPage })} />
          <Route path="consultations" lazy={async () => ({ Component: (await import('./pages/ConsultationsPage')).ConsultationsPage })} />
          <Route path="schedule" lazy={async () => ({ Component: (await import('./pages/SchedulePage')).SchedulePage })} />
          <Route path="appointments" lazy={async () => ({ Component: (await import('./pages/AppointmentsPage')).AppointmentsPage })} />
          <Route path="documents" lazy={async () => ({ Component: (await import('./pages/DocumentsPage')).DocumentsPage })} />
          <Route path="checkout" lazy={async () => ({ Component: (await import('./pages/CheckoutPage')).CheckoutPage })} />
          <Route path="point-of-sale" lazy={async () => ({ Component: (await import('./pages/CheckoutPage')).CheckoutPage })} />
          <Route path="catalog" lazy={async () => ({ Component: (await import('./pages/CatalogPage')).CatalogPage })} />
          <Route path="inventory" lazy={async () => ({ Component: (await import('./pages/InventoryPage')).InventoryPage })} />
          <Route path="clinic-profile" lazy={async () => ({ Component: (await import('./pages/ClinicProfilePage')).ClinicProfilePage })} />
          <Route path="professional-profile" lazy={async () => ({ Component: (await import('./pages/ProfessionalProfilePage')).ProfessionalProfilePage })} />
          <Route path="onboarding" lazy={async () => ({ Component: (await import('./pages/OnboardingPage')).OnboardingPage })} />
          <Route path="platform" lazy={async () => ({ Component: (await import('./pages/PlatformAdminPage')).PlatformAdminPage })} />
          <Route path="clinic-admin" lazy={async () => ({ Component: (await import('./pages/ClinicAdminPage')).ClinicAdminPage })} />
          <Route path="invite" lazy={async () => ({ Component: (await import('./pages/InvitationPage')).InvitationPage })} />
        </Route>
))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthenticationProvider>
      <ClinicLanguage><SuccessBannerProvider><RouterProvider router={router} /></SuccessBannerProvider></ClinicLanguage>
    </AuthenticationProvider>
  </StrictMode>,
)
