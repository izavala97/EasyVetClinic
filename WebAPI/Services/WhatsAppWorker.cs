using System.Security.Cryptography;
using System.Text;
using EasyVetClinic.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace EasyVetClinic.Api.Services;

public sealed class WhatsAppWorker(IServiceScopeFactory scopes, ILogger<WhatsAppWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<ClinicDbContext>();
                var stale = DateTimeOffset.UtcNow.AddMinutes(-5).UtcTicks;
                await db.WhatsAppDeliveries.Where(item => item.Status == "Processing" && item.UpdatedAtTicks < stale)
                    .ExecuteUpdateAsync(set => set.SetProperty(item => item.Status, "Unknown")
                        .SetProperty(item => item.Error, "Delivery was interrupted. Verify with the recipient before resending."), stoppingToken);
                var now = DateTimeOffset.UtcNow.UtcTicks;
                var ids = await db.WhatsAppDeliveries.AsNoTracking().Where(item => item.Status == "Queued" && item.DueAtTicks <= now)
                    .OrderBy(item => item.DueAtTicks).Select(item => item.Id).Take(50).ToListAsync(stoppingToken);
                foreach (var id in ids) await Dispatch(id, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) when (ex is DbUpdateException or System.Data.Common.DbException)
            {
                logger.LogError(ex, "WhatsApp queue database processing failed; queued messages remain persisted");
            }
            await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
        }
    }

    private async Task Dispatch(string id, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ClinicDbContext>();
        var now = DateTimeOffset.UtcNow;
        var claimed = await db.WhatsAppDeliveries.Where(item => item.Id == id && item.Status == "Queued")
            .ExecuteUpdateAsync(set => set.SetProperty(item => item.Status, "Processing")
                .SetProperty(item => item.UpdatedAtTicks, now.UtcTicks), ct);
        if (claimed == 0) return;
        var job = await db.WhatsAppDeliveries.SingleAsync(item => item.Id == id, ct);
        try
        {
            var settings = await db.ClinicWhatsApps.AsNoTracking().SingleOrDefaultAsync(item => item.ClinicId == job.ClinicId, ct);
            var clinic = await db.Clinics.AsNoTracking().SingleAsync(item => item.Id == job.ClinicId, ct);
            var consent = await db.GuardianWhatsApps.AsNoTracking().SingleOrDefaultAsync(item => item.ClinicId == job.ClinicId &&
                item.GuardianId == job.GuardianId && item.Allowed && item.Phone == job.Phone, ct);
            var patient = await db.Patients.AsNoTracking().SingleOrDefaultAsync(item => item.ClinicId == job.ClinicId &&
                item.Id == job.PatientId && (item.GuardianId == job.GuardianId ||
                    item.PatientGuardians.Any(link => link.GuardianId == job.GuardianId)), ct);
            var appointment = job.AppointmentId is null ? null : await db.Appointments.AsNoTracking()
                .SingleOrDefaultAsync(item => item.ClinicId == job.ClinicId && item.Id == job.AppointmentId, ct);
            var validAppointment = job.AppointmentId is null ||
                appointment is { Status: "Scheduled" } && appointment.Version == job.SourceVersion &&
                appointment.StartsAt > now && (job.Kind != "AppointmentReminder" || job.DueAtTicks >= now.AddMinutes(-5).UtcTicks);
            var validPrescription = job.Kind != "Prescription" || job.ConsultationId is not null &&
                await db.Consultations.AsNoTracking().AnyAsync(item => item.ClinicId == job.ClinicId &&
                    item.Id == job.ConsultationId && item.PatientId == job.PatientId && item.Status == "Completed" &&
                    item.Version == job.SourceVersion && item.Prescription != null && item.Prescription.IsFinalized, ct);
            var enabled = settings?.Enabled == true && (job.Kind == "Prescription" ||
                job.Kind == "AppointmentReminder" && settings.AppointmentReminders ||
                job.Kind == "AppointmentConfirmation" && settings.AppointmentConfirmations);
            if (!enabled || clinic.IsSuspended || consent is null || patient is null || !validAppointment || !validPrescription)
            {
                job.Status = "Skipped"; job.Error = "Permission, source record or clinic settings no longer allow this message.";
            }
            else
            {
                byte[]? pdf = null;
                if (job.FileId is { } fileId)
                {
                    if (!await db.PatientFiles.AnyAsync(item => item.Id == fileId && item.PatientId == job.PatientId, ct))
                        throw new IOException("Prescription attachment is unavailable.");
                    var key = $"{Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(job.ClinicId)))}/{fileId:N}";
                    await using var stream = await scope.ServiceProvider.GetRequiredService<IPatientFileStorage>().Read(key, ct);
                    using var buffer = new MemoryStream();
                    await stream.CopyToAsync(buffer, ct);
                    pdf = buffer.ToArray();
                }
                var gateway = scope.ServiceProvider.GetRequiredService<IWhatsAppGateway>();
                var providerId = await gateway.Send(settings!, job, clinic, patient, appointment, pdf, ct);
                job.ProviderMessageId = providerId;
                job.Status = gateway.Simulated ? "Simulated" : "Submitted";
            }
        }
        catch (WhatsAppSendException ex) { job.Status = ex.Uncertain ? "Unknown" : "Failed"; job.Error = ex.Message; }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException or
            KeyNotFoundException or InvalidOperationException)
        {
            job.Status = "Unknown"; job.Error = "The provider result is uncertain. Verify delivery before resending.";
            logger.LogWarning("WhatsApp delivery {DeliveryId} requires reconciliation ({ExceptionType})", id, ex.GetType().Name);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or Azure.RequestFailedException or Azure.Identity.AuthenticationFailedException)
        {
            job.Status = "Failed"; job.Error = "The prescription file could not be read from private storage.";
            logger.LogError(ex, "WhatsApp delivery {DeliveryId} cannot read its prescription file", id);
        }
        await db.WhatsAppDeliveries.Where(item => item.Id == id && item.CallbackId == job.CallbackId &&
            (item.Status == "Processing" || item.Status == "Unknown"))
            .ExecuteUpdateAsync(set => set.SetProperty(item => item.Status, job.Status).SetProperty(item => item.Error, job.Error)
                .SetProperty(item => item.ProviderMessageId, item => job.ProviderMessageId ?? item.ProviderMessageId)
                .SetProperty(item => item.UpdatedAtTicks, DateTimeOffset.UtcNow.UtcTicks), CancellationToken.None);
    }
}
