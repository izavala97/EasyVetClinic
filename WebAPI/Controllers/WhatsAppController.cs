using System.Security.Claims;
using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Middleware;
using EasyVetClinic.Api.Models;
using EasyVetClinic.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EasyVetClinic.Api.Controllers;

[ApiController, Authorize, RequireClinicAccess, CommunicationErrors]
[Route("api")]
public sealed class WhatsAppController(IClinicMessaging messaging, CurrentClinic clinic) : ControllerBase
{
    [HttpGet("clinic/whatsapp"), EndpointSummary("Read clinic WhatsApp configuration without credentials")]
    public async Task<ActionResult<WhatsAppSettingsResponse>> Settings(CancellationToken ct) =>
        Ok(await messaging.Settings(clinic.Id, ct));

    [HttpPut("clinic/whatsapp"), RequireClinicRole(ClinicRoles.ClinicAdmin)]
    [EndpointSummary("Configure the clinic's Meta connection and appointment notifications")]
    public async Task<ActionResult<WhatsAppSettingsResponse>> SaveSettings(UpdateWhatsAppSettingsRequest request, CancellationToken ct) =>
        Ok(await messaging.SaveSettings(clinic.Id, request, ct));

    [HttpGet("guardians/{id}/whatsapp"), EndpointSummary("Read a guardian's WhatsApp permission")]
    public async Task<ActionResult<WhatsAppConsentResponse>> Consent(string id, CancellationToken ct) =>
        Ok(await messaging.Consent(clinic.Id, id, ct));

    [HttpPut("guardians/{id}/whatsapp"), EndpointSummary("Record or revoke a guardian's WhatsApp permission")]
    public async Task<ActionResult<WhatsAppConsentResponse>> SaveConsent(string id, UpdateWhatsAppConsentRequest request, CancellationToken ct) =>
        Ok(await messaging.SaveConsent(clinic.Id, id, request, User.FindFirstValue("oid")!, ct));

    [HttpGet("patients/{id}/whatsapp-recipients"), EndpointSummary("Review eligible and excluded WhatsApp recipients")]
    public async Task<ActionResult<IReadOnlyList<WhatsAppRecipientResponse>>> Recipients(string id, CancellationToken ct) =>
        Ok(await messaging.Recipients(clinic.Id, id, ct));

    [HttpGet("clinic/whatsapp/deliveries"), EndpointSummary("Review persisted WhatsApp delivery statuses")]
    public async Task<ActionResult<IReadOnlyList<WhatsAppDeliveryResponse>>> Deliveries([FromQuery] string? consultationId, CancellationToken ct) =>
        Ok(await messaging.Deliveries(clinic.Id, consultationId, ct));

    [HttpPost("clinic/whatsapp/deliveries/{id}/retry"), RequireClinicRole(ClinicRoles.ClinicAdmin)]
    [EndpointSummary("Retry a failed message after verifying it was not delivered")]
    public async Task<IActionResult> Retry(string id, [FromQuery] bool confirmedNotDelivered, CancellationToken ct)
    {
        if (!confirmedNotDelivered) return ValidationProblem("Verify with the recipient that the message was not delivered before retrying.");
        return await messaging.Retry(clinic.Id, id, ct) ? Accepted()
            : Conflict(new ProblemDetails { Detail = "Only failed or uncertain messages can be retried." });
    }

    [HttpPost("consultations/{id}/whatsapp-prescription"), RequestSizeLimit(6 * 1024 * 1024)]
    [RequireClinicRole(ClinicRoles.Veterinarian, ClinicRoles.ClinicAdmin)]
    [EndpointSummary("Queue a finalized prescription PDF for all authorized linked guardians")]
    public async Task<ActionResult<IReadOnlyList<WhatsAppDeliveryResponse>>> Prescription(string id, IFormFile file,
        [FromForm] int expectedVersion, CancellationToken ct)
    {
        if (file.Length is <= 5 or > 5 * 1024 * 1024 ||
            !string.Equals(Path.GetExtension(file.FileName), ".pdf", StringComparison.OrdinalIgnoreCase))
            return ValidationProblem("Provide a prescription PDF up to 5 MB.");
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer, ct);
        var deliveries = await messaging.QueuePrescription(clinic.Id, id, expectedVersion, buffer.ToArray(), User.FindFirstValue("oid")!, ct);
        return AcceptedAtAction(nameof(Deliveries), new { consultationId = id }, deliveries);
    }
}
