using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using EasyVetClinic.Api.Data;

namespace EasyVetClinic.Api.Services;

public sealed class WhatsAppSendException(bool uncertain, string message) : Exception(message)
{
    public bool Uncertain { get; } = uncertain;
}

public interface IWhatsAppGateway
{
    bool Simulated { get; }
    bool Configured(string clinicId);
    Task<string> Send(ClinicWhatsApp settings, WhatsAppDelivery delivery, Clinic clinic, Patient patient,
        Appointment? appointment, byte[]? pdf, CancellationToken ct);
}

public sealed class WhatsAppGateway(HttpClient client, IConfiguration config, IHostEnvironment environment) : IWhatsAppGateway
{
    public bool Simulated => environment.IsDevelopment() && config["WhatsApp:Mode"] == "Simulated";
    public bool Configured(string clinicId) => Simulated ||
        (!string.IsNullOrWhiteSpace(config[$"WhatsApp:Clinics:{clinicId}:AccessToken"]) &&
        !string.IsNullOrWhiteSpace(config["WhatsApp:AppSecret"]) && !string.IsNullOrWhiteSpace(config["WhatsApp:VerifyToken"]) &&
        Regex.IsMatch(config["WhatsApp:GraphVersion"] ?? "", @"^v\d+\.\d+$"));

    public async Task<string> Send(ClinicWhatsApp settings, WhatsAppDelivery delivery, Clinic clinic, Patient patient,
        Appointment? appointment, byte[]? pdf, CancellationToken ct)
    {
        if (Simulated) return $"simulated:{delivery.Id}";
        if (!Configured(clinic.Id)) throw new WhatsAppSendException(false, "WhatsApp server credentials are not configured.");
        var baseUrl = $"https://graph.facebook.com/{config["WhatsApp:GraphVersion"]}/{settings.PhoneNumberId}";
        var components = new List<object>();
        if (pdf is not null)
        {
            using var upload = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/media");
            upload.Headers.Authorization = new AuthenticationHeaderValue("Bearer", config[$"WhatsApp:Clinics:{clinic.Id}:AccessToken"]);
            using var content = new MultipartFormDataContent();
            content.Add(new StringContent("whatsapp"), "messaging_product");
            var file = new ByteArrayContent(pdf);
            file.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
            content.Add(file, "file", "prescription.pdf");
            upload.Content = content;
            using var response = await client.SendAsync(upload, ct);
            if (!response.IsSuccessStatusCode)
                throw new WhatsAppSendException(false, $"Meta media upload was rejected (HTTP {(int)response.StatusCode}).");
            using var media = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var mediaId = Id(media.RootElement, false);
            components.Add(new { type = "header", parameters = new[] { new { type = "document",
                document = new { id = mediaId, filename = "prescription.pdf" } } } });
        }
        var values = new List<string> { patient.Name, clinic.Name };
        if (appointment is not null)
            values.Add(TimeZoneInfo.ConvertTime(appointment.StartsAt, TimeZoneInfo.FindSystemTimeZoneById(clinic.TimeZoneId))
                .ToString("yyyy-MM-dd HH:mm zzz", System.Globalization.CultureInfo.InvariantCulture));
        components.Add(new { type = "body", parameters = values.Select(text => new { type = "text", text }).ToArray() });
        var template = delivery.Kind switch
        {
            "Prescription" => settings.PrescriptionTemplate,
            "AppointmentConfirmation" => settings.ConfirmationTemplate,
            _ => settings.ReminderTemplate
        };
        using var request = new HttpRequestMessage(HttpMethod.Post, $"{baseUrl}/messages");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", config[$"WhatsApp:Clinics:{clinic.Id}:AccessToken"]);
        request.Content = JsonContent.Create(new { messaging_product = "whatsapp", recipient_type = "individual", to = delivery.Phone,
            type = "template", biz_opaque_callback_data = delivery.CallbackId ?? delivery.Id,
            template = new { name = template, language = new { code = settings.TemplateLanguage }, components } });
        using var result = await client.SendAsync(request, ct);
        if (!result.IsSuccessStatusCode)
            throw new WhatsAppSendException((int)result.StatusCode >= 500 || (int)result.StatusCode == 408,
                $"Meta message submission was rejected (HTTP {(int)result.StatusCode}).");
        using var body = await JsonDocument.ParseAsync(await result.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        if (body.RootElement.ValueKind != JsonValueKind.Object ||
            !body.RootElement.TryGetProperty("messages", out var messages) ||
            messages.ValueKind != JsonValueKind.Array || messages.GetArrayLength() == 0)
            throw new WhatsAppSendException(true, "Meta did not return a message ID. Reconcile before resending.");
        return Id(messages[0], true);
    }

    private static string Id(JsonElement element, bool uncertain) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty("id", out var id) &&
        id.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(id.GetString()) ? id.GetString()!
            : throw new WhatsAppSendException(uncertain, "Meta did not return a valid result ID.");
}
