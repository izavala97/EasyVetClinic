# EasyVetClinic

EasyVetClinic is a multi-tenant web application for veterinary clinics. Each clinic has its own patients, staff, clinical records, catalog, inventory and billing. Boarding operations are not implemented.

## What it does

- Patient and guardian intake, linked contacts, allergies, weight/vaccination history and private attachments.
- Clinician-specific scheduling, editable consultations and printable prescriptions.
- Bilingual consent forms, boarding terms and privacy notices with on-screen signatures, version history and reprints.
- Product/service catalogs, SKU checkout, partial or split payments, refund records, sales summaries, physical counts and explicit stock fulfillment.
- Clinic administration, invitations, role-based access and optional WhatsApp Business messaging.

The interface supports English and Spanish per clinic. Technical identifiers and repository documentation use English. See [workflows and limitations](docs/WORKFLOWS.md) for behavior and deferred features.

## Quick start

Prerequisites: .NET 10 SDK, Node.js 24, npm and PowerShell 7. From the repository root:

```powershell
.\scripts\start-dev.ps1
```

The API runs at `http://localhost:5120` and the web client at `http://localhost:5173`. Local development uses SQLite and a local identity; no Azure account is required. See [development and verification](docs/development.md) for first-time setup, reset behavior and tests.

## Documentation

| Guide | Contents |
| --- | --- |
| [Documentation index](docs/README.md) | Find the guide for your task. |
| [Development and verification](docs/development.md) | Setup, database, migrations, tests and troubleshooting. |
| [Architecture and compatibility](docs/architecture.md) | Projects, data, authentication and legacy contracts. |
| [Administration and access](docs/administration.md) | Platform owner, clinic roles, invitations and suspension. |
| [Clinical and commercial workflows](docs/WORKFLOWS.md) | Daily operation, state transitions and deferred features. |
| [Azure deployment](docs/DEPLOYMENT.md) | GitHub Actions, Azure SQL, storage and go-live checklist. |
| [Azure infrastructure](docs/infrastructure.md) | Bicep entry point, parameters and safe deployment commands. |
| [WhatsApp Business](docs/whatsapp.md) | Meta setup, templates, consent, webhook and delivery. |

The [API](WebAPI/README.md) and [web client](WebClient/README.md) have project-specific entry points. The [deployment documentation](docs/DEPLOYMENT.md) describes expected Azure targets, not proof of deployed configuration.
