# Administration and access

## Roles

| Identity | Access |
| --- | --- |
| Platform owner | A server-configured Entra object ID, independent of clinic memberships. Registers and lists clinics, suspends/restores access and opens arbitrary clinic workspaces for support. Clinic roles cannot grant ownership. |
| Clinic administrator (`ClinicAdmin`) | Manages the selected clinic's profile, invitations and members; assigns `ClinicAdmin`, `Veterinarian` or `Staff`, changes roles and deactivates/reactivates members. The last active clinic administrator cannot be removed or demoted. Can upload patient attachments and manage catalog/stock, but cannot edit clinical care or rename/delete photos. |
| Veterinarian (`Veterinarian`) | Records care, allergies, weights and vaccinations; uploads and manages patient files; issues prescriptions; adds charges and collects payments. Only this clinic role can be scheduled as a clinician. |
| Reception (`Staff`) | Manages intake, scheduling and checkout; can upload profile portraits and read clinical records/download files, but cannot edit care or upload general attachments. |

The legacy `SuperAdmin` role is distinct from platform ownership and is preserved for existing data; it is not an assignable invitation role. The platform owner retains authorized support access. All clinic members can upload profile portraits; veterinarians and clinic administrators can upload general attachments. For general files, see [patient workspace](WORKFLOWS.md#patient-workspace). Before upgrading, ensure each clinic has an active veterinarian and reassign upcoming visits previously scheduled with an administrator.

## Invitations and clinic onboarding

1. The owner registers a clinic and opens its support workspace.
2. The owner invites its first administrator from **Clinic administration**; that administrator can subsequently invite staff.
3. Share the single-use link privately. It is shown only when created; no email is sent automatically. Links expire after seven days and can be revoked.
4. The recipient signs in, requests access and communicates the account ID shown on the invitation screen through a separate trusted channel.
5. The administrator compares that ID with the pending request in **Clinic administration**, confirms the verification and approves access. Email and display name are labels, not identity proof; access is bound to the tenant-validated `oid`.
6. The recipient returns to the invitation and selects **Check approval**. Requesting access alone does not grant it.

Invitation tokens are stored as SHA-256 hashes and are not placed in URL query strings. The frontend temporarily retains a token in tab-scoped session storage across sign-in/account switching and clears it on acceptance/cancellation. The app does not create identity-provider accounts or send mail.

## Selecting and suspending clinics

Members select an authorized clinic in the sidebar. The selection is retained in tab-scoped session storage and checked by the API on operational requests. Unsaved clinical changes are guarded before navigation or workspace switching. Unassigned users see an access-required screen with their Entra object ID; registration is owner-only.

The platform owner can suspend a clinic with a reason from **Platform administration**. Members lose operational API access on their next request, including staff administration and invitation acceptance; data and memberships are retained. Owner support access remains available and is logged. No payment-provider webhook or automatic subscription calculation is implemented.

## Production ownership

Production ownership is disabled until `PlatformAdministration__OwnerObjectId` is configured. It must be the tenant-specific `oid` from authenticated `GET /api/me` or the access-required screen, not an email, SPA application ID or clinic role. Local development configures `local-developer` as owner; never use Development authentication in production. See [initial access setup](DEPLOYMENT.md#initial-access-setup).
