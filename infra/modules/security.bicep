targetScope = 'resourceGroup'

@description('Azure region for a new vault.')
param location string
@description('Key Vault name.')
param vaultName string
@description('Reference an existing vault instead of creating it.')
param useExisting bool
@description('Tags applied to a new vault.')
param tags object

resource existingVault 'Microsoft.KeyVault/vaults@2023-07-01' existing = if (useExisting) {
  name: vaultName
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = if (!useExisting) {
  // checkov:skip=CKV_AZURE_189:The source parser drops conditional resource properties; the compiled ARM scan verifies public access is disabled.
  // checkov:skip=CKV_AZURE_109:The source parser drops conditional resource properties; the compiled ARM scan verifies the deny firewall.
  // checkov:skip=CKV_AZURE_110:The source parser drops conditional resource properties; the compiled ARM scan verifies purge protection.
  // checkov:skip=CKV_AZURE_42:The source parser drops conditional resource properties; the compiled ARM scan verifies recoverability.
  name: vaultName
  location: location
  tags: tags
  properties: {
    tenantId: tenant().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    accessPolicies: []
    enableRbacAuthorization: true
    enableSoftDelete: true
    enablePurgeProtection: true
    publicNetworkAccess: 'Disabled'
    networkAcls: {
      bypass: 'None'
      defaultAction: 'Deny'
    }
  }
}

output id string = resourceId('Microsoft.KeyVault/vaults', vaultName)
output uri string = useExisting ? existingVault!.properties.vaultUri : vault!.properties.vaultUri
