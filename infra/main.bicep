targetScope = 'subscription'

@minLength(1)
@maxLength(40)
param environmentName string
param location string

@description('Object ID of the person running azd. A user receives Policy Desk Admin on the web app.')
param deployerPrincipalId string = ''
param deployerPrincipalType string = 'User'
@description('Comma-separated user or group object IDs.')
param adminPrincipalIds string = ''
param readerPrincipalIds string = ''

@description('Comma-separated scope IDs, or all-subscriptions (needs the tenant-wide role in the README). Empty means this subscription.')
param policyScopes string = ''
param captureIntervalHours string = '6'
param appServiceSku string = 'B1'

@description('Use an existing subnet (in a VNet your users can reach) instead of creating a VNet.')
param existingPrivateEndpointSubnetId string = ''
@description('Required with an existing private endpoint subnet: a separate delegated App Service integration subnet in the same VNet.')
param existingIntegrationSubnetId string = ''
param existingPrivateDnsZoneId string = ''
param existingOpenAiDnsZoneId string = ''
@description('Set to true when DNS records for private endpoints are managed centrally, for example by Azure Policy.')
param skipPrivateDns string = 'false'
param vnetAddressPrefix string = '10.90.0.0/24'
param privateEndpointSubnetPrefix string = '10.90.0.0/27'
param integrationSubnetPrefix string = '10.90.0.32/27'

@description('Region for the new OpenAI resource. Empty uses the app location.')
param openAiLocation string = ''
param openAiModelName string = 'gpt-5.4-mini'
param openAiModelVersion string = '2026-03-17'
param openAiDeploymentName string = 'policy-analysis'
param openAiDeploymentSku string = 'DataZoneStandard'
param openAiCapacity string = '10'

@description('Set to false when the deployer may not create app registrations.')
param createEntraApp string = 'true'
@description('Client ID of an app registration an administrator created; used when createEntraApp is false.')
param existingEntraAppClientId string = ''

var token = uniqueString(subscription().id, environmentName, location)
var tags = { 'azd-env-name': environmentName }
var appName = 'app-policydesk-${token}'
var openAiAccountName = 'oai-policydesk-${token}'
var scopes = empty(policyScopes) ? subscription().id : policyScopes
var useExistingSubnet = !empty(existingPrivateEndpointSubnetId)
var subnetSegments = split(existingPrivateEndpointSubnetId, '/')
var readerRoleName = guid(subscription().id, 'policy-desk-reader', token)
var adminRoleName = guid(subscription().id, 'policy-desk-admin', token)
var accessCheckRoleName = guid(subscription().id, 'policy-desk-access-check', token)

var admins = union(
  filter(split(replace(adminPrincipalIds, ' ', ''), ','), id => !empty(id)),
  deployerPrincipalType == 'User' && !empty(deployerPrincipalId) ? [deployerPrincipalId] : []
)
var readers = filter(split(replace(readerPrincipalIds, ' ', ''), ','), id => !empty(id))

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-${environmentName}'
  location: location
  tags: tags
}

// A private endpoint must be in the same region as its VNet.
resource existingVnet 'Microsoft.Network/virtualNetworks@2024-05-01' existing = if (useExistingSubnet) {
  name: useExistingSubnet ? subnetSegments[8] : 'unused'
  scope: resourceGroup(useExistingSubnet ? subnetSegments[2] : subscription().subscriptionId, useExistingSubnet ? subnetSegments[4] : 'unused')
}

module foundation 'modules/network-foundation.bicep' = {
  name: 'policy-desk-network-foundation'
  scope: rg
  params: {
    location: useExistingSubnet ? existingVnet!.location : location
    tags: tags
    token: token
    vnetAddressPrefix: vnetAddressPrefix
    privateEndpointSubnetPrefix: privateEndpointSubnetPrefix
    integrationSubnetPrefix: integrationSubnetPrefix
    existingSubnetId: existingPrivateEndpointSubnetId
    existingIntegrationSubnetId: existingIntegrationSubnetId
  }
}

module web 'modules/web.bicep' = {
  name: 'policy-desk-web'
  scope: rg
  params: {
    location: location
    tags: tags
    token: token
    appName: appName
    sku: appServiceSku
    policyScopes: scopes
    captureIntervalHours: captureIntervalHours
    integrationSubnetId: foundation.outputs.integrationSubnetId
    openAiEndpoint: 'https://${openAiAccountName}.openai.azure.com'
    openAiDeployment: openAiDeploymentName
    readerRoleName: readerRoleName
    adminRoleName: adminRoleName
    createEntraApp: toLower(createEntraApp) != 'false'
    existingEntraAppClientId: existingEntraAppClientId
  }
}

module foundry 'modules/foundry.bicep' = {
  name: 'policy-desk-foundry'
  scope: rg
  params: {
    location: empty(openAiLocation) ? location : openAiLocation
    tags: tags
    accountName: openAiAccountName
    deploymentName: openAiDeploymentName
    modelName: openAiModelName
    modelVersion: openAiModelVersion
    deploymentSku: openAiDeploymentSku
    capacity: int(openAiCapacity)
    principalId: web.outputs.principalId
  }
}

module deskRoles 'modules/desk-roles.bicep' = {
  name: 'policy-desk-roles-${token}'
  params: {
    readerRoleName: readerRoleName
    adminRoleName: adminRoleName
    accessCheckRoleName: accessCheckRoleName
    token: token
  }
}

module access 'modules/access-assignments.bicep' = {
  name: 'policy-desk-access'
  scope: rg
  dependsOn: [ deskRoles ]
  params: {
    appName: appName
    appPrincipalId: web.outputs.principalId
    readerRoleName: readerRoleName
    adminRoleName: adminRoleName
    accessCheckRoleName: accessCheckRoleName
    adminPrincipalIds: admins
    readerPrincipalIds: readers
  }
}

module network 'modules/network.bicep' = {
  name: 'policy-desk-network'
  scope: rg
  params: {
    location: useExistingSubnet ? existingVnet!.location : location
    tags: tags
    token: token
    siteId: web.outputs.siteId
    foundryId: foundry.outputs.accountId
    subnetId: foundation.outputs.privateEndpointSubnetId
    vnetId: foundation.outputs.vnetId
    existingDnsZoneId: existingPrivateDnsZoneId
    existingOpenAiDnsZoneId: existingOpenAiDnsZoneId
    skipPrivateDns: toLower(skipPrivateDns) == 'true'
  }
}

// Policy-only read on this subscription. Other subscriptions or management groups are granted separately (see README).
// With all-subscriptions this also lets the deployment work before the tenant-wide grant exists.
module policyRead 'modules/policy-read-role.bicep' = if (contains(toLower(scopes), toLower(subscription().id)) || contains(toLower(scopes), 'all-subscriptions')) {
  name: 'policy-desk-policy-read-${token}'
  params: {
    principalId: web.outputs.principalId
    token: token
  }
}

output AZURE_RESOURCE_GROUP string = rg.name
output WEB_APP_NAME string = appName
output WEB_APP_URL string = 'https://${appName}.azurewebsites.net'
output WEB_APP_PRINCIPAL_ID string = web.outputs.principalId
output ENTRA_APP_CLIENT_ID string = web.outputs.entraClientId
output AUTH_IDENTITY_PRINCIPAL_ID string = web.outputs.authIdentityPrincipalId
output AZURE_OPENAI_RESOURCE_NAME string = openAiAccountName
output AZURE_OPENAI_DEPLOYMENT string = openAiDeploymentName
