using System.Net;
using System.Text;
using System.Text.Json;
using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Models;
using EasyVetClinic.Api.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;

var checks = 0;
void Check(bool valid, string message)
{
    if (!valid) throw new InvalidOperationException(message);
    checks++;
}

var measurement = new WeightRecord { Value = 0.125m, Unit = "kg", MeasuredOn = new DateOnly(2026, 12, 4) };
Check(measurement.LatestWeight("", null) == "0.125 kg" &&
    measurement.LatestWeight("0.1 kg", measurement.MeasuredOn) == "0.125 kg",
    "A first or same-day measurement must retain all three decimals in the patient summary.");
Check(measurement.LatestWeight("0.15 kg", measurement.MeasuredOn.AddDays(1)) == "0.15 kg",
    "Entering a historical weight cannot replace a more recent measurement.");

var bill = new BillingAccount { Status = "Open", Total = 100m };
bill.Payments.Add(new AccountPayment { Kind = "Payment", Amount = 40m });
Check(bill.PaymentState() == (40m, 60m, "PartiallyPaid"), "A partial payment must reduce the open balance.");
bill.Status = "Voided";
Check(bill.PaymentState() == (40m, 0m, "PartiallyPaid"), "Voiding must remove the debt without losing payments.");
bill.Status = "Closed";
bill.Payments.Add(new AccountPayment { Kind = "Payment", Amount = 60m });
bill.Payments.Add(new AccountPayment { Kind = "Refund", Amount = 15.75m });
Check(bill.PaymentState() == (84.25m, 0m, "PartiallyRefunded"), "A partial refund must not create new debt.");
bill.Payments.Add(new AccountPayment { Kind = "Refund", Amount = 84.25m });
Check(bill.PaymentState() == (0m, 0m, "Refunded") && new BillingAccount { Status = "Closed" }.PaymentState() == (0m, 0m, "NoCharge"),
    "Fully refunded and complimentary accounts must have zero balance but distinct histories.");

var unsigned = new ConsentContent("surgical-consent", 1, "en", "Reviewed terms", "Clinic", null, "", "forest",
    null, "guardian", [], "", "Representative", false, null, null);
int[][] guardianInk = [[10, 10, 40, 80, 120, 40]];
int[][] clinicInk = [[30, 15, 52, 65, 105, 32]];
var guardianOnly = unsigned with { Acknowledged = true, GuardianSignature = guardianInk };
var signed = guardianOnly with { ClinicSignature = clinicInk };
Check(unsigned.HasValidSignatures() && !(signed with { Acknowledged = false }).HasValidSignatures(),
    "A paper copy cannot carry signatures without acknowledgment.");
Check(signed.HasValidSignatures() && !guardianOnly.HasValidSignatures() && !(signed with { GuardianSignature = null }).HasValidSignatures(),
    "Both signers are required for an electronic surgical consent.");
Check((guardianOnly with { DocumentType = "privacy-policy" }).HasValidSignatures() &&
    !(signed with { DocumentType = "privacy-policy" }).HasValidSignatures(),
    "Privacy acknowledgment must contain only the guardian's signature.");
Check(!(signed with { GuardianSignature = [[5, 5, 5, 5]] }).HasValidSignatures() &&
    !(signed with { ClinicSignature = [[10, 20, 90]] }).HasValidSignatures() &&
    !(signed with { GuardianSignature = [[10, 20, 601, 50]] }).HasValidSignatures(),
    "Accidental taps, incomplete coordinates and out-of-bounds strokes must not count as a signature.");

var dispatchTime = DateTimeOffset.Parse("2030-06-01T12:00:00Z");
var bookedPatient = new Patient { ClinicId = "clinic", Id = "patient" };
var booking = new Appointment { ClinicId = "clinic", Id = "visit", PatientId = "patient", StartsAt = dispatchTime.AddMinutes(30) };
var reminder = new WhatsAppDelivery { ClinicId = "clinic", AppointmentId = booking.Id, PatientId = bookedPatient.Id,
    Kind = "AppointmentReminder", SourceVersion = booking.Version, DueAtTicks = dispatchTime.UtcTicks };
Check(reminder.MatchesScheduledVisit(bookedPatient, booking, dispatchTime.AddMinutes(5)) &&
    !reminder.MatchesScheduledVisit(bookedPatient, booking, dispatchTime.AddMinutes(5).AddTicks(1)),
    "The reminder grace period includes five minutes and not one tick more.");
bookedPatient.IsActive = false;
Check(!reminder.MatchesScheduledVisit(bookedPatient, booking, dispatchTime), "Patient deactivation invalidates an otherwise current reminder.");
bookedPatient.IsActive = true;
booking.PatientId = "replacement";
Check(!reminder.MatchesScheduledVisit(bookedPatient, booking, dispatchTime), "A reassigned appointment must not notify the previous patient.");
booking.PatientId = bookedPatient.Id;
booking.Version++;
Check(!reminder.MatchesScheduledVisit(bookedPatient, booking, dispatchTime), "A rescheduled appointment invalidates an earlier job.");

Console.WriteLine($"Workflow unit checks passed: {checks}");
checks = 0;

await using (var documentsDb = new ClinicDbContext(new DbContextOptionsBuilder<ClinicDbContext>().UseSqlite("Data Source=:memory:").Options))
{
    await documentsDb.Database.OpenConnectionAsync();
    await documentsDb.Database.EnsureCreatedAsync();
    documentsDb.Clinics.AddRange(new Clinic { Id = "templates-first" }, new Clinic { Id = "templates-second" });
    await documentsDb.SaveChangesAsync();
    using var sealer = new ConsentSeal();
    var (publicKey, signature) = sealer.Sign("Reviewed wording");
    Check(ConsentSeal.Verify("Reviewed wording", publicKey, signature) &&
        !ConsentSeal.Verify("Changed wording", publicKey, signature), "A document seal must bind the exact archived version.");
    var documents = new ClinicDocuments(documentsDb);
    var ct = CancellationToken.None;
    var initial = await documents.List("templates-first", ct);
    Check(initial.All(item => item.Clauses == "" && item.Version == 0 && item.UpdatedAt is null),
        "Reading missing templates must leave generic wording to the client without marking it approved.");
    Check(!await documentsDb.ClinicDocumentTemplates.AnyAsync(),
        "Viewing templates must not persist defaults.");

    foreach (var type in new[] { "hospitalization", "surgical-consent", "grooming", "euthanasia",
        "boarding-contract", "discharge", "privacy-policy", "health-certificate", "medical-report" })
    {
        Check(!await documents.Save("templates-first", type, new("Rejected creation", 1), "editor", ct),
            $"{type}: a stale creation must not overwrite an absent template.");
        Check(!await documentsDb.ClinicDocumentTemplates.AnyAsync(item => item.DocumentType == type),
            $"{type}: rejected creation must not insert a record.");

        var wording = $"**Reviewed {type} wording**\n1. Autorizaci\u00f3n del tutor.";
        Check(await documents.Save("templates-first", type, new($"  {wording}\r\n ", 0), "first-editor", ct),
            $"{type}: save reviewed wording with its expected version.");
        documentsDb.ChangeTracker.Clear();
        var saved = (await documents.List("templates-first", ct)).Single(item => item.DocumentType == type);
        Check(saved.Clauses == wording && saved.Version == 1 && saved.UpdatedAt is not null,
            $"{type}: wording, Unicode and rich-text markup must survive reloading; trim only outer whitespace.");
        var stored = await documentsDb.ClinicDocumentTemplates.AsNoTracking()
            .SingleAsync(item => item.ClinicId == "templates-first" && item.DocumentType == type);
        Check(stored.UpdatedBy == "first-editor", $"{type}: record the editor.");
        Check((await documents.List("templates-second", ct)).Single(item => item.DocumentType == type).Clauses == "",
            $"{type}: another clinic must not inherit these clauses.");

        Check(!await documents.Save("templates-first", type, new("Stale overwrite", 0), "stale-editor", ct),
            $"{type}: reject an outdated version.");
        var afterConflict = (await documents.List("templates-first", ct)).Single(item => item.DocumentType == type);
        Check(afterConflict == saved, $"{type}: a rejected save must not alter wording, version or timestamp.");

        Check(await documents.Save("templates-second", type, new("Other clinic wording", 0), "other-editor", ct),
            $"{type}: each clinic must have an independent version.");
        Check(await documents.Save("templates-first", type, new("  ", 1), "reset-editor", ct),
            $"{type}: clearing approved wording must allow the client to use generic wording again.");
        documentsDb.ChangeTracker.Clear();
        var cleared = (await documents.List("templates-first", ct)).Single(item => item.DocumentType == type);
        Check(cleared.Clauses == "" && cleared.Version == 2,
            $"{type}: an intentional empty template must remain empty and versioned in storage.");
        var otherTemplate = (await documents.List("templates-second", ct)).Single(item => item.DocumentType == type);
        Check(otherTemplate.Clauses == "Other clinic wording" && otherTemplate.Version == 1,
            $"{type}: clearing one clinic's template must not change another clinic's wording or version.");
    }
}

await using var db = new ClinicDbContext(new DbContextOptionsBuilder<ClinicDbContext>().UseSqlite("Data Source=:memory:").Options);
await db.Database.OpenConnectionAsync();
await db.Database.EnsureCreatedAsync();
var clinic = new Clinic { Id = "first", Name = "Test clinic" };
db.Clinics.AddRange(clinic, new Clinic { Id = "second" });
db.ClinicWhatsApps.AddRange(new ClinicWhatsApp { ClinicId = "first", PhoneNumberId = "10001" },
    new ClinicWhatsApp { ClinicId = "second", PhoneNumberId = "10002" });
var delivery = new WhatsAppDelivery { ClinicId = "first", Kind = "Prescription", Status = "Processing", DeduplicationKey = "first" };
var other = new WhatsAppDelivery { ClinicId = "second", Status = "Processing", DeduplicationKey = "second" };
db.WhatsAppDeliveries.AddRange(delivery, other);
await db.SaveChangesAsync();
var events = new WhatsAppEvents(db);
Task Status(object? id, string state, string? callback, string number = "10001") =>
    events.Process(JsonSerializer.SerializeToElement(new { entry = new[] { new { changes = new[] { new { value = new {
        metadata = new { phone_number_id = number },
        statuses = new[] { new { id, status = state, biz_opaque_callback_data = callback } }
    } } } } } }), CancellationToken.None);
async Task<string> State(string id) => await db.WhatsAppDeliveries.Where(item => item.Id == id).Select(item => item.Status).SingleAsync();
await Status(null, "read", delivery.CallbackId);
await Status(42, "read", delivery.CallbackId);
Check(await State(delivery.Id) == "Processing", "Invalid provider IDs must not match null-ID deliveries.");
await Status("wrong-clinic", "read", other.CallbackId);
Check(await State(other.Id) == "Processing", "Callbacks must not cross clinic boundaries.");
await Status("message-1", "failed", delivery.CallbackId);
await Status("message-1", "sent", delivery.CallbackId);
Check(await State(delivery.Id) == "Failed", "A late sent event must not overwrite failure.");
await Status("message-1", "delivered", delivery.CallbackId);
await Status("message-1", "failed", delivery.CallbackId);
Check(await State(delivery.Id) == "Delivered", "A late failure must not overwrite confirmed delivery.");
await Status("message-1", "read", delivery.CallbackId);
await Status("message-1", "delivered", delivery.CallbackId);
Check(await State(delivery.Id) == "Read", "Out-of-order callbacks must not regress Read.");
var previousCallback = delivery.CallbackId;
await db.Entry(delivery).ReloadAsync();
delivery.CallbackId = Guid.NewGuid().ToString();
delivery.ProviderMessageId = null;
delivery.Status = "Processing";
await db.SaveChangesAsync();
await Status("message-1", "failed", previousCallback);
Check(await State(delivery.Id) == "Processing", "Callbacks from an earlier attempt must not alter a retry.");
await Status("message-2", "delivered", delivery.CallbackId);
Check(await State(delivery.Id) == "Delivered", "A callback must reconcile a missing send response.");
await events.Process(JsonSerializer.SerializeToElement(new { entry = new object[] { 5, new { changes = new object[] { false, new { value = 12 } } } } }), CancellationToken.None);

var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
{
    ["WhatsApp:GraphVersion"] = "v25.0",
    ["WhatsApp:AppSecret"] = "test-only",
    ["WhatsApp:VerifyToken"] = "test-only",
    ["WhatsApp:Clinics:first:AccessToken"] = "clinic-token-test"
}).Build();
var settings = new ClinicWhatsApp { ClinicId = clinic.Id, PhoneNumberId = "10001", TemplateLanguage = "en_US",
    PrescriptionTemplate = "clinic_prescription", ConfirmationTemplate = "clinic_confirmation", ReminderTemplate = "clinic_reminder" };
var patient = new Patient { Name = "Luna" };
delivery.Phone = "525555010000";
var requests = 0;
using var client = new HttpClient(new StubHandler(async (request, ct) =>
{
    Check(request.Headers.Authorization?.ToString() == "Bearer clinic-token-test", "Use only the selected clinic's server token.");
    Check(request.RequestUri?.Host == "graph.facebook.com" && request.Method == HttpMethod.Post, "Send only to the Meta Graph host.");
    var body = await request.Content!.ReadAsStringAsync(ct);
    if (++requests == 1)
    {
        Check(request.RequestUri?.AbsolutePath == "/v25.0/10001/media" && body.Contains("%PDF-1.4") && body.Contains("application/pdf"),
            "Upload the private PDF directly as multipart media.");
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"id\":\"media-id\"}") };
    }
    using var json = JsonDocument.Parse(body);
    var root = json.RootElement;
    var template = root.GetProperty("template");
    Check(root.GetProperty("to").GetString() == delivery.Phone &&
        root.GetProperty("biz_opaque_callback_data").GetString() == delivery.CallbackId, "Send to the authorized phone with an attempt-specific callback.");
    Check(template.GetProperty("name").GetString() == "clinic_prescription" &&
        template.GetProperty("language").GetProperty("code").GetString() == "en_US", "Use the clinic's approved template and language.");
    var components = template.GetProperty("components");
    Check(components[0].GetProperty("parameters")[0].GetProperty("document").GetProperty("id").GetString() == "media-id",
        "Reference uploaded media rather than exposing a public PDF URL.");
    Check(components[1].GetProperty("parameters")[0].GetProperty("text").GetString() == "Luna" &&
        components[1].GetProperty("parameters")[1].GetProperty("text").GetString() == clinic.Name, "Preserve approved body parameter order.");
    return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"messages\":[{\"id\":\"message-id\"}]}") };
}));
var gateway = new WhatsAppGateway(client, config, new TestEnvironment());
Check(!gateway.Configured("second"), "A token for one clinic must not configure another clinic.");
Check(await gateway.Send(settings, delivery, clinic, patient, null, Encoding.ASCII.GetBytes("%PDF-1.4\n%%EOF"), CancellationToken.None) == "message-id" &&
    requests == 2, "A prescription send must upload media before submitting its template.");

clinic.TimeZoneId = "America/Mexico_City";
var appointment = new Appointment { StartsAt = new DateTimeOffset(2030, 7, 1, 18, 30, 0, TimeSpan.Zero) };
foreach (var kind in new[] { "AppointmentConfirmation", "AppointmentReminder" })
{
    delivery.Kind = kind;
    using var appointmentClient = new HttpClient(new StubHandler(async (request, ct) =>
    {
        using var json = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(ct));
        var template = json.RootElement.GetProperty("template");
        var components = template.GetProperty("components");
        Check(request.RequestUri?.AbsolutePath == "/v25.0/10001/messages" && components.GetArrayLength() == 1,
            "Appointment templates must have a body and no document upload/header.");
        Check(template.GetProperty("name").GetString() == (kind == "AppointmentConfirmation" ? "clinic_confirmation" : "clinic_reminder"),
            "Select the correct approved appointment template.");
        Check(components[0].GetProperty("parameters").GetArrayLength() == 3 &&
            components[0].GetProperty("parameters")[2].GetProperty("text").GetString() == "2030-07-01 12:30 -06:00",
            "The third appointment parameter must preserve the clinic-local instant and UTC offset.");
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"messages\":[{\"id\":\"appointment-id\"}]}") };
    }));
    await new WhatsAppGateway(appointmentClient, config, new TestEnvironment()).Send(settings, delivery, clinic, patient, appointment, null, CancellationToken.None);
}

foreach (var failure in new[] { (HttpStatusCode.BadRequest, "{}", false), (HttpStatusCode.ServiceUnavailable, "{}", true),
    (HttpStatusCode.OK, "{\"messages\":[]}", true), (HttpStatusCode.OK, "{\"messages\":[{\"id\":null}]}", true) })
{
    using var failedClient = new HttpClient(new StubHandler((_, _) => Task.FromResult(
        new HttpResponseMessage(failure.Item1) { Content = new StringContent(failure.Item2) })));
    try
    {
        await new WhatsAppGateway(failedClient, config, new TestEnvironment()).Send(settings, delivery, clinic, patient, null, null, CancellationToken.None);
        throw new InvalidOperationException("Invalid provider responses must not report success.");
    }
    catch (WhatsAppSendException ex) { Check(ex.Uncertain == failure.Item3, "Distinguish known rejection from uncertain submission."); }
}

// Keep the in-memory database alive, but never share a connection between the worker and the observer.
await using (var connection = new SqliteConnection($"Data Source=dispatch-{Guid.NewGuid():N};Mode=Memory;Cache=Shared;Pooling=False"))
{
    await connection.OpenAsync();
    var fakeGateway = new TestGateway();
    await using var services = new ServiceCollection()
        .AddDbContext<ClinicDbContext>(options => options.UseSqlite(connection.ConnectionString))
        .AddSingleton<IWhatsAppGateway>(fakeGateway)
        .AddSingleton<IPatientFileStorage, TestStorage>()
        .BuildServiceProvider();
    var fileId = Guid.NewGuid();
    using (var scope = services.CreateScope())
    {
        var seed = scope.ServiceProvider.GetRequiredService<ClinicDbContext>();
        await seed.Database.EnsureCreatedAsync();
        seed.Clinics.Add(new Clinic { Id = "dispatch", Name = "Test" });
        seed.Guardians.Add(new Guardian { Id = "guardian", ClinicId = "dispatch", Name = "Test" });
        seed.Patients.Add(new Patient { Id = "patient", ClinicId = "dispatch", GuardianId = "guardian", Name = "Test" });
        seed.Patients.Add(new Patient { Id = "inactive", ClinicId = "dispatch", GuardianId = "guardian", IsActive = false });
        seed.Appointments.Add(new Appointment { Id = "upcoming", ClinicId = "dispatch", PatientId = "inactive", StartsAt = DateTimeOffset.UtcNow.AddMinutes(30) });
        seed.ClinicWhatsApps.Add(new ClinicWhatsApp { ClinicId = "dispatch", Enabled = true, AppointmentReminders = true });
        seed.WhatsAppDeliveries.Add(new WhatsAppDelivery { Id = "inactive-reminder", ClinicId = "dispatch", PatientId = "inactive",
            GuardianId = "guardian", Phone = "525555010000", Kind = "AppointmentReminder", AppointmentId = "upcoming",
            SourceVersion = 1, DeduplicationKey = "inactive-reminder", DueAtTicks = DateTimeOffset.UtcNow.UtcTicks });
        seed.GuardianWhatsApps.Add(new GuardianWhatsApp { ClinicId = "dispatch", GuardianId = "guardian",
            Phone = "525555010000", Allowed = true });
        seed.Consultations.Add(new Consultation { Id = "visit", ClinicId = "dispatch", PatientId = "patient",
            Status = "Completed", Version = 2 });
        seed.Prescriptions.Add(new Prescription { Id = "prescription", ClinicId = "dispatch", ConsultationId = "visit", IsFinalized = true });
        seed.PatientFiles.Add(new PatientFile { Id = fileId, PatientId = "patient", FileName = "prescription.pdf",
            ContentType = "application/pdf", UploadedBy = "vet" });
        foreach (var (id, version) in new[] { ("stale", 1), ("current", 2) })
            seed.WhatsAppDeliveries.Add(new WhatsAppDelivery { Id = id, ClinicId = "dispatch", PatientId = "patient",
                GuardianId = "guardian", Phone = "525555010000", Kind = "Prescription", ConsultationId = "visit",
                SourceVersion = version, FileId = fileId, DeduplicationKey = id, DueAtTicks = DateTimeOffset.UtcNow.UtcTicks });
        await seed.SaveChangesAsync();
    }

    using var worker = new WhatsAppWorker(services.GetRequiredService<IServiceScopeFactory>(), NullLogger<WhatsAppWorker>.Instance);
    await worker.StartAsync(CancellationToken.None);
    try
    {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        Dictionary<string, string> states;
        do
        {
            await Task.Delay(50);
            using var scope = services.CreateScope();
            states = await scope.ServiceProvider.GetRequiredService<ClinicDbContext>().WhatsAppDeliveries.AsNoTracking()
                .ToDictionaryAsync(item => item.Id, item => item.Status);
        } while (states.Values.Any(status => status is "Queued" or "Processing") && DateTime.UtcNow < deadline);
        Check(states["stale"] == "Skipped", "A prescription from an older consultation version must not be dispatched.");
        Check(states["inactive-reminder"] == "Skipped", "Inactive patients must not receive queued appointment reminders.");
        Check(states["current"] == "Simulated" && fakeGateway.Sends == 1,
            "The current finalized prescription must still be dispatched exactly once.");
    }
    finally { await worker.StopAsync(CancellationToken.None); }
}
Console.WriteLine($"Communication verification passed: {checks} checks (in-memory database and fake Meta transport; no external messages).");

sealed class TestGateway : IWhatsAppGateway
{
    public int Sends { get; private set; }
    public bool Simulated => true;
    public bool Configured(string clinicId) => true;
    public Task<string> Send(ClinicWhatsApp settings, WhatsAppDelivery delivery, Clinic clinic, Patient patient,
        Appointment? appointment, byte[]? pdf, CancellationToken ct)
    {
        Sends++;
        return Task.FromResult("simulated");
    }
}

sealed class TestStorage : IPatientFileStorage
{
    public Task Write(string key, byte[] content, CancellationToken ct) => throw new NotSupportedException();
    public Task<Stream> Read(string key, CancellationToken ct) => Task.FromResult<Stream>(new MemoryStream("%PDF-test"u8.ToArray()));
    public Task Delete(string key, CancellationToken ct) => throw new NotSupportedException();
}

sealed class StubHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> send) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => send(request, cancellationToken);
}

sealed class TestEnvironment : IHostEnvironment
{
    public string EnvironmentName { get; set; } = Environments.Production;
    public string ApplicationName { get; set; } = "CommunicationCheck";
    public string ContentRootPath { get; set; } = "";
    public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
}
