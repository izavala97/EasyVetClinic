using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace EasyVetClinic.Api.Controllers;

[ApiController]
[Route("api")]
[Authorize]
[RequireClinicAccess]
public sealed class GuardiansController(ClinicDbContext dbContext, CurrentClinic currentClinic) : ControllerBase
{
    private string ClinicId => currentClinic.Id;

    [HttpGet("guardians")]
    public async Task<ActionResult<IReadOnlyList<GuardianSummary>>> GetGuardians([FromQuery] string? query, [FromQuery] int? skip, [FromQuery] int? take)
    {
        if (skip is < 0 || take is < 1 or > 200) return ValidationProblem("Skip must be non-negative and take must be between 1 and 200.");
        var records = dbContext.Guardians
            .AsNoTracking()
            .Where(guardian => guardian.ClinicId == ClinicId);
        if (!string.IsNullOrWhiteSpace(query)) records = records.Where(guardian =>
            guardian.Name.Contains(query) || guardian.Phone.Contains(query) || guardian.AlternatePhone.Contains(query));
        var ordered = records.OrderBy(guardian => guardian.Name).ThenBy(guardian => guardian.Id).Skip(skip ?? 0);
        if (take.HasValue) ordered = ordered.Take(take.Value);
        var guardians = await ordered.ToListAsync();
        return Ok(guardians.Select(ContactDetails.Map).ToList());
    }

    [HttpPost("guardians")]
    public async Task<ActionResult<GuardianSummary>> CreateGuardian(CreateGuardianRequest request)
    {
        if (!ContactDetails.ValidCountry(request.PhoneCountry) ||
            !ContactDetails.ValidAddress(request.AddressNeighborhood, request.AddressPostalCode, request.AddressState, request.AddressCountry))
            return ValidationProblem("Provide a valid country and address fields within their length limits.");
        if (string.IsNullOrWhiteSpace(request.Name) || string.IsNullOrWhiteSpace(request.Phone))
        {
            return ValidationProblem("Guardian name and phone are required.");
        }

        var normalizedPhone = new string(request.Phone.Where(char.IsDigit).ToArray());
        if (normalizedPhone.Length == 0)
        {
            return ValidationProblem("Guardian phone must contain only numbers.");
        }

        var normalizedAlternatePhone = request.AlternatePhone is null ? string.Empty : new string(request.AlternatePhone.Where(char.IsDigit).ToArray());
        if (!string.IsNullOrEmpty(request.AlternatePhone) && normalizedAlternatePhone.Length == 0)
        {
            return ValidationProblem("Guardian alternate phone must contain only numbers.");
        }

        var defaultCountry = await dbContext.Clinics.Where(item => item.Id == ClinicId).Select(item => item.DefaultCountry).SingleAsync();
        var guardian = new Guardian
        {
            Id = Guid.NewGuid().ToString(),
            ClinicId = ClinicId,
            Name = request.Name.Trim(),
            Phone = normalizedPhone,
            AlternatePhone = normalizedAlternatePhone,
            Address = request.Address?.Trim() ?? string.Empty,
            PhoneCountry = request.PhoneCountry ?? defaultCountry,
            PhoneCountryConfirmed = request.PhoneCountry is not null,
            AddressNeighborhood = request.AddressNeighborhood?.Trim() ?? "",
            AddressPostalCode = request.AddressPostalCode?.Trim() ?? "",
            AddressState = request.AddressState?.Trim() ?? "",
            AddressCountry = request.AddressCountry ?? defaultCountry,
            IdentityType = request.IdentityType?.Trim() ?? string.Empty,
            IdentityNumber = request.IdentityNumber?.Trim() ?? string.Empty,
            IdentityDocumentUrl = request.IdentityDocumentUrl?.Trim() ?? string.Empty
        };
        dbContext.Guardians.Add(guardian);
        await dbContext.SaveChangesAsync();
        return Created($"api/guardians/{guardian.Id}", ContactDetails.Map(guardian));
    }

    [HttpGet("guardians/{guardianId}")]
    public async Task<ActionResult<GuardianSummary>> GetGuardian(string guardianId)
    {
        var guardian = await dbContext.Guardians.AsNoTracking()
            .SingleOrDefaultAsync(candidate => candidate.ClinicId == ClinicId && candidate.Id == guardianId);
        return guardian is null ? NotFound() : Ok(ContactDetails.Map(guardian));
    }

    [HttpPut("guardians/{guardianId}")]
    public async Task<ActionResult<GuardianSummary>> UpdateGuardian(string guardianId, UpdateGuardianRequest request)
    {
        if (!ContactDetails.ValidCountry(request.PhoneCountry) ||
            !ContactDetails.ValidAddress(request.AddressNeighborhood, request.AddressPostalCode, request.AddressState, request.AddressCountry))
            return ValidationProblem("Provide a valid country and address fields within their length limits.");
        if (string.IsNullOrWhiteSpace(request.Name) || string.IsNullOrWhiteSpace(request.Phone))
        {
            return ValidationProblem("Guardian name and phone are required.");
        }

        var normalizedPhone = new string(request.Phone.Where(char.IsDigit).ToArray());
        if (normalizedPhone.Length == 0)
        {
            return ValidationProblem("Guardian phone must contain only numbers.");
        }

        var normalizedAlternatePhone = request.AlternatePhone is null ? string.Empty : new string(request.AlternatePhone.Where(char.IsDigit).ToArray());
        if (!string.IsNullOrEmpty(request.AlternatePhone) && normalizedAlternatePhone.Length == 0)
        {
            return ValidationProblem("Guardian alternate phone must contain only numbers.");
        }

        var guardian = await dbContext.Guardians
            .SingleOrDefaultAsync(candidate => candidate.ClinicId == ClinicId && candidate.Id == guardianId);
        if (guardian is null)
        {
            return NotFound();
        }

        guardian.Name = request.Name.Trim();
        guardian.Phone = normalizedPhone;
        guardian.AlternatePhone = normalizedAlternatePhone;
        guardian.Address = request.Address.Trim();
        if (request.PhoneCountry is not null) { guardian.PhoneCountry = request.PhoneCountry; guardian.PhoneCountryConfirmed = true; }
        if (request.AddressNeighborhood is not null) guardian.AddressNeighborhood = request.AddressNeighborhood.Trim();
        if (request.AddressPostalCode is not null) guardian.AddressPostalCode = request.AddressPostalCode.Trim();
        if (request.AddressState is not null) guardian.AddressState = request.AddressState.Trim();
        if (request.AddressCountry is not null) guardian.AddressCountry = request.AddressCountry;
        guardian.IdentityType = request.IdentityType.Trim();
        guardian.IdentityNumber = request.IdentityNumber.Trim();
        guardian.IdentityDocumentUrl = request.IdentityDocumentUrl.Trim();
        await dbContext.SaveChangesAsync();
        return Ok(ContactDetails.Map(guardian));
    }
}
