namespace EasyVetClinic.Api.Data;

public sealed class ClinicDocumentTemplate
{
    public string ClinicId { get; set; } = "";
    public string DocumentType { get; set; } = "";
    public string Clauses { get; set; } = "";
    public int Version { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public string UpdatedBy { get; set; } = "";
}

public sealed class ClinicWhatsApp
{
    public string ClinicId { get; set; } = "";
    public string PhoneNumberId { get; set; } = "";
    public string TemplateLanguage { get; set; } = "es_MX";
    public string PrescriptionTemplate { get; set; } = "";
    public string ConfirmationTemplate { get; set; } = "";
    public string ReminderTemplate { get; set; } = "";
    public bool Enabled { get; set; }
    public bool AppointmentConfirmations { get; set; }
    public bool AppointmentReminders { get; set; }
    public int Version { get; set; }
}

public sealed class GuardianWhatsApp
{
    public string GuardianId { get; set; } = "";
    public string ClinicId { get; set; } = "";
    public string Phone { get; set; } = "";
    public bool Allowed { get; set; }
    public string Evidence { get; set; } = "";
    public DateTimeOffset UpdatedAt { get; set; }
    public string UpdatedBy { get; set; } = "";
    public int Version { get; set; }
}

public sealed class WhatsAppDelivery
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string ClinicId { get; set; } = "";
    public string PatientId { get; set; } = "";
    public string GuardianId { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Kind { get; set; } = "";
    public string DeduplicationKey { get; set; } = "";
    public string? AppointmentId { get; set; }
    public int SourceVersion { get; set; }
    public string? ConsultationId { get; set; }
    public Guid? FileId { get; set; }
    public string Status { get; set; } = "Queued";
    public string? ProviderMessageId { get; set; }
    public string? CallbackId { get; set; } = Guid.NewGuid().ToString();
    public string? Error { get; set; }
    public long DueAtTicks { get; set; }
    public long UpdatedAtTicks { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public bool MatchesScheduledVisit(Patient? patient, Appointment? appointment, DateTimeOffset now) =>
        patient is { IsActive: true } && patient.Id == PatientId && patient.ClinicId == ClinicId &&
        appointment is { Status: "Scheduled" } && appointment.Id == AppointmentId && appointment.ClinicId == ClinicId &&
        appointment.PatientId == PatientId && appointment.Version == SourceVersion && appointment.StartsAt > now &&
        (Kind != "AppointmentReminder" || DueAtTicks >= now.AddMinutes(-5).UtcTicks);
}
