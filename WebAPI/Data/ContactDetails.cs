using System.Globalization;
using EasyVetClinic.Api.Models;

namespace EasyVetClinic.Api.Data;

public static class ContactDetails
{
    private static readonly HashSet<string> Countries = CultureInfo.GetCultures(CultureTypes.SpecificCultures)
        .Select(culture => new RegionInfo(culture.Name).TwoLetterISORegionName)
        .Concat(["AC", "EH", "TA"]).Except(["001", "029", "150", "419", "PN", "UM"], StringComparer.Ordinal)
        .ToHashSet(StringComparer.Ordinal);

    public static bool ValidCountry(string? value) => value is null || Countries.Contains(value);
    public static bool ValidAddress(string? neighborhood, string? postalCode, string? state, string? country) =>
        neighborhood is not { Length: > 200 } && postalCode is not { Length: > 30 } &&
        state is not { Length: > 200 } && ValidCountry(country);

    public static GuardianSummary Map(Guardian guardian) => new(guardian.Id, guardian.Name, guardian.Phone,
        guardian.AlternatePhone, guardian.Address, guardian.IdentityType, guardian.IdentityNumber, guardian.IdentityDocumentUrl,
        guardian.PhoneCountry, guardian.PhoneCountryConfirmed, guardian.AddressNeighborhood, guardian.AddressPostalCode, guardian.AddressState, guardian.AddressCountry);
}
