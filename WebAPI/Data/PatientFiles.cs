using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text;

namespace EasyVetClinic.Api.Data;

/// <summary>Patient attachment metadata without the file contents.</summary>
public sealed record PatientFileResponse(Guid Id, string FileName, string ContentType, int Size, DateTimeOffset UploadedAt, string UploadedBy, string Description);

public interface IPatientFiles
{
    Task<bool> HasPatient(string patientId, CancellationToken ct);
    Task<List<PatientFileResponse>> List(string patientId, CancellationToken ct);
    Task<PatientFileMetadata?> FindMetadata(string patientId, Guid id, CancellationToken ct);
    Task<PatientDownload?> Find(string patientId, Guid id, CancellationToken ct);
    Task<bool> SetPortrait(string patientId, Guid id, CancellationToken ct);
    Task<PatientFileResponse?> UpdatePhoto(string patientId, Guid id, string? name, string? description, CancellationToken ct);
    Task<bool> DeleteFile(string patientId, Guid id, CancellationToken ct);
    Task<PatientFileResponse> Add(PatientFile file, byte[] content, CancellationToken ct);
}

public sealed record PatientDownload(string FileName, string ContentType, Stream Content);
public sealed record PatientFileMetadata(string FileName, string ContentType);

public sealed class PatientFiles(ClinicDbContext db, CurrentClinic clinic, IPatientFileStorage storage,
    ILogger<PatientFiles> logger) : IPatientFiles
{
    private string Key(Guid id) => $"{Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(clinic.Id)))}/{id:N}";

    private IQueryable<PatientFile> ForPatient(string patientId) =>
        db.PatientFiles.AsNoTracking().Where(f => f.PatientId == patientId && f.Patient.ClinicId == clinic.Id);

    public Task<bool> HasPatient(string patientId, CancellationToken ct) =>
        db.Patients.AnyAsync(p => p.Id == patientId && p.ClinicId == clinic.Id, ct);

    public async Task<List<PatientFileResponse>> List(string patientId, CancellationToken ct)
    {
        var files = await ForPatient(patientId)
            .Select(f => new PatientFileResponse(f.Id, f.FileName, f.ContentType, f.StoredSize ?? f.Content!.Length, f.UploadedAt, f.UploadedBy, f.Description))
            .ToListAsync(ct);
        return files.OrderByDescending(f => f.UploadedAt).ToList();
    }

    public async Task<PatientDownload?> Find(string patientId, Guid id, CancellationToken ct)
    {
        var file = await ForPatient(patientId).SingleOrDefaultAsync(f => f.Id == id, ct);
        if (file is null) return null;
        var stream = file.Content is not null
            ? new MemoryStream(file.Content, writable: false)
            : await storage.Read(Key(id), ct);
        return new(file.FileName, file.ContentType, stream);
    }

    public Task<PatientFileMetadata?> FindMetadata(string patientId, Guid id, CancellationToken ct) =>
        ForPatient(patientId).Where(f => f.Id == id)
            .Select(f => new PatientFileMetadata(f.FileName, f.ContentType)).SingleOrDefaultAsync(ct);

    public async Task<bool> SetPortrait(string patientId, Guid id, CancellationToken ct)
    {
        var url = $"/api/patients/{patientId}/files/{id}";
        return await db.Patients.Where(p => p.Id == patientId && p.ClinicId == clinic.Id &&
                db.PatientFiles.Any(f => f.PatientId == p.Id && f.Id == id && f.ContentType.StartsWith("image/")))
            .ExecuteUpdateAsync(set => set.SetProperty(p => p.PhotoUrl, url), ct) == 1;
    }

    public async Task<PatientFileResponse?> UpdatePhoto(string patientId, Guid id, string? name, string? description, CancellationToken ct)
    {
        var photo = ForPatient(patientId).Where(f => f.Id == id);
        var info = await photo.Select(f => new { f.FileName, f.UploadedAt, f.ContentType }).SingleOrDefaultAsync(ct);
        if (info is null) return null;
        var fileName = string.IsNullOrWhiteSpace(name) && !info.ContentType.StartsWith("image/", StringComparison.Ordinal)
            ? info.FileName
            : PhotoName(name, info.UploadedAt, info.FileName);
        var updated = description is null
            ? await photo.ExecuteUpdateAsync(set => set.SetProperty(f => f.FileName, fileName), ct)
            : await photo.ExecuteUpdateAsync(set => set.SetProperty(f => f.FileName, fileName)
                .SetProperty(f => f.Description, description.Trim()), ct);
        if (updated != 1) return null;
        return (await List(patientId, ct)).SingleOrDefault(f => f.Id == id);
    }

    public static string PhotoName(string? name, DateTimeOffset uploaded, string original) =>
        (string.IsNullOrWhiteSpace(name) ? $"Photo {uploaded.UtcDateTime:yyyy-MM-dd HH-mm-ss} UTC" : name.Trim())
        + Path.GetExtension(original);

    public async Task<bool> DeleteFile(string patientId, Guid id, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var file = ForPatient(patientId).Where(f => f.Id == id);
        var external = await file.AnyAsync(f => f.Content == null, ct);
        if (await file.ExecuteDeleteAsync(ct) == 0) return false;
        var url = $"/api/patients/{patientId}/files/{id}";
        await db.Patients.Where(p => p.Id == patientId && p.ClinicId == clinic.Id && p.PhotoUrl == url)
            .ExecuteUpdateAsync(set => set.SetProperty(p => p.PhotoUrl, string.Empty), ct);
        if (external) await storage.Delete(Key(id), CancellationToken.None);
        await transaction.CommitAsync(CancellationToken.None);
        return true;
    }

    public async Task<PatientFileResponse> Add(PatientFile file, byte[] content, CancellationToken ct)
    {
        file.Id = Guid.NewGuid();
        file.StoredSize = content.Length;
        var key = Key(file.Id);
        await storage.Write(key, content, ct);
        db.PatientFiles.Add(file);
        try
        {
            await db.SaveChangesAsync(CancellationToken.None);
        }
        catch (DbUpdateException ex)
        {
            // A failed acknowledgement does not guarantee the transaction rolled back.
            logger.LogError(ex, "Verify attachment metadata before cleaning up storage object {Key}", key);
            throw;
        }
        return new(file.Id, file.FileName, file.ContentType, content.Length, file.UploadedAt, file.UploadedBy, file.Description);
    }
}
