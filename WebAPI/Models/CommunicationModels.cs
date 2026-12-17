namespace EasyVetClinic.Api.Models;

/// <summary>Clinic-approved clauses for a document type.</summary>
public sealed record DocumentTemplateResponse(string DocumentType, string Clauses, int Version, DateTimeOffset? UpdatedAt);
/// <summary>Replaces clinic-approved clauses using optimistic concurrency.</summary>
public sealed record UpdateDocumentTemplateRequest(string Clauses, int ExpectedVersion);
/// <summary>Per-clinic WhatsApp configuration without credentials.</summary>
public sealed record WhatsAppSettingsResponse(string PhoneNumberId, string TemplateLanguage, string PrescriptionTemplate,
    string ConfirmationTemplate, string ReminderTemplate, bool Enabled, bool AppointmentConfirmations,
    bool AppointmentReminders, int Version, bool CredentialsConfigured, bool Simulated);
/// <summary>Updates the clinic's Meta connection and notification preferences.</summary>
public sealed record UpdateWhatsAppSettingsRequest(string PhoneNumberId, string TemplateLanguage, string PrescriptionTemplate,
    string ConfirmationTemplate, string ReminderTemplate, bool Enabled, bool AppointmentConfirmations,
    bool AppointmentReminders, int ExpectedVersion);
/// <summary>Latest explicit permission to contact a guardian over WhatsApp.</summary>
public sealed record WhatsAppConsentResponse(string Phone, bool Allowed, string Evidence, int Version, DateTimeOffset? UpdatedAt);
/// <summary>Records or revokes permission for a specific international WhatsApp number.</summary>
public sealed record UpdateWhatsAppConsentRequest(string Phone, bool Allowed, string Evidence, int ExpectedVersion);
/// <summary>Auditable queued, simulated, submitted or delivered message status.</summary>
public sealed record WhatsAppDeliveryResponse(string Id, string Kind, string GuardianId, string Phone, string Status,
    string? Error, DateTimeOffset CreatedAt, DateTimeOffset ScheduledFor);
/// <summary>Guardian eligibility evaluated before sending a prescription.</summary>
public sealed record WhatsAppRecipientResponse(string GuardianId, string Name, string Phone, bool Eligible, string? Reason);
