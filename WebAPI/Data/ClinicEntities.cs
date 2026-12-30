namespace EasyVetClinic.Api.Data;

public sealed class Clinic
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string AddressLocality { get; set; } = string.Empty;
    public string AddressNeighborhood { get; set; } = string.Empty;
    public string AddressPostalCode { get; set; } = string.Empty;
    public string AddressState { get; set; } = string.Empty;
    public string AddressCountry { get; set; } = "MX";
    public string DefaultCountry { get; set; } = "MX";
    public string? Description { get; set; }
    public string LogoUrl { get; set; } = string.Empty;
    public bool IsSuspended { get; set; }
    public string SuspensionReason { get; set; } = string.Empty;
    public string TimeZoneId { get; set; } = "UTC";
    public string Language { get; set; } = "en";
    public string Theme { get; set; } = "forest";
    public int SchedulingVersion { get; set; }
    public List<Guardian> Guardians { get; } = [];
    public List<ClinicUser> Users { get; } = [];
    public List<Patient> Patients { get; } = [];
    public List<Appointment> Appointments { get; } = [];
    public List<Product> Products { get; } = [];
    public List<Sale> Sales { get; } = [];
}

public sealed class Guardian
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Phone { get; set; } = string.Empty;
    public string AlternatePhone { get; set; } = string.Empty;
    public string Address { get; set; } = string.Empty;
    public string AddressNeighborhood { get; set; } = string.Empty;
    public string AddressPostalCode { get; set; } = string.Empty;
    public string AddressState { get; set; } = string.Empty;
    public string AddressCountry { get; set; } = "MX";
    public string PhoneCountry { get; set; } = "MX";
    public bool PhoneCountryConfirmed { get; set; }
    public string IdentityType { get; set; } = string.Empty;
    public string IdentityNumber { get; set; } = string.Empty;
    public string IdentityDocumentUrl { get; set; } = string.Empty;
    public Clinic Clinic { get; set; } = null!;
    public List<Patient> Patients { get; } = [];
    public List<PatientGuardian> PatientGuardians { get; } = [];
}

public sealed class Patient
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string GuardianId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Species { get; set; } = string.Empty;
    public string Breed { get; set; } = string.Empty;
    public string Sex { get; set; } = string.Empty;
    public string Weight { get; set; } = string.Empty;
    public string Color { get; set; } = string.Empty;
    public string Allergies { get; set; } = string.Empty;
    public string DistinguishingFeatures { get; set; } = string.Empty;
    public DateOnly? DateOfBirth { get; set; }
    public int? EstimatedAgeMonths { get; set; }
    public DateOnly? EstimatedAgeRecordedOn { get; set; }
    public string PhotoUrl { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public DateOnly? LastVisit { get; set; }
    public Clinic Clinic { get; set; } = null!;
    public Guardian Guardian { get; set; } = null!;
    public List<PatientGuardian> PatientGuardians { get; } = [];
    public List<Consultation> Consultations { get; } = [];
    public List<Appointment> Appointments { get; } = [];
    public List<WeightRecord> WeightRecords { get; } = [];
    public List<VaccinationRecord> VaccinationRecords { get; } = [];
}

public sealed class PatientGuardian
{
    public string PatientId { get; set; } = string.Empty;
    public string GuardianId { get; set; } = string.Empty;
    public Patient Patient { get; set; } = null!;
    public Guardian Guardian { get; set; } = null!;
}

public sealed class Appointment
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string PatientId { get; set; } = string.Empty;
    public DateTimeOffset StartsAt { get; set; }
    public string Reason { get; set; } = string.Empty;
    public string ClinicianName { get; set; } = string.Empty;
    public string ClinicianObjectId { get; set; } = string.Empty;
    public int DurationMinutes { get; set; } = 30;
    public string Status { get; set; } = "Scheduled";
    public string? ConsultationId { get; set; }
    public int Version { get; set; } = 1;
    public Clinic Clinic { get; set; } = null!;
    public Patient Patient { get; set; } = null!;
}

public sealed class Consultation
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string PatientId { get; set; } = string.Empty;
    public string ClinicianName { get; set; } = string.Empty;
    public DateTimeOffset StartedAt { get; set; }
    public string Status { get; set; } = string.Empty;
    public string ChiefComplaint { get; set; } = string.Empty;
    public string ClinicalNotes { get; set; } = string.Empty;
    public string Diagnosis { get; set; } = string.Empty;
    public string Instructions { get; set; } = string.Empty;
    public string ClinicianObjectId { get; set; } = string.Empty;
    public string ClinicianTitles { get; set; } = string.Empty;
    public string ClinicianLicenseNumber { get; set; } = string.Empty;
    public string? ClinicianPhone { get; set; }
    public string CancellationReason { get; set; } = string.Empty;
    public int Version { get; set; } = 1;
    public Patient Patient { get; set; } = null!;
    public Prescription? Prescription { get; set; }
}

public sealed class ConsultationDraft
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string ConsultationId { get; set; } = string.Empty;
    public string AuthorObjectId { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public int BaseVersion { get; set; }
    public int Version { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public Consultation Consultation { get; set; } = null!;
}

public sealed class WeightRecord
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string PatientId { get; set; } = string.Empty;
    public decimal Value { get; set; }
    public string Unit { get; set; } = "kg";
    public DateOnly MeasuredOn { get; set; }
    public string RecordedBy { get; set; } = string.Empty;
    public Patient Patient { get; set; } = null!;

    public string LatestWeight(string previous, DateOnly? latestMeasurement) =>
        latestMeasurement is null || MeasuredOn >= latestMeasurement
            ? FormattableString.Invariant($"{Value:0.###} {Unit}")
            : previous;
}

public sealed class VaccinationRecord
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string PatientId { get; set; } = string.Empty;
    public string VaccineName { get; set; } = string.Empty;
    public string? Brand { get; set; }
    public DateOnly AdministeredOn { get; set; }
    public DateOnly? NextDueOn { get; set; }
    public string LotNumber { get; set; } = string.Empty;
    public string VeterinarianName { get; set; } = string.Empty;
    public Patient Patient { get; set; } = null!;
}

public sealed class Prescription
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string ConsultationId { get; set; } = string.Empty;
    public string DiagnosisSnapshot { get; set; } = string.Empty;
    public string Instructions { get; set; } = string.Empty;
    public bool IsFinalized { get; set; }
    public DateTimeOffset? FinalizedAt { get; set; }
    public DateTimeOffset? LastUpdatedAt { get; set; }
    public Consultation Consultation { get; set; } = null!;
    public List<PrescriptionItem> Items { get; } = [];
}

public sealed class PrescriptionItem
{
    public string Id { get; set; } = string.Empty;
    public string PrescriptionId { get; set; } = string.Empty;
    public string MedicationName { get; set; } = string.Empty;
    public string Presentation { get; set; } = string.Empty;
    public string Concentration { get; set; } = string.Empty;
    public string DosageDirections { get; set; } = string.Empty;
    public int SortOrder { get; set; }
    public Prescription Prescription { get; set; } = null!;
}

public sealed class Product
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string? Sku { get; set; }
    public string Unit { get; set; } = "each";
    public decimal UnitPrice { get; set; }
    public decimal StockOnHand { get; set; }
    public decimal LowStockThreshold { get; set; }
    public bool TrackStock { get; set; } = true;
    public bool IsFavorite { get; set; }
    public bool IsArchived { get; set; }
    public int Version { get; set; } = 1;
    public Clinic Clinic { get; set; } = null!;
}

public sealed class Sale
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string? PatientId { get; set; }
    public DateTimeOffset CompletedAt { get; set; }
    public string PaymentMethod { get; set; } = string.Empty;
    public decimal Total { get; set; }
    public Clinic Clinic { get; set; } = null!;
    public Patient? Patient { get; set; }
    public List<SaleLine> Lines { get; } = [];
}

public sealed class SaleLine
{
    public string Id { get; set; } = string.Empty;
    public string SaleId { get; set; } = string.Empty;
    public string ProductId { get; set; } = string.Empty;
    public string ProductName { get; set; } = string.Empty;
    public decimal UnitPrice { get; set; }
    public int Quantity { get; set; }
    public Sale Sale { get; set; } = null!;
}

public sealed class ClinicUser
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string EntraObjectId { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public string Role { get; set; } = ClinicRoles.Staff;
    public string ProfessionalTitles { get; set; } = string.Empty;
    public string? ProfessionalName { get; set; }
    public string? ProfessionalPhone { get; set; }
    public string LicenseNumber { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public Clinic Clinic { get; set; } = null!;
}

public static class ClinicRoles
{
    public const string SuperAdmin = "SuperAdmin";
    public const string ClinicAdmin = "ClinicAdmin";
    public const string Veterinarian = "Veterinarian";
    public const string Staff = "Staff";
}

public sealed class ClinicInvitation
{
    public string Id { get; set; } = string.Empty;
    public string ClinicId { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Role { get; set; } = ClinicRoles.Staff;
    public string TokenHash { get; set; } = string.Empty;
    public DateTimeOffset ExpiresAt { get; set; }
    public bool IsUsed { get; set; }
    public bool IsRevoked { get; set; }
    public string? ApplicantObjectId { get; set; }
    public string? ApplicantName { get; set; }
    public Clinic Clinic { get; set; } = null!;
}