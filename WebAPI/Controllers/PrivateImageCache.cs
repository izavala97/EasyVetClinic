using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;

namespace EasyVetClinic.Api.Controllers;

internal static class PrivateImageCache
{
    private static EntityTagHeaderValue Tag(Guid id, string fileName)
    {
        var nameHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(fileName)));
        return new EntityTagHeaderValue($"\"{id:N}-{nameHash}\"");
    }

    public static bool NotModified(HttpContext context, Guid id, string fileName = "") =>
        context.Request.GetTypedHeaders().IfNoneMatch?.Any(candidate =>
            candidate.Tag == "*" || candidate.Compare(Tag(id, fileName), useStrongComparison: false)) == true;

    public static void SetHeaders(HttpContext context, Guid id, string fileName = "")
    {
        context.Response.Headers.CacheControl = "private, no-cache";
        context.Response.Headers.Append(HeaderNames.Vary, "Authorization, X-EasyVet-Clinic-Id");
        context.Response.GetTypedHeaders().ETag = Tag(id, fileName);
    }
}
