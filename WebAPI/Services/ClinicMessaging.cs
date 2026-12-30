using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Diagnostics.CodeAnalysis;
using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace EasyVetClinic.Api.Services;

public sealed class CommunicationException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

public interface IClinicMessaging
{
    Task<WhatsAppSettingsResponse> Settings(string clinicId, CancellationToken ct);
    Task<WhatsAppSettingsResponse> SaveSettings(string clinicId, UpdateWhatsAppSettingsRequest request, CancellationToken ct);
    Task<WhatsAppConsentResponse> Consent(string clinicId, string guardianId, CancellationToken ct);
    Task<WhatsAppConsentResponse> SaveConsent(string clinicId, string guardianId, UpdateWhatsAppConsentRequest request, string actor, CancellationToken ct);
    Task<IReadOnlyList<WhatsAppRecipientResponse>> Recipients(string clinicId, string patientId, CancellationToken ct);
    Task Schedule(Appointment appointment, bool confirmation, CancellationToken ct, bool replace = true);
    Task<IReadOnlyList<WhatsAppDeliveryResponse>> QueuePrescription(string clinicId, string consultationId, int version, byte[] pdf, string actor, CancellationToken ct);
    Task<IReadOnlyList<WhatsAppDeliveryResponse>> Deliveries(string clinicId, string? consultationId, CancellationToken ct);
    Task<bool> Retry(string clinicId, string id, CancellationToken ct);
}

public sealed class ClinicMessaging(ClinicDbContext db, IPatientFiles files, IWhatsAppGateway gateway) : IClinicMessaging
{
    private static void Require([DoesNotReturnIf(false)] bool condition, int status, string message)
    {
        if (!condition) throw new CommunicationException(status, message);
    }

    public async Task<WhatsAppSettingsResponse> Settings(string clinicId, CancellationToken ct)
    {
        var saved = await db.ClinicWhatsApps.AsNoTracking().SingleOrDefaultAsync(item => item.ClinicId == clinicId, ct)
            ?? new ClinicWhatsApp { ClinicId = clinicId };
        return MapSettings(saved);
    }

    private WhatsAppSettingsResponse MapSettings(ClinicWhatsApp item) => new(item.PhoneNumberId, item.TemplateLanguage,
        item.PrescriptionTemplate, item.ConfirmationTemplate, item.ReminderTemplate, item.Enabled,
        item.AppointmentConfirmations, item.AppointmentReminders, item.Version, gateway.Configured(item.ClinicId), gateway.Simulated);

    public async Task<WhatsAppSettingsResponse> SaveSettings(string clinicId, UpdateWhatsAppSettingsRequest request, CancellationToken ct)
    {
        Require(request.ExpectedVersion >= 0 && request.PhoneNumberId is not null && Regex.IsMatch(request.PhoneNumberId, @"^\d{0,50}$") &&
            request.TemplateLanguage is not null && Regex.IsMatch(request.TemplateLanguage, @"^[a-z]{2,3}(_[A-Z]{2})?$") &&
            new[] { request.PrescriptionTemplate, request.ConfirmationTemplate, request.ReminderTemplate }
                .All(value => value is not null && Regex.IsMatch(value, @"^[a-z0-9_]{0,100}$")),
            400, "Provide valid Meta phone ID, template names and language code.");
        Require(!request.Enabled || (gateway.Configured(clinicId) && request.PhoneNumberId!.Length > 0 &&
            request.PrescriptionTemplate!.Length > 0 &&
            (!request.AppointmentConfirmations || request.ConfirmationTemplate!.Length > 0) &&
            (!request.AppointmentReminders || request.ReminderTemplate!.Length > 0)),
            400, "Configure server credentials and approved templates before enabling WhatsApp.");
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var item = await db.ClinicWhatsApps.SingleOrDefaultAsync(item => item.ClinicId == clinicId, ct);
        Require((item?.Version ?? 0) == request.ExpectedVersion, 409, "The settings changed. Reload them before saving.");
        if (item is null) { item = new() { ClinicId = clinicId }; db.ClinicWhatsApps.Add(item); }
        item.PhoneNumberId = request.PhoneNumberId!;
        item.TemplateLanguage = request.TemplateLanguage;
        item.PrescriptionTemplate = request.PrescriptionTemplate!;
        item.ConfirmationTemplate = request.ConfirmationTemplate!;
        item.ReminderTemplate = request.ReminderTemplate!;
        item.Enabled = request.Enabled;
        item.AppointmentConfirmations = request.AppointmentConfirmations;
        item.AppointmentReminders = request.AppointmentReminders;
        item.Version++;
        await db.SaveChangesAsync(ct);
        if (item.Enabled && item.AppointmentReminders)
        {
            var appointments = await db.Appointments.AsNoTracking().Where(appointment => appointment.ClinicId == clinicId &&
                appointment.Status == "Scheduled" && appointment.Patient.IsActive).ToListAsync(ct);
            foreach (var appointment in appointments.Where(appointment => appointment.StartsAt > DateTimeOffset.UtcNow.AddMinutes(30)))
                await Schedule(appointment, false, ct, false);
            await db.SaveChangesAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return MapSettings(item);
    }

    public async Task<WhatsAppConsentResponse> Consent(string clinicId, string guardianId, CancellationToken ct)
    {
        Require(await db.Guardians.AnyAsync(item => item.ClinicId == clinicId && item.Id == guardianId, ct), 404, "Guardian not found.");
        var item = await db.GuardianWhatsApps.AsNoTracking().SingleOrDefaultAsync(item => item.ClinicId == clinicId && item.GuardianId == guardianId, ct);
        return new(item?.Phone ?? "", item?.Allowed ?? false, item?.Evidence ?? "", item?.Version ?? 0, item?.UpdatedAt);
    }

    public async Task<WhatsAppConsentResponse> SaveConsent(string clinicId, string guardianId, UpdateWhatsAppConsentRequest request, string actor, CancellationToken ct)
    {
        _ = await Consent(clinicId, guardianId, ct);
        var phone = (request.Phone ?? "").Trim().TrimStart('+');
        Require(request.ExpectedVersion >= 0 && (phone.Length == 0 && !request.Allowed || Regex.IsMatch(phone, @"^[1-9][0-9]{7,14}$")) &&
            request.Evidence is not null && request.Evidence.Trim().Length is > 0 and <= 1000,
            400, "Provide an international WhatsApp number and evidence of consent or revocation.");
        var item = await db.GuardianWhatsApps.SingleOrDefaultAsync(item => item.ClinicId == clinicId && item.GuardianId == guardianId, ct);
        Require((item?.Version ?? 0) == request.ExpectedVersion, 409, "Consent changed. Reload it before saving.");
        if (item is null) { item = new() { ClinicId = clinicId, GuardianId = guardianId }; db.GuardianWhatsApps.Add(item); }
        item.Phone = phone; item.Allowed = request.Allowed; item.Evidence = request.Evidence!.Trim();
        item.UpdatedAt = DateTimeOffset.UtcNow; item.UpdatedBy = actor; item.Version++;
        await db.SaveChangesAsync(ct);
        return new(item.Phone, item.Allowed, item.Evidence, item.Version, item.UpdatedAt);
    }

    public async Task<IReadOnlyList<WhatsAppRecipientResponse>> Recipients(string clinicId, string patientId, CancellationToken ct)
    {
        var patient = await db.Patients.AsNoTracking().SingleOrDefaultAsync(item => item.Id == patientId && item.ClinicId == clinicId, ct);
        Require(patient is not null, 404, "Patient not found.");
        var guardians = await db.Guardians.AsNoTracking().Where(item => item.ClinicId == clinicId &&
            (item.Id == patient!.GuardianId || item.PatientGuardians.Any(link => link.PatientId == patientId))).ToListAsync(ct);
        var consents = await db.GuardianWhatsApps.AsNoTracking().Where(item => item.ClinicId == clinicId &&
            guardians.Select(guardian => guardian.Id).Contains(item.GuardianId)).ToListAsync(ct);
        return guardians.Select(guardian =>
        {
            var consent = consents.SingleOrDefault(item => item.GuardianId == guardian.Id);
            return new WhatsAppRecipientResponse(guardian.Id, guardian.Name, consent?.Phone ?? "", consent?.Allowed == true,
                consent?.Allowed == true ? null : "WhatsApp permission is not recorded.");
        }).ToList();
    }

    public async Task Schedule(Appointment appointment, bool confirmation, CancellationToken ct, bool replace = true)
    {
        if (replace) await db.WhatsAppDeliveries.Where(item => item.ClinicId == appointment.ClinicId &&
            item.AppointmentId == appointment.Id && item.Status == "Queued")
            .ExecuteUpdateAsync(set => set.SetProperty(item => item.Status, "Cancelled"), ct);
        var settings = await db.ClinicWhatsApps.AsNoTracking().SingleOrDefaultAsync(item => item.ClinicId == appointment.ClinicId, ct);
        var now = DateTimeOffset.UtcNow;
        if (settings?.Enabled != true || appointment.Status != "Scheduled" || appointment.StartsAt <= now) return;
        var recipients = await Recipients(appointment.ClinicId, appointment.PatientId, ct);
        foreach (var recipient in recipients.Where(item => item.Eligible).DistinctBy(item => item.Phone))
        {
            if (confirmation && settings.AppointmentConfirmations)
                db.WhatsAppDeliveries.Add(NewDelivery(appointment.ClinicId, appointment.PatientId, recipient, "AppointmentConfirmation",
                    appointment.Version, now, appointment.Id));
            if (settings.AppointmentReminders && appointment.StartsAt > now.AddMinutes(30))
            {
                var reminder = NewDelivery(appointment.ClinicId, appointment.PatientId, recipient, "AppointmentReminder",
                    appointment.Version, appointment.StartsAt.AddMinutes(-30), appointment.Id);
                if (!await db.WhatsAppDeliveries.AnyAsync(item => item.DeduplicationKey == reminder.DeduplicationKey, ct))
                    db.WhatsAppDeliveries.Add(reminder);
            }
        }
    }

    private static WhatsAppDelivery NewDelivery(string clinicId, string patientId, WhatsAppRecipientResponse guardian,
        string kind, int version, DateTimeOffset due, string? appointmentId = null, string? consultationId = null, Guid? fileId = null)
    {
        var key = string.Join('|', clinicId, kind, appointmentId ?? consultationId, version, guardian.Phone);
        return new() { ClinicId = clinicId, PatientId = patientId, GuardianId = guardian.GuardianId, Phone = guardian.Phone,
            Kind = kind, SourceVersion = version, DueAtTicks = due.UtcTicks, UpdatedAtTicks = DateTimeOffset.UtcNow.UtcTicks,
            DeduplicationKey = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key))),
            AppointmentId = appointmentId, ConsultationId = consultationId, FileId = fileId };
    }

    public async Task<IReadOnlyList<WhatsAppDeliveryResponse>> QueuePrescription(string clinicId, string consultationId, int version,
        byte[] pdf, string actor, CancellationToken ct)
    {
        var settings = await Settings(clinicId, ct);
        Require(settings.Enabled && settings.CredentialsConfigured, 409, "WhatsApp is not enabled for this clinic.");
        var visit = await db.Consultations.AsNoTracking().Include(item => item.Prescription).ThenInclude(item => item!.Items)
            .SingleOrDefaultAsync(item => item.ClinicId == clinicId && item.Id == consultationId, ct);
        Require(visit is not null, 404, "Consultation not found.");
        Require(visit!.Version == version && visit.Status == "Completed" && visit.Prescription?.IsFinalized == true &&
            (visit.Prescription.Items.Count > 0 || !string.IsNullOrWhiteSpace(visit.Prescription.Instructions)),
            409, "Reload a finalized prescription before sending it.");
        Require(pdf.Length is > 5 and <= 5 * 1024 * 1024 && pdf.AsSpan(0, 5).SequenceEqual("%PDF-"u8),
            400, "Provide a prescription PDF up to 5 MB.");
        var recipients = await Recipients(clinicId, visit.PatientId, ct);
        Require(recipients.Any(item => item.Eligible), 409, "No linked guardian has WhatsApp permission.");
        await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        await ClinicScheduling.LockAsync(db, clinicId);
        var existing = await db.WhatsAppDeliveries.Where(item => item.ClinicId == clinicId &&
            item.ConsultationId == consultationId && item.SourceVersion == version).ToListAsync(ct);
        var pending = recipients.Where(item => item.Eligible).DistinctBy(item => item.Phone)
            .Where(item => !existing.Any(delivery => delivery.Phone == item.Phone)).ToList();
        if (pending.Count > 0)
        {
            var file = await files.Add(new PatientFile { PatientId = visit.PatientId, FileName = $"prescription-{consultationId}.pdf",
                ContentType = "application/pdf", UploadedAt = DateTimeOffset.UtcNow, UploadedBy = actor }, pdf, ct);
            var jobs = pending.Select(recipient => NewDelivery(clinicId, visit.PatientId, recipient, "Prescription",
                version, DateTimeOffset.UtcNow, consultationId: consultationId, fileId: file.Id)).ToList();
            db.WhatsAppDeliveries.AddRange(jobs);
            await db.SaveChangesAsync(ct);
            existing.AddRange(jobs);
        }
        await transaction.CommitAsync(ct);
        return existing.Select(MapDelivery).ToList();
    }

    public async Task<IReadOnlyList<WhatsAppDeliveryResponse>> Deliveries(string clinicId, string? consultationId, CancellationToken ct) =>
        (await db.WhatsAppDeliveries.AsNoTracking().Where(item => item.ClinicId == clinicId &&
            (consultationId == null || item.ConsultationId == consultationId))
            .OrderByDescending(item => item.UpdatedAtTicks).Take(100).ToListAsync(ct)).Select(MapDelivery).ToList();

    public static WhatsAppDeliveryResponse MapDelivery(WhatsAppDelivery item) =>
        new(item.Id, item.Kind, item.GuardianId, item.Phone, item.Status, item.Error, item.CreatedAt, new DateTimeOffset(item.DueAtTicks, TimeSpan.Zero));

    public async Task<bool> Retry(string clinicId, string id, CancellationToken ct)
    {
        var callback = Guid.NewGuid().ToString();
        return await db.WhatsAppDeliveries.Where(item => item.Id == id && item.ClinicId == clinicId &&
            (item.Status == "Failed" || item.Status == "Unknown"))
            .ExecuteUpdateAsync(set => set.SetProperty(item => item.Status, "Queued")
                .SetProperty(item => item.Error, (string?)null).SetProperty(item => item.ProviderMessageId, (string?)null)
                .SetProperty(item => item.CallbackId, callback)
                .SetProperty(item => item.UpdatedAtTicks, DateTimeOffset.UtcNow.UtcTicks), ct) == 1;
    }
}
