using System.Security.Claims;

namespace EasyVetClinic.Api.Authentication;

public sealed class PlatformAccess(IConfiguration configuration)
{
    public bool IsOwner(ClaimsPrincipal user)
    {
        var ownerId = configuration["PlatformAdministration:OwnerObjectId"];
        return user.Identity?.IsAuthenticated == true
            && !string.IsNullOrWhiteSpace(ownerId)
            && string.Equals(user.FindFirstValue("oid"), ownerId, StringComparison.Ordinal);
    }

}
