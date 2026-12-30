namespace EasyVetClinic.Api.Data;

public sealed class ConsentVersion
{
    public Guid Id { get; set; }
    public required string ClinicId { get; set; }
    public required string PatientId { get; set; }
    public required string GuardianId { get; set; }
    public required string GuardianName { get; set; }
    public required string DocumentType { get; set; }
    public int Version { get; set; }
    public bool IsSigned { get; set; }
    public DateTimeOffset IssuedAt { get; set; }
    public required string RecordedBy { get; set; }
    public required string ActorId { get; set; }
    public required string Snapshot { get; set; }
    public required byte[] PublicKey { get; set; }
    public required byte[] Seal { get; set; }
}
