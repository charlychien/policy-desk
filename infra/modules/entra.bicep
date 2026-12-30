extension microsoftGraphV1

param appUniqueName string
param displayName string
param redirectUri string
param managedIdentityPrincipalId string

resource app 'Microsoft.Graph/applications@v1.0' = {
  uniqueName: appUniqueName
  displayName: displayName
  signInAudience: 'AzureADMyOrg'
  web: {
    redirectUris: [ redirectUri ]
    implicitGrantSettings: {
      enableIdTokenIssuance: true
    }
  }
  api: {
    requestedAccessTokenVersion: 2
  }
  requiredResourceAccess: [
    {
      // Microsoft Graph delegated openid, profile, email and User.Read for sign-in.
      resourceAppId: '00000003-0000-0000-c000-000000000000'
      resourceAccess: [
        { id: '37f7f235-527c-4136-accd-4a02d197296e', type: 'Scope' }
        { id: '14dad69e-099b-42c9-810b-d002981feec1', type: 'Scope' }
        { id: '64a6cdd6-aab1-4aaf-94b8-3cc8405e90d0', type: 'Scope' }
        { id: 'e1fe6dd8-ba31-4d61-89e7-88639da4683d', type: 'Scope' }
      ]
    }
  ]

  resource managedIdentityCredential 'federatedIdentityCredentials@v1.0' = {
    name: '${app.uniqueName}/web-managed-identity'
    audiences: [ 'api://AzureADTokenExchange' ]
    issuer: '${environment().authentication.loginEndpoint}${tenant().tenantId}/v2.0'
    subject: managedIdentityPrincipalId
  }
}

resource servicePrincipal 'Microsoft.Graph/servicePrincipals@v1.0' = {
  appId: app.appId
  // Signing in only identifies the user; the web app then requires a Policy Desk Azure role.
  appRoleAssignmentRequired: false
  tags: [ 'WindowsAzureActiveDirectoryIntegratedApp' ]
}

output clientId string = app.appId
