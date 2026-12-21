using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;

namespace EasyVetClinic.Api.Controllers;

[ApiController]
[Route("api")]
[Authorize]
[RequireClinicAccess]
public sealed class ClinicController(ClinicDbContext dbContext, CurrentClinic currentClinic,
    IPatientFileStorage storage, ILogger<ClinicController> logger) : ControllerBase
{
    private string ClinicId => currentClinic.Id;
    private const string LogoPrefix = "/api/clinic/logo/";
    private string LogoKey(Guid id) => $"{Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(ClinicId)))}/logos/{id:N}";

    [HttpGet("clinic/logo/{id:guid}"), EndpointSummary("Read the current clinic's private logo")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> GetLogo(Guid id, CancellationToken ct)
    {
        if (!await dbContext.Clinics.AnyAsync(c => c.Id == ClinicId && c.LogoUrl == LogoPrefix + id, ct))
            return NotFound();
        if (PrivateImageCache.NotModified(HttpContext, id))
        {
            PrivateImageCache.SetHeaders(HttpContext, id);
            return StatusCode(StatusCodes.Status304NotModified);
        }
        await using var stream = await storage.Read(LogoKey(id), ct);
        using var buffer = new MemoryStream();
        await stream.CopyToAsync(buffer, ct);
        var bytes = buffer.ToArray();
        Response.Headers.XContentTypeOptions = "nosniff";
        var type = PatientFileStorage.ImageType(bytes) ?? throw new InvalidDataException("Invalid stored clinic logo.");
        PrivateImageCache.SetHeaders(HttpContext, id);
        return File(bytes, type);
    }

    [HttpGet("clinic")]
    public async Task<ActionResult<ClinicProfile>> GetClinicProfile()
    {
        var clinic = await dbContext.Clinics.AsNoTracking().SingleOrDefaultAsync(candidate => candidate.Id == ClinicId);
        return clinic is null ? NotFound() : Ok(MapClinicProfile(clinic));
    }

    [HttpPut("clinic")]
    [RequestSizeLimit(3 * 1024 * 1024)]
    [RequireClinicRole(ClinicRoles.ClinicAdmin, ClinicRoles.SuperAdmin)]
    public async Task<ActionResult<ClinicProfile>> UpdateClinicProfile(UpdateClinicProfileRequest request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Name) || request.Name.Length > 200 || request.Address.Length > 500)
        {
            return ValidationProblem("A clinic name of at most 200 characters and address of at most 500 characters are required.");
        }
        if (request.Description is { Length: > 250 })
            return ValidationProblem("Clinic description cannot exceed 250 characters.");
        if (request.AddressLocality is { Length: > 200 } || !ContactDetails.ValidCountry(request.DefaultCountry) ||
            !ContactDetails.ValidAddress(request.AddressNeighborhood, request.AddressPostalCode, request.AddressState, request.AddressCountry))
            return ValidationProblem("Provide a valid country and address fields within their length limits.");
        if (string.IsNullOrWhiteSpace(request.TimeZoneId) || request.TimeZoneId.Length > 100)
            return ValidationProblem("Select a valid time zone identifier.");
        try { _ = TimeZoneInfo.FindSystemTimeZoneById(request.TimeZoneId); }
        catch (TimeZoneNotFoundException) { return ValidationProblem("Select a valid time zone identifier."); }
        catch (InvalidTimeZoneException) { return ValidationProblem("The selected time zone is invalid."); }
        if (request.Language is not null && request.Language is not ("en" or "es"))
            return ValidationProblem("Select a supported language: en or es.");
        if (request.Theme is not null && request.Theme is not ("forest" or "rose" or "ocean" or "lavender" or "terracotta"))
            return ValidationProblem("Select a supported clinic theme.");

        if (request.LogoContent is { } image && (image.Length > 2 * 1024 * 1024 || PatientFileStorage.ImageType(image) is null))
            return ValidationProblem("Choose a JPEG or PNG logo up to 2 MB.");
        var clinic = await dbContext.Clinics.SingleOrDefaultAsync(candidate => candidate.Id == ClinicId, ct);
        if (clinic is null)
        {
            return NotFound();
        }

        var previous = clinic.LogoUrl;
        var logo = request.LogoUrl.Trim();
        if (request.LogoContent is { } content)
        {
            var id = Guid.NewGuid();
            await storage.Write(LogoKey(id), content, ct);
            logo = LogoPrefix + id;
        }
        else if (logo != previous && logo.Length > 0 &&
            (!Uri.TryCreate(logo, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps))
            return ValidationProblem("Use an HTTPS logo URL.");

        clinic.Name = request.Name.Trim();
        clinic.Address = request.Address.Trim();
        if (request.AddressLocality is not null) clinic.AddressLocality = request.AddressLocality.Trim();
        if (request.DefaultCountry is not null) clinic.DefaultCountry = request.DefaultCountry;
        if (request.AddressNeighborhood is not null) clinic.AddressNeighborhood = request.AddressNeighborhood.Trim();
        if (request.AddressPostalCode is not null) clinic.AddressPostalCode = request.AddressPostalCode.Trim();
        if (request.AddressState is not null) clinic.AddressState = request.AddressState.Trim();
        if (request.AddressCountry is not null) clinic.AddressCountry = request.AddressCountry;
        if (request.Description is not null)
            clinic.Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();
        clinic.LogoUrl = logo;
        clinic.TimeZoneId = request.TimeZoneId;
        if (request.Language is not null) clinic.Language = request.Language;
        if (request.Theme is not null) clinic.Theme = request.Theme;
        await dbContext.SaveChangesAsync(CancellationToken.None);
        if (previous != logo && previous.StartsWith(LogoPrefix, StringComparison.Ordinal) &&
            Guid.TryParse(previous[LogoPrefix.Length..], out var oldId))
        {
            try { await storage.Delete(LogoKey(oldId), CancellationToken.None); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or Azure.RequestFailedException or Azure.Identity.AuthenticationFailedException)
            {
                logger.LogWarning(ex, "Clinic profile saved; previous logo {LogoId} needs cleanup", oldId);
            }
        }
        return Ok(MapClinicProfile(clinic));
    }

    [HttpGet("clinicians")]
    public async Task<ActionResult<IReadOnlyList<ClinicianSummary>>> GetClinicians()
    {
        var clinicians = await dbContext.ClinicUsers.AsNoTracking().Where(user =>
            user.ClinicId == ClinicId && user.IsActive &&
            user.Role == ClinicRoles.Veterinarian)
            .OrderBy(user => user.DisplayName).Select(user =>
                new ClinicianSummary(user.EntraObjectId, user.DisplayName, user.ProfessionalTitles, user.LicenseNumber,
                    true, user.ProfessionalName, user.ProfessionalPhone)).ToListAsync();
        if (currentClinic.Role == ClinicRoles.SuperAdmin)
            clinicians.Add(new ClinicianSummary(User.FindFirstValue("oid")!, User.FindFirstValue("name") ?? "Platform support", "", "", false));
        return Ok(clinicians);
    }

    [HttpPut("clinicians/{objectId}/credentials")]
    [RequireClinicRole(ClinicRoles.ClinicAdmin, ClinicRoles.Veterinarian)]
    public async Task<IActionResult> UpdateClinicianCredentials(string objectId, UpdateClinicianCredentialsRequest request, CancellationToken ct)
    {
        if (currentClinic.Role == ClinicRoles.Veterinarian &&
            !string.Equals(User.FindFirstValue("oid"), objectId, StringComparison.Ordinal))
            return Forbid();
        if (request.ProfessionalTitles.Length > 300 || request.LicenseNumber.Length > 100)
            return ValidationProblem("Titles must be at most 300 characters and license number at most 100.");
        if (request.ProfessionalName is { Length: > 200 } || request.ProfessionalPhone is { Length: > 50 })
            return ValidationProblem("The full name cannot exceed 200 characters or the professional phone 50 characters.");
        var clinician = await dbContext.ClinicUsers.SingleOrDefaultAsync(user => user.ClinicId == ClinicId &&
            user.EntraObjectId == objectId && user.IsActive && user.Role == ClinicRoles.Veterinarian, ct);
        if (clinician is null) return NotFound();
        clinician.ProfessionalTitles = request.ProfessionalTitles.Trim();
        clinician.LicenseNumber = request.LicenseNumber.Trim();
        if (request.ProfessionalName is not null)
            clinician.ProfessionalName = string.IsNullOrWhiteSpace(request.ProfessionalName) ? null : request.ProfessionalName.Trim();
        if (request.ProfessionalPhone is not null)
            clinician.ProfessionalPhone = string.IsNullOrWhiteSpace(request.ProfessionalPhone) ? null : request.ProfessionalPhone.Trim();
        await dbContext.SaveChangesAsync(ct);
        return NoContent();
    }

    [HttpGet("dashboard")]
    public async Task<ActionResult<DashboardSummary>> GetDashboard()
    {
        var clinic = await dbContext.Clinics.SingleOrDefaultAsync(clinic => clinic.Id == ClinicId);
        if (clinic is null)
        {
            return NotFound();
        }

        var zone = TimeZoneInfo.FindSystemTimeZoneById(clinic.TimeZoneId);
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, zone).DateTime);
        var tomorrow = today.AddDays(1);
        var clinicAppointments = await dbContext.Appointments
            .Where(appointment => appointment.ClinicId == ClinicId && appointment.Status != "Cancelled" && appointment.Status != "NoShow")
            .Include(appointment => appointment.Patient)
            .ToListAsync();
        var todayAppointments = clinicAppointments
            .Where(appointment => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(appointment.StartsAt, zone).DateTime) == today)
            .OrderBy(appointment => appointment.StartsAt)
            .ToList();
        var upcomingAppointments = clinicAppointments
            .Where(appointment =>
                DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(appointment.StartsAt, zone).DateTime) >= today &&
                DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(appointment.StartsAt, zone).DateTime) <= tomorrow)
            .OrderBy(appointment => appointment.StartsAt)
            .ToList();

        return Ok(new DashboardSummary(
            clinic.Name,
            todayAppointments.Count,
            await dbContext.Patients.CountAsync(patient => patient.ClinicId == ClinicId && patient.IsActive),
            0,
            upcomingAppointments.Select(appointment =>
            {
                var localStart = TimeZoneInfo.ConvertTime(appointment.StartsAt, zone);
                var scheduledDate = DateOnly.FromDateTime(localStart.DateTime);
                var dayLabel = scheduledDate == today ? "Today" : "Tomorrow";
                return new AppointmentSummary(
                    appointment.Id,
                    appointment.StartsAt,
                    $"{dayLabel}, {localStart:HH:mm}",
                    appointment.Patient.Name,
                    appointment.Reason,
                    appointment.ClinicianName);
            }).ToList()));
    }

    private static ClinicProfile MapClinicProfile(Clinic clinic) => new(
        clinic.Name,
        clinic.Address,
        clinic.LogoUrl,
        clinic.TimeZoneId,
        clinic.Language,
        clinic.Theme,
        clinic.Description,
        clinic.DefaultCountry,
        clinic.AddressNeighborhood,
        clinic.AddressPostalCode,
        clinic.AddressState,
        clinic.AddressCountry,
        clinic.AddressLocality);
}