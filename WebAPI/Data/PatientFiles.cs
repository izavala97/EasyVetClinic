using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text;

namespace EasyVetClinic.Api.Data;

/// <summary>Patient attachment metadata without the file contents.</summary>
public sealed record PatientFileResponse(Guid Id, string FileName, string ContentType, int Size, DateTimeOffset UploadedAt, string UploadedBy);

public interface IPatientFiles
{
    Task<bool> HasPatient(string patientId, CancellationToken ct);
    Task<List<PatientFileResponse>> List(string patientId, CancellationToken ct);
    Task<PatientDownload?> Find(string patientId, Guid id, CancellationToken ct);
    Task<bool> SetPortrait(string patientId, Guid id, CancellationToken ct);
    Task<PatientFileResponse> Add(PatientFile file, byte[] content, CancellationToken ct);
}

public sealed record PatientDownload(string FileName, string ContentType, Stream Content);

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
            .Select(f => new PatientFileResponse(f.Id, f.FileName, f.ContentType, f.StoredSize ?? f.Content!.Length, f.UploadedAt, f.UploadedBy))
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

    public async Task<bool> SetPortrait(string patientId, Guid id, CancellationToken ct)
    {
        if (!await ForPatient(patientId).AnyAsync(f => f.Id == id && f.ContentType.StartsWith("image/"), ct))
            return false;

        var url = $"/api/patients/{patientId}/files/{id}";
        return await db.Patients.Where(p => p.Id == patientId && p.ClinicId == clinic.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(p => p.PhotoUrl, url), ct) == 1;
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
        return new(file.Id, file.FileName, file.ContentType, content.Length, file.UploadedAt, file.UploadedBy);
    }
}
