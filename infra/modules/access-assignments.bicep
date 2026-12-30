param appName string
param appPrincipalId string
param readerRoleName string
param adminRoleName string
param accessCheckRoleName string
param adminPrincipalIds array
param readerPrincipalIds array

resource app 'Microsoft.Web/sites@2024-04-01' existing = {
  name: appName
}

// Scoped to the web app only: it can see role assignments that apply to itself.
resource accessCheck 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: app
  name: guid(app.id, appPrincipalId, accessCheckRoleName)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', accessCheckRoleName)
    principalId: appPrincipalId
    principalType: 'ServicePrincipal'
  }
}

resource admins 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for principalId in adminPrincipalIds: {
  scope: app
  name: guid(app.id, principalId, adminRoleName)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', adminRoleName)
    principalId: principalId
  }
}]

resource readers 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for principalId in readerPrincipalIds: {
  scope: app
  name: guid(app.id, principalId, readerRoleName)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', readerRoleName)
    principalId: principalId
  }
}]
