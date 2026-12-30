namespace EasyVetClinic.Api.Models;

public sealed record ConsentContent(
    string DocumentType, int TemplateVersion, string Language, string Clauses,
    string ClinicName, string? ClinicDescription, string ClinicAddress, string Theme, byte[]? Logo,
    string GuardianId, Dictionary<string, string> Fields, string AdditionalInformation, string Representative,
    bool Acknowledged, int[][]? GuardianSignature, int[][]? ClinicSignature)
{
    public bool HasValidSignatures()
    {
        if (!Acknowledged) return GuardianSignature is null && ClinicSignature is null;
        return ValidSignature(GuardianSignature) &&
            (DocumentType == "privacy-policy" ? ClinicSignature is null : ValidSignature(ClinicSignature));
    }

    private static bool ValidSignature(int[][]? strokes)
    {
        if (strokes is not { Length: > 0 and <= 100 }) return false;
        var visible = false;
        var total = 0;
        foreach (var stroke in strokes)
        {
            if (stroke is null || stroke.Length < 4 || stroke.Length % 2 != 0 || (total += stroke.Length) > 20000)
                return false;
            for (var i = 0; i < stroke.Length; i += 2)
            {
                if (stroke[i] is < 0 or > 600 || stroke[i + 1] is < 0 or > 180) return false;
                if (Math.Abs(stroke[i] - stroke[0]) + Math.Abs(stroke[i + 1] - stroke[1]) >= 10) visible = true;
            }
        }
        return visible;
    }
}

public sealed record IssueConsentRequest(Guid Id, ConsentContent Content);

public sealed record ConsentSummary(Guid Id, string DocumentType, int Version, string GuardianName,
    bool IsSigned, DateTimeOffset IssuedAt, string RecordedBy);

public sealed record ConsentDetail(ConsentSummary Summary, ConsentContent Content, bool ApprovedClauses, string Fingerprint);
