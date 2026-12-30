# Clinical and commercial workflows

This is the canonical guide to daily workflows, state transitions and deferred features. See [administration](administration.md) for access and invitations, [WhatsApp](whatsapp.md) for provider setup, and [development](development.md) for test commands.

## First release

This release keeps the existing React / ASP.NET Core architecture and introduces one connected workflow:

1. Register the patient and guardian together, or select existing contacts. Optionally take or select a JPEG or PNG profile photo, then adjust the square crop, zoom and position before confirming. New portraits are encoded as JPEG at up to 1024 x 1024 pixels and 250 KiB before uploading. Selecting an existing attachment as a portrait creates an optimized copy without changing the original. Existing photos and clinical attachments are not recompressed.
2. Schedule a clinician-specific visit or start a walk-in consultation.
3. Record clinical notes and prescription directions.
4. Under **Charges**, choose **Create account** if there is no linked account and billing is needed. Add catalog products and services. Viewing a visit does not create a bill.
5. Explicitly administer or dispense supplied products.
6. Complete clinical care independently of payment.
7. Open the billing account for checkout, record payments, and print the receipt.

Reception and clinic administrators can manage intake, scheduling and checkout, upload profile photos, and read clinical records. Clinic administrators and veterinarians can also upload patient attachments. Veterinarians can record allergies, weights, vaccinations and consultations, add charges and collect payments. Clinic administrators can also correct completed consultations; they cannot edit in-progress visits. Clinic administrators manage access, settings, clinician credentials, catalog prices and stock adjustments. Veterinarians can also update their own credentials by selecting their name in the sidebar. Credentials are specific to the selected clinic; existing consultation snapshots remain unchanged. Memberships have one role per clinic. The platform owner retains authorized support access. Suspended clinic members cannot operate these workflows.

## Team invitations

An administrator privately shares an invitation link. The recipient signs in, requests access, and communicates the account ID shown on the invitation screen to the administrator through a separate trusted channel. The administrator compares that ID with the pending request in **Clinic administration**, confirms the verification, and approves access. The recipient returns to the invitation and selects **Check approval**. Neither the invitation email nor the displayed name proves identity. A request grants no access until approved; links expire after seven days and can be revoked.

If the clinic service is temporarily unavailable while verifying an existing session, the current workspace remains open and displays an error with **Retry**. If the service rejects access, the workspace is blocked until verification succeeds.

After the browser is closed or the identity session expires, the app first attempts silent token renewal. If Entra requires sign-in again, it switches to interactive sign-in and returns to the original route, including direct links such as `/patients`. A cached account alone does not mean the identity session is still valid.

## Patient workspace

The patient directory searches across the clinic by patient name, guardian name or phone, and shows up to 50 results per page. Use **Next page** and **Previous page** to browse all matching patients; changing the search starts again on the first page.

Open a patient to review allergies, contact the primary guardian, resume a visit or go to checkout. **History** searches visits by patient ID context rather than matching a pet name across the clinic. **Care** records dated weights and vaccinations. Editing demographics cannot overwrite the weight summary. **Guardians** manages contact links.

Inactive records remain available in the directory. New care and new bookings require reactivation. Review existing appointments separately: they can still be cancelled or marked as no-shows. The reminder worker checks patient activity again before sending appointment messages. Inactivity is not a diagnosis or a recorded death.

Both patient registration and **Edit patient** include an **Age information** selector. Choose **Date of birth** when known, or **Estimated age** to enter years and months; leaving the estimate empty keeps age unknown. Only the selected option is saved. An estimate is recorded with its reference date and advances over time without inventing an exact birth date.

Under **Files**, select one or several JPEG, PNG or PDF files (up to 10 MiB each), then select **Save file** or **Save files**. A single photo can be named before saving; batch photos use their original names. Files are uploaded individually. If a batch stops, already confirmed files remain saved; cancel and refresh to check whether the failed upload was saved before selecting any remaining files again. Veterinarians and clinic administrators can upload general attachments; reception cannot. Select a saved attachment to preview or download it. Veterinarians and clinic administrators can edit the name and description of photos and PDFs in the viewer, then select **Save changes**, or delete the attachment. Enter the name without its extension (up to 195 characters); the original extension, file contents and attachment links are preserved. Descriptions allow up to 1000 characters. A blank PDF name keeps its current name; a blank photo name uses its upload date. Closing the viewer with unsaved edits requires confirmation. Reception can read saved descriptions but cannot edit them. Only veterinarians can use **Use as profile photo**; all clinic members can upload profile portraits separately. In a clinical editor, **Insert photo** opens the patient's photos without leaving the text. Select an existing photo or choose **Save and insert photo** for a new one. Uploads persist independently of the consultation draft. Save the visit to keep the reference. Deleting a photo clears its matching portrait and leaves an unavailable-image marker in saved notes. Every request requires clinic access. New files use private local storage or Azure Blob Storage, with metadata in SQLite or SQL Server. Existing embedded attachments remain readable. Extension and signature checks are not malware scanning.

Patient photos and uploaded clinic logos may be stored in the browser's private cache. The browser must revalidate them with the server on every use, including after reload; access changes and deletions therefore remain effective. Unchanged images do not need to be transferred again, but requests still reach the API. Cached images may remain on the device until the browser clears them; use a trusted device and clear its browser cache when appropriate. PDF attachments are not cached.

Clinic administrators choose a default country under **Clinic profile > General settings**. New clinics default to Mexico. New guardians start with that country for their phone and address; each can be changed independently. One phone-country selection applies to both the primary and alternate phone: enter national numbers without the calling code. The calling code is displayed and used for call links only after confirmation. WhatsApp permission and its international number remain separate and must still be recorded explicitly.

Clinic and guardian addresses retain the original free-text address and additionally store neighborhood, postal code, state/province, and country. Existing address text and phone digits are not rewritten. Existing clinics and guardians are assigned Mexico by the migration, but their phone country is **unconfirmed** because an old number may already include a country code. Open each guardian, verify the country and national numbers, then save before relying on international dialing. Changing the clinic default affects new guardians, not existing contacts.

Under **Clinic profile > General settings**, enter **Municipality or locality** separately from the neighborhood and state/province (up to 200 characters), then select **Save clinic**. The shared address prints in this order: street/address, neighborhood, municipality/locality, postal code, state/province, country. Prescriptions, certificates, consent forms, medical reports and the WhatsApp prescription PDF all use this address. Existing clinics start with an empty locality; the migration preserves their existing address rather than guessing or extracting a municipality. An older client that omits the field does not clear it; explicitly clearing and saving it removes it from future printouts.

From **Today**, search by patient, guardian or phone, or resume a visit from the active queue. In a consultation, switch between **Clinical notes**, **History**, **Care**, **Files** and **Charges** without leaving the draft. Expand a previous visit to review its notes and prescription. Clinical changes are saved after two seconds without editing. Check the save status before leaving; changes still being saved, failed saves and conflicts require attention. Navigation and closing the tab warn about unsaved changes.

Incomplete medications are retained in a private server-side draft for that user and consultation; they do not replace the official prescription until every medication has a name, presentation and dosage directions. Select **Save progress** to publish the chief complaint, clinical notes, diagnosis and instructions while keeping an incomplete prescription private; the consultation and draft versions are rebased together. Printing or completing care still requires every medication to be complete. Reopening the consultation restores that user's draft. A failed save can be retried. When the official record changes elsewhere, review the conflict before explicitly applying your draft over the latest record. If the same user's draft changed in another tab, do not overwrite it; preserve any unsaved text and reload to review the saved version. Completing care and printing remain explicit actions.

Opening **Checkout** from a patient filters pending and past accounts to that patient. Review existing accounts before creating another. **Exact cash** fills the amount and cash received; **Full balance** fills the amount for other methods. Neither action submits payment. Confirm the amount and method before selecting **Record payment**.

### Counter sales and handover

1. In **Checkout**, select the patient or leave **Walk-in account** selected, then create or reopen the appropriate account. Search by patient or account ID. The list includes the latest 200 accounts plus older pending payments and deliveries.
2. Choose a favorite or search the catalog. A unique active product SKU selects the item; press Enter to add it. Partial or ambiguous matches require selection. Check the quantity (up to three decimal places) and price. A successful add resets the quantity to one.
3. Select **Open account** to lock charges before collection. A zero-total account uses **Close without payment**, not a fabricated payment. Neither action dispenses stock.
4. Physically hand over the products and choose **Fulfill current products** exactly once. **Pending delivery** keeps closed accounts with unsupplied products visible. Review any refunds before handover.
5. Administrators can expand **Record a refund** on a closed or voided account with net payments. Return the money separately, record the method, amount and reason, then confirm. A refund is not a bank transaction, new debt or automatic stock return. Reconcile ambiguous results with the original operation, not a new refund.

**Sales summary** shows billed amounts, collections, refunds and net collections separately by currency. It defaults to today in the clinic time zone. Enter an inclusive period of up to 367 days for a different view. Billing follows the account opening date; payments and refunds follow their own transaction dates. This is not a fiscal report.

## Catalogs and historical prices

Products and services are clinic-specific. Administrators create, edit, favorite, and archive items. Stock-tracked products support fractional quantities, unit labels, and low-stock thresholds. Quantities are expressed in the configured product unit; automatic bottle/tablet/milliliter conversions are not implemented.

Charge lines retain item descriptions, units, and prices. Repricing or archiving the catalog does not rewrite existing bills. Archived items remain available in history but cannot be added to new accounts.

Administrator price overrides require a reason stored on the charge line. This is a reason snapshot, not a complete actor/timestamp override audit trail.

Use inventory adjustments for subsequent stock receipts or corrections rather than editing stock through the catalog.

In **Inventory**, filter tracked, low or out-of-stock products and search by name, category or SKU. **Receive** selects that product. Use **Physical count** to enter the actual quantity on the shelf, including zero, or **Adjust stock** for a signed change. Review the change and projected balance in the product's own units. Positive count corrections remain adjustments. If the product changed, refresh and recount. A movement linked to a sale opens its account. The history table shows the latest 250 movements.

## Independent lifecycles

| Record | States | Meaning |
| --- | --- | --- |
| Consultation | `InProgress`, `Completed`, `Cancelled` | Clinical care and record finalization. |
| Appointment | `Scheduled`, `CheckedIn`, `InProgress`, `Completed`, `Cancelled`, `NoShow` | Scheduling and patient arrival; started care is managed through the linked consultation. |
| Billing account | `Draft`, `Open`, `Closed`, `Voided` | Charge preparation, collection, settlement, or authorized cancellation. |
| Payment status | `Unpaid`, `PartiallyPaid`, `Paid` | Derived from recorded payments and refunds; not a clinical status. |

Opening an account locks its current charges. Review the charge sheet before sending it to checkout. Closing clinical care does not automatically open or pay its account.

Clinic administrators and veterinarians can expand **Account cancellation** and select **Discard account** in checkout or an editable consultation's charges for a Draft or Open account. A reason and confirmation are required. The account moves to history as Voided without deleting charges, payments or its reason. Closed accounts cannot be discarded. Reception cannot discard accounts, and refunds remain administrator-only. Discarding does not cancel clinical care, refund payments or return stock.

Payments record cash, card, or transfer; card entries are bookkeeping, not payment-processor transactions. A split payment is recorded as multiple payments on the same account. Receipts are operational receipts, not fiscal invoices.

## Physical inventory

- A draft charge does not reduce stock.
- A prescription is a clinical direction and does not sell or dispense medication.
- Explicit fulfillment records a movement for stock-tracked products.
- Fulfillment can occur while an account is Draft and unpaid. Supplied lines become immutable, while additional charges can still be added to that Draft account and supplied later.
- Payment does not reduce stock again.
- Voiding a bill or refunding payment does not restore stock automatically.
- A physical return requires an authorized inventory movement and a restock decision.
- Adjustments require an attributable reason.
- Concurrent fulfillment must not oversell available inventory.

Payment and stock-adjustment requests use persisted idempotency keys. If a response is lost, the client retains the unresolved operation and its original payload/key for reconciliation rather than silently generating a second payment or adjustment.

Products supplied externally can appear in a prescription without appearing in the account. Internal consumables can be maintained as stock items, but automatic service-consumable bundles are outside this release.

## Clinical records

Clinical saves include expected versions for the official record and the user's draft. Concurrent changes never silently overwrite a different version. The consultation screen shows unsaved/saved state and guards navigation, reload, and clinic switching.

Veterinarians, clinic administrators and platform support can select **Edit clinical record** on a completed visit, then save corrections directly. The visit remains completed, and previous field values are not retained as a correction history. **Last saved** shows the time of the most recent clinical save; older records without a stored timestamp show **Not recorded**. It does not record who made the change. The migration permanently deletes existing amendments; back up the database before applying it, as rolling back cannot restore those notes. Cancelled visits cannot be edited. Cancellation retains the visit and its reason. Financial accounts are not silently cancelled when clinical care is cancelled. Previously printed or sent prescriptions are not replaced when a record is corrected.

Prescription item identifiers survive edits. Before starting care, set the veterinarian's full name, titles, professional license and professional phone under **Clinic profile → Clinician credentials**. Each consultation retains these details, falling back to the account display name when no professional name is configured. Later changes do not alter existing visits. Missing credentials are marked as not recorded. Prescriptions show current patient details, age at the visit, latest recorded weight and the primary guardian's name, phone and available address.

Medication, presentation and concentration fields accept custom text. Medication names and concentrations are suggested from the selected clinic's prescription history; concentration suggestions match the entered medication. Presentation suggestions include common forms and do not restrict custom entries.

### Shared prescription template

In **Clinic profile**, use **Description or legal business name** for an optional line below the clinic name on prescriptions, certificates, medical reports and forms. Enter a business type, legal name or other description (up to 250 characters). Clear the field and save to hide the line.

Select **Clinic profile > Branding > Clinic theme** and save to set the shared palette for the workspace, prescriptions, certificates, forms, medical reports and receipts. Reprints use the currently loaded clinic theme. The printer or browser can override colors and background graphics.

The clinic administrator sets the name, address, logo, time zone and language in **Clinic profile**. Choose **Upload logo** (JPEG or PNG, up to 2 MB), review the preview and select **Save clinic**. Replacing or removing a logo also requires saving. Uploads use the existing private file store. Alternatively, enter a browser-accessible HTTPS logo URL. All veterinarians use one layout. If the logo is unavailable, the text header remains printable. Reprints use the current clinic profile, not a historical copy of its branding.

The credentials panel appears only when there are editable active veterinarians. Clinic administrators and the platform owner in a support workspace can update those credentials. The support identity itself has no editable clinician credentials.

Enter home care instructions, medication directions or both, then select **Print prescription**. The clinical record is saved before printing; care can remain in progress. Complete every medication's required fields before printing. Cancelled consultations cannot be printed, and WhatsApp delivery still requires finalized care. The template lists the patient, guardian, diagnosis, medication directions when present, home care instructions and the treating clinician's saved credentials. Browser printing uses a compact header, inline medication presentation/concentration and reduced spacing; long prescriptions still flow onto additional pages without truncation. Photos in the diagnosis or home care instructions are printed. Chief complaint and clinical notes are excluded. There is no public link. The date uses the latest prescription update in the clinic time zone, falling back to the visit start for legacy records. Verify the details before signing. The signature line is for handwriting; it is not an electronic signature or an archived PDF.

Clinic settings and onboarding contain only clinic details, not a clinic-wide veterinarian identity. Professional titles and license numbers belong to individual clinic members. The obsolete clinic-wide veterinarian columns are removed; their values are not copied or retained as compatibility fields.

### Clinic document templates and WhatsApp

**Clinic profile** separates **General settings**, **Branding**, **Clinician credentials**, **Document templates**, and **WhatsApp Business**. Only administrators edit shared clauses and connection settings.

Under **Document templates**, save clinic-approved wording separately for hospitalization, surgery/anesthesia, grooming, euthanasia, boarding, voluntary discharge, privacy, health certificates and medical reports. Empty or missing templates display generic wording in the clinic language (English or Spanish); they are marked as generic in patient drafts, not as clinic-approved clauses. Existing nonempty clinic wording remains unchanged, including when the clinic language changes. Generic wording requires veterinary and local legal review before use; it is not legal advice.

Administrators can select **Generic template language** and **Restore generic template**, confirm replacement in the editor, review or edit the text, then select **Save approved clauses** to persist it. Restoration alone does not change the stored template. Use bold text and numbered or bulleted lists to format clauses. Saving uses version checks to prevent concurrent overwrites. Clearing a saved template makes future drafts use the generic wording again.

After a patient is selected in **Documents**, veterinarians and reception receive the consent clauses read-only; patient-specific fields remain editable. Consent forms and medical reports use a compact print layout with three-column details, inline labels and reduced spacing; long documents continue onto further pages without truncation. The clinic address in the header is the place of issue, rather than a separate repeated field. The document retains one editable issue date. Empty **Additional information** is omitted from consent printouts but remains available in the editor; entered information is printed. Consent signatures appear side by side: the **guardian** represents the patient, while the **clinic representative** receives the consent on the clinic's behalf. Browser-generated dates, URLs and page headers/footers can be disabled in the browser print dialog; they are not document fields.

### Signing and reprinting

1. Choose a patient under **Documents**, or open **Files > Clinical forms** in their record. Select a form and the linked guardian who will sign. Verify the identity and authority of the signer in person. The clinic representative defaults to the current user and can be changed for this version. Changing a name does not sign the form.
2. Complete the starred fields and any case-specific instructions. **Review and sign** freezes the details for review. Returning to edit clears the marks and acknowledgment. The guardian signs with a finger, pen or mouse and confirms the acknowledgment. The clinic representative also signs consents and contracts. **Privacy policy** needs only the guardian's signature, privacy contact and retention terms. This receipt does not change WhatsApp permissions or authorize marketing, photos or clinical care.
3. **Save signed version** archives without printing. **Save and print** archives the signed copy before opening the print dialog. For ink on paper, use **Print document** from the form: this saves an unsigned version, even if the print dialog is cancelled. Preserve the original and have an authorized member upload a scan in **Files**. A browser cannot confirm successful printing. Do not use Ctrl+P on a draft.
4. Open **Saved consents and contracts** under the patient or **Documents**. **Reprint** uses the stored version without incrementing its number. **New version** starts a fresh form with current settings and no reused signatures. Corrections never overwrite earlier versions. If saving fails, do not treat the copy as issued. Retry the same submission or check the history before creating a new one.

The database keeps the fields, clauses, template revision, language, clinic header, logo snapshot when included, captured marks, recorded user and UTC issue time. External logos must allow browser access for archiving; otherwise explicitly omit the logo or upload one to the clinic profile. The archive stores a structured version, not a byte-for-byte PDF or a scan of later handwritten signatures. Printing recreates the layout from the snapshot.

The API seals the snapshot using ECDSA P-256 and SHA-256, retains the public key with each version and checks it on retrieval. The displayed fingerprint identifies the recorded bytes. This detects changes to those bytes, not replacement of the whole record and verification key by a database administrator. The service key is generated in memory per process. There is no external certificate, independent identity verification or trusted timestamp. On-screen signatures are electronic acknowledgments, not a government-certified signature. Review applicable requirements, retention and access policies before collecting real signatures.

The boarding contract records the guardian, emergency contact, stay, feeding, rate, advance and spending limit. **Nights** is read-only; a same-day stay is zero nights. Missing or reversed dates block signing and printing. For euthanasia, document the decision and aftercare before signing; the form does not close the consultation, change patient status or cancel bookings. Never present a later acknowledgment as prior authorization.

The generic-template review notice is visible on screen but omitted from printouts. Medical reports and health certificates keep their separate print-only workflows. A veterinarian must confirm the examination and declaration before printing a final certificate.

Prescriptions, consent forms, health certificates and medical reports print their own centered `current / total` page counter with a half-inch margin in current Edge and Chrome (131 or newer). This counter does not require the browser's **Headers and footers** option; turn that option off to avoid extra browser-generated dates, titles, URLs or duplicate page numbers. Keep the document's default print margins so the counter is not removed by a zero-margin override. The separately generated WhatsApp prescription PDF already includes its own page counter.

Medical reports from completed consultations also display the shared report wording. Health certificate wording initializes the editable clinical declaration for clinicians, with blank examination findings rather than an assumed statement of health or travel fitness. Complete and verify the actual findings and destination requirements before signing. These are current-template print drafts, not archived issued documents or signed/versioned consent records. Template changes affect future drafts, not previously printed copies. Health certificates retain their separate examination and product layout.

### Prescription and appointment messages

WhatsApp is optional. Complete [Meta setup](whatsapp.md#meta-setup), then enable it per clinic. Under **Guardians**, select a contact and record their international WhatsApp number, permission, and evidence. Permissions are separate from contact phone numbers, start disabled, and can be revoked. Signed incoming phone-based STOP, BAJA, CANCELAR, or UNSUBSCRIBE messages revoke matching permissions in that clinic.

On a finalized prescription, veterinarians, clinic administrators and authorized platform support can select **Send by WhatsApp to all guardians** to open a recipient review; reception cannot send prescription PDFs. It includes every authorized linked guardian, not just the primary guardian, and explains exclusions. One message is queued per distinct authorized phone. The PDF uses the shared clinic branding, diagnosis, directions, instructions, and clinician credential snapshot, excluding private clinical notes and chief complaint. It includes the primary guardian's contact details just like the printed prescription. Review the recipients and privacy implications before confirming.

The browser generates a Unicode PDF on demand and uploads it privately (5 MiB maximum); the PDF engine/fonts are lazy-loaded only for this action, not login or daily navigation. PDF generation currently adds large lazy chunks and may fail if an included image cannot be retrieved; failures are shown rather than silently dropping content. It is not a digital signature or server-attested clinical original: the server cannot verify that an uploaded PDF matches the clinical record. Repeating submission for the same consultation version/phone returns its existing persisted delivery instead of creating duplicates. Before dispatch, the worker skips a queued prescription if the consultation is no longer completed, finalized or at the queued version; a change after that check may still race with an in-flight send.

When enabled, booking confirmations are queued on creation or patient/time/reactivation changes. Reminders are due exactly 30 minutes before the appointment instant and go to all authorized linked guardians. Appointments booked within 30 minutes get no separate reminder. Editing/cancelling invalidates old queued jobs; dispatch also rechecks the appointment version/state, clinic suspension/settings, current guardian linkage, and permission. Enabling reminders backfills eligible future appointments but does not send old booking confirmations.

The persistent worker polls every 15 seconds and requires continuous API uptime. More than five minutes late, reminders are skipped. Processing records interrupted for more than five minutes become Unknown rather than being blindly resent. HTTP acceptance is not evidence of delivery:

| State | Meaning |
| --- | --- |
| Queued / Processing | Persisted and awaiting or performing submission. |
| Submitted | Accepted by Meta; receipt has not been confirmed. |
| Delivered / Read | Confirmed by a signature-verified provider callback. Out-of-order callbacks cannot regress these states. |
| Failed / Unknown | Known failure or uncertain result; review and reconcile before retrying. |
| Cancelled / Skipped | Invalidated or no longer permitted/due. |
| Simulated | Local testing only; nothing was sent externally. |

Administrators review recent delivery history under **WhatsApp Business**. Refresh to see updated states. A retry of Failed/Unknown requires explicit nondelivery confirmation and may still duplicate a message if the prior result was uncertain. No exactly-once provider delivery is promised. Live delivery, Meta charges, and template approval are not established by the automated local tests.

## Clinic language

Clinic administrators and the platform owner can choose English (`en`) or Spanish (`es`) under **Clinic profile > Language**. English is the default for existing and new clinics. The language is persisted per clinic, shared by all staff, and applied immediately after saving. Reloading or changing clinics loads that clinic's preference.

Labels, navigation, workflow states, standard messages, prescription headings, document drafts, and receipts use the selected language. Date and currency display follows that language without changing appointment instants, time zones, monetary values, or currencies. Entered clinical notes, names, catalog content, and audit reasons remain unchanged. API payload values for roles, species, appointment reasons, and statuses retain their canonical values.

The SQLite and SQL Server `AddClinicLanguage` migrations add the preference with an English default. Requests with unsupported language codes are rejected; profile updates omitting the language preserve the saved value. Entra sign-in page branding and language are separate settings.

## Patient intake and scheduling

Only patient name, species, and a guardian relationship are required for initial intake. Unknown demographics and unassessed allergies can remain unspecified. Select the primary guardian explicitly when linking existing contacts.

When the birth date is unknown, record an estimated age in years and months instead, including zero when known. The estimate is stored separately with the clinic-local date when it was recorded. Prescriptions and generated PDFs show an approximate age at the visit, calculated forward from that date. Age is unavailable for a visit before the estimate was recorded. A known birth date takes priority; changing unrelated patient details does not reset the estimate's reference date.

From **Schedule**, select **Register patient and guardian** to keep the visit slot and return with the new patient selected. Registering a guardian separately preselects that contact on the new patient form.

Weight measurements and vaccinations have separate timelines. Structured weights preserve up to three decimal places in kg or lb. A backdated weight does not replace a more recent displayed measurement. Recording a vaccination does not automatically create a charge or consume vaccine stock.

Enter the vaccine name, optional brand and lot number. The timeline and health certificate show the brand when recorded. Select 1, 3 or 6 months or 1 year to calculate the next due date from the administration date. Shorter months use their last valid day. Change the suggested date manually or leave it blank. No interval is selected by default.

Choose the clinic time zone under Clinic settings. The selector lists UTC, Mexican cities and the browser's international time zones. Appointment entry and calendar display use that zone, independently of the browser. Ambiguous or nonexistent daylight-saving times are rejected. New appointment starts are stored as UTC instants. Different clinicians may work simultaneously; overlapping intervals for the same clinician are rejected.

When browsing another month in **Schedule**, the selected calendar day is preserved when possible and clamped to the last day of shorter months. If an appointment is created but the follow-up calendar refresh fails, the screen reports that the appointment was scheduled and asks you to reload to verify it rather than suggesting that creation failed.

## Development data and migrations

No database reset is required for this release. New migrations extend the existing SQLite and SQL Server schemas. Development startup applies migrations to the configured database.

Before any deployed database is upgraded, review the generated migration and take a backup. SQLite schema rebuild migrations are not guaranteed to be transactionally recoverable after interruption. SQL Server migration generation and model parity are separate from testing the migrations against a real SQL Server.

The normal local database is not used by the integration scripts. Temporary test data and processes are cleaned up by the scripts.

An upgrade regression seeds the pre-commerce schema and verifies existing product stock/prices and clinical history survive migration. Legacy nonzero tracked stock receives an opening-ledger entry without changing its balance.

## Verification

- `scripts/test-administration.ps1`: ownership, invitations, membership restrictions, tenant boundaries, and suspension regression.
- `scripts/test-clinical-workflow.ps1`: combined intake, guardians, weights, clinician attribution, timezone conversion, interval conflicts, appointment linkage, clinical versions, completion, corrections, cancellation, locked clinic clauses, WhatsApp permissions, private PDF queuing, reminder timing, and signed opt-outs. Also runs .NET fake-transport/webhook-ordering checks without contacting Meta.
- `scripts/test-commerce.ps1`: catalog, persisted charges, payment, fulfillment, inventory, and tenant/role invariants.
- `WebClient`: TypeScript/Vite build, lint, unit tests, and a four-role browser test. See [development and verification](development.md#verification).

Both deployment workflows call **Verify clinic workflows** before publishing. Configure required checks separately in GitHub to prevent merging a failed pull request. Local verification does not deploy.

## Deliberately deferred

This is a first implementation, not the complete production-ready roadmap. Remaining increments include:

- Service bundles, automatic linked consumables, and unit conversions.
- Medication lots, expiry tracking, and supplier/purchasing workflows.
- Custom uncatalogued charges and a complete tax/discount policy.
- Autosave and fuller front-end end-to-end automation.
- Certified identity signatures, external timestamping and attachment scanning.
- Fiscal invoicing / CFDI and online payment processing.
- Automatic SaaS subscription collection.
- Hospitalization, boarding operations, offline synchronization, and AI features.

These features must not bypass the distinction between clinical care, physical stock movement, and financial settlement.
