using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EasyVetClinic.Api.Controllers;

/// <summary>Photo name without its extension. Leave blank for the upload date.</summary>
public sealed record RenamePhotoRequest(string? Name);

[ApiController, Authorize, RequireClinicAccess]
[Route("api/patients/{patientId}/files")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PatientFilesController(IPatientFiles files) : ControllerBase
{
    private const int MaxBytes = 10 * 1024 * 1024;

    [HttpGet, EndpointSummary("List patient files, newest first")]
    public async Task<ActionResult<List<PatientFileResponse>>> List(string patientId, CancellationToken ct)
    {
        if (!await files.HasPatient(patientId, ct)) return NotFound();
        return Ok(await files.List(patientId, ct));
    }

    [HttpGet("{id:guid}"), EndpointSummary("Download a patient attachment")]
    public async Task<IActionResult> Download(string patientId, Guid id, CancellationToken ct)
    {
        var file = await files.Find(patientId, id, ct);
        if (file is null) return NotFound();
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(file.Content, file.ContentType, file.FileName);
    }

    [HttpPut("{id:guid}/portrait"), EndpointSummary("Use an attached image as the patient's profile photo")]
    [RequireClinicRole(ClinicRoles.Veterinarian)]
    public async Task<IActionResult> SetPortrait(string patientId, Guid id, CancellationToken ct) =>
        await files.SetPortrait(patientId, id, ct) ? NoContent() : NotFound();

    private static bool InvalidName(string? name) =>
        name is not null && (name.Length > 195 || name.Any(char.IsControl) || name.IndexOfAny(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) >= 0);

    [HttpPut("{id:guid}/name"), EndpointSummary("Rename a patient photo")]
    [RequireClinicRole(ClinicRoles.Veterinarian)]
    public async Task<IActionResult> Rename(string patientId, Guid id, RenamePhotoRequest request, CancellationToken ct)
    {
        if (InvalidName(request.Name)) return ValidationProblem("Choose a valid photo name up to 195 characters.");
        var name = await files.RenamePhoto(patientId, id, request.Name, ct);
        return name is null ? NotFound() : Ok(new { fileName = name });
    }

    [HttpDelete("{id:guid}"), EndpointSummary("Delete a patient photo and clear its portrait")]
    [RequireClinicRole(ClinicRoles.Veterinarian)]
    public async Task<IActionResult> Delete(string patientId, Guid id, CancellationToken ct) =>
        await files.DeletePhoto(patientId, id, ct) ? NoContent() : NotFound();

    [HttpPost, EndpointSummary("Attach a JPEG, PNG or PDF to a patient")]
    [RequireClinicRole(ClinicRoles.Veterinarian)]
    [RequestSizeLimit(MaxBytes + 65536)]
    public async Task<ActionResult<PatientFileResponse>> Upload(string patientId, IFormFile file, [FromForm] string? photoName, CancellationToken ct)
    {
        if (!await files.HasPatient(patientId, ct)) return NotFound();
        var name = Path.GetFileName(file.FileName.Replace('\\', '/')).Trim();
        if (name.Length is 0 or > 200 || name.Any(char.IsControl))
            return ValidationProblem("Provide a file name of up to 200 characters.");
        if (file.Length is 0 or > MaxBytes)
            return ValidationProblem("Choose a non-empty file up to 10 MB.");

        var content = new byte[(int)file.Length];
        await using var stream = file.OpenReadStream();
        await stream.ReadExactlyAsync(content, ct);
        var type = Path.GetExtension(name).ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" when PatientFileStorage.ImageType(content) == "image/jpeg" => "image/jpeg",
            ".png" when PatientFileStorage.ImageType(content) == "image/png" => "image/png",
            ".pdf" when content.AsSpan().StartsWith("%PDF-"u8) => "application/pdf",
            _ => null
        };
        if (type is null) return ValidationProblem("Choose a JPEG, PNG or PDF with a matching file extension.");
        var uploaded = DateTimeOffset.UtcNow;
        if (type.StartsWith("image/"))
        {
            if (InvalidName(photoName)) return ValidationProblem("Choose a valid photo name up to 195 characters.");
            name = PatientFiles.PhotoName(photoName, uploaded, name);
        }
        var saved = await files.Add(new PatientFile
        {
            PatientId = patientId, FileName = name, ContentType = type,
            UploadedAt = uploaded, UploadedBy = User.FindFirst("name")?.Value ?? User.FindFirst("oid")!.Value
        }, content, ct);
        return CreatedAtAction(nameof(Download), new { patientId, id = saved.Id }, saved);
    }
}
