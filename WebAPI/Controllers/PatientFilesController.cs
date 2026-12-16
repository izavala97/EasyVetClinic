using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EasyVetClinic.Api.Controllers;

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

    [HttpPost, EndpointSummary("Attach a JPEG, PNG or PDF to a patient")]
    [RequireClinicRole(ClinicRoles.Veterinarian)]
    [RequestSizeLimit(MaxBytes + 65536)]
    public async Task<ActionResult<PatientFileResponse>> Upload(string patientId, IFormFile file, CancellationToken ct)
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
            ".jpg" or ".jpeg" when content is [0xff, 0xd8, 0xff, ..] => "image/jpeg",
            ".png" when content is [137, 80, 78, 71, 13, 10, 26, 10, ..] => "image/png",
            ".pdf" when content.AsSpan().StartsWith("%PDF-"u8) => "application/pdf",
            _ => null
        };
        if (type is null) return ValidationProblem("Choose a JPEG, PNG or PDF with a matching file extension.");
        var saved = await files.Add(new PatientFile
        {
            PatientId = patientId, FileName = name, ContentType = type,
            UploadedAt = DateTimeOffset.UtcNow, UploadedBy = User.FindFirst("name")?.Value ?? User.FindFirst("oid")!.Value
        }, content, ct);
        return CreatedAtAction(nameof(Download), new { patientId, id = saved.Id }, saved);
    }
}
