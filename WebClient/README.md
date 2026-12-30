# EasyVetClinic Web Client

The EasyVetClinic administrative web application is built with React, TypeScript, Vite, and Lucide icons.

See [development and verification](../docs/development.md), [architecture](../docs/architecture.md) and [clinical workflows](../docs/WORKFLOWS.md).

## Scripts

```powershell
npm ci
npm run dev
npm run build
npm run lint
npm test
```

### Shared styles

Define palettes in `src/themes.ts`. Use `primary` for navigation and selected tabs, `accent` for actions and links, and neutral surfaces for content. Both theme colors must support white text at 4.5:1 contrast or better. Use the shared text, border, disabled, hover and spacing variables in `src/index.css` rather than per-screen colors. Use `panel` for cards and `primary-action`, `secondary-action` or `icon-button` for actions. Reserve warning and danger colors for operational states.

### Four-role browser test

The shared [verification workflow](../.github/workflows/verify.yml) runs this test in Edge on Windows after the client unit tests. Both Azure deployments require it to pass.

Run `dotnet build ..\WebAPI\WebAPI.csproj` from `WebClient`, then `npm run test:roles`. The test uses an installed Microsoft Edge browser by default (set `EASYVET_BROWSER=chrome` for Chrome), a temporary Vite server, and four local development API processes sharing a disposable SQLite database and local file directory. It tests invitations, registration, appointments, clinical care, photos, documents, checkout and suspension. `npm run test:auth` checks returning sessions and retry behavior using a simulated identity provider. No running app or Entra sign-in is required. `npm test` runs the separate Node unit suite without a browser.

`npm run test:printing` checks compact prescription height and Letter/A4 page counts in English and Spanish using synthetic patient data. Three medications must use at most 75% of printable Letter height, six must fit on one page, and longer lists must paginate without clipping.

During development, Vite proxies `/api` and `/health` to `http://localhost:5120`. Start the API from `../WebAPI` before launching the client. The Vite development server uses the API's local development identity, so no Microsoft Entra or `VITE_ENTRA_*` configuration is required to test the local app. Production builds require the Entra variables documented in [.env.example](.env.example).

## Current Experience

- Today workspace with active care, pending accounts, balances by currency, low-stock counts, and clinic-local appointments.
- Patient search by patient name, guardian name, or phone number, plus multiple linked guardians per patient.
- Monthly and daily scheduling with clinician-specific interval conflict prevention, visit duration, clinic time zones, and appointment-to-consultation linkage.
- Combined patient/guardian intake, primary-contact selection, weight and vaccination histories.
- Version-checked consultation autosave, user-specific incomplete drafts, unsaved-change guards, completion, cancellation, and direct corrections to completed records with a last-saved timestamp.
- Optional estimated patient ages with a reference date, editable medication suggestions, and temporary save confirmations.
- Shared clinic prescription layout with HTTPS branding, clinic-local date, clinician credentials and a handwritten signature line.
- Patient-specific history search, authenticated photo previews, profile photos, PDF downloads and role-based clinical controls.

### Clinical workflow

- In consultation editors, choose **Link file** (paperclip) to insert an existing patient PDF or image by name. Save the consultation to keep the reference. Selecting the link downloads the attachment using the current clinic session; it is not a public URL.
- Choose **Take photo** to request the rear camera or **Choose from gallery** to open the device picker. Camera capture depends on browser and device support; desktop browsers may open a file chooser instead. Under **Files**, choose **Add file** to select a PDF, JPEG or PNG up to 10 MiB.
- Under **Clinic profile > Clinic theme**, choose one of five palettes and save. The palette applies to the workspace and printed documents, including receipts. Existing sessions pick up another administrator's changes on reload or clinic switch. Enable color printing for full branding.

- Select **Insert photo** in a clinical editor to pick an existing patient photo or preview, name and save a new one. **Save and insert photo** stores the photo under **Files** immediately. Save the consultation to persist the private `![caption](photo:UUID)` reference. Opening an existing photo under **Files** lets you rename it. Deletion leaves an unavailable-image marker.
- Open an attachment under **Files** to view it in a dialog. Photos have previous/next controls; veterinarians and clinic administrators can edit a photo's name and description or delete any attachment. Reception can view and download files but cannot modify or delete them. Deleting a linked file makes its clinical note links unavailable.
- Enter home care instructions, medication directions, or both, then choose **Print prescription** to save and print without completing care. Alternatively, choose **Complete care and print prescription** and confirm finalization. Only diagnosis, medication and home care fields (including their photos) appear alongside the patient and provider details. Chief complaint and clinical notes are excluded. Payment is independent.
- Open **Medical report** on a completed consultation to review the patient, clinical narrative, medications and clinician credentials. Review edits and print or save as PDF.
- In **Documents** or **Files > Clinical forms**, select a consent, contract or privacy notice. Complete the fields, then choose **Review and sign** or **Print document** for a paper copy. Only issued versions are archived; a reprint does not create another version. Review the [signature workflow and legal limits](../docs/WORKFLOWS.md#signing-and-reprinting).
- Open **Files > Clinical forms > Health certificate** on the patient or select a patient under **Documents**. Check the prefilled information, enter travel and preventive details, and review the declaration before printing. Only clinical users can confirm the declaration. Sign by hand. Changes are local to the draft and do not update records or create a saved certificate.
- Daily patient lookup and an in-visit workspace for notes, previous visits, care, attachments and charges.
- Clinic-specific product/service catalog administration and persistent consultation charge sheets.
- Checkout by catalog, favorites or exact SKU, with partial/split payments, outstanding deliveries, receipts and administrator refunds and sales summaries.
- Inventory filters and physical counts with projected stock, version checks and direct links to related accounts.

## Conventions

Components, types, properties, API clients, and other technical identifiers use English. The interface supports English and Spanish, selected under **Clinic profile > Language** and saved per clinic. Existing and newly created clinics default to English. The preference applies to all members and is loaded again on clinic switching and reload.

Localization uses `useTranslation` and English source-text keys, with Spanish resources in `src/locales/es.ts`. Use complete messages with `{{variable}}` interpolation and `_one` / `_other` plural variants rather than concatenating translated fragments. `src/format.ts` formats dates and currency with the clinic language; ISO form values, time-zone calculations, currency codes, and API enum values remain unchanged. Translate option labels, never their submitted values. User names, catalog content, clinical notes, and other entered text are not translated. Unknown service diagnostics remain visible verbatim rather than being hidden.

To add a language, add its resource dictionary and register its code in `src/i18n.ts`, the API's clinic language validation, and the client `ClinicProfile` language type. No database redesign is required. Keep translations and interpolation coverage verified with `npm test`. Hosted Entra authentication screens are configured separately in Entra; this clinic setting does not change them.

Form controls inside `panel` containers share label spacing, input styles, and visible keyboard focus. Use `workflow-controls` for equivalent controls outside a panel and `clinical-entry-form` for vertically spaced clinical forms. Guardian intake search starts at two characters, shows at most five matches in a bounded `guardian-options` list, and keeps selected contacts visible separately. `patient-options` is reserved for the positioned patient-combobox popup.

The client uses MSAL and bearer tokens in production. Local development uses the API development authentication handler so that clinic workflows can be tested without contacting Microsoft Entra.
- Platform-owner administration for registering clinics, opening support workspaces, and manually suspending/restoring subscription access.
- Clinic-admin staff management, role changes, deactivation/reactivation, and manually shared invitation links.
- Signed-in invitation acceptance, explicit access-required/suspended screens, and authorized clinic selection in the sidebar.
- The access-required screen shows the signed-in Entra object ID for owner configuration; see [deployment setup](../docs/DEPLOYMENT.md#initial-access-setup).

See [Clinical and commercial workflows](../docs/WORKFLOWS.md) for lifecycle distinctions and deferred features. Completing care is independent of payment; prescribing and collecting payment do not reduce stock.
