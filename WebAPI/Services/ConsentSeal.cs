using System.Security.Cryptography;
using System.Text;

namespace EasyVetClinic.Api.Services;

// The service seals the archived bytes, not the identity of the person drawing a signature.
public sealed class ConsentSeal : IDisposable
{
    private readonly ECDsa key = ECDsa.Create(ECCurve.NamedCurves.nistP256);

    public (byte[] PublicKey, byte[] Signature) Sign(string snapshot)
    {
        lock (key)
        {
            return (key.ExportSubjectPublicKeyInfo(), key.SignData(Encoding.UTF8.GetBytes(snapshot), HashAlgorithmName.SHA256));
        }
    }

    public static bool Verify(string snapshot, byte[] publicKey, byte[] signature)
    {
        using var verifier = ECDsa.Create();
        try
        {
            verifier.ImportSubjectPublicKeyInfo(publicKey, out var read);
            return read == publicKey.Length && verifier.VerifyData(Encoding.UTF8.GetBytes(snapshot), signature, HashAlgorithmName.SHA256);
        }
        catch (CryptographicException) { return false; }
    }

    public void Dispose() => key.Dispose();
}
