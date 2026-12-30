import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.js';
import { restoreWorkspace } from '../src/maintenance.js';

const tenantId = '11111111-1111-1111-1111-111111111111';
const scope = '/subscriptions/22222222-2222-2222-2222-222222222222';
const empty = () => ({ tenantId, scope, coverage: 'at-scope', assignments: [], definitions: [], initiatives: [], exemptions: [], warnings: [], unresolved: [] });

test('workspace restore validates each snapshot and restores into a new directory', async t => {
  const root = mkdtempSync(join(tmpdir(), 'policy-desk-restore-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = new Store(join(root, 'source'));
  const snapshot = source.saveSnapshot(empty());
  const backup = join(root, 'workspace.json');
  writeFileSync(backup, JSON.stringify({
    format: 'policy-desk-workspace',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    tenantId,
    snapshots: [snapshot],
    notes: [{ id: `${scope}/providers/Microsoft.Authorization/policyAssignments/example`, status: 'pending', owner: 'team', updatedAt: '2026-12-30T00:00:00.000Z' }],
    audit: [{ id: 'audit-2', createdAt: '2026-12-30T00:00:01.000Z', action: 'note-updated', detail: { tenantId } },
      { id: 'audit-1', createdAt: '2026-12-30T00:00:00.000Z', action: 'note-updated', detail: { tenantId } }]
  }));

  const restoredPath = join(root, 'restored');
  const result = await restoreWorkspace(backup, restoredPath);
  const restored = new Store(restoredPath);
  assert.deepEqual([result.snapshots, result.notes, result.audits], [1, 1, 2]);
  assert.equal(restored.snapshot(snapshot.id).digest, snapshot.digest);
  assert.equal(restored.notes(tenantId)[0].owner, 'team');
  // Newest first, as before the backup.
  assert.deepEqual(restored.audits(tenantId).map(a => a.id), ['audit-2', 'audit-1']);
  await assert.rejects(restoreWorkspace(backup, restoredPath), /必須不存在/);
});

test('failed workspace restore leaves no partial target directory', async t => {
  const root = mkdtempSync(join(tmpdir(), 'policy-desk-restore-invalid-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = new Store(join(root, 'source'));
  const snapshot = { ...source.saveSnapshot(empty()), digest: 'not-a-real-digest' };
  const backup = join(root, 'workspace.json');
  writeFileSync(backup, JSON.stringify({ format: 'policy-desk-workspace', schemaVersion: 1, tenantId, snapshots: [snapshot], notes: [], audit: [] }));
  const target = join(root, 'restored');
  await assert.rejects(restoreWorkspace(backup, target), /驗證失敗/);
  assert.equal(existsSync(target), false);
});

test('retention pruning previews per scope, archives first, and keeps the requested latest versions', t => {
  const root = mkdtempSync(join(tmpdir(), 'policy-desk-retention-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dataDir = join(root, 'data');
  const store = new Store(dataDir);
  const saved = [store.saveSnapshot(empty()), store.saveSnapshot(empty()), store.saveSnapshot(empty())];

  const plan = store.retentionPlan(tenantId, 2);
  assert.deepEqual(plan.map(item => item.id), [saved[0].id]);
  const archive = join(root, 'archive');
  const removed = store.pruneSnapshots(tenantId, 2, archive);
  assert.deepEqual(removed.map(item => item.id), plan.map(item => item.id));
  assert.equal(store.list(tenantId).length, 2);
  assert.equal(JSON.parse(readFileSync(join(archive, `${saved[0].id}.json`), 'utf8')).digest, saved[0].digest);
  assert.throws(() => store.pruneSnapshots(tenantId, 1, join(dataDir, 'archive')), /資料目錄之外/);
});
