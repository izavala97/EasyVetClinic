using System.Security.Claims;
using EasyVetClinic.Api.Authentication;
using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Models;
using EasyVetClinic.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace EasyVetClinic.Api.Controllers;

[ApiController, Authorize, RequireClinicAccess]
[Route("api/clinic/document-templates")]
public sealed class ClinicDocumentsController(IClinicDocuments documents, CurrentClinic clinic) : ControllerBase
{
    [HttpGet, EndpointSummary("Read the clinic's approved document clauses")]
    public async Task<ActionResult<IReadOnlyList<DocumentTemplateResponse>>> Get(CancellationToken ct) =>
        Ok(await documents.List(clinic.Id, ct));

    [HttpPut("{type}"), RequireClinicRole(ClinicRoles.ClinicAdmin)]
    [EndpointSummary("Replace approved clauses for one clinic document type")]
    public async Task<IActionResult> Update(string type, UpdateDocumentTemplateRequest request, CancellationToken ct)
    {
        if (!ClinicDocuments.Types.Contains(type) || request.Clauses is null || request.Clauses.Length > 20000 || request.ExpectedVersion < 0)
            return ValidationProblem("Select a supported document type and clauses of at most 20000 characters.");
        return await documents.Save(clinic.Id, type, request, User.FindFirstValue("oid")!, ct)
            ? NoContent() : Conflict(new ProblemDetails { Detail = "The template changed. Reload it before saving." });
    }
}
