namespace EasyVetClinic.Api.Data;

public sealed class PatientFile
{
    public Guid Id { get; set; }
    public required string PatientId { get; set; }
    public Patient Patient { get; set; } = null!;
    public required string FileName { get; set; }
    public string Description { get; set; } = string.Empty;
    public required string ContentType { get; set; }
    public byte[]? Content { get; set; }
    public int? StoredSize { get; set; }
    public DateTimeOffset UploadedAt { get; set; }
    public required string UploadedBy { get; set; }
}
