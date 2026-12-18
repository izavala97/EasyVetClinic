# Architecture and compatibility

## Projects

| Path | Responsibility |
| --- | --- |
| `WebAPI/` | ASP.NET Core .NET 10 REST API; `WebAPI.csproj` is directly in this directory. |
| `WebClient/` | React, TypeScript and Vite SPA; npm dependencies and scripts belong here. |
| `scripts/` | Shared startup and isolated API/browser verification helpers. |
| `docs/` | Canonical project, operations and deployment documentation. |
| `.github/workflows/` | Verification and independent API/client release workflows. |
| `infra/` | Bicep entry point and modules for supporting Azure infrastructure; see [infrastructure](infrastructure.md). |

## Data and access

The API uses EF Core with SQLite for local development and a separate SQL Server migration set for production. Operational data is clinic-scoped: tenant-owned entities include `ClinicId`, and operational requests resolve the selected clinic from `X-EasyVet-Clinic-Id` and verify membership and suspension. Only the configured platform owner can select an arbitrary clinic for support. New patient attachments and logos use private local storage or Azure Blob Storage; database metadata is retained. Existing embedded attachments remain readable. See [administration](administration.md) and [deployment](DEPLOYMENT.md).

Development uses a configuration-only identity. Production validates Entra External ID JWT bearer tokens in the API; App Service Easy Auth is disabled. The `oid` claim identifies the user. The browser uses MSAL in production. The clinic's English/Spanish preference is separate from Entra sign-in branding and language.

## Client conventions

Source, API contracts, database identifiers and technical artifacts use English. The interface supports English and Spanish per clinic; entered names, clinical notes and catalog content are not translated. Localization uses English source keys in `WebClient/src/locales/es.ts`, `useTranslation` and `format.ts`. To add a language, update the client dictionary and `ClinicProfile` type plus API clinic-language validation; no schema redesign is required.

## Legacy compatibility

| Surface | Decision | Impact |
| --- | --- | --- |
| `/point-of-sale` | Retained as a route to `CheckoutPage`. | Existing links still work; the current navigation uses `/checkout`. The old page wrapper is removed, not the URL. |
| `GET /api/products` | Retained as a legacy read endpoint; not used by the current client. | Returns the old summary shape. The current catalog API is `/api/catalog/products`. Removing the route would break external callers, if any. |
| `POST /api/sales` | Retained as a deliberate `410 Gone` compatibility guard. | The existing commerce test verifies that legacy checkout cannot mutate stock. New consumers must use `/api/billing/accounts` and separate payment/fulfillment actions. Removing the route would replace the actionable 410 with a generic 404. |
| Historical `Sales`/`SaleLines` tables and migrations | Retained unchanged. | Removing them would affect stored history or migration compatibility; they are not new checkout primitives. |
| Easy Auth handler and old checkout DTOs/client types | Removed as unregistered or unreferenced implementation details. | Production authentication already uses JWT; current checkout uses the billing DTOs and commerce client. No active endpoint or UI depends on these types. |

The cleanup did not retire public legacy URLs or change database history. Consumers of `GET /api/products` should migrate to `/api/catalog/products` before a future deprecation; no evidence of external consumers was available in this repository.
