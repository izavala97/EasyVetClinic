using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EasyVetClinic.Api.Data.SqlServerMigrations
{
    /// <inheritdoc />
    public partial class GuardianAndClinicAddresses : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AddressCountry",
                table: "Guardians",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "MX");

            migrationBuilder.AddColumn<string>(
                name: "AddressNeighborhood",
                table: "Guardians",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "AddressPostalCode",
                table: "Guardians",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "AddressState",
                table: "Guardians",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "PhoneCountry",
                table: "Guardians",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "MX");

            migrationBuilder.AddColumn<string>(
                name: "AddressCountry",
                table: "Clinics",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "MX");

            migrationBuilder.AddColumn<string>(
                name: "AddressNeighborhood",
                table: "Clinics",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "AddressPostalCode",
                table: "Clinics",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "AddressState",
                table: "Clinics",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "DefaultCountry",
                table: "Clinics",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "MX");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AddressCountry",
                table: "Guardians");

            migrationBuilder.DropColumn(
                name: "AddressNeighborhood",
                table: "Guardians");

            migrationBuilder.DropColumn(
                name: "AddressPostalCode",
                table: "Guardians");

            migrationBuilder.DropColumn(
                name: "AddressState",
                table: "Guardians");

            migrationBuilder.DropColumn(
                name: "PhoneCountry",
                table: "Guardians");

            migrationBuilder.DropColumn(
                name: "AddressCountry",
                table: "Clinics");

            migrationBuilder.DropColumn(
                name: "AddressNeighborhood",
                table: "Clinics");

            migrationBuilder.DropColumn(
                name: "AddressPostalCode",
                table: "Clinics");

            migrationBuilder.DropColumn(
                name: "AddressState",
                table: "Clinics");

            migrationBuilder.DropColumn(
                name: "DefaultCountry",
                table: "Clinics");
        }
    }
}
