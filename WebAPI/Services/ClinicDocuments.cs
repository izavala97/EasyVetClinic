using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace EasyVetClinic.Api.Services;

public interface IClinicDocuments
{
    Task<IReadOnlyList<DocumentTemplateResponse>> List(string clinicId, CancellationToken ct);
    Task<bool> Save(string clinicId, string type, UpdateDocumentTemplateRequest request, string actor, CancellationToken ct);
}

public sealed class ClinicDocuments(ClinicDbContext db) : IClinicDocuments
{
    public static readonly string[] Types = ["hospitalization", "surgical-consent", "grooming", "euthanasia", "boarding-contract", "discharge", "health-certificate", "medical-report"];

    public async Task<IReadOnlyList<DocumentTemplateResponse>> List(string clinicId, CancellationToken ct)
    {
        var saved = await db.ClinicDocumentTemplates.AsNoTracking().Where(item => item.ClinicId == clinicId).ToListAsync(ct);
        return Types.Select(type =>
        {
            var item = saved.SingleOrDefault(item => item.DocumentType == type);
            return new DocumentTemplateResponse(type, item?.Clauses ?? "", item?.Version ?? 0, item?.UpdatedAt);
        }).ToList();
    }

    public async Task<bool> Save(string clinicId, string type, UpdateDocumentTemplateRequest request, string actor, CancellationToken ct)
    {
        var item = await db.ClinicDocumentTemplates.SingleOrDefaultAsync(item => item.ClinicId == clinicId && item.DocumentType == type, ct);
        if ((item?.Version ?? 0) != request.ExpectedVersion) return false;
        if (item is null)
        {
            item = new() { ClinicId = clinicId, DocumentType = type };
            db.ClinicDocumentTemplates.Add(item);
        }
        item.Clauses = request.Clauses.Trim();
        item.UpdatedAt = DateTimeOffset.UtcNow;
        item.UpdatedBy = actor;
        item.Version++;
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { return false; }
        catch (DbUpdateException ex) when (CommercialPersistence.IsUniqueViolation(ex)) { return false; }
        return true;
    }
}
