targetScope = 'resourceGroup'

@description('Azure region for new resources.')
param location string
@description('Storage account name.')
@minLength(3)
@maxLength(24)
param accountName string
@description('Reference an existing storage account instead of creating it.')
param useExisting bool
@description('Create the private container on an existing account when explicitly requested.')
param manageExistingContainer bool
@description('Tags applied to a new account.')
param tags object

resource existingAccount 'Microsoft.Storage/storageAccounts@2023-05-01' existing = if (useExisting) {
  name: accountName
}

resource account 'Microsoft.Storage/storageAccounts@2023-05-01' = if (!useExisting) {
  // checkov:skip=CKV_AZURE_35:The source parser drops conditional resource properties; the compiled ARM scan verifies the deny rule.
  // checkov:skip=CKV_AZURE_44:The source parser drops conditional resource properties; the compiled ARM scan verifies TLS1_2.
  // checkov:skip=CKV_AZURE_43:The name is a validated dynamic parameter; the compiled ARM scan cannot resolve it statically.
  // checkov:skip=CKV_AZURE_206:The source parser drops conditional resource properties; the compiled ARM scan verifies GRS.
  name: accountName
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: {
    name: 'Standard_GRS'
  }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    publicNetworkAccess: 'Disabled'
    defaultToOAuthAuthentication: true
    networkAcls: {
      bypass: 'AzureServices'
      defaultAction: 'Deny'
    }
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = if (!useExisting) {
  parent: account
  name: 'default'
}

resource container 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = if (!useExisting) {
  parent: blobService
  name: 'patient-files'
  properties: {
    publicAccess: 'None'
  }
}

resource existingBlobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' existing = if (useExisting && manageExistingContainer) {
  parent: existingAccount
  name: 'default'
}

resource existingContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = if (useExisting && manageExistingContainer) {
  parent: existingBlobService
  name: 'patient-files'
  properties: {
    publicAccess: 'None'
  }
}

output id string = resourceId('Microsoft.Storage/storageAccounts', accountName)
