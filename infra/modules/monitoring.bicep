targetScope = 'resourceGroup'

@description('Azure region for new monitoring resources.')
param location string
@description('Log Analytics workspace name.')
param workspaceName string
@description('Reference an existing workspace instead of creating it.')
param useExistingWorkspace bool
@description('Application Insights component name.')
param appInsightsName string
@description('Reference an existing component instead of creating it.')
param useExistingAppInsights bool
@description('Tags applied to new resources.')
param tags object

resource existingWorkspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = if (useExistingWorkspace) {
  name: workspaceName
}

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = if (!useExistingWorkspace) {
  name: workspaceName
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
  }
}

resource existingInsights 'Microsoft.Insights/components@2020-02-02' existing = if (useExistingAppInsights) {
  name: appInsightsName
}

resource insights 'Microsoft.Insights/components@2020-02-02' = if (!useExistingAppInsights) {
  name: appInsightsName
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: resourceId('Microsoft.OperationalInsights/workspaces', workspaceName)
  }
}

output workspaceId string = useExistingWorkspace ? existingWorkspace!.id : workspace!.id
output appInsightsId string = useExistingAppInsights ? existingInsights!.id : insights!.id
