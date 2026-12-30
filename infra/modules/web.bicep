param location string
param tags object
param token string
param appName string
param sku string
param policyScopes string
param captureIntervalHours string
@minLength(1)
param integrationSubnetId string
param openAiEndpoint string
param openAiDeployment string
param readerRoleName string
param adminRoleName string
param createEntraApp bool
param existingEntraAppClientId string

// Used only as the sign-in credential (federated), so no client secret exists. It has no Azure RBAC.
resource authIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-policydesk-auth-${token}'
  location: location
  tags: tags
}

module entra 'entra.bicep' = if (createEntraApp) {
  name: 'policy-desk-entra'
  params: {
    appUniqueName: 'policy-desk-${token}'
    displayName: 'Policy Desk (${appName})'
    redirectUri: 'https://${appName}.azurewebsites.net/.auth/login/aad/callback'
    managedIdentityPrincipalId: authIdentity.properties.principalId
  }
}

resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: 'plan-policydesk-${token}'
  location: location
  tags: tags
  kind: 'linux'
  sku: {
    name: sku
    capacity: 1
  }
  properties: {
    reserved: true
  }
}

resource app 'Microsoft.Web/sites@2024-04-01' = {
  name: appName
  location: location
  tags: union(tags, { 'azd-service-name': 'web' })
  kind: 'app,linux'
  // The system-assigned identity is the one that reads Azure Policy through ARM.
  identity: {
    type: 'SystemAssigned, UserAssigned'
    userAssignedIdentities: {
      '${authIdentity.id}': {}
    }
  }
  properties: {
    serverFarmId: plan.id
    virtualNetworkSubnetId: integrationSubnetId
    httpsOnly: true
    publicNetworkAccess: 'Disabled'
    clientAffinityEnabled: false
    siteConfig: {
      linuxFxVersion: 'NODE|24-lts'
      alwaysOn: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      http20Enabled: true
      // The app's own origin must be listed here (and in the auth redirect list below), or App Service
      // authentication rejects the page's POST requests with an empty 403.
      cors: {
        allowedOrigins: [ 'https://${appName}.azurewebsites.net' ]
      }
      // Defence in depth: these apply only to public traffic; private endpoint traffic is not evaluated.
      ipSecurityRestrictionsDefaultAction: 'Deny'
      scmIpSecurityRestrictionsDefaultAction: 'Deny'
      scmIpSecurityRestrictionsUseMain: false
      appSettings: [
        { name: 'POLICY_SCOPES', value: policyScopes }
        { name: 'CAPTURE_INTERVAL_HOURS', value: captureIntervalHours }
        { name: 'AZURE_OPENAI_ENDPOINT', value: openAiEndpoint }
        { name: 'AZURE_OPENAI_DEPLOYMENT', value: openAiDeployment }
        { name: 'AZURE_TENANT_ID', value: tenant().tenantId }
        // Who may open the app is decided by these Azure roles on this resource.
        { name: 'WEB_APP_RESOURCE_ID', value: resourceId('Microsoft.Web/sites', appName) }
        { name: 'READER_ROLE_ID', value: readerRoleName }
        { name: 'ADMIN_ROLE_ID', value: adminRoleName }
        { name: 'DATA_DIR', value: '/home/data/policy-desk' }
        { name: 'SCM_DO_BUILD_DURING_DEPLOYMENT', value: 'true' }
        { name: 'OVERRIDE_USE_MI_FIC_ASSERTION_CLIENTID', value: authIdentity.properties.clientId }
      ]
    }
  }
}

resource scmBasicAuth 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2024-04-01' = {
  parent: app
  name: 'scm'
  properties: {
    allow: false
  }
}

resource ftpBasicAuth 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2024-04-01' = {
  parent: app
  name: 'ftp'
  properties: {
    allow: false
  }
}

var entraClientId = createEntraApp ? entra!.outputs.clientId : existingEntraAppClientId

// Without an app registration there is no sign-in, and the app refuses every request.
resource authSettings 'Microsoft.Web/sites/config@2024-04-01' = if (createEntraApp || !empty(existingEntraAppClientId)) {
  parent: app
  name: 'authsettingsV2'
  properties: {
    platform: {
      enabled: true
    }
    globalValidation: {
      requireAuthentication: true
      unauthenticatedClientAction: 'RedirectToLoginPage'
      redirectToProvider: 'azureactivedirectory'
    }
    identityProviders: {
      azureActiveDirectory: {
        enabled: true
        registration: {
          clientId: entraClientId
          clientSecretSettingName: 'OVERRIDE_USE_MI_FIC_ASSERTION_CLIENTID'
          openIdIssuer: '${environment().authentication.loginEndpoint}${tenant().tenantId}/v2.0'
        }
        validation: {
          allowedAudiences: [ entraClientId ]
          defaultAuthorizationPolicy: {
            allowedApplications: [ entraClientId ]
          }
        }
      }
    }
    httpSettings: {
      requireHttps: true
    }
    login: {
      // Required for POST requests from the app's own pages: App Service authentication otherwise
      // rejects cookie-authenticated POSTs with an empty 403 (its CSRF mitigation).
      allowedExternalRedirectUrls: [ 'https://${appName}.azurewebsites.net' ]
      tokenStore: {
        enabled: false
      }
    }
  }
}

resource logs 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: app
  name: 'logs'
  properties: {
    applicationLogs: {
      fileSystem: {
        level: 'Information'
      }
    }
    httpLogs: {
      fileSystem: {
        enabled: true
        retentionInDays: 7
        retentionInMb: 35
      }
    }
  }
}

output siteId string = app.id
output principalId string = app.identity.principalId
output entraClientId string = entraClientId
output authIdentityPrincipalId string = authIdentity.properties.principalId
