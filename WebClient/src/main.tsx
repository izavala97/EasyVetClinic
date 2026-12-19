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
import { DocumentsPage } from './pages/DocumentsPage.tsx'
import { PatientDetailPage } from './pages/PatientDetailPage.tsx'
import { PatientsPage } from './pages/PatientsPage.tsx'
import { GuardiansPage } from './pages/GuardiansPage.tsx'
import { CheckoutPage } from './pages/CheckoutPage.tsx'
import { ConsultationPage } from './pages/ConsultationPage.tsx'
import { ConsultationsPage } from './pages/ConsultationsPage.tsx'
import { ClinicProfilePage } from './pages/ClinicProfilePage.tsx'
import { RegistrationPage } from './pages/RegistrationPage.tsx'
import { PrescriptionPage } from './pages/PrescriptionPage.tsx'
import { HealthCertificatePage } from './pages/HealthCertificatePage.tsx'
import { DocumentDraftPage } from './pages/DocumentDraftPage.tsx'
import { SchedulePage } from './pages/SchedulePage.tsx'
import { AppointmentsPage } from './pages/AppointmentsPage.tsx'
import { OnboardingPage } from './pages/OnboardingPage.tsx'
import { PlatformAdminPage } from './pages/PlatformAdminPage.tsx'
import { InvitationPage } from './pages/InvitationPage.tsx'
import { ProfessionalProfilePage } from './pages/ProfessionalProfilePage.tsx'

applyTheme()
await initializeAuthentication()

const router = createBrowserRouter(createRoutesFromElements(
        <Route element={<App />} hydrateFallbackElement={<p role="status">{i18n.t('Loading...')}</p>}>
          <Route index element={<DashboardPage />} />
          <Route path="patients" element={<PatientsPage />} />
          <Route path="patients/new" element={<RegistrationPage mode="patient" />} />
          <Route path="patients/:patientId" element={<PatientDetailPage />} />
          <Route path="patients/:patientId/health-certificate" element={<HealthCertificatePage />} />
          <Route path="patients/:patientId/forms/:formId" element={<DocumentDraftPage />} />
          <Route path="consultations/:consultationId/report" element={<DocumentDraftPage />} />
          <Route path="guardians" element={<GuardiansPage />} />
          <Route path="guardians/new" element={<RegistrationPage key="guardian" mode="guardian" />} />
          <Route path="consultations/:consultationId" element={<ConsultationPage />} />
          <Route path="consultations/:consultationId/prescription" element={<PrescriptionPage />} />
          <Route path="consultations" element={<ConsultationsPage />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route path="appointments" element={<AppointmentsPage />} />
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="point-of-sale" element={<CheckoutPage />} />
          <Route path="catalog" lazy={async () => ({ Component: (await import('./pages/CatalogPage')).CatalogPage })} />
          <Route path="inventory" lazy={async () => ({ Component: (await import('./pages/InventoryPage')).InventoryPage })} />
          <Route path="clinic-profile" element={<ClinicProfilePage />} />
          <Route path="professional-profile" element={<ProfessionalProfilePage />} />
          <Route path="onboarding" element={<OnboardingPage />} />
          <Route path="platform" element={<PlatformAdminPage />} />
          <Route path="clinic-admin" lazy={async () => ({ Component: (await import('./pages/ClinicAdminPage')).ClinicAdminPage })} />
          <Route path="invite" element={<InvitationPage />} />
        </Route>
))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthenticationProvider>
      <ClinicLanguage><SuccessBannerProvider><RouterProvider router={router} /></SuccessBannerProvider></ClinicLanguage>
    </AuthenticationProvider>
  </StrictMode>,
)
