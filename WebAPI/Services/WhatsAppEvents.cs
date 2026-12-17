using System.Text.Json;
using EasyVetClinic.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace EasyVetClinic.Api.Services;

public interface IWhatsAppEvents
{
    Task Process(JsonElement payload, CancellationToken ct);
}

public sealed class WhatsAppEvents(ClinicDbContext db) : IWhatsAppEvents
{
    public async Task Process(JsonElement payload, CancellationToken ct)
    {
        foreach (var entry in Array(payload, "entry"))
        foreach (var change in Array(entry, "changes"))
        {
            if (change.ValueKind != JsonValueKind.Object || !change.TryGetProperty("value", out var value) ||
                value.ValueKind != JsonValueKind.Object || !value.TryGetProperty("metadata", out var metadata)) continue;
            var phoneId = Text(metadata, "phone_number_id");
            if (string.IsNullOrWhiteSpace(phoneId)) continue;
            var clinicId = await db.ClinicWhatsApps.Where(item => item.PhoneNumberId == phoneId)
                .Select(item => item.ClinicId).SingleOrDefaultAsync(ct);
            if (clinicId is null) continue;

            foreach (var status in Array(value, "statuses"))
            {
                var providerId = Text(status, "id");
                var callback = Text(status, "biz_opaque_callback_data");
                var next = Text(status, "status") switch
                {
                    "sent" => "Submitted", "delivered" => "Delivered", "read" => "Read", "failed" => "Failed", _ => null
                };
                if (string.IsNullOrWhiteSpace(providerId) || next is null) continue;
                // Conditional updates preserve terminal states across concurrent, out-of-order callbacks.
                await db.WhatsAppDeliveries.Where(item => item.ClinicId == clinicId &&
                    (item.ProviderMessageId == providerId || item.ProviderMessageId == null && callback != null &&
                        (item.CallbackId == callback || item.CallbackId == null && item.Id == callback)) &&
                    item.Status != "Queued" && item.Status != "Cancelled" && item.Status != "Skipped" && item.Status != "Simulated" &&
                    item.Status != "Read" && (item.Status != "Delivered" || next == "Read") &&
                    (item.Status != "Failed" || next == "Delivered" || next == "Read"))
                    .ExecuteUpdateAsync(set => set.SetProperty(item => item.ProviderMessageId, providerId)
                        .SetProperty(item => item.Status, next)
                        .SetProperty(item => item.Error, next == "Failed" ? "Meta reported a failed delivery. Review the recipient and approved template." : null)
                        .SetProperty(item => item.UpdatedAtTicks, DateTimeOffset.UtcNow.UtcTicks), ct);
            }

            foreach (var message in Array(value, "messages"))
            {
                var sender = Text(message, "from");
                if (string.IsNullOrWhiteSpace(sender) || message.ValueKind != JsonValueKind.Object ||
                    !message.TryGetProperty("text", out var text) ||
                    Text(text, "body")?.Trim().ToUpperInvariant() is not ("STOP" or "BAJA" or "CANCELAR" or "UNSUBSCRIBE")) continue;
                await db.GuardianWhatsApps.Where(item => item.ClinicId == clinicId && item.Phone == sender && item.Allowed)
                    .ExecuteUpdateAsync(set => set.SetProperty(item => item.Allowed, false)
                        .SetProperty(item => item.Evidence, "Revoked by an incoming WhatsApp opt-out.")
                        .SetProperty(item => item.UpdatedAt, DateTimeOffset.UtcNow)
                        .SetProperty(item => item.UpdatedBy, "whatsapp-webhook")
                        .SetProperty(item => item.Version, item => item.Version + 1), ct);
            }
        }
    }

    private static string? Text(JsonElement element, string property) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value) &&
        value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static IEnumerable<JsonElement> Array(JsonElement element, string property) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value) &&
        value.ValueKind == JsonValueKind.Array ? value.EnumerateArray() : [];
}
