using './main.bicep'

param location = 'canadacentral'
param apiAppName = 'EasyVetClinic-API'
param staticSiteName = 'EasyVetClinic-WebCli'
param sqlServerName = 'easyvetclinic-dbserver'
param sqlDatabaseName = 'easyvetclinic-database'
param enableSqlPrivateEndpoint = false

// Supply names of supporting resources that already exist before deploying.
// param existingStorageAccountName = 'replace-with-existing-name'
// param existingKeyVaultName = 'replace-with-existing-name'
// param existingWorkspaceName = 'replace-with-existing-name'
// param existingAppInsightsName = 'replace-with-existing-name'
// param existingVnetName = 'replace-with-existing-name'
// param apiPrincipalId = 'replace-with-existing-api-principal-id'
