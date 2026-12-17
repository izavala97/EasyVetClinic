using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;

namespace EasyVetClinic.Api.Middleware;

public sealed class CommunicationErrorsAttribute : ExceptionFilterAttribute
{
    public override void OnException(ExceptionContext context)
    {
        var error = context.Exception;
        var status = error switch
        {
            CommunicationException expected => expected.Status,
            DbUpdateConcurrencyException => 409,
            DbUpdateException update when CommercialPersistence.IsUniqueViolation(update) => 409,
            IOException or UnauthorizedAccessException or Azure.RequestFailedException or Azure.Identity.AuthenticationFailedException => 503,
            _ => 0
        };
        if (status == 0) return;
        context.HttpContext.RequestServices.GetRequiredService<ILogger<CommunicationErrorsAttribute>>()
            .LogWarning("Communication request failed with status {Status} and exception type {ExceptionType}", status, error.GetType().Name);
        context.Result = new ObjectResult(new ProblemDetails { Status = status, Detail = error is CommunicationException
            ? error.Message : status == 409 ? "The record changed. Reload before trying again." : "Private document storage is unavailable." })
            { StatusCode = status };
        context.ExceptionHandled = true;
    }
}
