import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compare, fingerprint, lifecycle, parseScopes, validateScope } from '../src/model.js';
import { queryItems } from '../src/facets.js';
import { capturePoints, compareEstate, estateSnapshots } from '../src/estate.js';
import { AzureReader, ArmError } from '../src/azure.js';
import { Store } from '../src/store.js';

const tenantId = '11111111-1111-1111-1111-111111111111';
const scope = '/subscriptions/22222222-2222-2222-2222-222222222222';
const def = '/providers/Microsoft.Authorization/policyDefinitions/test';
const init = '/providers/Microsoft.Authorization/policySetDefinitions/initiative';
const assignment = `${scope}/providers/Microsoft.Authorization/policyAssignments/test`;
const resource = (id, properties = {}) => ({ id, name: id.split('/').at(-1), properties });
const empty = () => ({ tenantId, scope, coverage: 'at-scope', assignments: [], definitions: [], initiatives: [], exemptions: [], warnings: [], unresolved: [] });
const reply = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

test('diff tracks configuration fields while ignoring object order and systemData', () => {
  const a = empty(), b = empty();
  a.assignments = [{ ...resource(assignment, { parameters: { days: { value: 0 }, enabled: { value: false } }, notScopes: [], enforcementMode: 'Default' }), systemData: { lastModifiedAt: 'a' } }];
  b.assignments = [{ ...resource(assignment, { enforcementMode: 'Default', notScopes: [], parameters: { enabled: { value: false }, days: { value: 0 } } }), id: assignment.toUpperCase(), systemData: { lastModifiedAt: 'b' } }];
  assert.equal(compare(a, b).changes.length, 0);
  b.assignments[0].properties.parameters.days.value = 30;
  b.assignments[0].properties.enforcementMode = 'DoNotEnforce';
  assert.deepEqual(compare(a, b).changes[0].fields.map(f => f.path), ['/properties/enforcementMode', '/properties/parameters/days/value']);
  b.assignments = [resource(`${assignment}-new`)];
  assert.deepEqual(compare(a, b).totals, { added: 1, removed: 1, modified: 0 });
});
test('comparison separates descriptive changes and uses a captured base name for a Korean target name', () => {
  const before = empty(), after = empty();
  const english = '[Preview]: Azure Baseline Security Mode';
  const korean = '[\uBBF8\uB9AC \uBCF4\uAE30]: Azure \uAE30\uC900 \uBCF4\uC548 \uBAA8\uB4DC';
  before.initiatives = [resource(init, { displayName: english, parameters: { effect: { metadata: { description: 'Audit the resource.' } } } })];
  after.initiatives = [resource(init, { displayName: korean, parameters: { effect: { metadata: { description: 'Updated description.' } } } })];
  before.assignments = [resource(assignment, { parameters: { description: { value: 'audit' } } })];
  after.assignments = [resource(assignment, { parameters: { description: { value: 'deny' } } })];
  before.definitions = [resource(def, { policyRule: { if: { field: 'name', equals: 'old' }, then: { details: { description: 'old' } } } })];
  after.definitions = [resource(def, { policyRule: { if: { field: 'name', equals: 'old' }, then: { details: { description: 'new' } } } })];

  const diff = compare(before, after);
  const item = diff.changes.find(change => change.kind === 'initiatives');
  assert.equal(diff.textOnly, 1);
  assert.equal(item.textOnly, true);
  assert.equal(item.comparisonName, english);
  assert.equal(item.name, korean);
  assert.deepEqual(item.fields.find(field => field.path === '/properties/displayName').after, korean);
  assert.ok(diff.changes.filter(change => change.kind !== 'initiatives').every(change => !change.textOnly));
  assert.equal(diff.totals.modified, 3);

  after.initiatives[0].properties.parameters.effect.defaultValue = 'Deny';
  assert.equal(compare(before, after).textOnly, 0);
  before.initiatives[0].properties.displayName = korean;
  assert.equal(compare(before, after).changes.find(change => change.kind === 'initiatives').comparisonName, undefined);
});
test('diff refuses cross-tenant, scope and coverage comparisons', () => {
  for (const change of [{ tenantId: 'other' }, { scope: '/subscriptions/other' }, { coverage: 'inherited-and-descendants' }]) assert.throws(() => compare(empty(), { ...empty(), ...change }), /相同 tenant/);
});
test('partial data is inconclusive, never counted as removed or added', () => {
  const a = empty(), b = empty();
  a.definitions = [resource(def)]; a.exemptions = [resource(`${scope}/providers/Microsoft.Authorization/policyExemptions/e`)];
  b.unresolved = [{ id: def, status: 'inaccessible' }];
  b.warnings = [{ kind: 'exemptions-unavailable' }];
  const diff = compare(a, b);
  assert.equal(diff.changes.length, 0); assert.equal(diff.inconclusive.length, 2);
  assert.equal(compare(b, a).inconclusive.length, 2);
});
test('advanced filters derive effect, assignment and review from the data and count what each choice would return', () => {
  const s = empty();
  const storageRule = { if: { allOf: [{ field: 'type', equals: 'Microsoft.Storage/storageAccounts' }] }, then: { effect: "[parameters('Effect')]" } };
  s.definitions = [
    resource(def, { policyType: 'BuiltIn', metadata: { category: 'Storage' }, parameters: { effect: { defaultValue: 'audit', allowedValues: ['audit', 'deny'] } }, policyRule: storageRule }),
    resource(`${def}-manual`, { policyType: 'Static', metadata: { category: 'Compute', preview: true }, policyRule: { if: { field: 'Microsoft.Compute/virtualMachines/x', exists: true }, then: { effect: 'Manual' } } })
  ];
  s.initiatives = [resource(init, { displayName: 'Baseline', policyDefinitions: [{ policyDefinitionId: def }] })];
  s.assignments = [
    resource(assignment, { policyDefinitionId: def, enforcementMode: 'DoNotEnforce', parameters: { EFFECT: { value: 'Deny' } } }),
    resource(`${assignment}-set`, { policyDefinitionId: init })
  ];
  const ids = (kind, query, reviews) => queryItems(s, kind, query, reviews).matches.map(i => s[kind][i].id);
  const option = (result, name) => result.facets.find(f => f.key === name)?.options.map(o => [o.value, o.count]);

  const all = queryItems(s, 'definitions', {});
  assert.deepEqual(option(all, 'assigned'), [['yes', 1], ['no', 1]]);
  assert.deepEqual(option(all, 'provider'), [['microsoft.compute', 1], ['microsoft.storage', 1]]);
  assert.deepEqual(ids('definitions', { supports: 'Deny', category: 'Storage', initiative: init.toLowerCase() }), [def]);
  assert.deepEqual(ids('definitions', { nature: 'static', lifecycle: 'preview' }), [`${def}-manual`]);
  // Counts apply the other filters only, so the chosen facet still offers its alternatives.
  const filtered = queryItems(s, 'definitions', { category: 'Storage' });
  assert.equal(filtered.matches.length, 1);
  assert.deepEqual(option(filtered, 'category'), [['Compute', 1], ['Storage', 1]]);
  assert.deepEqual(option(filtered, 'effect'), [['Audit', 1]]);
  // Every search word must match.
  assert.deepEqual(ids('definitions', { q: 'storage audit' }), [def]);
  assert.deepEqual(ids('definitions', { q: 'storage nothing' }), []);

  assert.deepEqual(ids('assignments', { effect: 'Deny', enforcement: 'DoNotEnforce', category: 'Storage', scope: 'subscription' }), [assignment]);
  assert.deepEqual(ids('assignments', { effect: 'Initiative（依成員）' }), [`${assignment}-set`]);
  assert.deepEqual(ids('assignments', { review: 'accepted' }, new Map([[assignment.toLowerCase(), 'accepted']])), [assignment]);
});
test('the all-subscriptions comparison shows a new subscription as added, lists shared changes once and reports vanished ones', async () => {
  const sub = n => `/subscriptions/${n}0000000-0000-0000-0000-000000000000`;
  const shared = '/providers/Microsoft.Management/managementGroups/root/providers/Microsoft.Authorization/policyAssignments/shared';
  const sharedInitiative = '/providers/Microsoft.Authorization/policySetDefinitions/shared';
  const own = n => `${sub(n)}/providers/Microsoft.Authorization/policyAssignments/own`;
  const snapshots = new Map();
  const version = (n, minute, mode, resources) => {
    const s = { ...empty(), id: `${n}-${minute}`, scope: sub(n), coverage: 'inherited-and-descendants', createdAt: `2026-12-29T10:${minute}:00.000Z`,
      assignments: [resource(shared, { enforcementMode: mode }), ...resources.map(id => resource(id))],
      initiatives: [resource(sharedInitiative, { displayName: mode === 'Default' ? 'Base title' : 'Target title' })] };
    snapshots.set(s.id, s);
    return s;
  };
  // Pass 1: subscriptions 1 and 2. Pass 2: the shared assignment changed and subscription 3 appeared,
  // bringing its own assignment and one inherited from a management group nothing else is under.
  const other = '/providers/Microsoft.Management/managementGroups/other/providers/Microsoft.Authorization/policyAssignments/other';
  const list = [version(3, '31', 'DoNotEnforce', [own(3), other]), version(2, '30', 'DoNotEnforce', []), version(1, '30', 'DoNotEnforce', []), version(2, '01', 'Default', [own(2)]), version(1, '00', 'Default', [])]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  assert.deepEqual(capturePoints(list), ['2026-12-29T10:31:00.000Z', '2026-12-29T10:01:00.000Z']);
  assert.equal(estateSnapshots([...list, { ...list[0], coverage: 'at-scope' }, { ...list[0], scope: `${sub(1)}/resourceGroups/rg` }], new Set()).length, list.length);
  const run = present => compareEstate({ list, before: '2026-12-29T10:01:00.000Z', after: '2026-12-29T10:31:00.000Z', present,
    load: id => snapshots.get(id), diffOf: (a, b) => compare(snapshots.get(a), snapshots.get(b)), nameOf: s => s.scope });

  const diff = await run(null);
  const seen = diff.changes.map(c => [c.change, c.id, c.scopes.length]);
  assert.deepEqual(seen, [['added', other, 1], ['modified', shared, 2], ['removed', own(2), 1], ['added', own(3), 1], ['modified', sharedInitiative, 2]]);
  assert.equal(diff.textOnly, 1);
  assert.equal(diff.changes.find(c => c.id === sharedInitiative).textOnly, true);
  assert.deepEqual(diff.newScopes.map(s => [s.scope, s.assignments]), [[sub(3), 3]]);
  assert.deepEqual(diff.goneScopes, []);
  assert.ok(diff.changes.find(c => c.id === shared).scopes.every(s => s.beforeId && s.afterId));
  assert.equal(diff.changes.find(c => c.id === own(3)).scopes[0].beforeId, undefined);
  // Subscription 1 is no longer listed: reported as not seen, without calling the inherited assignment removed.
  const vanished = await run(new Set([sub(2), sub(3)]));
  assert.deepEqual(vanished.goneScopes.map(s => s.scope), [sub(1)]);
  assert.equal(vanished.changes.filter(c => c.id === shared && c.change === 'removed').length, 0);
});
test('estate merged changes retain a comparable source after an unpaired scope and keep different bodies separate', async () => {
  const sub = n => `/subscriptions/${n}0000000-0000-0000-0000-000000000000`;
  const shared = '/providers/Microsoft.Management/managementGroups/root/providers/Microsoft.Authorization/policyAssignments/new';
  const snap = (id, scope, createdAt, assignments) => ({ ...empty(), id, scope, createdAt,
    coverage: 'inherited-and-descendants', assignments });
  const old = snap('old', sub(1), '2026-01-01T10:00:00.000Z', []);
  const current = snap('current', sub(1), '2026-01-01T10:30:00.000Z', [resource(shared, { enforcementMode: 'Default' })]);
  const arrived = snap('arrived', sub(2), '2026-01-01T10:31:00.000Z', [resource(shared, { enforcementMode: 'Default' })]);
  const snapshots = new Map([old, current, arrived].map(s => [s.id, s]));
  const run = () => compareEstate({ list: [arrived, current, old], before: old.createdAt, after: arrived.createdAt, present: null,
    load: id => snapshots.get(id), diffOf: (a, b) => compare(snapshots.get(a), snapshots.get(b)), nameOf: s => s.scope });
  const merged = (await run()).changes.filter(c => c.id === shared);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].scopes[0].beforeId, undefined);
  assert.deepEqual(merged[0].scopes.find(s => s.beforeId).beforeId, 'old');
  arrived.assignments[0].properties.enforcementMode = 'DoNotEnforce';
  assert.equal((await run()).changes.filter(c => c.id === shared).length, 2);
});
test('lifecycle distinguishes deprecated from false/title matches and follows initiative references', () => {
  const s = empty();
  s.definitions = [resource(def, { metadata: { deprecated: 'true' } }), resource(`${def}-false`, { displayName: '[Deprecated]', metadata: { deprecated: 'false' } })];
  s.initiatives = [resource(init, { policyDefinitions: [{ policyDefinitionId: def }, { policyDefinitionId: `${def}-missing` }] })];
  s.assignments = [resource(assignment, { policyDefinitionId: init })];
  s.unresolved = [{ id: `${def}-missing`, status: 'not-found', evidence: '404' }];
  s.exemptions = [resource(`${scope}/providers/Microsoft.Authorization/policyExemptions/e`, { expiresOn: '2020-01-01T00:00:00Z', policyAssignmentId: assignment })];
  const issues = lifecycle(s);
  assert.equal(issues.length, 3);
  assert.deepEqual(issues[0].assignments, [assignment]);
  assert.deepEqual(issues[1].assignments, [assignment]);
  assert.equal(issues[2].status, 'exemption-expired');
});
test('collector follows all pages, deduplicates IDs and rejects off-origin links and cycles', async () => {
  let n = 0;
  const r = new AzureReader('token', async (url, options) => {
    assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error');
    n++;
    return reply(n === 1 ? { value: [resource(def)], nextLink: 'https://management.azure.com/page2' } : { value: [resource(def.toUpperCase()), resource(`${def}-2`)] });
  });
  assert.equal((await r.list('/page1')).length, 2); assert.equal(n, 2);
  const bad = new AzureReader('token', async () => reply({ value: [], nextLink: 'https://evil.invalid/page2' }));
  await assert.rejects(bad.list('/page1'), /非 Azure/);
  const cycle = new AzureReader('token', async () => reply({ value: [], nextLink: '/page1' }));
  await assert.rejects(cycle.list('/page1'), /循環/);
  await assert.rejects(new AzureReader('token', async () => reply({ value: [{}] })).list('/p'), /格式無效/);
});
test('collector retries throttling and surfaces exhausted permission failures', async () => {
  let calls = 0, delays = [];
  const reader = new AzureReader('token', async () => ++calls < 3 ? reply({}, 429, { 'retry-after': '1' }) : reply({ value: [] }), async ms => delays.push(ms));
  await reader.list('/p'); assert.equal(calls, 3); assert.deepEqual(delays, [1000, 1000]);
  await assert.rejects(new AzureReader('token', async () => reply({ error: { code: 'AuthorizationFailed', message: 'denied' } }, 403)).list('/p'), error => error instanceof ArmError && error.status === 403);
});
test('capture reads resource group definitions from subscription and resolves missing nested references', async () => {
  const seen = [];
  const reader = new AzureReader('token', async url => {
    seen.push(url.href);
    if (url.pathname.endsWith('/policyAssignments')) return reply({ value: [resource(assignment, { policyDefinitionId: init })] });
    if (url.pathname.endsWith('/policyDefinitions') || url.pathname.endsWith('/policySetDefinitions')) return reply({ value: [] });
    if (url.pathname.endsWith('/policyExemptions')) return reply({ error: { code: 'AuthorizationFailed', message: 'denied' } }, 403);
    if (url.pathname.endsWith('/initiative')) return reply(resource(init, { policyDefinitions: [{ policyDefinitionId: def }, { policyDefinitionId: `${def}-403` }] }));
    if (url.pathname.endsWith('/test-403')) return reply({ error: { code: 'Denied', message: 'denied' } }, 403);
    return reply({ error: { code: 'NotFound', message: 'gone' } }, 404);
  });
  const s = await reader.capture({ tenantId, scope: `${scope}/resourceGroups/demo`, includeDescendants: false });
  assert.equal(s.assignments.length, 1); assert.equal(s.initiatives.length, 1);
  assert.deepEqual(s.unresolved.map(r => r.status), ['not-found', 'inaccessible']);
  assert.ok(seen.some(url => url.includes(`${scope}/providers/Microsoft.Authorization/policyDefinitions?`)));
  assert.ok(seen[0].includes('atScope()'));
  assert.ok(s.warnings.some(w => w.kind === 'exemptions-unavailable'));
  const failure = new AzureReader('token', async () => reply({ error: { code: 'Denied', message: 'denied' } }, 403));
  await assert.rejects(failure.capture({ tenantId, scope }), ArmError);
});
test('management group capture always filters atScope, which ARM requires', async () => {
  const seen = [];
  const reader = new AzureReader('token', async url => { seen.push(url.href); return reply({ value: [] }); });
  const snapshot = await reader.capture({ tenantId, scope: '/providers/Microsoft.Management/managementGroups/demo', includeDescendants: true });
  assert.equal(snapshot.coverage, 'at-scope');
  for (const kind of ['policyAssignments', 'policyExemptions']) assert.match(seen.find(u => u.includes(kind)), /\$filter=atScope\(\)/);
});
test('scope validation rejects unexpected URL, query and traversal inputs', () => {
  assert.equal(validateScope(scope), scope);
  assert.equal(validateScope(`${scope}/resourceGroups/demo`), `${scope}/resourceGroups/demo`);
  assert.equal(validateScope('/providers/Microsoft.Management/managementGroups/demo'), '/providers/Microsoft.Management/managementGroups/demo');
  for (const value of ['https://evil.invalid', scope + '?x=1', scope + '/resourceGroups/../bad', null]) assert.throws(() => validateScope(value));
});
test('snapshots and note revisions survive restart and detect changed snapshot content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'policy-desk-test-'));
  try {
    let store = new Store(dir);
    const first = store.saveSnapshot(empty()), s = store.saveSnapshot(empty());
    store.setNote(tenantId, assignment, { status: 'pending', note: 'first' });
    store.setNote(tenantId, assignment, { status: 'accepted', note: 'second' });
    store = new Store(dir);
    assert.deepEqual(store.list(tenantId).map(v => v.id), [s.id, first.id]);
    assert.equal(store.snapshot(s.id).digest, s.digest);
    assert.equal(store.notes(tenantId)[0].note, 'second');
    assert.equal(store.audits(tenantId).filter(a => a.action === 'note-updated').length, 2);
    assert.equal(store.list('other').length, 0);
    assert.throws(() => store.snapshot('../notes'), /找不到/);
    const file = join(dir, 'snapshots', `${s.id}.json`), saved = JSON.parse(readFileSync(file, 'utf8'));
    saved.snapshot.changed = true;
    writeFileSync(file, JSON.stringify(saved));
    assert.throws(() => store.snapshot(s.id), /完整性/);
  } finally { rmSync(dir, { recursive: true }); }
});
test('verified snapshots are reused and listing after a restart does not read them again', () => {
  const dir = mkdtempSync(join(tmpdir(), 'policy-desk-cache-'));
  try {
    const saved = new Store(dir).saveSnapshot({ ...empty(), definitions: [resource(def)] });
    const store = new Store(dir);
    assert.equal(store.snapshot(saved.id).definitions, store.snapshot(saved.id).definitions);
    writeFileSync(join(dir, 'snapshots', `${saved.id}.json`), 'unreadable');
    assert.equal(new Store(dir).list(tenantId)[0].counts.definitions, 1);
    assert.throws(() => store.snapshot(saved.id));
  } finally { rmSync(dir, { recursive: true }); }
});
test('fingerprint ignores order and provenance but detects configuration changes', () => {
  const a = empty(), b = empty();
  a.definitions = [resource(def), resource(`${def}-2`)];
  b.definitions = [{ ...resource(`${def}-2`), systemData: { lastModifiedAt: 'later' } }, resource(def)];
  assert.equal(fingerprint(a), fingerprint(b));
  b.definitions[1].properties.mode = 'All';
  assert.notEqual(fingerprint(a), fingerprint(b));
});
test('configured scopes are split, deduplicated and validated', () => {
  assert.deepEqual(parseScopes(`${scope}, ${scope.toUpperCase()};`).length, 1);
  assert.deepEqual(parseScopes(undefined), []);
  assert.throws(() => parseScopes(`${scope},https://evil.invalid`));
});
