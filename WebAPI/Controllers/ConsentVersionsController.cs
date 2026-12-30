using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Models;
using EasyVetClinic.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace EasyVetClinic.Api.Controllers;

[ApiController, Authorize, RequireClinicAccess]
[Route("api/patients/{patientId}/consents")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ConsentVersionsController(ClinicDbContext db, CurrentClinic clinic, ConsentSeal seal) : ControllerBase
{
    private sealed record Archive(string ClinicId, string PatientId, string ActorId, ConsentSummary Summary,
        ConsentContent Content, bool ApprovedClauses);

    private IQueryable<ConsentVersion> Versions(string patientId) => db.ConsentVersions.AsNoTracking()
        .Where(item => item.ClinicId == clinic.Id && item.PatientId == patientId);

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<ConsentSummary>>> List(string patientId, CancellationToken ct)
    {
        if (!await db.Patients.AnyAsync(patient => patient.ClinicId == clinic.Id && patient.Id == patientId, ct))
            return NotFound();
        var history = await Versions(patientId).Select(item => new ConsentSummary(item.Id, item.DocumentType,
            item.Version, item.GuardianName, item.IsSigned, item.IssuedAt, item.RecordedBy)).ToListAsync(ct);
        return Ok(history.OrderByDescending(item => item.IssuedAt).ThenByDescending(item => item.Version));
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<ConsentDetail>> Get(string patientId, Guid id, CancellationToken ct)
    {
        var version = await Versions(patientId).SingleOrDefaultAsync(item => item.Id == id, ct);
        return version is null ? NotFound() : ReadVersion(version);
    }

    [HttpPost, RequestSizeLimit(1024 * 1024)]
    public async Task<ActionResult<ConsentDetail>> Issue(string patientId, IssueConsentRequest request, CancellationToken ct)
    {
        var content = request.Content;
        if (request.Id == Guid.Empty || !ClinicDocuments.Forms.TryGetValue(content.DocumentType, out var form) ||
            content.Language is not ("en" or "es") || content.TemplateVersion < 0 ||
            string.IsNullOrWhiteSpace(content.Representative) || content.Representative.Length > 200 ||
            content.AdditionalInformation.Length > 20000 || content.Clauses.Length > 20000 ||
            content.ClinicAddress.Length > 2000 || content.Logo is { } logo &&
                (logo.Length > 300000 || PatientFileStorage.ImageType(logo) != "image/png"))
            return ValidationProblem("Check the document, representative and clinic details.");
        var previous = await Versions(patientId).SingleOrDefaultAsync(item => item.Id == request.Id, ct);
        if (previous is not null) return ReadVersion(previous, content);

        var patient = await db.Patients.AsNoTracking()
            .Where(item => item.Id == patientId && item.ClinicId == clinic.Id)
            .Select(item => new { item.Name, item.GuardianId, item.Clinic.Language, item.Clinic.Theme,
                ClinicName = item.Clinic.Name, item.Clinic.Description }).SingleOrDefaultAsync(ct);
        if (patient is null) return NotFound();
        var guardian = await db.Guardians.AsNoTracking()
            .Where(item => item.ClinicId == clinic.Id && item.Id == content.GuardianId &&
                (item.Id == patient.GuardianId || item.PatientGuardians.Any(link => link.PatientId == patientId)))
            .Select(item => item.Name).SingleOrDefaultAsync(ct);
        if (guardian is null) return NotFound();
        if (content.Fields.GetValueOrDefault("Patient") != patient.Name || content.Fields.GetValueOrDefault("Guardian") != guardian ||
            content.Language != patient.Language || content.Theme != patient.Theme ||
            content.ClinicName != patient.ClinicName || content.ClinicDescription != patient.Description)
            return Conflict(new ProblemDetails { Detail = "The patient, guardian or clinic changed. Reload and review the document again." });
        if (!ValidFields(form, content))
            return ValidationProblem("Complete the required fields and check the document dates.");
        if (!content.HasValidSignatures())
            return ValidationProblem("Check the signatures and confirm the agreement before saving.");

        var template = await db.ClinicDocumentTemplates.AsNoTracking()
            .SingleOrDefaultAsync(item => item.ClinicId == clinic.Id && item.DocumentType == content.DocumentType, ct);
        var approved = !string.IsNullOrWhiteSpace(template?.Clauses);
        var clauses = approved ? template!.Clauses : string.Join('\n', content.Language == "es" ? form.Es : form.En);
        if ((template?.Version ?? 0) != content.TemplateVersion || content.Clauses != clauses)
            return Conflict(new ProblemDetails { Detail = "The clauses changed. Reload and review the document before signing again." });

        var latest = await Versions(patientId).Where(item => item.DocumentType == content.DocumentType)
            .MaxAsync(item => (int?)item.Version, ct) ?? 0;
        var actor = User.FindFirstValue("oid")!;
        var summary = new ConsentSummary(request.Id, content.DocumentType, latest + 1, guardian,
            content.Acknowledged, DateTimeOffset.UtcNow, User.FindFirstValue("name") ?? actor);
        var snapshot = JsonSerializer.Serialize(new Archive(clinic.Id, patientId, actor, summary, content, approved), JsonSerializerOptions.Web);
        var (publicKey, signature) = seal.Sign(snapshot);
        var version = new ConsentVersion
        {
            Id = request.Id, ClinicId = clinic.Id, PatientId = patientId, GuardianId = content.GuardianId,
            GuardianName = guardian, Version = summary.Version, DocumentType = summary.DocumentType,
            IsSigned = summary.IsSigned, IssuedAt = summary.IssuedAt, RecordedBy = summary.RecordedBy,
            ActorId = actor, Snapshot = snapshot, PublicKey = publicKey, Seal = signature
        };
        db.ConsentVersions.Add(version);
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException ex) when (CommercialPersistence.IsUniqueViolation(ex))
        {
            previous = await Versions(patientId).SingleOrDefaultAsync(item => item.Id == request.Id, ct);
            if (previous is not null) return ReadVersion(previous, content);
            return Conflict(new ProblemDetails { Detail = "Another version was issued. Review the history before trying again." });
        }
        return CreatedAtAction(nameof(Get), new { patientId, id = request.Id }, Detail(summary, content, approved, snapshot));
    }

    private ActionResult<ConsentDetail> ReadVersion(ConsentVersion item, ConsentContent? retry = null)
    {
        var archive = ConsentSeal.Verify(item.Snapshot, item.PublicKey, item.Seal)
            ? JsonSerializer.Deserialize<Archive>(item.Snapshot, JsonSerializerOptions.Web) : null;
        if (archive is null || archive.ClinicId != clinic.Id || archive.PatientId != item.PatientId ||
            archive.Summary.Id != item.Id || archive.Summary.Version != item.Version || archive.ActorId != item.ActorId ||
            archive.Content.GuardianId != item.GuardianId || archive.Content.DocumentType != item.DocumentType ||
            archive.Summary.GuardianName != item.GuardianName || archive.Summary.RecordedBy != item.RecordedBy ||
            archive.Summary.IsSigned != item.IsSigned || archive.Summary.IssuedAt != item.IssuedAt)
            return Conflict(new ProblemDetails { Detail = "This version failed its integrity check. Contact the clinic administrator." });
        if (retry is not null && (archive.ActorId != User.FindFirstValue("oid") ||
            JsonSerializer.Serialize(retry) != JsonSerializer.Serialize(archive.Content)))
            return Conflict(new ProblemDetails { Detail = "This request already issued a different document. Review the history." });
        return Ok(Detail(archive.Summary, archive.Content, archive.ApprovedClauses, item.Snapshot));
    }

    private static ConsentDetail Detail(ConsentSummary summary, ConsentContent content, bool approved, string snapshot) =>
        new(summary, content, approved, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(snapshot))));

    private static bool ValidFields(ConsentForm form, ConsentContent content)
    {
        string[] common = content.DocumentType == "privacy-policy"
            ? ["Date", "Patient", "Guardian", "Phone"]
            : ["Date", "Patient", "Species", "Breed", "Sex", "Color", "Weight", "Age", "Guardian", "Phone", "Address"];
        var fields = content.Fields;
        if (fields.Count != common.Length + form.Fields.Length ||
            common.Concat(form.Fields).Any(key => !fields.TryGetValue(key, out var text) || text is null || text.Length > 2000) ||
            content.Acknowledged && form.Required.Any(key => string.IsNullOrWhiteSpace(fields[key]))) return false;
        static bool Date(string value, out DateOnly date) =>
            DateOnly.TryParseExact(value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date);
        if (!Date(fields["Date"], out _) || fields.Any(field => field.Key.EndsWith(" date", StringComparison.Ordinal)
            && field.Value.Length > 0 && !Date(field.Value, out _))) return false;
        return content.DocumentType != "boarding-contract" ||
            Date(fields["Admission date"], out var admission) && Date(fields["Departure date"], out var departure) &&
            departure >= admission && fields["Nights"] == (departure.DayNumber - admission.DayNumber).ToString(CultureInfo.InvariantCulture);
    }
}
