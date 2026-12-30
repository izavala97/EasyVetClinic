using EasyVetClinic.Api.Data;
using EasyVetClinic.Api.Authentication;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using EasyVetClinic.Api.Services;

var builder = WebApplication.CreateBuilder(args);

var appInsightsConnectionString = builder.Configuration["ApplicationInsights:ConnectionString"]
	?? Environment.GetEnvironmentVariable("APPLICATIONINSIGHTS_CONNECTION_STRING")
	?? Environment.GetEnvironmentVariable("APPINSIGHTS_CONNECTION_STRING");

if (!string.IsNullOrWhiteSpace(appInsightsConnectionString))
{
	builder.Services.AddApplicationInsightsTelemetry(options =>
	{
		options.ConnectionString = appInsightsConnectionString;
	});
}
else
{
	builder.Services.AddApplicationInsightsTelemetry();
}

builder.Services.AddControllers();
var connectionString = builder.Configuration.GetConnectionString("ClinicDatabase")
	?? throw new InvalidOperationException("The ClinicDatabase connection string is required.");
var databaseProvider = builder.Configuration["Database:Provider"] ?? "Sqlite";
if (string.Equals(databaseProvider, "SqlServer", StringComparison.OrdinalIgnoreCase))
{
	builder.Services.AddDbContext<SqlServerClinicDbContext>(options => options.UseSqlServer(connectionString));
	builder.Services.AddScoped<ClinicDbContext>(services => services.GetRequiredService<SqlServerClinicDbContext>());
}
else if (string.Equals(databaseProvider, "Sqlite", StringComparison.OrdinalIgnoreCase))
{
	builder.Services.AddDbContext<ClinicDbContext>(options => options.UseSqlite(connectionString));
}
else
{
	throw new InvalidOperationException("Database:Provider must be Sqlite or SqlServer.");
}
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<CurrentClinic>();
builder.Services.AddScoped<IPatientFiles, PatientFiles>();
builder.Services.AddScoped<IClinicDocuments, ClinicDocuments>();
builder.Services.AddSingleton<ConsentSeal>();
builder.Services.AddScoped<IClinicMessaging, ClinicMessaging>();
builder.Services.AddScoped<IWhatsAppEvents, WhatsAppEvents>();
builder.Services.AddHttpClient<IWhatsAppGateway, WhatsAppGateway>(client => client.Timeout = TimeSpan.FromSeconds(30));
builder.Services.AddHostedService<WhatsAppWorker>();
if (!builder.Environment.IsDevelopment() && builder.Configuration["WhatsApp:Mode"] == "Simulated")
    throw new InvalidOperationException("WhatsApp simulation is only allowed in Development.");
builder.Services.AddSingleton(PatientFileStorage.Create(builder.Environment, builder.Configuration));
builder.Services.AddSingleton<PlatformAccess>();
if (builder.Environment.IsDevelopment())
{
	builder.Services.AddAuthentication(DevelopmentAuthenticationHandler.SchemeName)
		.AddScheme<AuthenticationSchemeOptions, DevelopmentAuthenticationHandler>(DevelopmentAuthenticationHandler.SchemeName, _ => { });
}
else
{
	var authority = builder.Configuration["Authentication:Authority"]
		?? throw new InvalidOperationException("Authentication:Authority is required in production.");
	var audience = builder.Configuration["Authentication:Audience"]
		?? throw new InvalidOperationException("Authentication:Audience is required in production.");
	builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
		.AddJwtBearer(options =>
		{
			options.Authority = authority;
			options.Audience = audience;
			options.MapInboundClaims = false;
			options.TokenValidationParameters = new TokenValidationParameters
			{
				NameClaimType = "name"
			};
		});
}
builder.Services.AddAuthorization();
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
if (builder.Environment.IsDevelopment())
{
	allowedOrigins = [.. allowedOrigins, "http://localhost:5173"];
}
builder.Services.AddCors(options =>
{
	options.AddDefaultPolicy(policy => policy
		.WithOrigins(allowedOrigins.Distinct(StringComparer.OrdinalIgnoreCase).ToArray())
		.AllowAnyHeader()
		.AllowAnyMethod());
});

var app = builder.Build();

app.Use(async (context, next) =>
{
	try
	{
		await next(context);
	}
	catch (ClinicAccessException)
	{
		context.Response.StatusCode = StatusCodes.Status403Forbidden;
		await context.Response.WriteAsJsonAsync(new { error = "Clinic access is not permitted." });
	}
	catch (Exception error) when (!context.Response.HasStarted && !context.RequestAborted.IsCancellationRequested &&
		context.GetEndpoint()?.Metadata.GetMetadata<Microsoft.AspNetCore.Mvc.Controllers.ControllerActionDescriptor>()?.ControllerTypeInfo.AsType()
			is { } controller && (controller == typeof(EasyVetClinic.Api.Controllers.PatientFilesController) ||
				controller == typeof(EasyVetClinic.Api.Controllers.ClinicController)) &&
		error is IOException or UnauthorizedAccessException or Azure.RequestFailedException or Azure.Identity.AuthenticationFailedException)
	{
		app.Logger.LogError(error, "Clinic file storage failed");
		await Results.Problem(statusCode: StatusCodes.Status503ServiceUnavailable,
			detail: "Clinic file storage is unavailable. Try again or contact your administrator.").ExecuteAsync(context);
	}
});

using (var scope = app.Services.CreateScope())
{
	var dbContext = scope.ServiceProvider.GetRequiredService<ClinicDbContext>();
	await dbContext.Database.MigrateAsync();
}

app.UseHttpsRedirection();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));

app.Run();
