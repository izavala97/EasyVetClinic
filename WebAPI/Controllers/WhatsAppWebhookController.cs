using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using EasyVetClinic.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EasyVetClinic.Api.Controllers;

[ApiController, AllowAnonymous]
[Route("api/whatsapp/webhook")]
public sealed class WhatsAppWebhookController(IWhatsAppEvents events, IConfiguration config) : ControllerBase
{
    [HttpGet, EndpointSummary("Verify the Meta webhook subscription")]
    public IActionResult Verify([FromQuery(Name = "hub.mode")] string? mode,
        [FromQuery(Name = "hub.verify_token")] string? token, [FromQuery(Name = "hub.challenge")] string? challenge)
    {
        var expected = config["WhatsApp:VerifyToken"];
        return mode == "subscribe" && !string.IsNullOrEmpty(expected) && token is not null &&
            CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(token), Encoding.UTF8.GetBytes(expected))
            ? Content(challenge ?? "", "text/plain") : Forbid();
    }

    [HttpPost, RequestSizeLimit(1024 * 1024), EndpointSummary("Receive signature-verified Meta delivery statuses and opt-outs")]
    public async Task<IActionResult> Receive(CancellationToken ct)
    {
        var secret = config["WhatsApp:AppSecret"];
        if (string.IsNullOrEmpty(secret)) return StatusCode(503);
        using var buffer = new MemoryStream();
        await Request.Body.CopyToAsync(buffer, ct);
        var raw = buffer.ToArray();
        var signature = "sha256=" + Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), raw));
        if (!CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(signature),
            Encoding.UTF8.GetBytes(Request.Headers["X-Hub-Signature-256"].ToString()))) return Unauthorized();
        JsonDocument payload;
        try { payload = JsonDocument.Parse(raw); }
        catch (JsonException) { return BadRequest(); }
        using (payload)
        {
            await events.Process(payload.RootElement, ct);
        }
        return Ok();
    }
}
