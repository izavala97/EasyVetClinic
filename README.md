# EasyVetClinic

EasyVetClinic is a multi-tenant veterinary clinic application with clinical records, scheduling, printable prescriptions and forms, inventory, and checkout. Boarding operations are not yet implemented.

## Repository Structure

| Directory | Responsibility |
| --- | --- |
| [WebAPI](WebAPI) | ASP.NET Core .NET 10 REST API. |
| [WebClient](WebClient) | React, TypeScript, and Vite web application. |
| [.azure](.azure) | Azure deployment planning and future infrastructure configuration. |

`WebAPI/` directly contains `WebAPI.csproj`; there is no redundant nested API project directory.

## Language Convention

All repository documentation and technical artifacts are written in English. Source code, API contracts, infrastructure, database schemas, tables, columns, indexes, migrations, and identifiers must use English names. User-facing clinic content may be localized later through the web client.

## Current Implementation

The first workflow redesign connects clinical consultations to persisted billing accounts, product/service catalogs, explicit inventory fulfillment, and checkout. Catalog items can be maintained and archived through the application. Payments and physical stock movements are separate: prescribing or collecting payment does not consume inventory. Checkout supports partial payments, multiple methods, and printable receipts.

Patient intake can create a guardian and patient together. Patient records expose structured weights and vaccination history, linked contacts, and primary-guardian selection. Scheduling supports clinician-specific overlapping-interval checks, visit duration, check-in/cancellation/no-show status, clinic-local time zones, and linked consultations. Finalized clinical records are retained; corrections use attributed amendments instead of overwriting or deleting history.

Clinic profile settings are organized into General settings, Branding, Clinician credentials, Document templates, and WhatsApp Business. Administrators maintain shared consent clauses that are read-only in document drafts. The optional Meta Cloud API integration queues prescription PDFs and appointment messages for all authorized linked guardians, once per phone number. It is disabled by default and requires server credentials, approved Meta templates, a verified webhook, and recorded guardian permission. See [WhatsApp setup](DEPLOYMENT.MD#whatsapp-business-meta-cloud-api) and [daily workflows](docs/WORKFLOWS.md#clinic-document-templates-and-whatsapp).

SQLite and SQL Server use additive EF Core migrations. This implementation does not reset existing databases or seed operational data. Read [Clinical and commercial workflows](docs/WORKFLOWS.md) for state transitions, permissions, and first-release boundaries.

The Azure App Service API and Azure Static Web App deployment resources are configured through GitHub Actions. The API uses SQLite locally, with a separate SQL Server EF Core migration set for production. Entra External ID browser sign-in, owner-only clinic registration, clinic staff administration, and manual subscription suspension are implemented. New patient photos and PDFs use private local files in development and Azure Blob Storage in production. Signed PDF generation, attachment scanning, automatic billing integration, and complete operational modules remain before production go-live. See [DEPLOYMENT.MD](DEPLOYMENT.MD) for the Azure configuration checklist.

## Clinic onboarding and administration

- **Platform owner:** a server-configured Entra object ID, independent of clinic memberships. Only this identity can register clinics, list all clinics, suspend/restore clinic access, and open any clinic workspace for support. Clinic roles cannot grant platform ownership.
- **Clinic administrator:** manages only their selected clinic's profile, invitations, and members. Can assign `ClinicAdmin`, `Veterinarian`, or `Staff`, change roles, or deactivate/reactivate members. The last active clinic administrator cannot be removed or demoted.
- **Veterinarian:** records care, uploads patient files, issues prescriptions, adds charges and collects payments. Only this clinic role can be scheduled as a clinician.
- **Reception (`Staff`):** manages intake, scheduling and checkout. Reception and clinic administrators can read clinical records and download files but cannot edit care. Before upgrading, ensure each clinic has an active veterinarian and reassign upcoming visits previously scheduled with an administrator.
- **Invitation flow:** the owner registers a clinic, opens its support workspace, and invites its first administrator from **Clinic administration**. That administrator subsequently invites staff. Invitations are single-use, expire after seven days, and can be revoked. The link is shown only when created and must be shared manually; no email service is configured. Recipients sign in with the invited, verified email address and explicitly accept.
- **Unassigned users:** see an access-required screen with their Entra object ID for owner configuration, not clinic registration.
- **Multiple clinics:** select an authorized clinic in the sidebar. Selection is retained in tab-scoped session storage across refresh and checked by the API on every operational request. Unsaved clinical changes are guarded before leaving or switching workspaces.
- **Suspension:** manually suspend a clinic with a reason from **Platform administration**. Members lose all operational API access on their next request, including staff administration and invitation acceptance. Data and memberships are retained. The platform owner retains support access. No payment-provider webhook or automatic subscription calculation is implemented.
- Administrative changes and owner support requests are logged without invitation tokens. Invitation tokens are stored hashed in the database and kept out of URL query strings.

Production owner access is disabled until `PlatformAdministration__OwnerObjectId` is configured. The intended owner is `maizorin@hotmail.es`; email alone never grants ownership. Local development configures `local-developer` as owner; never use Development authentication in production.

## Run Locally

Run one command from the repository root:

```powershell
.\scripts\start-dev.ps1
```

The script starts the API at `http://localhost:5120` and the client at `http://localhost:5173`. When the API starts in the Development environment, it automatically applies the EF Core migrations and creates `WebAPI/easyvetclinic.db` if it does not exist. The local client uses the API's development identity and does not require Microsoft Entra or `VITE_ENTRA_*` values.

Local uploads default to `%LOCALAPPDATA%\EasyVetClinic\PatientFiles` on Windows. Set `PatientStorage__Directory` to an absolute private directory to override it. Do not put patient files in the repository or a publicly served directory. No Azure account is required for local development.

To create an empty development database (does not delete external files):

```powershell
.\scripts\start-dev.ps1 -ResetDatabase
```

An empty database starts in **Platform administration** for the configured local owner. Register a clinic, open its workspace, and invite its administrator. Development authentication supplies a local identity, so this can be tested without a production Entra sign-in. To test invitation acceptance locally, configure `DevelopmentIdentity__ObjectId` and `DevelopmentIdentity__Email` for a different local identity and restart the API. Production provisioning is described in [DEPLOYMENT.MD](DEPLOYMENT.MD).

The SQLite database and its companion files are ignored by Git. EF Core creates and updates it automatically at API startup; no manual SQL script is needed. Use the `ClinicDatabase` connection string in [WebAPI/appsettings.json](WebAPI/appsettings.json) to point the application to a different local SQLite file.

## Verification

```powershell
dotnet build EasyVetClinic.slnx

Set-Location WebClient
npm run build
npm run lint
npm test
```

API integration checks (PowerShell 7, isolated temporary SQLite databases, no production data):

```powershell
.\scripts\test-administration.ps1
.\scripts\test-clinical-workflow.ps1
.\scripts\test-commerce.ps1
```

The PowerShell scripts orchestrate real HTTP requests against isolated API processes and stop them during cleanup. The clinical script also runs .NET communication checks against an in-memory database and fake Meta HTTP transport; no external messages are sent. The commerce script also runs a .NET populated-database upgrade check. Client tests use Node's built-in test runner. These are not a substitute for tests against Azure SQL, Blob Storage, or a real Meta test number.

Both release workflows require verification before publishing. Use a feature branch and review [the deployment checklist](DEPLOYMENT.MD) before merging to `main`. The production API requires `PatientStorage__ContainerUri`; missing configuration prevents startup.
