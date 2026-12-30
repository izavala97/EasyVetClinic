# EasyVetClinic Web API

The EasyVetClinic REST API is built with ASP.NET Core on .NET 10. The project file is `WebAPI.csproj`; source-code namespaces use `EasyVetClinic.Api`.

See [development and verification](../docs/development.md), [architecture and compatibility](../docs/architecture.md), and [Azure deployment](../docs/DEPLOYMENT.md).

Clinic administrators can include `logoContent` (base64 JPEG or PNG, up to 2 MB decoded, without a data URL prefix) in `PUT /api/clinic`. The response contains a private `logoUrl` served by `GET /api/clinic/logo/{id}` for authorized clinic members. For subsequent edits, omit `logoContent` and send the current `logoUrl` to retain the logo, an empty string to remove it, or an HTTPS URL to use an externally hosted logo.

## Run

From the repository root, use the shared development launcher:

```powershell
.\scripts\start-dev.ps1
```

To run the API by itself:

```powershell
dotnet run --launch-profile http
```

The API listens at `http://localhost:5120` in the HTTP development profile.

## Local Database

The Development environment uses SQLite. On application startup, EF Core applies any pending migrations and creates `easyvetclinic.db` in the `WebAPI` directory. No sample clinic, user, patient, guardian, appointment, consultation, inventory, or sale data is seeded.

To reset it to an empty schema, stop the API and run this command from the repository root:

```powershell
.\scripts\start-dev.ps1 -ResetDatabase
```

The `ClinicDatabase` connection string and `Database:Provider` are configured in [appsettings.json](appsettings.json). Local development defaults to `Sqlite`. EF Core creates and updates the SQLite file automatically when the API starts.

## Migrations

The provider-specific migration paths are intentional:

- `Data/Migrations/` contains SQLite migrations for local development. `ClinicDbContextFactory` ensures `dotnet ef` commands targeting `ClinicDbContext` use SQLite.
- `Data/SqlServerMigrations/` contains SQL Server migrations for Azure SQL production.
- The API applies pending EF Core migrations at startup for both providers. Pending schema changes require DDL permissions. Review the [Azure SQL release steps](../docs/DEPLOYMENT.md#azure-sql-database) before deployment.
- Outside Development, configure `PatientStorage__ContainerUri` and the App Service managed identity before startup. See [storage setup](../docs/DEPLOYMENT.md#storage-and-secrets). In Development, uploads default to a private directory under local application data.

Create a local SQLite migration after changing the EF model:

```powershell
dotnet ef migrations add <MigrationName> --context ClinicDbContext --output-dir Data/Migrations
```

Generate the SQL Server deployment script from its EF Core migrations when preparing a release:

```powershell
dotnet ef migrations script --context SqlServerClinicDbContext --idempotent --output "$env:TEMP\EasyVetClinic.sql"
```

## Current Endpoints

| Method | Route | Description |
| --- | --- | --- |
| `GET` | `/health` | API health status. |
| `GET` | `/api/me` | Identity, platform ownership, selected clinic, and active memberships including suspension status. |
| `POST` | `/api/onboarding/clinic` | Register a clinic; configured platform owner only. |
| `GET` | `/api/platform/clinics` | List all clinics, active user counts, and suspension reasons; owner only. |
| `PUT` | `/api/platform/clinics/{clinicId}/access` | Suspend/restore a clinic; owner only. |
| `GET` | `/api/clinic/users` | List members of the selected clinic; clinic administrator or owner. |
| `PUT` | `/api/clinic/users/{userId}` | Update a clinic role or active status; protects the last active administrator. |
| `GET`, `POST` | `/api/clinic/invitations` | List or create seven-day, single-use invitations; clinic administrator or owner. |
| `DELETE` | `/api/clinic/invitations/{invitationId}` | Revoke an invitation in the selected clinic. |
| `POST` | `/api/invitations/accept` | Request access or check approval for the authenticated applicant; never grants access by itself. |
| `POST` | `/api/clinic/invitations/{invitationId}/approve` | Approve a pending applicant by account ID; clinic administrator or owner. |
| `GET` | `/api/dashboard` | Active clinic dashboard summary. |
| `GET` | `/api/operations/today` | Active care, pending accounts, low stock, and balances grouped by currency. |
| `GET` | `/api/operations/summary?from=&to=` | Clinic-local period totals by currency. Defaults to today. |
| `GET` | `/api/patients?query=` | Search patients by pet, guardian, or phone number. |
| `GET` | `/api/patients/{patientId}` | Retrieve a patient summary. |
| `POST`, `PUT` | `/api/patients`, `/api/patients/{patientId}` | Register or update a patient. A known `dateOfBirth` and an `estimatedAgeMonths` value are mutually exclusive. On update, set `updateEstimatedAge` to `true` to replace or clear the estimate; omitting it preserves the estimate. The server records the clinic-local reference date. |
| `GET`, `POST` | `/api/patients/{patientId}/files` | List metadata or upload a multipart `file` (JPEG, PNG or PDF, 10 MiB maximum). Upload requires a veterinarian or clinic administrator. |
| `POST` | `/api/patients/{patientId}/portrait` | Upload a JPEG or PNG profile photo (250 KiB maximum); available to clinic members, including reception. The browser crops and encodes new portraits as JPEG at up to 1024 x 1024 pixels before uploading. |
| `GET` | `/api/patients/{patientId}/files/{id}` | Download an attachment from the selected clinic without caching. |
| `PUT` | `/api/patients/{patientId}/files/{id}/portrait` | Select a patient image as the profile photo; veterinarian only among clinic members. |
| `PUT` | `/api/patients/{patientId}/files/{id}/name` | Rename a photo with `{"name":"Left paw"}`. The extension is preserved. A blank name resets to the UTC upload date, also the default for the optional multipart `photoName`. Veterinarian only among clinic members. |
| `DELETE` | `/api/patients/{patientId}/files/{id}` | Delete a photo and clear its matching portrait; veterinarian only among clinic members. Existing note references remain in the clinical record. |
| `GET` | `/api/appointments?date=` | Retrieve appointments for a day; use `year` and `month` for a calendar month. |
| `POST` | `/api/appointments` | Create a clinician-specific visit with duration and clinic-local time; overlapping intervals return `409 Conflict`. |
| `PUT` | `/api/appointments/{appointmentId}` | Update appointment lifecycle and scheduling using its expected version. |
| `GET`, `POST`, `PUT`, `DELETE` | `/api/catalog/products`, `/api/catalog/services` | Clinic-scoped catalogs; DELETE archives an item and preserves historical charges. |
| `GET`, `POST` | `/api/billing/accounts` | Find or create walk-in / consultation-linked accounts. `includePending=true` augments the latest 200 with older draft, open and closed-but-undispensed accounts. |
| `POST`, `PUT`, `DELETE` | `/api/billing/accounts/{id}/lines` | Draft charge entries with server-side prices and expected versions; PUT/DELETE include the line ID. |
| `POST` | `/api/billing/accounts/{id}/open` | Lock current charges and open collection. A nonempty zero-total account closes as `NoCharge` without a payment. |
| `POST` | `/api/billing/accounts/{id}/payments` | Record partial/full payment independently of stock fulfillment. |
| `POST` | `/api/billing/accounts/{id}/fulfill` | Explicitly record physical product fulfillment. |
| `POST` | `/api/billing/accounts/{id}/refunds` | Administrator-only refunds without automatic restocking. |
| `POST` | `/api/billing/accounts/{id}/void` | Clinic administrators and veterinarians can discard Draft/Open accounts with a required reason and expected version. History and payments are retained; no automatic refund or restocking. |
| `GET` | `/api/inventory`, `/api/inventory/movements` | Stock balances and movement history. |
| `POST` | `/api/inventory/adjustments` | `quantityChange`, `productId`, `reason`, `idempotencyKey`, optional `movementType` (`Receive` or `Adjustment`) and `expectedVersion`. Omitting type retains the legacy sign-based classification. A stale product version returns 409. |
| `POST` | `/api/patients/{patientId}/consultations` | Create an in-progress consultation. |
| `PUT` | `/api/consultations/{id}` | Save, complete or correct clinical care using an expected version. Clinic administrators can correct completed records. |
| `GET`, `PUT`, `DELETE` | `/api/consultations/{id}/draft` | Retrieve, version-check, save, rebase or delete the current user's private consultation draft. Incomplete medication fields are allowed in drafts. Publishing with `expectedDraftVersion` atomically removes the matching draft. |
| `GET` | `/api/prescription-suggestions` | Suggest medication names and matching concentrations from the selected clinic's prescription history. |
| `POST` | `/api/consultations/{id}/cancel` | Cancel an in-progress consultation while retaining its clinical record. |
| `GET`, `POST` | `/api/patients/{id}/weights`, `/api/patients/{id}/vaccinations` | Vaccinations store `vaccineName`, optional `brand` (up to 200 characters each), `lotNumber`, `administeredOn`, optional `nextDueOn` and `veterinarianName`. Recording is not billing or dispensing. |
| `GET` | `/api/clinicians` | Active clinicians available for care and scheduling. |
| `PUT` | `/api/clinicians/{objectId}/credentials` | A clinic administrator or the veterinarian themself updates `professionalTitles`, `licenseNumber`, `professionalName` (200 characters) and `professionalPhone` (50 characters), snapshotted when care starts. Omit name or phone to preserve it; send an empty string to clear it. |
| `GET` | `/api/patients/{patientId}/documents/{documentType}` | Prepare a clinical document draft. |
| `GET` | `/api/clinic/document-templates` | Read nine clinic-wide templates; all clinic members. |
| `PUT` | `/api/clinic/document-templates/{documentType}` | Save approved clauses with `expectedVersion`; administrator only. |
| `GET`, `POST` | `/api/patients/{patientId}/consents` | Clinic-scoped summary history or issue a new document (`201`). POST takes `{id, content}`; retry the same UUID and body for `200`, not a new version. |
| `GET` | `/api/patients/{patientId}/consents/{id}` | Read the verified snapshot and SHA-256 fingerprint. An integrity mismatch blocks viewing with `409`. No edit or delete endpoint. |
| `GET`, `PUT` | `/api/clinic/whatsapp` | Read connection status without credentials; only administrators can update settings. |
| `GET`, `PUT` | `/api/guardians/{id}/whatsapp` | Read or record an international number, explicit permission, and supporting evidence. |
| `GET` | `/api/patients/{id}/whatsapp-recipients` | Review all linked guardians, including excluded contacts. |
| `POST` | `/api/consultations/{id}/whatsapp-prescription` | Multipart PDF (5 MiB maximum) and `expectedVersion`; returns `202 Accepted` and a delivery-history location. Requires a finalized prescription and authorized recipients. |
| `GET` | `/api/clinic/whatsapp/deliveries?consultationId=` | Latest 100 clinic-scoped delivery records, optionally filtered by consultation. |
| `POST` | `/api/clinic/whatsapp/deliveries/{id}/retry?confirmedNotDelivered=true` | Administrator-only retry of Failed/Unknown records after independent reconciliation. |
| `GET`, `POST` | `/api/whatsapp/webhook` | Meta subscription verification and HMAC-SHA256-verified statuses/opt-outs; no browser bearer token. |

The consultation's `prescriptionLastUpdatedAt` is the last successful clinical save, or `null` when unavailable. The `RemoveClinicalAmendments` migrations permanently delete existing amendments; rolling back recreates an empty table, not its data. Back up the database before applying them.

`documentType` supports `health-certificate`, `surgical-consent`, and `boarding-contract`.

The seven issuable forms (`hospitalization`, `surgical-consent`, `grooming`, `euthanasia`, `boarding-contract`, `discharge`, `privacy-policy`) use the same [field definitions and bilingual defaults](../WebClient/src/consentForms.json) embedded at API build time. The other two templates, `medical-report` and `health-certificate`, are not covered by this archive.

Send the [consent content](Models/ConsentModels.cs) reviewed by the signer (maximum 1 MiB). The API checks the patient, linked guardian, form fields, dates, template revision and exact clinic or generic wording. Signatures contain ordered strokes of alternating integer x/y coordinates in a 600 by 180 area. An acknowledged privacy notice requires guardian ink only; other electronic consents require both marks. A paper issue has neither. Records store the authenticated actor separately from the displayed representative. See [signing and reprinting](../docs/WORKFLOWS.md#signing-and-reprinting) for limits.

## Optional WhatsApp delivery

Follow [Meta Cloud API setup](../docs/whatsapp.md#meta-setup) before enabling a clinic. Tokens are server-only and scoped through `WhatsApp:Clinics:<clinic-id>:AccessToken`. The UI never reads or submits them. No Meta registration, phone migration, template approval, or live credential validation is performed automatically.

For local development only, set `WhatsApp__Mode=Simulated` before starting the API. Configure the clinic's number ID/template names in **Clinic profile > WhatsApp Business**, enable the required features, and record guardian permission. Simulated jobs exercise the private PDF store and queue, ending in `Simulated`, never `Delivered`. Startup rejects this mode outside Development.

Prescription uploads require a `.pdf` filename and PDF signature. The PDF is generated in the authenticated browser and stored privately; the server does not reconstruct, digitally sign, or verify its clinical contents. It does not expose a public download link. The worker polls every 15 seconds and must remain running for reminders. Only verified Meta callbacks establish Delivered/Read; uncertain submissions are not automatically resent. See [queue semantics](../docs/WORKFLOWS.md#clinic-document-templates-and-whatsapp).

## Technical Conventions

- Source code, DTOs, models, endpoints, and HTTP contracts use English.
- Future Azure SQL tables, columns, keys, migrations, and indexes use English.
- Every tenant-owned operational entity includes `ClinicId`.

## Current State

The API uses EF Core with SQLite for local development and a separate SQL Server migration history for production. Production validates Entra External ID bearer tokens. Clinic identity is resolved from the `oid` claim and active `ClinicUsers` memberships; suspended clinics deny member operational access. Only the configured `PlatformAdministration:OwnerObjectId` can register clinics and select arbitrary clinic workspaces for support. It is empty by default in production; local Development configures `local-developer` as owner. Owner support access and administrative mutations are logged.

Invitations retain only a hash of the token and cannot grant platform ownership. An authenticated applicant requests access; an administrator independently verifies the applicant's tenant-specific account ID before approving it. Email and display name are unverified labels, not authorization evidence. The application does not send email or create identity-provider accounts. See [administration](../docs/administration.md) for the approval procedure.

Catalog and inventory administration are available through the application. Legacy sales remain historical records; new commercial workflows must use billing accounts rather than bypassing the inventory ledger.

`GET /api/clinic` includes `language`, defaulting to `en` for new and migrated clinics. Clinic administrators and the platform owner can persist `en` or `es` through `PUT /api/clinic`; unsupported codes are rejected and omitted/null values preserve the current preference. This clinic-wide setting controls client localization, not stored clinical text or identity-provider screens.

`GET /api/clinic` returns the optional `description` used in document headers. `PUT /api/clinic` accepts up to 250 characters. Omit the field to keep the existing value or send an empty string to remove it.

`GET /api/clinic` also returns `theme`. The same profile permissions apply to `PUT /api/clinic`. Supported values are `forest` (default), `rose`, `ocean`, `lavender`, and `terracotta`. Omitted or null values preserve the current theme. The `AddClinicTheme` migrations add the setting to existing SQLite and SQL Server clinics.

Clinic profiles expose `defaultCountry`, `addressCountry`, `addressState`, `addressNeighborhood`, and `addressPostalCode`; country values are uppercase region codes such as `MX`. Administrators can update them, while omitted values preserve existing settings. New clinics default to Mexico. Guardian create/update accepts the same structured address fields and `phoneCountry`. Creating without these fields uses the clinic default but leaves `phoneCountryConfirmed` false; explicitly saving `phoneCountry` confirms the shared country for both national phone numbers. Existing phone digits and address text are never automatically rewritten. Migration assigns Mexico to existing records while leaving phone countries unconfirmed. Verify legacy numbers before international dialing.

See [Clinical and commercial workflows](../docs/WORKFLOWS.md) for additive migrations, concurrency, verification commands, and first-release limitations.