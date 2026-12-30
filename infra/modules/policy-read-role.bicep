targetScope = 'subscription'

param principalId string
param token string

// Least privilege: the web app identity can read Azure Policy objects and nothing else.
resource role 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(subscription().id, 'policy-desk', token)
  properties: {
    roleName: 'Policy Desk Policy Read (${token})'
    description: 'Read Azure Policy assignments, definitions, initiatives and exemptions.'
    type: 'CustomRole'
    assignableScopes: [ subscription().id ]
    permissions: [
      {
        actions: [
          'Microsoft.Authorization/policyAssignments/read'
          'Microsoft.Authorization/policyDefinitions/read'
          'Microsoft.Authorization/policyDefinitions/versions/read'
          'Microsoft.Authorization/policySetDefinitions/read'
          'Microsoft.Authorization/policySetDefinitions/versions/read'
          'Microsoft.Authorization/policyExemptions/read'
          'Microsoft.Resources/subscriptions/read'
        ]
      }
    ]
  }
}

resource assignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(subscription().id, principalId, role.id)
  properties: {
    roleDefinitionId: role.id
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
