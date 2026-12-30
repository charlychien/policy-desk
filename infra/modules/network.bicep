param location string
param tags object
param token string
param siteId string
param foundryId string
param subnetId string
param vnetId string
param existingDnsZoneId string
param existingOpenAiDnsZoneId string
param skipPrivateDns bool

var createZone = !skipPrivateDns && empty(existingDnsZoneId)
var createOpenAiZone = !skipPrivateDns && empty(existingOpenAiDnsZoneId)

resource zone 'Microsoft.Network/privateDnsZones@2024-06-01' = if (createZone) {
  name: 'privatelink.azurewebsites.net'
  location: 'global'
  tags: tags
}

resource zoneLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (createZone) {
  parent: zone
  name: 'link-policydesk-${token}'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: vnetId
    }
  }
}

resource privateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-policydesk-${token}'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: subnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'web'
        properties: {
          privateLinkServiceId: siteId
          groupIds: [ 'sites' ]
        }
      }
    ]
  }
}

// The zone group also creates the record for the SCM (deployment) host name.
resource zoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = if (!skipPrivateDns) {
  parent: privateEndpoint
  name: 'default'
  dependsOn: [ zoneLink ]
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'web'
        properties: {
          privateDnsZoneId: createZone ? zone.id : existingDnsZoneId
        }
      }
    ]
  }
}

resource openAiZone 'Microsoft.Network/privateDnsZones@2024-06-01' = if (createOpenAiZone) {
  name: 'privatelink.openai.azure.com'
  location: 'global'
  tags: tags
}

resource openAiZoneLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (createOpenAiZone) {
  parent: openAiZone
  name: 'link-policydesk-${token}'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: vnetId
    }
  }
}

resource foundryEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-policydesk-openai-${token}'
  location: location
  tags: tags
  properties: {
    subnet: {
      id: subnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'openai'
        properties: {
          privateLinkServiceId: foundryId
          groupIds: [ 'account' ]
        }
      }
    ]
  }
}

resource foundryZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = if (!skipPrivateDns) {
  parent: foundryEndpoint
  name: 'default'
  dependsOn: [ openAiZoneLink ]
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'openai'
        properties: {
          privateDnsZoneId: createOpenAiZone ? openAiZone.id : existingOpenAiDnsZoneId
        }
      }
    ]
  }
}
