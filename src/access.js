import { AzureReader } from './azure.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const roleKey = id => String(id ?? '').split('/').pop().toLowerCase();
// Revocations take effect within GRANTED_TTL; new assignments are picked up within DENIED_TTL (plus Azure propagation).
const GRANTED_TTL = 5 * 60000;
const DENIED_TTL = 30000;

/**
 * Resolves a user's access from Azure role assignments that are effective on the web app (direct, inherited or through groups).
 * Returns 'admin', 'reader' or null.
 */
export function roleResolver({ credential, resourceId, readerRoleId, adminRoleId, readerFactory = token => new AzureReader(token), now = Date.now }) {
  const cache = new Map();
  const reader = roleKey(readerRoleId), admin = roleKey(adminRoleId);
  async function lookup(objectId) {
    const { token } = await credential.getToken('https://management.azure.com/.default');
    const assignments = await readerFactory(token).list(`${resourceId}/providers/Microsoft.Authorization/roleAssignments?api-version=2022-04-01&$filter=atScope()+and+assignedTo('${objectId}')`);
    const roles = new Set(assignments.map(a => roleKey(a.properties?.roleDefinitionId)));
    return roles.has(admin) ? 'admin' : roles.has(reader) ? 'reader' : null;
  }
  return async objectId => {
    if (!uuid.test(objectId ?? '')) return null;
    const id = objectId.toLowerCase(), hit = cache.get(id);
    if (hit && hit.expires > now()) return hit.access;
    if (cache.size > 1000) cache.clear();
    // The pending promise is cached so that parallel requests of one page load query ARM once.
    const entry = { access: lookup(id), expires: now() + DENIED_TTL };
    cache.set(id, entry);
    try {
      if (await entry.access) entry.expires = now() + GRANTED_TTL;
    } catch (error) {
      cache.delete(id);
      throw error;
    }
    return entry.access;
  };
}
