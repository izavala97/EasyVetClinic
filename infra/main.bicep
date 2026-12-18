targetScope = 'resourceGroup'

@description('Azure region for newly created supporting resources. Existing resources are not moved.')
param location string = 'canadacentral'

@description('Name of the existing Linux API App Service.')
param apiAppName string = 'EasyVetClinic-API'

@description('Name of the existing Static Web App.')
param staticSiteName string = 'EasyVetClinic-WebCli'

@description('Name of the existing Azure SQL logical server.')
param sqlServerName string = 'easyvetclinic-dbserver'

@description('Name of the existing database on the logical SQL server.')
param sqlDatabaseName string = 'easyvetclinic-database'

@description('Existing storage account name in this resource group; leave empty to create a new account.')
param existingStorageAccountName string = ''

@description('Name for a new storage account; globally unique, 3-24 lowercase letters and numbers.')
@minLength(3)
@maxLength(24)
param newStorageAccountName string = 'st${uniqueString(resourceGroup().id, 'easyvetclinic')}'

@description('Create the patient-files container on an existing account only when explicitly requested.')
param manageExistingStorageContainer bool = false

@description('Existing Key Vault name in this resource group; leave empty to create a new vault.')
param existingKeyVaultName string = ''

@description('Name for a new Key Vault; globally unique, 3-24 alphanumeric characters or hyphens.')
param newKeyVaultName string = 'kv-${uniqueString(resourceGroup().id, 'easyvetclinic')}'

@description('Existing Log Analytics workspace name in this resource group; leave empty to create a new workspace.')
param existingWorkspaceName string = ''

@description('Name for a new Log Analytics workspace.')
param newWorkspaceName string = 'log-easyvetclinic'

@description('Existing workspace-based Application Insights name in this resource group; leave empty to create a new component.')
param existingAppInsightsName string = ''

@description('Name for a new Application Insights component.')
param newAppInsightsName string = 'appi-easyvetclinic'

@description('Existing VNet name in this resource group; leave empty to create a new VNet.')
param existingVnetName string = ''

@description('Name for a new VNet.')
param newVnetName string = 'vnet-easyvetclinic'

@description('Private endpoint subnet name in the selected VNet; must already exist when referencing a VNet.')
param privateEndpointSubnetName string = 'private-endpoints'

@description('App Service integration subnet name in the selected VNet; must already exist when referencing a VNet.')
param appIntegrationSubnetName string = 'app-integration'

@description('Provision private endpoints and DNS for new or explicitly selected supporting services.')
param deployPrivateNetworking bool = true

@description('Also create an additive private endpoint for the existing SQL server; does not disable its public access.')
param enableSqlPrivateEndpoint bool = false

@description('Reference existing private DNS zones in this resource group instead of creating them.')
param useExistingPrivateDnsZones bool = false

@description('Create VNet links for private DNS zones. Set false when the links are already managed externally.')
param managePrivateDnsVnetLinks bool = true

@description('Existing API managed identity principal ID for RBAC; leave empty to skip assignments.')
param apiPrincipalId string = ''

@description('Assign data roles to the provided existing API principal.')
param assignRbac bool = true

@description('Tags applied to resources created by this template.')
param tags object = {
  application: 'EasyVetClinic'
}

var storageAccountName = empty(existingStorageAccountName) ? newStorageAccountName : existingStorageAccountName
var keyVaultName = empty(existingKeyVaultName) ? newKeyVaultName : existingKeyVaultName
var workspaceName = empty(existingWorkspaceName) ? newWorkspaceName : existingWorkspaceName
var appInsightsName = empty(existingAppInsightsName) ? newAppInsightsName : existingAppInsightsName
var vnetName = empty(existingVnetName) ? newVnetName : existingVnetName

resource apiApp 'Microsoft.Web/sites@2024-11-01' existing = {
  name: apiAppName
}

resource staticSite 'Microsoft.Web/staticSites@2024-11-01' existing = {
  name: staticSiteName
}

resource sqlServer 'Microsoft.Sql/servers@2023-08-01' existing = {
  name: sqlServerName
}

resource sqlDatabase 'Microsoft.Sql/servers/databases@2023-08-01' existing = {
  parent: sqlServer
  name: sqlDatabaseName
}

module storage 'modules/storage.bicep' = {
  name: 'easyvet-storage'
  params: {
    location: location
    accountName: storageAccountName
    useExisting: !empty(existingStorageAccountName)
    manageExistingContainer: manageExistingStorageContainer
    tags: tags
  }
}

module security 'modules/security.bicep' = {
  name: 'easyvet-security'
  params: {
    location: location
    vaultName: keyVaultName
    useExisting: !empty(existingKeyVaultName)
    tags: tags
  }
}

module monitoring 'modules/monitoring.bicep' = {
  name: 'easyvet-monitoring'
  params: {
    location: location
    workspaceName: workspaceName
    useExistingWorkspace: !empty(existingWorkspaceName)
    appInsightsName: appInsightsName
    useExistingAppInsights: !empty(existingAppInsightsName)
    tags: tags
  }
}

module network 'modules/network.bicep' = if (deployPrivateNetworking) {
  name: 'easyvet-network'
  params: {
    location: location
    vnetName: vnetName
    useExistingVnet: !empty(existingVnetName)
    privateEndpointSubnetName: privateEndpointSubnetName
    appIntegrationSubnetName: appIntegrationSubnetName
    useExistingPrivateDnsZones: useExistingPrivateDnsZones
    managePrivateDnsVnetLinks: managePrivateDnsVnetLinks
    storageAccountId: storage.outputs.id
    storageAccountName: storageAccountName
    keyVaultId: security.outputs.id
    keyVaultName: keyVaultName
    sqlServerId: sqlServer.id
    sqlServerName: sqlServerName
    enableSqlPrivateEndpoint: enableSqlPrivateEndpoint
    tags: tags
  }
}

module rbac 'modules/rbac.bicep' = if (assignRbac && !empty(apiPrincipalId)) {
  name: 'easyvet-rbac'
  params: {
    principalId: apiPrincipalId
    storageAccountName: storageAccountName
    keyVaultName: keyVaultName
  }
  dependsOn: [storage, security]
}

output apiAppId string = apiApp.id
output staticSiteId string = staticSite.id
output sqlDatabaseId string = sqlDatabase.id
output storageAccountId string = storage.outputs.id
output patientFilesContainerUrl string = 'https://${storageAccountName}.blob.${environment().suffixes.storage}/patient-files'
output keyVaultUri string = security.outputs.uri
output workspaceId string = monitoring.outputs.workspaceId
output appInsightsId string = monitoring.outputs.appInsightsId
output vnetId string = deployPrivateNetworking ? network!.outputs.vnetId : ''
output appIntegrationSubnetId string = deployPrivateNetworking ? network!.outputs.appIntegrationSubnetId : ''
