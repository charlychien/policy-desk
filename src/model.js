import { createHash } from 'node:crypto';

export const collections = ['assignments', 'definitions', 'initiatives', 'exemptions'];
export const key = id => id.toLowerCase().replace(/\/+$/, '');
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
export const hash = value => createHash('sha256').update(canonical(value)).digest('hex');
export function validateScope(scope) {
  if (typeof scope !== 'string' || !/^\/(subscriptions\/[0-9a-f-]{36}(\/resourceGroups\/[^/\\?#%\s]+)?|providers\/Microsoft\.Management\/managementGroups\/[a-z0-9_.()-]+)$/i.test(scope)) {
    throw Object.assign(new Error('請輸入 subscription、resource group 或 management group 的完整 scope ID。'), { status: 400 });
  }
  return scope.replace(/\/+$/, '');
}

export function parseScopes(value) {
  const scopes = String(value ?? '').split(/[,;\s]+/).filter(Boolean).map(validateScope);
  return [...new Map(scopes.map(s => [key(s), s])).values()];
}

// The keyword all-subscriptions captures every subscription the identity can read, besides any listed scopes.
export const ALL_SUBSCRIPTIONS = 'all-subscriptions';
export function parsePolicyScopes(value) {
  const entries = String(value ?? '').split(/[,;\s]+/).filter(Boolean);
  const isKeyword = entry => entry.toLowerCase() === ALL_SUBSCRIPTIONS;
  return { discover: entries.some(isKeyword), scopes: parseScopes(entries.filter(entry => !isKeyword(entry)).join(',')) };
}

// Ignores ordering and ARM systemData so that unchanged configuration never creates a new version.
export function fingerprint(snapshot) {
  const sorted = list => list.map(({ systemData, ...rest }) => ({ ...rest, id: key(rest.id) })).sort((a, b) => a.id.localeCompare(b.id));
  return hash({
    coverage: snapshot.coverage,
    ...Object.fromEntries(collections.map(k => [k, sorted(snapshot[k])])),
    unresolved: snapshot.unresolved.map(u => `${key(u.id)} ${u.status}`).sort(),
    warnings: snapshot.warnings.map(w => `${w.kind} ${w.status} ${w.id ?? ''}`).sort()
  });
}

// Same answer as comparing canonical() strings of parsed JSON, but stops at the first difference and builds no strings.
function same(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((value, i) => same(value, b[i]));
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

function changes(before, after, path = '') {
  if (same(before, after)) return [];
  if (before !== null && after !== null && typeof before === 'object' && typeof after === 'object' && !Array.isArray(before) && !Array.isArray(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().flatMap(k =>
      changes(before[k], after[k], `${path}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`));
  }
  return [{ path: path || '/', before: before ?? null, after: after ?? null, beforePresent: before !== undefined, afterPresent: after !== undefined }];
}
function comparable(resource) {
  const { id, systemData, ...rest } = resource;
  // ARM systemData changes are provenance, not policy configuration changes.
  return rest;
}

export function isDescriptivePath(kind, path) {
  return /^\/properties\/(?:displayName|description)$/.test(path) ||
    ((kind === 'definitions' || kind === 'initiatives') &&
      /^\/properties\/parameters\/[^/]+\/metadata\/(?:displayName|description)$/.test(path));
}

export function changeCounts(changes) {
  const totals = { added: 0, removed: 0, modified: 0 };
  let textOnly = 0;
  for (const change of changes) {
    totals[change.change]++;
    if (change.textOnly) textOnly++;
  }
  return { totals, textOnly };
}

const hangul = /\p{Script=Hangul}/u;

export function compare(before, after) {
  if (before.tenantId !== after.tenantId || key(before.scope) !== key(after.scope) || before.coverage !== after.coverage) {
    throw Object.assign(new Error('只能比對相同 tenant、scope 與擷取模式的快照。'), { status: 400 });
  }
  const result = [], inconclusive = [];
  for (const kind of collections) {
    const old = new Map(before[kind].map(r => [key(r.id), r]));
    const current = new Map(after[kind].map(r => [key(r.id), r]));
    for (const id of [...new Set([...old.keys(), ...current.keys()])].sort()) {
      const a = old.get(id), b = current.get(id);
      const unavailable = (kind === 'exemptions' && [...before.warnings, ...after.warnings].some(w => w.kind === 'exemptions-unavailable')) ||
        ((kind === 'definitions' || kind === 'initiatives') && [...before.unresolved, ...after.unresolved].some(r => key(r.id) === id));
      if (unavailable && (!a || !b)) {
        inconclusive.push({ kind, id: (b || a).id, reason: '擷取資料不完整，無法判定新增或移除。' });
        continue;
      }
      if (!a || !b) result.push({ kind, id: (b || a).id, name: (b || a).properties?.displayName || (b || a).name, change: a ? 'removed' : 'added', fields: [], before: a || null, after: b || null });
      else {
        const fields = changes(comparable(a), comparable(b));
        if (!fields.length) continue;
        const baseName = a.properties?.displayName, targetName = b.properties?.displayName;
        const comparisonName = typeof targetName === 'string' && hangul.test(targetName) &&
          typeof baseName === 'string' && baseName.trim() && !hangul.test(baseName)
          ? baseName : undefined;
        result.push({ kind, id: b.id, name: targetName || b.name, change: 'modified', fields,
          ...(fields.every(({ path }) => isDescriptivePath(kind, path)) && { textOnly: true }),
          ...(comparisonName && { comparisonName }) });
      }
    }
  }
  return { beforeId: before.id, afterId: after.id, changes: result, inconclusive, ...changeCounts(result),
    warnings: [...before.warnings, ...after.warnings] };
}
// Which assignments reach each definition or initiative, directly or through an initiative.
export function assignmentImpacts(snapshot) {
  const byId = new Map([...snapshot.definitions, ...snapshot.initiatives].map(r => [key(r.id), r]));
  const impacts = new Map();
  function visit(id, assignment, seen = new Set()) {
    const normalized = key(id);
    if (seen.has(normalized)) return;
    seen.add(normalized);
    if (!impacts.has(normalized)) impacts.set(normalized, new Set());
    impacts.get(normalized).add(assignment.id);
    const resource = byId.get(normalized);
    for (const ref of resource?.properties?.policyDefinitions || []) visit(ref.policyDefinitionId, assignment, seen);
  }
  for (const a of snapshot.assignments) if (a.properties?.policyDefinitionId) visit(a.properties.policyDefinitionId, a);
  return impacts;
}
export function lifecycle(snapshot) {
  const all = [...snapshot.definitions, ...snapshot.initiatives];
  const impacts = assignmentImpacts(snapshot);
  const issues = all.filter(r => r.properties?.metadata?.deprecated === true || r.properties?.metadata?.deprecated === 'true')
    .map(r => ({ id: r.id, name: r.properties?.displayName || r.name, status: 'deprecated', evidence: 'properties.metadata.deprecated', assignments: [...(impacts.get(key(r.id)) || [])] }));
  for (const entry of snapshot.unresolved) {
    issues.push({ ...entry, name: entry.id, assignments: [...(impacts.get(key(entry.id)) || [])] });
  }
  const now = Date.now();
  for (const e of snapshot.exemptions) {
    const expiry = Date.parse(e.properties?.expiresOn);
    if (Number.isFinite(expiry) && expiry < now + 30 * 86400000) {
      issues.push({ id: e.id, name: e.properties?.displayName || e.name, status: expiry < now ? 'exemption-expired' : 'exemption-expiring', evidence: e.properties.expiresOn, assignments: [e.properties.policyAssignmentId].filter(Boolean) });
    }
  }
  return issues;
}
