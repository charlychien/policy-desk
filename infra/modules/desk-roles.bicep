targetScope = 'subscription'

param readerRoleName string
param adminRoleName string
param accessCheckRoleName string
param token string

// Policy Desk Reader/Admin only mark who may use the app. Assign them on the web app (Access control (IAM)).
var roles = [
  { id: readerRoleName, name: 'Policy Desk Reader (${token})', description: 'Open Policy Desk and view policy versions.', actions: [ 'Microsoft.Web/sites/read' ] }
  { id: adminRoleName, name: 'Policy Desk Admin (${token})', description: 'Open Policy Desk, capture manually and record review notes.', actions: [ 'Microsoft.Web/sites/read' ] }
  { id: accessCheckRoleName, name: 'Policy Desk Access Check (${token})', description: 'Used by the web app to read who holds a role on it.', actions: [ 'Microsoft.Authorization/roleAssignments/read' ] }
]

resource definitions 'Microsoft.Authorization/roleDefinitions@2022-04-01' = [for role in roles: {
  name: role.id
  properties: {
    roleName: role.name
    description: role.description
    type: 'CustomRole'
    assignableScopes: [ subscription().id ]
    permissions: [ { actions: role.actions } ]
  }
}]
