const objectIdClaims = new Set(['oid', 'http://schemas.microsoft.com/identity/claims/objectidentifier']);

// Trust these headers only behind App Service authentication, which strips client-supplied copies.
export function easyAuthUser(headers) {
  let principal;
  try { principal = JSON.parse(Buffer.from(headers['x-ms-client-principal'], 'base64').toString('utf8')); }
  catch { return null; }
  if (!Array.isArray(principal?.claims)) return null;
  const objectId = principal.claims.find(c => objectIdClaims.has(c.typ))?.val;
  if (!objectId) return null;
  return {
    objectId,
    name: headers['x-ms-client-principal-name'] || principal.claims.find(c => c.typ === 'preferred_username')?.val || objectId
  };
}
