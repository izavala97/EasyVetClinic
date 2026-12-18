# WhatsApp Business (Meta Cloud API)

This integration is optional and disabled per clinic by default. The WhatsApp Business mobile application alone is not an API connection. Set up Meta before enabling production sending; local simulated tests do not establish production delivery. See [deployment](DEPLOYMENT.md) for the Azure baseline and [workflow details](WORKFLOWS.md#clinic-document-templates-and-whatsapp) for delivery behavior.

## Meta setup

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

## Data, delivery and local simulation

The PDF and media upload use the private patient store; no public Blob URL is shared. PDFs are browser-rendered copies, not digitally signed clinical originals. Media is uploaded to Meta and messages are processed outside Azure; review the provider's retention and data-processing terms. Private storage retention remains an operational responsibility.

Queued messages survive API restarts. `Submitted` means accepted by Meta, not delivered. Failed messages and uncertain results remain visible; no automatic retry can silently duplicate a prescription. An administrator may retry only after independently confirming nondelivery. Each retry has a new callback correlation ID so old callbacks cannot change the new attempt's state. See [workflow details](WORKFLOWS.md#clinic-document-templates-and-whatsapp).

For local development only, set `WhatsApp__Mode=Simulated` before starting the API. Configure the clinic's number ID/template names, enable the desired features and record guardian permission. Simulated jobs exercise the private PDF store and queue, ending in `Simulated`, never `Delivered`. Startup rejects this mode outside Development. The clinical test script uses an in-memory database and fake Meta HTTP transport; it sends no external messages.
