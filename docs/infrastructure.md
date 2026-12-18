# Azure infrastructure with Bicep

The entry point is [infra/main.bicep](../infra/main.bicep); it uses modules for storage, security, monitoring, networking and RBAC. The template targets an **existing resource group** and never recreates the named API App Service, Static Web App or SQL server/database. It can create missing supporting resources or reference existing ones by name. The [parameter file](../infra/main.bicepparam) contains the documented production names, not secrets.

## Prerequisites

- Azure CLI with Bicep support and permission to deploy to the intended subscription/resource group.
- The named App Service, Static Web App and SQL server/database must exist. The template does not provision them or publish application code.
- Select the intended subscription explicitly. The CLI default subscription may not contain `EasyVetClinic-RG`.
- Supply names of existing storage, Key Vault, Log Analytics, Application Insights and VNet resources before deploying; otherwise the template creates new supporting resources. It does not discover names or infer that they are absent.
- New private data services need working private DNS and App Service VNet integration. The existing App Service plan must support integration; its SKU and network configuration are not modified by this template.

## One-command provisioning

From the repository root, after selecting the intended subscription:

```powershell
az account set --subscription "<subscription-name-or-id>"
az deployment group what-if --resource-group EasyVetClinic-RG --template-file infra/main.bicep --parameters infra/main.bicepparam
az deployment group create --resource-group EasyVetClinic-RG --template-file infra/main.bicep --parameters infra/main.bicepparam
```

`what-if` is a preview; the `create` command is the single provisioning command. It defaults to incremental mode and does not delete resources absent from the template. Review the preview before running `create`. No command here is run automatically by the repository.

## Parameters and existing resources

Edit the parameter file or pass overrides to the `--parameters` argument:

| Parameter | Behavior |
| --- | --- |
| `existingStorageAccountName` | Reference an account in the same resource group instead of creating one. The `patient-files` container is created for a new account; on an existing account set `manageExistingStorageContainer=true` only when you want the template to manage that child resource. |
| `existingKeyVaultName` | Reference an existing vault instead of creating one. Secrets are not populated by Bicep. |
| `existingWorkspaceName`, `existingAppInsightsName` | Reference an existing workspace or component independently. A new component is workspace-based. |
| `existingVnetName` | Reference an existing VNet; its named subnets must already exist. The default names are `private-endpoints` and `app-integration`. A new VNet uses non-overlapping `10.50.0.0/16` ranges; check for conflicts before deploying. |
| `deployPrivateNetworking` | Defaults to `true`. Creates private endpoints and DNS zones/links for storage and Key Vault; do not disable for a newly created private-only service unless you will provide equivalent networking separately. |
| `useExistingPrivateDnsZones` | Reference existing DNS zones rather than creating them; use with `managePrivateDnsVnetLinks=false` if links are managed elsewhere. |
| `enableSqlPrivateEndpoint` | Defaults to `false`; when true, adds a private endpoint for the existing SQL server without changing its public network setting. |
| `apiPrincipalId`, `assignRbac` | If supplied, grants the existing API managed identity Storage Blob Data Contributor and Key Vault Secrets User roles. Leave empty to skip assignments; it does not enable or rotate the identity. |

New storage accounts use geo-redundant storage, disable public Blob access and shared-key access, require TLS 1.2, and default to OAuth. New Key Vaults use RBAC, soft delete, purge protection and disabled public access. New monitoring resources use Log Analytics with a 30-day retention default. Existing supporting resources are referenced without changing their security properties; hardening them is a separate operator decision.

## Separate bootstrap and application release

1. Confirm the API App Service has a system-assigned identity. If the template's RBAC is desired, supply its principal ID and confirm role propagation.
2. Confirm the API's App Service plan supports VNet integration and attach the output `appIntegrationSubnetId` if using private connectivity. This template does not change the existing App Service configuration.
3. Configure the API settings `Database__Provider`, `ConnectionStrings__ClinicDatabase` (managed identity), `PatientStorage__ContainerUri` (the output `patientFilesContainerUrl`), `Cors__AllowedOrigins__0`, and Application Insights. Retrieve the component's connection string from Azure if needed; it is not written to source or template output.
4. Use [Azure SQL release steps](DEPLOYMENT.md#azure-sql-database) to create/verify the contained database user, least-privilege permissions, backup and reviewed migrations. The API applies pending migrations at startup; GitHub Actions does not run a separate SQL migration job.
5. Configure Entra registrations, redirect URIs, owner ID and optional Meta secrets separately. See [deployment](DEPLOYMENT.md) and [WhatsApp](whatsapp.md).
6. Continue using the existing GitHub workflows to publish API/client code. The Bicep does not deploy code or alter GitHub secrets.

## Local validation

```powershell
az bicep build --file infra/main.bicep
az bicep build-params --file infra/main.bicepparam
python -m checkov.main -d infra/ --skip-check CKV_AZURE_23,CKV_AZURE_24,CKV_AZURE_25
python -m checkov.main --framework arm -f "$env:TEMP\easyvet-main.json" --skip-check CKV_AZURE_43
```

For the compiled ARM scan, first use `az bicep build --file infra/main.bicep --outfile "$env:TEMP\easyvet-main.json"`. Checkov's source parser does not retain properties on conditional Bicep resources and treats `existing` SQL as a new resource; targeted source suppressions and the three SQL skip IDs document those limitations. The compiled ARM scan verifies actual new-resource properties. Its dynamic storage naming check is skipped because the nested account name is a parameter; `newStorageAccountName` is constrained to 3–24 characters, and Azure enforces lowercase letters and numbers. Existing SQL auditing/threat detection is not assessed by this template and must be verified separately. `what-if` requires access to the intended Azure subscription. No infrastructure was deployed as part of writing this template.
