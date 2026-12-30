using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Models;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;

namespace EasyVetClinic.Api.Services;

public interface IClinicDocuments
{
    Task<IReadOnlyList<DocumentTemplateResponse>> List(string clinicId, CancellationToken ct);
    Task<bool> Save(string clinicId, string type, UpdateDocumentTemplateRequest request, string actor, CancellationToken ct);
}

public sealed record ConsentForm(string Label, string[] Fields, string[] Required, string[] En, string[] Es);

public sealed class ClinicDocuments(ClinicDbContext db) : IClinicDocuments
{
    internal static readonly IReadOnlyDictionary<string, ConsentForm> Forms = LoadForms();
    public static readonly string[] Types = [.. Forms.Keys, "health-certificate", "medical-report"];

    private static Dictionary<string, ConsentForm> LoadForms()
    {
        using var stream = typeof(ClinicDocuments).Assembly.GetManifestResourceStream("ConsentForms.json")
            ?? throw new InvalidOperationException("Missing consent form definitions.");
        return JsonSerializer.Deserialize<Dictionary<string, ConsentForm>>(stream, JsonSerializerOptions.Web)
            ?? throw new InvalidOperationException("Invalid consent form definitions.");
    }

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
