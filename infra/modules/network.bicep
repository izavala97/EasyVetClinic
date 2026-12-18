targetScope = 'resourceGroup'

@description('Azure region for new networking resources.')
param location string
@description('Virtual network name.')
param vnetName string
@description('Reference an existing VNet and its existing subnets.')
param useExistingVnet bool
@description('Private endpoint subnet name.')
param privateEndpointSubnetName string
@description('App Service integration subnet name.')
param appIntegrationSubnetName string
@description('Reference existing private DNS zones instead of creating them.')
param useExistingPrivateDnsZones bool
@description('Create VNet links for private DNS zones.')
param managePrivateDnsVnetLinks bool
@description('Storage account resource ID.')
param storageAccountId string
@description('Storage account name.')
param storageAccountName string
@description('Key Vault resource ID.')
param keyVaultId string
@description('Key Vault name.')
param keyVaultName string
@description('Existing SQL server resource ID.')
param sqlServerId string
@description('Existing SQL server name.')
param sqlServerName string
@description('Create an additive private endpoint for the existing SQL server.')
param enableSqlPrivateEndpoint bool
@description('Tags for new network resources.')
param tags object

var storageZoneName = 'privatelink.blob.${environment().suffixes.storage}'
var vaultZoneName = 'privatelink${replace(environment().suffixes.keyvaultDns, '.vault.', '.vaultcore.')}'
var sqlZoneName = 'privatelink${environment().suffixes.sqlServerHostname}'
var privateSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, privateEndpointSubnetName)
var appSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, appIntegrationSubnetName)

resource existingVnet 'Microsoft.Network/virtualNetworks@2023-11-01' existing = if (useExistingVnet) {
  name: vnetName
}

resource vnet 'Microsoft.Network/virtualNetworks@2023-11-01' = if (!useExistingVnet) {
  name: vnetName
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: ['10.50.0.0/16']
    }
    subnets: [
      {
        name: privateEndpointSubnetName
        properties: {
          addressPrefix: '10.50.1.0/24'
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
      {
        name: appIntegrationSubnetName
        properties: {
          addressPrefix: '10.50.2.0/26'
          delegations: [
            {
              name: 'app-service'
              properties: {
                serviceName: 'Microsoft.Web/serverFarms'
              }
            }
          ]
        }
      }
    ]
  }
}

resource storageDns 'Microsoft.Network/privateDnsZones@2024-06-01' = if (!useExistingPrivateDnsZones) {
  name: storageZoneName
  location: 'global'
  tags: tags
}

resource existingStorageDns 'Microsoft.Network/privateDnsZones@2024-06-01' existing = if (useExistingPrivateDnsZones) {
  name: storageZoneName
}

resource vaultDns 'Microsoft.Network/privateDnsZones@2024-06-01' = if (!useExistingPrivateDnsZones) {
  name: vaultZoneName
  location: 'global'
  tags: tags
}

resource existingVaultDns 'Microsoft.Network/privateDnsZones@2024-06-01' existing = if (useExistingPrivateDnsZones) {
  name: vaultZoneName
}

resource sqlDns 'Microsoft.Network/privateDnsZones@2024-06-01' = if (!useExistingPrivateDnsZones && enableSqlPrivateEndpoint) {
  name: sqlZoneName
  location: 'global'
  tags: tags
}

resource existingSqlDns 'Microsoft.Network/privateDnsZones@2024-06-01' existing = if (useExistingPrivateDnsZones && enableSqlPrivateEndpoint) {
  name: sqlZoneName
}

resource storageDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (managePrivateDnsVnetLinks && !useExistingPrivateDnsZones) {
  parent: storageDns
  name: vnetName
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: resourceId('Microsoft.Network/virtualNetworks', vnetName)
    }
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource existingStorageDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (managePrivateDnsVnetLinks && useExistingPrivateDnsZones) {
  parent: existingStorageDns
  name: vnetName
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: resourceId('Microsoft.Network/virtualNetworks', vnetName)
    }
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource vaultDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (managePrivateDnsVnetLinks && !useExistingPrivateDnsZones) {
  parent: vaultDns
  name: vnetName
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: resourceId('Microsoft.Network/virtualNetworks', vnetName)
    }
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource existingVaultDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (managePrivateDnsVnetLinks && useExistingPrivateDnsZones) {
  parent: existingVaultDns
  name: vnetName
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: resourceId('Microsoft.Network/virtualNetworks', vnetName)
    }
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource sqlDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (managePrivateDnsVnetLinks && enableSqlPrivateEndpoint && !useExistingPrivateDnsZones) {
  parent: sqlDns
  name: vnetName
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: resourceId('Microsoft.Network/virtualNetworks', vnetName)
    }
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource existingSqlDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (managePrivateDnsVnetLinks && enableSqlPrivateEndpoint && useExistingPrivateDnsZones) {
  parent: existingSqlDns
  name: vnetName
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: resourceId('Microsoft.Network/virtualNetworks', vnetName)
    }
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource storageEndpoint 'Microsoft.Network/privateEndpoints@2023-11-01' = {
  name: 'pe-${storageAccountName}-blob'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'storage'
        properties: {
          privateLinkServiceId: storageAccountId
          groupIds: ['blob']
        }
      }
    ]
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource storageDnsGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2023-11-01' = {
  parent: storageEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'storage'
        properties: {
          privateDnsZoneId: resourceId('Microsoft.Network/privateDnsZones', storageZoneName)
        }
      }
    ]
  }
  dependsOn: useExistingPrivateDnsZones ? [] : [storageDns]
}

resource vaultEndpoint 'Microsoft.Network/privateEndpoints@2023-11-01' = {
  name: 'pe-${keyVaultName}'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'vault'
        properties: {
          privateLinkServiceId: keyVaultId
          groupIds: ['vault']
        }
      }
    ]
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource vaultDnsGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2023-11-01' = {
  parent: vaultEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'vault'
        properties: {
          privateDnsZoneId: resourceId('Microsoft.Network/privateDnsZones', vaultZoneName)
        }
      }
    ]
  }
  dependsOn: useExistingPrivateDnsZones ? [] : [vaultDns]
}

resource sqlEndpoint 'Microsoft.Network/privateEndpoints@2023-11-01' = if (enableSqlPrivateEndpoint) {
  name: 'pe-${sqlServerName}-sql'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: privateSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'sql'
        properties: {
          privateLinkServiceId: sqlServerId
          groupIds: ['sqlServer']
        }
      }
    ]
  }
  dependsOn: useExistingVnet ? [] : [vnet]
}

resource sqlDnsGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2023-11-01' = if (enableSqlPrivateEndpoint) {
  parent: sqlEndpoint
  name: 'default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'sql'
        properties: {
          privateDnsZoneId: resourceId('Microsoft.Network/privateDnsZones', sqlZoneName)
        }
      }
    ]
  }
  dependsOn: useExistingPrivateDnsZones ? [] : [sqlDns]
}

output vnetId string = useExistingVnet ? existingVnet!.id : vnet!.id
output appIntegrationSubnetId string = appSubnetId
