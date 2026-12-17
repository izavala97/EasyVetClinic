using Azure.Identity;
using Azure.Storage.Blobs;

namespace EasyVetClinic.Api.Data;

public interface IPatientFileStorage
{
    Task Write(string key, byte[] content, CancellationToken ct);
    Task<Stream> Read(string key, CancellationToken ct);
    Task Delete(string key, CancellationToken ct);
}

public static class PatientFileStorage
{
    public static string? ImageType(byte[] content) => content switch
    {
        [0xff, 0xd8, 0xff, ..] => "image/jpeg",
        [137, 80, 78, 71, 13, 10, 26, 10, ..] => "image/png",
        _ => null
    };

    public static IPatientFileStorage Create(IHostEnvironment environment, IConfiguration configuration)
    {
        var endpoint = configuration["PatientStorage:ContainerUri"];
        if (environment.IsDevelopment() && string.IsNullOrWhiteSpace(endpoint))
        {
            var root = configuration["PatientStorage:Directory"] ??
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "EasyVetClinic", "PatientFiles");
            if (!Path.IsPathFullyQualified(root))
                throw new InvalidOperationException("PatientStorage:Directory must be an absolute private path.");
            return new LocalPatientFileStorage(root);
        }

        if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps ||
            !uri.Host.EndsWith(".blob.core.windows.net", StringComparison.OrdinalIgnoreCase) ||
            uri.Segments.Length != 2 || uri.Query != "" || uri.Fragment != "" || uri.UserInfo != "")
            throw new InvalidOperationException("Set PatientStorage:ContainerUri to a private Azure HTTPS container URL without credentials.");

        var container = new BlobContainerClient(uri, environment.IsDevelopment()
            ? new DefaultAzureCredential()
            : new ManagedIdentityCredential(ManagedIdentityId.SystemAssigned));
        return new BlobPatientFileStorage(container);
    }
}

internal sealed class LocalPatientFileStorage(string root) : IPatientFileStorage
{
    public async Task Write(string key, byte[] content, CancellationToken ct)
    {
        var path = Path.Combine(root, key);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temporary = path + ".upload";
        try
        {
            await File.WriteAllBytesAsync(temporary, content, ct);
            File.Move(temporary, path);
        }
        finally
        {
            File.Delete(temporary);
        }
    }

    public Task<Stream> Read(string key, CancellationToken ct) =>
        Task.FromResult<Stream>(File.OpenRead(Path.Combine(root, key)));

    public Task Delete(string key, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        File.Delete(Path.Combine(root, key));
        return Task.CompletedTask;
    }
}

internal sealed class BlobPatientFileStorage(BlobContainerClient container) : IPatientFileStorage
{
    public Task Delete(string key, CancellationToken ct) =>
        container.GetBlobClient(key).DeleteIfExistsAsync(cancellationToken: ct);

    public async Task Write(string key, byte[] content, CancellationToken ct)
    {
        await container.GetBlobClient(key).UploadAsync(BinaryData.FromBytes(content), overwrite: false, cancellationToken: ct);
    }

    public async Task<Stream> Read(string key, CancellationToken ct)
    {
        var response = await container.GetBlobClient(key).DownloadStreamingAsync(cancellationToken: ct);
        return response.Value.Content;
    }
}
