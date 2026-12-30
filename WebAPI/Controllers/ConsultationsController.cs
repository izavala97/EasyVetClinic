using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Data;
using System.Text.Json;

namespace EasyVetClinic.Api.Controllers;

[ApiController]
[Route("api")]
[Authorize]
[RequireClinicAccess]
public sealed class ConsultationsController(ClinicDbContext dbContext, CurrentClinic currentClinic) : ControllerBase
{
    private string ClinicId => currentClinic.Id;

    [HttpGet("consultations")]
    public async Task<ActionResult<IReadOnlyList<ConsultationListItem>>> GetConsultations([FromQuery] string? query, [FromQuery] string? status)
    {
        var consultations = dbContext.Consultations
            .AsNoTracking()
            .Where(consultation => consultation.ClinicId == ClinicId);

        if (!string.IsNullOrWhiteSpace(status) && status is "InProgress" or "Completed" or "Cancelled")
        {
            consultations = consultations.Where(consultation => consultation.Status == status);
        }

        if (!string.IsNullOrWhiteSpace(query))
        {
            consultations = consultations.Where(consultation =>
                consultation.Patient.Name.Contains(query) ||
                consultation.Patient.Guardian.Name.Contains(query) ||
                consultation.ClinicianName.Contains(query) ||
                consultation.Diagnosis.Contains(query));
        }

        var records = await consultations.Select(consultation => new ConsultationListItem(
            consultation.Id,
            consultation.PatientId,
            consultation.Patient.Name,
            consultation.Patient.Guardian.Name,
            consultation.ClinicianName,
            consultation.StartedAt,
            consultation.Status,
            consultation.Diagnosis)).ToListAsync();
        return Ok(records.OrderByDescending(consultation => consultation.StartedAt).ToList());
    }

    [HttpPost("patients/{patientId}/consultations")]
    [RequireClinicRole(ClinicRoles.Veterinarian)]
    public async Task<ActionResult<ConsultationSummary>> StartConsultation(string patientId, StartConsultationRequest request)
    {
        var patient = await dbContext.Patients
            .SingleOrDefaultAsync(patient => patient.ClinicId == ClinicId && patient.Id == patientId);
        if (patient is null)
        {
            return NotFound();
        }

        await using var transaction = await dbContext.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        Appointment? appointment = null;
        if (request.AppointmentId is not null)
        {
            await ClinicScheduling.LockAsync(dbContext, ClinicId);
            appointment = await dbContext.Appointments.SingleOrDefaultAsync(candidate =>
                candidate.ClinicId == ClinicId && candidate.Id == request.AppointmentId && candidate.PatientId == patientId);
            if (appointment is null) return NotFound();
            if (appointment.ConsultationId is not null)
            {
                var existing = await dbContext.Consultations.SingleAsync(candidate =>
                    candidate.ClinicId == ClinicId && candidate.Id == appointment.ConsultationId);
                return Ok(new ConsultationSummary(existing.Id, patient.Id, patient.Name, existing.ClinicianName, existing.StartedAt, existing.Status));
            }
            if (appointment.Status is "Cancelled" or "NoShow" or "Completed")
                return Conflict(new ProblemDetails { Title = "This appointment cannot start a consultation." });
        }
        if (!patient.IsActive)
            return Conflict(new ProblemDetails { Detail = "Reactivate the patient before starting new care." });

        var actorId = User.FindFirstValue("oid")!;
        var clinicianId = request.ClinicianObjectId ?? appointment?.ClinicianObjectId ?? actorId;
        if (appointment?.ClinicianObjectId is not null && appointment.ClinicianObjectId != clinicianId)
            return ValidationProblem("Reassign the appointment before starting care with a different clinician.");
        var clinician = await dbContext.ClinicUsers.AsNoTracking().SingleOrDefaultAsync(candidate =>
            candidate.ClinicId == ClinicId && candidate.EntraObjectId == clinicianId && candidate.IsActive &&
            candidate.Role == ClinicRoles.Veterinarian);
        if (clinician is null && !(currentClinic.Role == ClinicRoles.SuperAdmin && clinicianId == actorId))
            return ValidationProblem("Select an active clinician in this clinic.");
        var clinicianName = clinician?.ProfessionalName ?? clinician?.DisplayName ?? User.FindFirstValue("name") ?? User.Identity?.Name ?? "Platform support";
        var consultation = new Consultation
        {
            Id = Guid.NewGuid().ToString(),
            ClinicId = ClinicId,
            PatientId = patient.Id,
            ClinicianName = clinicianName,
            ClinicianObjectId = clinicianId,
            ClinicianTitles = clinician?.ProfessionalTitles ?? "",
            ClinicianLicenseNumber = clinician?.LicenseNumber ?? "",
            ClinicianPhone = clinician?.ProfessionalPhone,
            StartedAt = DateTimeOffset.UtcNow,
            Status = "InProgress"
        };
        if (appointment is not null)
        {
            appointment.ConsultationId = consultation.Id;
            appointment.Status = "InProgress";
            appointment.Version++;
        }
        dbContext.Consultations.Add(consultation);
        try { await dbContext.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict(new ProblemDetails { Title = "The appointment changed. Reload it before starting care." }); }
        await transaction.CommitAsync();
        var summary = new ConsultationSummary(consultation.Id, patient.Id, patient.Name, consultation.ClinicianName, consultation.StartedAt, consultation.Status);
        return Created($"api/consultations/{consultation.Id}", summary);
    }

    [HttpGet("consultations/{consultationId}")]
    public async Task<ActionResult<ConsultationDetail>> GetConsultation(string consultationId)
    {
        var consultation = await dbContext.Consultations
            .AsNoTracking()
            .AsSplitQuery()
            .Include(candidate => candidate.Patient)
            .ThenInclude(patient => patient.Guardian)
            .Include(candidate => candidate.Prescription)
            .ThenInclude(prescription => prescription!.Items)
            .SingleOrDefaultAsync(candidate => candidate.ClinicId == ClinicId && candidate.Id == consultationId);
        return consultation is null ? NotFound() : Ok(MapConsultation(consultation));
    }

    [HttpGet("consultations/{consultationId}/draft")]
    [RequireClinicRole(ClinicRoles.Veterinarian, ClinicRoles.ClinicAdmin)]
    public async Task<ActionResult<ClinicalDraftSummary>> GetDraft(string consultationId)
    {
        var consultation = await dbContext.Consultations.AsNoTracking()
            .SingleOrDefaultAsync(item => item.ClinicId == ClinicId && item.Id == consultationId);
        if (consultation is null) return NotFound();
        if (currentClinic.Role == ClinicRoles.ClinicAdmin && consultation.Status != "Completed") return Forbid();
        if (consultation.Status is not ("InProgress" or "Completed")) return Conflict();
        var draft = await dbContext.ConsultationDrafts.AsNoTracking().SingleOrDefaultAsync(item =>
            item.ClinicId == ClinicId && item.ConsultationId == consultationId && item.AuthorObjectId == User.FindFirstValue("oid"));
        return draft is null ? NoContent() : Ok(MapDraft(draft));
    }

    [HttpPut("consultations/{consultationId}/draft")]
    [RequireClinicRole(ClinicRoles.Veterinarian, ClinicRoles.ClinicAdmin)]
    [RequestSizeLimit(262144)]
    public async Task<ActionResult<ClinicalDraftSummary>> SaveDraft(string consultationId, SaveClinicalDraftRequest request)
    {
        var consultation = await dbContext.Consultations.AsNoTracking()
            .SingleOrDefaultAsync(item => item.ClinicId == ClinicId && item.Id == consultationId);
        if (consultation is null) return NotFound();
        if (currentClinic.Role == ClinicRoles.ClinicAdmin && consultation.Status != "Completed") return Forbid();
        if (consultation.Status is not ("InProgress" or "Completed")) return Conflict();
        var actorId = User.FindFirstValue("oid")!;
        if (actorId.Length > 200) return ValidationProblem("The user identifier is too long to save a draft.");
        var draft = await dbContext.ConsultationDrafts.SingleOrDefaultAsync(item =>
            item.ClinicId == ClinicId && item.ConsultationId == consultationId && item.AuthorObjectId == actorId);
        if (draft is null)
        {
            if (request.ExpectedDraftVersion != 0 || request.BaseVersion < 1 || request.BaseVersion > consultation.Version)
                return Conflict(new ProblemDetails { Title = "The consultation or draft changed. Reload before editing." });
            draft = new ConsultationDraft
            {
                Id = Guid.NewGuid().ToString(), ClinicId = ClinicId, ConsultationId = consultationId,
                AuthorObjectId = actorId, BaseVersion = request.BaseVersion
            };
            dbContext.ConsultationDrafts.Add(draft);
        }
        else
        {
            if (request.ExpectedDraftVersion != draft.Version ||
                (request.Rebase ? request.BaseVersion != consultation.Version : request.BaseVersion != draft.BaseVersion))
                return Conflict(new ProblemDetails { Title = "The consultation or draft changed. Reload before editing." });
            if (request.Rebase) draft.BaseVersion = request.BaseVersion;
        }
        draft.Content = JsonSerializer.Serialize(request.Content);
        draft.Version++;
        draft.UpdatedAt = DateTimeOffset.UtcNow;
        try { await dbContext.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict(new ProblemDetails { Title = "The draft changed in another session." }); }
        catch (DbUpdateException)
        {
            if (await dbContext.ConsultationDrafts.AsNoTracking().AnyAsync(item =>
                item.ConsultationId == consultationId && item.AuthorObjectId == actorId && item.Id != draft.Id))
                return Conflict(new ProblemDetails { Title = "The draft changed in another session." });
            throw;
        }
        return Ok(MapDraft(draft));
    }

    [HttpDelete("consultations/{consultationId}/draft")]
    [RequireClinicRole(ClinicRoles.Veterinarian, ClinicRoles.ClinicAdmin)]
    public async Task<IActionResult> DeleteDraft(string consultationId, [FromQuery] int expectedVersion)
    {
        var consultation = await dbContext.Consultations.AsNoTracking()
            .SingleOrDefaultAsync(item => item.ClinicId == ClinicId && item.Id == consultationId);
        if (consultation is null) return NotFound();
        if (currentClinic.Role == ClinicRoles.ClinicAdmin && consultation.Status != "Completed") return Forbid();
        var draft = await dbContext.ConsultationDrafts.SingleOrDefaultAsync(item =>
            item.ClinicId == ClinicId && item.ConsultationId == consultationId && item.AuthorObjectId == User.FindFirstValue("oid"));
        if (draft is null || draft.Version != expectedVersion)
            return Conflict(new ProblemDetails { Title = "The draft changed in another session." });
        dbContext.ConsultationDrafts.Remove(draft);
        try { await dbContext.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict(new ProblemDetails { Title = "The draft changed in another session." }); }
        return NoContent();
    }

    [HttpGet("prescription-suggestions")]
    [RequireClinicRole(ClinicRoles.Veterinarian, ClinicRoles.ClinicAdmin)]
    public async Task<ActionResult<PrescriptionSuggestions>> GetPrescriptionSuggestions([FromQuery] string? query, [FromQuery] string? medication)
    {
        if (query?.Length > 200 || medication?.Length > 200) return ValidationProblem("Search terms must not exceed 200 characters.");
        var term = query?.Trim().ToLowerInvariant();
        var selectedMedication = medication?.Trim().ToLowerInvariant();
        var items = dbContext.PrescriptionItems.AsNoTracking().Where(item => item.Prescription.ClinicId == ClinicId);
        var medications = await items.Where(item => item.MedicationName != "" &&
                (string.IsNullOrEmpty(term) || item.MedicationName.ToLower().Contains(term)))
            .Select(item => item.MedicationName).Distinct().OrderBy(name => name).Take(20).ToListAsync();
        var concentrations = string.IsNullOrEmpty(selectedMedication) ? [] : await items
            .Where(item => item.MedicationName.ToLower() == selectedMedication && item.Concentration != "")
            .Select(item => item.Concentration).Distinct().OrderBy(name => name).Take(20).ToListAsync();
        return Ok(new PrescriptionSuggestions(medications, concentrations));
    }

    [HttpPut("consultations/{consultationId}")]
    [RequireClinicRole(ClinicRoles.Veterinarian, ClinicRoles.ClinicAdmin)]
    public async Task<ActionResult<ConsultationDetail>> UpdateConsultation(string consultationId, UpdateConsultationRequest request)
    {
        if (request.Status is not ("InProgress" or "Completed"))
        {
            return ValidationProblem("Status must be InProgress or Completed.");
        }
        if (request.PreserveIncompletePrescriptionDraft && request.Status != "InProgress")
            return ValidationProblem("An incomplete prescription draft can only be preserved while saving in-progress clinical notes.");
        if (!request.PreserveIncompletePrescriptionDraft && request.PrescriptionItems.Any(item => string.IsNullOrWhiteSpace(item.MedicationName) ||
            string.IsNullOrWhiteSpace(item.Presentation) || string.IsNullOrWhiteSpace(item.DosageDirections)))
            return ValidationProblem("Each prescription item requires medication, presentation, and dosage directions.");

        var consultation = await dbContext.Consultations
            .Include(candidate => candidate.Patient)
            .ThenInclude(patient => patient.Guardian)
            .Include(candidate => candidate.Prescription)
            .ThenInclude(prescription => prescription!.Items)
            .SingleOrDefaultAsync(candidate => candidate.ClinicId == ClinicId && candidate.Id == consultationId);
        if (consultation is null)
        {
            return NotFound();
        }
        if (currentClinic.Role == ClinicRoles.ClinicAdmin && consultation.Status != "Completed")
            return Forbid();
        if (consultation.Status is not ("InProgress" or "Completed") ||
            (consultation.Status == "Completed" && request.Status != "Completed"))
            return Conflict(new ProblemDetails { Title = "Cancelled records cannot be edited and completed records cannot be reopened." });
        if (request.ExpectedVersion != consultation.Version)
            return Conflict(new ProblemDetails { Title = "The consultation changed. Reload it before saving." });

        ConsultationDraft? retainedDraft = null;
        if (request.PreserveIncompletePrescriptionDraft)
        {
            if (consultation.Status != "InProgress" || request.ExpectedDraftVersion is null)
                return Conflict(new ProblemDetails { Title = "Only the current in-progress draft can be preserved." });
            retainedDraft = await dbContext.ConsultationDrafts.SingleOrDefaultAsync(item =>
                item.ClinicId == ClinicId && item.ConsultationId == consultationId && item.AuthorObjectId == User.FindFirstValue("oid"));
            if (retainedDraft is null || retainedDraft.Version != request.ExpectedDraftVersion || retainedDraft.BaseVersion != consultation.Version)
                return Conflict(new ProblemDetails { Title = "The consultation or draft changed. Reload it before saving." });
            var content = JsonSerializer.Deserialize<ClinicalDraftContent>(retainedDraft.Content)
                ?? throw new InvalidOperationException("The saved clinical draft has invalid content.");
            if (content.PrescriptionItems is null || !content.PrescriptionItems.Any(item =>
                string.IsNullOrWhiteSpace(item.MedicationName) || string.IsNullOrWhiteSpace(item.Presentation) ||
                string.IsNullOrWhiteSpace(item.DosageDirections)))
                return ValidationProblem("This save mode requires an incomplete medication in the private draft.");
            if (!string.Equals(content.ChiefComplaint.Trim(), request.ChiefComplaint.Trim(), StringComparison.Ordinal) ||
                !string.Equals(content.ClinicalNotes.Trim(), request.ClinicalNotes.Trim(), StringComparison.Ordinal) ||
                !string.Equals(content.Diagnosis.Trim(), request.Diagnosis.Trim(), StringComparison.Ordinal) ||
                !string.Equals(content.Instructions.Trim(), request.Instructions.Trim(), StringComparison.Ordinal))
                return Conflict(new ProblemDetails { Title = "Save the current draft before updating the clinical record." });
        }
        else if (request.ExpectedDraftVersion is not null)
        {
            var draft = await dbContext.ConsultationDrafts.SingleOrDefaultAsync(item =>
                item.ClinicId == ClinicId && item.ConsultationId == consultationId && item.AuthorObjectId == User.FindFirstValue("oid"));
            if (draft is null || draft.Version != request.ExpectedDraftVersion || draft.BaseVersion != consultation.Version)
                return Conflict(new ProblemDetails { Title = "The consultation or draft changed. Reload it before saving." });
            dbContext.ConsultationDrafts.Remove(draft);
        }

        var isCompleting = consultation.Status == "InProgress" && request.Status == "Completed";
        consultation.ChiefComplaint = request.ChiefComplaint.Trim();
        consultation.ClinicalNotes = request.ClinicalNotes.Trim();
        consultation.Diagnosis = request.Diagnosis.Trim();
        consultation.Instructions = request.Instructions.Trim();
        consultation.Status = request.Status;
        consultation.Version++;
        if (retainedDraft is not null)
        {
            retainedDraft.BaseVersion = consultation.Version;
            retainedDraft.Version++;
            retainedDraft.UpdatedAt = DateTimeOffset.UtcNow;
        }
        else
        {
            var prescription = consultation.Prescription;
            if (prescription is null)
            {
                prescription = new Prescription
                {
                    Id = Guid.NewGuid().ToString(),
                    ClinicId = ClinicId,
                    ConsultationId = consultation.Id
                };
                consultation.Prescription = prescription;
            }

            var retainedIds = request.PrescriptionItems.Where(item => item.Id is not null).Select(item => item.Id).ToHashSet();
            if (retainedIds.Count != request.PrescriptionItems.Count(item => item.Id is not null) ||
                retainedIds.Any(id => !prescription.Items.Any(item => item.Id == id)))
                return ValidationProblem("Prescription item identifiers must belong to this consultation and cannot be repeated.");
            foreach (var removed in prescription.Items.Where(item => !retainedIds.Contains(item.Id)).ToList())
            {
                dbContext.PrescriptionItems.Remove(removed);
                prescription.Items.Remove(removed);
            }
            foreach (var item in request.PrescriptionItems.OrderBy(item => item.SortOrder))
            {
                var existingItem = prescription.Items.SingleOrDefault(candidate => candidate.Id == item.Id);
                if (existingItem is null)
                {
                    existingItem = new PrescriptionItem { Id = Guid.NewGuid().ToString() };
                    prescription.Items.Add(existingItem);
                }
                existingItem.MedicationName = item.MedicationName.Trim();
                existingItem.Presentation = item.Presentation.Trim();
                existingItem.Concentration = item.Concentration.Trim();
                existingItem.DosageDirections = item.DosageDirections.Trim();
                existingItem.SortOrder = item.SortOrder;
            }

            prescription.DiagnosisSnapshot = consultation.Diagnosis;
            prescription.Instructions = consultation.Instructions;
            prescription.IsFinalized = request.Status == "Completed";
            prescription.FinalizedAt = isCompleting ? DateTimeOffset.UtcNow : prescription.FinalizedAt;
            prescription.LastUpdatedAt = DateTimeOffset.UtcNow;
        }
        if (isCompleting)
        {
            var visitDate = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(consultation.StartedAt,
                TimeZoneInfo.FindSystemTimeZoneById((await dbContext.Clinics.SingleAsync(clinic => clinic.Id == ClinicId)).TimeZoneId)).DateTime);
            if (consultation.Patient.LastVisit is null || consultation.Patient.LastVisit < visitDate)
                consultation.Patient.LastVisit = visitDate;
            var appointment = await dbContext.Appointments.SingleOrDefaultAsync(candidate =>
                candidate.ClinicId == ClinicId && candidate.ConsultationId == consultation.Id);
            if (appointment is not null) { appointment.Status = "Completed"; appointment.Version++; }
        }
        try { await dbContext.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict(new ProblemDetails { Title = "The consultation changed. Reload it before saving." }); }
        return Ok(MapConsultation(consultation, retainedDraft is null ? null : MapDraft(retainedDraft)));
    }

    [HttpDelete("consultations/{consultationId}")]
    [RequireClinicRole(ClinicRoles.ClinicAdmin, ClinicRoles.SuperAdmin, ClinicRoles.Veterinarian, ClinicRoles.Staff)]
    public async Task<IActionResult> DeleteConsultation(string consultationId)
    {
        var consultation = await dbContext.Consultations
            .SingleOrDefaultAsync(candidate => candidate.ClinicId == ClinicId && candidate.Id == consultationId);

        if (consultation is null)
        {
            return NotFound();
        }

        return Conflict(new ProblemDetails { Title = "Clinical records are retained and cannot be deleted." });
    }

    [HttpPost("consultations/{consultationId}/cancel")]
    [RequireClinicRole(ClinicRoles.Veterinarian)]
    public async Task<IActionResult> CancelConsultation(string consultationId, CancelConsultationRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Reason) || request.Reason.Length > 1000)
            return ValidationProblem("A cancellation reason of at most 1000 characters is required.");
        var record = await dbContext.Consultations.SingleOrDefaultAsync(candidate => candidate.ClinicId == ClinicId && candidate.Id == consultationId);
        if (record is null) return NotFound();
        if (record.Status != "InProgress" || record.Version != request.ExpectedVersion)
            return Conflict(new ProblemDetails { Title = "Only the current in-progress record can be cancelled." });
        record.Status = "Cancelled";
        record.CancellationReason = request.Reason.Trim();
        record.Version++;
        var appointment = await dbContext.Appointments.SingleOrDefaultAsync(candidate =>
            candidate.ClinicId == ClinicId && candidate.ConsultationId == record.Id);
        if (appointment is not null) { appointment.Status = "Cancelled"; appointment.Version++; }
        try { await dbContext.SaveChangesAsync(); }
        catch (DbUpdateConcurrencyException) { return Conflict(new ProblemDetails { Title = "The record changed. Reload before cancelling." }); }
        return NoContent();
    }

    private static ConsultationDetail MapConsultation(Consultation consultation, ClinicalDraftSummary? draft = null) => new(
        consultation.Id,
        consultation.PatientId,
        consultation.Patient.Name,
        consultation.Patient.Guardian.Name,
        consultation.ClinicianName,
        consultation.StartedAt,
        consultation.Status,
        consultation.ChiefComplaint,
        consultation.ClinicalNotes,
        consultation.Diagnosis,
        consultation.Instructions,
        consultation.Prescription?.LastUpdatedAt,
        consultation.Prescription?.Items
            .OrderBy(item => item.SortOrder)
            .Select(item => new PrescriptionItemSummary(item.Id, item.MedicationName, item.Presentation, item.Concentration, item.DosageDirections, item.SortOrder))
            .ToList() ?? [],
        consultation.Version,
        consultation.ClinicianTitles,
        consultation.ClinicianLicenseNumber,
        consultation.ClinicianPhone,
        consultation.CancellationReason,
        draft);

    private static ClinicalDraftSummary MapDraft(ConsultationDraft draft) => new(
        JsonSerializer.Deserialize<ClinicalDraftContent>(draft.Content)
            ?? throw new InvalidOperationException("The saved clinical draft has invalid content."),
        draft.BaseVersion, draft.Version, draft.UpdatedAt);
}
