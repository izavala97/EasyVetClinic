using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EasyVetClinic.Api.Data.SqlServerMigrations
{
    /// <inheritdoc />
    public partial class ClinicCommunications : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ClinicDocumentTemplates",
                columns: table => new
                {
                    ClinicId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    DocumentType = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    Clauses = table.Column<string>(type: "nvarchar(max)", maxLength: 20000, nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    UpdatedBy = table.Column<string>(type: "nvarchar(max)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ClinicDocumentTemplates", x => new { x.ClinicId, x.DocumentType })
                        .Annotation("SqlServer:Clustered", false);
                    table.ForeignKey(
                        name: "FK_ClinicDocumentTemplates_Clinics_ClinicId",
                        column: x => x.ClinicId,
                        principalTable: "Clinics",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "ClinicWhatsApps",
                columns: table => new
                {
                    ClinicId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    PhoneNumberId = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    TemplateLanguage = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    PrescriptionTemplate = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ConfirmationTemplate = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    ReminderTemplate = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Enabled = table.Column<bool>(type: "bit", nullable: false),
                    AppointmentConfirmations = table.Column<bool>(type: "bit", nullable: false),
                    AppointmentReminders = table.Column<bool>(type: "bit", nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ClinicWhatsApps", x => x.ClinicId);
                    table.ForeignKey(
                        name: "FK_ClinicWhatsApps_Clinics_ClinicId",
                        column: x => x.ClinicId,
                        principalTable: "Clinics",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "GuardianWhatsApps",
                columns: table => new
                {
                    GuardianId = table.Column<string>(type: "nvarchar(450)", nullable: false),
                    ClinicId = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    Phone = table.Column<string>(type: "nvarchar(15)", maxLength: 15, nullable: false),
                    Allowed = table.Column<bool>(type: "bit", nullable: false),
                    Evidence = table.Column<string>(type: "nvarchar(1000)", maxLength: 1000, nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    UpdatedBy = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_GuardianWhatsApps", x => x.GuardianId);
                    table.ForeignKey(
                        name: "FK_GuardianWhatsApps_Guardians_GuardianId",
                        column: x => x.GuardianId,
                        principalTable: "Guardians",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateTable(
                name: "WhatsAppDeliveries",
                columns: table => new
                {
                    Id = table.Column<string>(type: "nvarchar(450)", nullable: false),
                    ClinicId = table.Column<string>(type: "nvarchar(450)", maxLength: 450, nullable: false),
                    PatientId = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    GuardianId = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Phone = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Kind = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    DeduplicationKey = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    AppointmentId = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    SourceVersion = table.Column<int>(type: "int", nullable: false),
                    ConsultationId = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    FileId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    Status = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    ProviderMessageId = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    Error = table.Column<string>(type: "nvarchar(max)", nullable: true),
                    DueAtTicks = table.Column<long>(type: "bigint", nullable: false),
                    UpdatedAtTicks = table.Column<long>(type: "bigint", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WhatsAppDeliveries", x => x.Id);
                    table.ForeignKey(
                        name: "FK_WhatsAppDeliveries_Clinics_ClinicId",
                        column: x => x.ClinicId,
                        principalTable: "Clinics",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_ClinicWhatsApps_PhoneNumberId",
                table: "ClinicWhatsApps",
                column: "PhoneNumberId",
                unique: true,
                filter: "[PhoneNumberId] <> ''");

            migrationBuilder.CreateIndex(
                name: "IX_GuardianWhatsApps_ClinicId_Phone",
                table: "GuardianWhatsApps",
                columns: new[] { "ClinicId", "Phone" });

            migrationBuilder.CreateIndex(
                name: "IX_WhatsAppDeliveries_ClinicId_ConsultationId",
                table: "WhatsAppDeliveries",
                columns: new[] { "ClinicId", "ConsultationId" });

            migrationBuilder.CreateIndex(
                name: "IX_WhatsAppDeliveries_DeduplicationKey",
                table: "WhatsAppDeliveries",
                column: "DeduplicationKey",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_WhatsAppDeliveries_Status_DueAtTicks",
                table: "WhatsAppDeliveries",
                columns: new[] { "Status", "DueAtTicks" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ClinicDocumentTemplates");

            migrationBuilder.DropTable(
                name: "ClinicWhatsApps");

            migrationBuilder.DropTable(
                name: "GuardianWhatsApps");

            migrationBuilder.DropTable(
                name: "WhatsAppDeliveries");
        }
    }
}
