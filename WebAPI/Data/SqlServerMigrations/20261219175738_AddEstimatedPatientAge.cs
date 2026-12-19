using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EasyVetClinic.Api.Data.SqlServerMigrations
{
    /// <inheritdoc />
    public partial class AddEstimatedPatientAge : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "EstimatedAgeMonths",
                table: "Patients",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "EstimatedAgeRecordedOn",
                table: "Patients",
                type: "date",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "EstimatedAgeMonths",
                table: "Patients");

            migrationBuilder.DropColumn(
                name: "EstimatedAgeRecordedOn",
                table: "Patients");
        }
    }
}
