# Development and verification

## Prerequisites and startup

Install the .NET 10 SDK, Node.js 24, npm and PowerShell 7 (`pwsh`). From the repository root:

```powershell
.\scripts\start-dev.ps1
```

The API listens at `http://localhost:5120`; the client runs at `http://localhost:5173`. The script starts both. No Azure account, Microsoft Entra configuration or `VITE_ENTRA_*` variables are needed for local development. The client uses the API's development identity. See the [API](../WebAPI/README.md) and [client](../WebClient/README.md) entry points for separate startup.

## Local database and storage

The API automatically applies SQLite EF Core migrations at startup and creates `WebAPI/easyvetclinic.db` if needed. No clinic, user, patient, guardian, appointment, consultation, inventory or sale data is seeded. The database and companion files are ignored by Git. The `ClinicDatabase` connection string and `Database:Provider` are configured in [appsettings.json](../WebAPI/appsettings.json); local development defaults to `Sqlite`.

To reset to an empty development schema (this does not delete external uploads):

```powershell
.\scripts\start-dev.ps1 -ResetDatabase
```

An empty database starts in **Platform administration** for the configured local owner. Register a clinic, open its workspace and invite its administrator. To test invitation acceptance locally, configure `DevelopmentIdentity__ObjectId` and `DevelopmentIdentity__Email` for a different identity and restart the API. See [administration](administration.md) for approval steps.

Local uploads default to `%LOCALAPPDATA%\EasyVetClinic\PatientFiles` on Windows. Set `PatientStorage__Directory` to an absolute private directory to override it. Do not put patient files in the repository or a publicly served directory. In Development, setting `PatientStorage__ContainerUri` opts into Azure Blob Storage via `DefaultAzureCredential`; omit it for local files.

## Migrations

SQLite migrations live in `WebAPI/Data/Migrations`; SQL Server migrations live in `WebAPI/Data/SqlServerMigrations`. Both sets are intentional and must be retained. The API applies pending migrations at startup for either provider; production requires appropriate SQL permissions.

From `WebAPI`:

```powershell
dotnet ef migrations add <MigrationName> --context ClinicDbContext --output-dir Data/Migrations
dotnet ef migrations script --context SqlServerClinicDbContext --idempotent --output "$env:TEMP\EasyVetClinic.sql"
```

Review generated SQL against a test copy and take a restorable backup before upgrading a deployed database. SQLite schema rebuilds are not guaranteed to be transactionally recoverable after interruption. See [Azure SQL release steps](DEPLOYMENT.md#azure-sql-database).

## Verification

From the repository root:

```powershell
dotnet build EasyVetClinic.slnx
Set-Location WebClient
npm run build
npm run lint
npm test
npm run test:auth
npm run test:roles
```

The browser test uses an installed Edge browser by default (`EASYVET_BROWSER=chrome` selects Chrome), a temporary Vite server and disposable API processes. It verifies four roles, including invitations, clinical care, files, documents, checkout and suspension. It does not require running servers or an Entra sign-in.

The authentication browser tests also exercise the real MSAL library with a simulated identity endpoint: an expired session returns `login_required` through the root redirect bridge, triggers interactive sign-in, and full redirects return to the original route. No real accounts or identity-provider requests are used. Separate provider tests cover transient API failures without discarding unsaved clinical notes.

Run the API checks from the root (PowerShell 7; isolated temporary databases and files):

```powershell
.\scripts\test-administration.ps1
.\scripts\test-clinical-workflow.ps1
.\scripts\test-commerce.ps1
```

Run .NET builds and API scripts sequentially to avoid parallel output-file collisions. The clinical script also runs in-memory communication checks with fake Meta transport; no external messages are sent. It covers all nine template types, isolated consent history, idempotency, stale wording, ink validation and verification after a template change. The commerce script runs a populated SQLite upgrade regression. These checks do not substitute for real Azure SQL/Blob Storage or Meta recipient verification. Both deployment workflows run [verification](../.github/workflows/verify.yml) before publishing.

For focused workflow checks, run these independently (from the repository root). `CommunicationCheck` runs pure .NET rules for weight summaries, balances, signature requirements and reminder eligibility before the in-memory tests. The client suite covers count corrections, checkout queues, SKU matching and consent editing.

```powershell
dotnet run --project scripts\CommunicationCheck
Set-Location WebClient
node --experimental-strip-types --test tests\commerce.test.mjs tests\documentTemplates.test.mjs
npm run test:printing
```

The client unit tests cover generic fallback and rich-text round trips for each document in English and Spanish, preservation of saved clinic wording across languages, and explicit failure for unsupported types. The Edge printing tests also verify that restoring a generic template requires confirmation and an explicit save before it affects future drafts. They parse the actual generated PDFs with the development-only PDF.js dependency to verify a `current / total` counter on every page, absence of generic-template editor notices, compact consent pagination and preservation of longer text.
