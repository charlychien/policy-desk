param location string
param tags object
param token string
param vnetAddressPrefix string
param privateEndpointSubnetPrefix string
param integrationSubnetPrefix string
param existingSubnetId string
param existingIntegrationSubnetId string

var useExisting = !empty(existingSubnetId)
var existingVnetId = useExisting ? join(take(split(existingSubnetId, '/'), 9), '/') : ''

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = if (!useExisting) {
  name: 'vnet-policydesk-${token}'
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: [ vnetAddressPrefix ]
    }
    subnets: [
      {
        name: 'snet-private-endpoints'
        properties: {
          addressPrefix: privateEndpointSubnetPrefix
        }
      }
      {
        name: 'snet-app-integration'
        properties: {
          addressPrefix: integrationSubnetPrefix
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

output privateEndpointSubnetId string = useExisting ? existingSubnetId : '${vnet.id}/subnets/snet-private-endpoints'
output integrationSubnetId string = useExisting ? (startsWith(toLower(existingIntegrationSubnetId), '${toLower(existingVnetId)}/subnets/') && toLower(existingIntegrationSubnetId) != toLower(existingSubnetId) ? existingIntegrationSubnetId : '') : '${vnet.id}/subnets/snet-app-integration'
output vnetId string = useExisting ? existingVnetId : vnet.id
