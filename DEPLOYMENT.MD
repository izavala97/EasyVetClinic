# EasyVetClinic Azure Deployment Checklist

This checklist describes the Azure resources and configuration needed before production deployment. Do not place secrets in this repository.

## Current deployment baseline

- Resource group: `EasyVetClinic-RG`.
- API App Service: `EasyVetClinic-API` on Linux, deployed by [main_easyvetclinic-api.yml](.github/workflows/main_easyvetclinic-api.yml).
- Static Web App: `EasyVetClinic-WebCli`, deployed by [azure-static-web-apps-red-plant-0ec64f60f.yml](.github/workflows/azure-static-web-apps-red-plant-0ec64f60f.yml).
- Static Web App production domain: `https://red-plant-0ec64f60f.7.azurestaticapps.net`.
- API default domain: `https://easyvetclinic-api-ayhmbsb2cbajedf2.canadacentral-01.azurewebsites.net`.
- Local development defaults to SQLite. Production requires Azure SQL and a private Azure Blob container. These are expected targets, not proof of access. Select the correct personal subscription in the Azure portal before making changes.

## GitHub Actions configuration

- Add the repository Actions variable `VITE_API_BASE_URL` with the API default domain above, without a trailing slash. This is intentionally a variable, not a secret: Vite embeds it in the browser bundle.
- Add these non-secret repository Actions variables for the Static Web App build. They are embedded in the browser bundle and therefore must not contain secrets:
	- `VITE_ENTRA_TENANT_ID`: `134a684d-d19f-4215-bae2-e45dcb315751`
	- `VITE_ENTRA_CLIENT_ID`: `1cf9c954-6737-4d9f-b192-f1f5c43a6f44`
	- `VITE_ENTRA_API_SCOPE`: `api://a0c84c31-b8c4-4d60-8e25-74ace0817d54/access`
	- `VITE_ENTRA_AUTHORITY`: `https://easyvetclinic.ciamlogin.com`. The frontend appends the configured tenant ID to construct the OpenID discovery authority.
	Their expected names and formats are in [WebClient/.env.example](WebClient/.env.example).
- The Static Web App deployment token is already stored as the GitHub secret created by Azure. Do not copy or commit that token.
- The API workflow uses the OpenID Connect credentials created by Azure. Do not rename or delete the `AZUREAPPSERVICE_*` GitHub secrets unless the federated credential is replaced at the same time.
- A push to `main` that changes `WebAPI/**` or its deployment workflow publishes the API. Changes to `WebClient/**` or its deployment workflow publish the web client. API manual dispatch also targets production. A qualifying pull request to `main` can publish a web preview, not the API. Preview builds use the configured API URL; do not assume production data is isolated.
- Both deployment workflows call [verify.yml](.github/workflows/verify.yml) before building for deployment. Each waits for its own full verification run. Publishing the two applications is not atomic. Require the verification checks in the `main` branch ruleset to block merges as well.
- The static site builds with Node 24 using `npm ci` and uploads `WebClient/dist`, including `staticwebapp.config.json` for client-side navigation. Test a direct link to a completed prescription after sign-in.

## 1. Azure subscription and naming

- Azure subscription and resource group.
- Primary deployment region.
- Production domain name for the web app.
- Naming prefix for the resource group, App Service, Static Web App, SQL server, storage account, Key Vault, and Application Insights.

## 2. Microsoft Entra External ID

- An External ID tenant for clinic users.
- A SPA application registration for the React web client.
- An API application registration for EasyVetClinic API.
- An API scope, such as `api://<api-application-id>/access`.
- SPA redirect URIs for the production domain and local development.
- Production sign-out redirect URI.
- Authentication policy with MFA and approved user flows.
- The External ID tenant ID, SPA client ID, API client ID, and API scope value.
- Configured values: tenant ID `134a684d-d19f-4215-bae2-e45dcb315751`; SPA client ID `1cf9c954-6737-4d9f-b192-f1f5c43a6f44`; API client ID `a0c84c31-b8c4-4d60-8e25-74ace0817d54`; API scope `api://a0c84c31-b8c4-4d60-8e25-74ace0817d54/access`.
- The `EasyVetClinicSignUpSignIn` flow uses email/password with display name and email address.

## 3. API bearer-token validation

- An Azure App Service plan and Linux App Service for the API.
- App Service Authentication is disabled. The API validates bearer tokens itself through ASP.NET Core JWT bearer authentication.
- The API validates issuer `https://134a684d-d19f-4215-bae2-e45dcb315751.ciamlogin.com/134a684d-d19f-4215-bae2-e45dcb315751/v2.0` and audience `a0c84c31-b8c4-4d60-8e25-74ace0817d54`.
- HTTPS-only enabled and a custom domain/certificate configured if applicable.

## 4. Azure SQL Database

- Existing Azure SQL logical server: `easyvetclinic-dbserver.database.windows.net`.
- Existing database: `easyvetclinic-database` in Canada Central.
- Microsoft Entra-only authentication enabled.
- An Entra administrator for the SQL server.
- An App Service system-assigned managed identity.
- A contained database user for the App Service managed identity with required application permissions.
- SQL networking that permits the App Service connection: use private networking for production, or temporarily enable the server's "Allow Azure services and resources to access this server" firewall option while private networking is not configured.
- Production backup retention, geo-redundancy, and sizing decisions.
- The API calls `MigrateAsync` at startup. The GitHub Actions release does **not** apply SQL migrations separately. Reader/writer permissions alone cannot create or alter tables. If migrations are pending and the runtime identity lacks the required DDL permissions, startup will fail.
- Before merging, verify a restorable backup. From `WebAPI` generate a reviewable, idempotent script with `dotnet ef migrations script --context SqlServerClinicDbContext --idempotent --output "$env:TEMP\EasyVetClinic.sql"`. Review it against a test copy and have an authorized migration identity apply it before release. Confirm the migration history includes `PatientFiles` and `ExternalPatientStorage`. Verify the runtime identity can access the migration history, obtain the EF migration lock and read/write application data. Avoid granting permanent database owner access.
- Set these App Service settings together after the migration succeeds:
	- `Database__Provider=SqlServer`
	- `ConnectionStrings__ClinicDatabase=Server=tcp:easyvetclinic-dbserver.database.windows.net,1433;Initial Catalog=easyvetclinic-database;Authentication=Active Directory Managed Identity;Encrypt=True;TrustServerCertificate=False;Connection Timeout=30;`

## 5. Storage and secrets

### Set up patient files in the Azure portal

1. Select the subscription containing `EasyVetClinic-RG`. Open `EasyVetClinic-API` > **Identity** > **System assigned**, enable it if needed and save. Do not turn an existing identity off and on: it may already have Azure SQL permissions.
2. Under **Storage accounts**, reuse a suitable account or create a **StorageV2** account in the same region as the API (expected: Canada Central). Use Standard performance, Hot access and a globally unique lowercase name. LRS is a low-cost development option; choose production redundancy and retention according to recovery requirements.
3. Require secure transfer, minimum TLS 1.2, and disable anonymous blob access. Use a network configuration that allows the App Service to reach Blob Storage. A private endpoint requires VNet integration and working private DNS. RBAC does not bypass firewall rules.
4. Under **Data storage > Containers**, create `patient-files` with **Private (no anonymous access)**. Use a different container for test data.
5. Open **that container** > **Access control (IAM)** > **Add role assignment**. Choose **Storage Blob Data Contributor**, assign access to **Managed identity**, select the `EasyVetClinic-API` App Service identity and save. Allow time for propagation. A generic management Contributor role does not grant blob data access.
6. Copy the HTTPS container URL from **Properties**. In the API App Service, open **Settings > Environment variables > App settings**, add `PatientStorage__ContainerUri` with this URL, apply and confirm the restart. Do this before pushing the release to `main`. Do not put this setting in the web client.

Set `PatientStorage__ContainerUri=https://<account>.blob.core.windows.net/patient-files` on the API. Use the container URL only, without a SAS token, account key or connection string. Production requires this setting and never falls back to disk. In Development, setting the URL opts into Blob Storage via `DefaultAzureCredential`; omit it to use local files. Keep test and production containers separate.

After deployment, upload a synthetic image, reload the patient, download the file and verify the bytes. Back up the database and container together. Enable soft delete and versioning according to the clinic's retention policy. When changing stores, copy objects with their original names before switching configuration. Files embedded before the migration remain readable in the database. Do not downgrade the schema after external uploads without restoring matching backups. If a metadata commit fails, verify the logged object key against the database before cleaning up an orphan.

Patient attachments, portraits and uploaded clinic logos share this private container. Logos use a separate `logos` folder under each clinic's storage prefix. Existing HTTPS logo URLs remain supported. No additional container or database migration is required for uploaded logos. Browser-printed prescriptions are not archived as signed PDFs.

### Other operational settings
- Key Vault with secrets/configuration references for SQL and Entra settings where managed identity cannot be used directly.
- App Service managed identity granted Key Vault secret-read permission.
- Blob retention and document lifecycle policy.

### WhatsApp Business (Meta Cloud API)

This is optional and disabled per clinic by default. The WhatsApp Business mobile application alone is not an API connection. Set up Meta before enabling production sending; local simulated tests do not establish production delivery.

1. In [Meta for Developers](https://developers.facebook.com/documentation/business-messaging/whatsapp/about-the-platform), create or select a business app with the WhatsApp product and associate the appropriate business portfolio and WhatsApp Business Account. Start with Meta's test sender and explicitly authorized test recipients.
2. Verify business, display-name, billing, and app access requirements for the intended production use in Meta's current dashboard. For a service connecting other businesses, confirm Meta's review/advanced-access requirements as well. **Do not unregister or migrate an existing clinic number automatically.** Confirm current number eligibility, supported coexistence, and any migration/downtime with Meta first.
3. Obtain the clinic's **Phone number ID** (not its visible telephone number or Business Account ID). Provision a suitable system-user access token authorized for this WhatsApp account with `whatsapp_business_messaging`. Template/account administration may additionally need `whatsapp_business_management`. Restrict access, monitor expiry, and rotate tokens. This app does not perform Embedded Signup.
4. Create and obtain approval for the three templates below, using **positional** body parameters in exactly the listed order. Choose the appropriate category under Meta's current rules and an approved language, for example `es_MX`. Template approval, applicable consent/privacy rules, and provider charges remain the clinic's responsibility.

| Purpose | Example template name | Header | Body parameters, in order |
| --- | --- | --- | --- |
| Prescription | `clinic_prescription` | **Document**; use a synthetic sample PDF for approval | `{{1}}` patient name, `{{2}}` clinic name |
| Booking confirmation | `clinic_confirmation` | None | `{{1}}` patient name, `{{2}}` clinic name, `{{3}}` appointment time |
| 30-minute reminder | `clinic_reminder` | None | `{{1}}` patient name, `{{2}}` clinic name, `{{3}}` appointment time |

Use neutral, approved text such as "Your prescription for {{1}} from {{2}} is attached" or "Your appointment for {{1}} at {{2}} is scheduled for {{3}}." The appointment time is rendered in the clinic's time zone as `yyyy-MM-dd HH:mm zzz`. Do not add required header/body parameters or buttons that the application does not send. All outbound messages use templates, including prescriptions; they do not depend on an open 24-hour service window.

5. In API App Service environment settings, configure:
   - `WhatsApp__GraphVersion`: the supported Graph API version selected for your Meta app, including the `v` prefix. There is deliberately no built-in version default.
   - `WhatsApp__AppSecret`: the Meta app secret used to verify webhook signatures.
   - `WhatsApp__VerifyToken`: a private random value you choose for webhook subscription verification.
   - `WhatsApp__Clinics__<clinic-id>__AccessToken`: the token authorized for that clinic's sender. Replace `<clinic-id>` with the actual application clinic ID, not the Meta account ID. Configure a separate entry for each clinic.
   Store secrets using Key Vault references or protected server settings. Never put them in Vite variables, source files, screenshots, or the clinic form. Do not configure `WhatsApp__Mode=Simulated` in production.
6. Configure Meta's webhook callback as `https://<api-host>/api/whatsapp/webhook`, provide the same verification token, and subscribe the relevant WhatsApp account to **messages**, which carries delivery statuses and inbound messages. Keep the public HTTPS webhook reachable without App Service-level sign-in; the endpoint validates POST requests using `X-Hub-Signature-256` and the app secret. See [Meta webhooks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview).
7. As clinic administrator, open **Clinic profile > WhatsApp Business**. Enter the phone number ID, approved template names, and approved language code. Enable sending and the desired appointment options. **Server credentials configured** checks only that required server values exist and have basic format; it does not verify the token, number, or template approval with Meta.
8. Under **Guardians**, record a separate international WhatsApp number, explicit permission, and evidence for each recipient. An ordinary contact phone does not grant permission. The saved evidence is the latest record with actor/time/version, not a complete immutable consent history. Clinic privacy policy must cover sending PDFs to all authorized linked guardians, including the primary guardian's contact details printed in the document.
9. Keep the API running continuously, for example using an App Service tier that supports **Always On**, with Always On enabled. The in-process worker polls every 15 seconds. This change does not provision an external scheduler. Downtime can delay or skip reminders; reminders more than five minutes late are skipped rather than sent after the visit.
10. With synthetic data and a consenting test recipient, send a prescription, book/reschedule/cancel a future appointment, and verify actual receipt and signed Delivered/Read callbacks. Confirm a signed incoming STOP revokes permission. Review the clinic's delivery history and alerts. Do not enable patient messaging on the strength of simulation alone.

The PDF and media upload use the private patient store; no public Blob URL is shared. PDFs are browser-rendered copies, not digitally signed clinical originals. Media is uploaded to Meta and messages are processed outside Azure; review the provider's retention and data-processing terms. Private storage retention remains an operational responsibility.

Queued messages survive API restarts. `Submitted` means accepted by Meta, not delivered. Failed messages and uncertain results remain visible; no automatic retry can silently duplicate a prescription. An administrator may retry only after independently confirming nondelivery. Each retry has a new callback correlation ID so old callbacks cannot change the new attempt's state. See [workflow details](docs/WORKFLOWS.md#clinic-document-templates-and-whatsapp).

## 6. Observability and network security

- Application Insights and Log Analytics workspace.
- Alerts for availability, HTTP 5xx responses, authentication failures, SQL failures, and storage failures.
- Set the API App Service setting `Cors__AllowedOrigins__0` to `https://red-plant-0ec64f60f.7.azurestaticapps.net`. Add custom production domains as additional numbered entries, such as `Cors__AllowedOrigins__1`.
- TLS and custom-domain configuration.
- Optional private endpoints/VNet integration if clinic data policy requires private database and storage access.

## 7. Application configuration to supply as App Service settings

- `Cors__AllowedOrigins__0` for the Static Web App production domain.
- `Database__Provider=SqlServer` and `ConnectionStrings__ClinicDatabase` after the Azure SQL migration is applied.
- `PatientStorage__ContainerUri` as described above.
- Application Insights connection string.
- Allowed SPA origin.

## 8. Initial access setup

- Sign in with the intended owner account using the EasyVetClinic External ID tenant. Copy **Your account ID** from the access-required screen or use `objectId` from authenticated `GET /api/me`. This is the tenant-specific `oid`, not the SPA application ID or an object ID from another tenant.
- Set the API App Service setting `PlatformAdministration__OwnerObjectId` to that exact object ID. Restart/reload and verify **Platform administration** appears only for that account. Keep the value empty until the correct account is confirmed. Ownership is never inferred from an email or a clinic's `SuperAdmin` membership.
- The owner creates clinics through **Register clinic** (`POST /api/onboarding/clinic`). Multiple clinics are supported; there is no first-user-wins bootstrap and no automatic clinic membership for the owner.
- The owner opens each clinic workspace and creates a `ClinicAdmin` invitation from **Clinic administration**, then privately shares the single-use link. The recipient signs in and requests access. Before approving, the owner compares the applicant's displayed account ID with the ID the intended person communicates through an independent trusted channel. The recipient returns to the invitation and checks approval. Administrators can then invite veterinarians and staff in the same way.
- Invitation email and display name are labels, not identity proof. Approval binds access to the tenant-validated `oid`, not an email claim. The app does not create identity-provider accounts or send mail. Links expire after seven days and may be revoked; existing unused invitations remain usable after the database migration.
- Invitation links expire after seven days, are single-use, and can be revoked by an administrator. Share links privately. The plaintext token is shown only on creation; the database stores its SHA-256 hash. The frontend temporarily retains the token in tab-scoped session storage across sign-in/account switching and clears it on acceptance/cancellation.
- `GET /api/me` returns owner status and all active memberships with suspension flags. Unassigned users see access instructions rather than clinic registration.
- The SPA sends `X-EasyVet-Clinic-Id` for the selected workspace. The API verifies membership and clinic suspension on every request; only the configured platform owner can select arbitrary clinics for support.
- Use **Platform administration** to manually suspend/restore a clinic. Suspension blocks all member operational access and invitation acceptance without deleting data. Owner support access remains available and is logged. Automatic payment-provider integration is not implemented.
- Both SQLite and SQL Server migration sets include `AddClinicAdministration`; apply the matching migration set before using these screens. Existing clinic memberships are retained.
- Among clinic members, only `Veterinarian` can record care, vaccinations, weights, prescriptions and patient files. `ClinicAdmin` manages the clinic profile and clinician credentials. Both `ClinicAdmin` and `Staff` have read-only clinical access. The platform owner retains support access. Reassign future appointments that still reference administrators.

## Before Go-Live

- Confirm `GET https://easyvetclinic-api-ayhmbsb2cbajedf2.canadacentral-01.azurewebsites.net/health` returns HTTP 200 after an API deployment.
- Verify SQL migration history and test an authenticated attachment upload, download and portrait update. `/health` alone does not check Blob access.
- Verify cross-clinic access is denied with integration tests.
- Confirm authenticated requests succeed and unauthenticated requests return HTTP 401.
- Confirm backups, alert rules, and restore procedures.
- Confirm no patient, guardian, identity, token, or prescription details are written to telemetry.