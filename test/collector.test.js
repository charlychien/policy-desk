import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Collector } from '../src/collector.js';
import { Store } from '../src/store.js';
import { parsePolicyScopes } from '../src/model.js';

const tenantId = '11111111-1111-1111-1111-111111111111';
const sub = n => `/subscriptions/${n}0000000-0000-0000-0000-000000000000`;

test('a new interval moves the next scheduled capture', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'policy-desk-schedule-'));
  const collector = new Collector({ store: new Store(dir), scopes: [], credential: { getToken: async () => ({ token: 't' }) } });
  t.after(() => { collector.stop(); rmSync(dir, { recursive: true }); });
  await collector.start(6);
  const hoursUntilNext = () => Math.round((Date.parse(collector.nextRunAt) - collector.lastRunAt) / 3600000);
  assert.equal(hoursUntilNext(), 6);
  collector.reschedule(1);
  assert.equal(hoursUntilNext(), 1);
});
test('all-subscriptions captures every enabled subscription of the tenant and names versions after it', async t => {
  assert.deepEqual(parsePolicyScopes(`all-subscriptions, ${sub(1)}`), { discover: true, scopes: [sub(1)] });
  const dir = mkdtempSync(join(tmpdir(), 'policy-desk-discover-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const store = new Store(dir);
  let subscriptions = [];
  const collector = new Collector({
    store, scopes: [], discover: true, tenantId,
    credential: { getToken: async () => ({ token: 't' }) },
    readerFactory: () => ({
      subscriptions: async () => { if (!subscriptions) throw new Error('listing failed'); return subscriptions; },
      capture: async o => ({ ...o, coverage: 'x', assignments: [], definitions: [], initiatives: [], exemptions: [], warnings: [], unresolved: [] })
    })
  });
  await collector.run();
  assert.equal(collector.statuses[0].scope, 'all-subscriptions');
  assert.match(collector.statuses[0].lastError, /訂閱/);
  subscriptions = [
    { id: sub(1), displayName: 'prod', state: 'Enabled', tenantId },
    { id: sub(2), displayName: 'dev', state: 'Enabled', tenantId },
    { id: sub(3), displayName: 'old', state: 'Disabled', tenantId },
    { id: sub(4), displayName: 'other tenant', state: 'Enabled', tenantId: '99999999-9999-9999-9999-999999999999' }
  ];
  await collector.run();
  assert.deepEqual(collector.statuses.map(s => [s.scope, s.lastError]), [[sub(1), null], [sub(2), null]]);
  assert.deepEqual(store.list(tenantId).map(s => s.label).sort(), ['dev', 'prod']);
  // A failed listing keeps capturing what was already found, and says so.
  subscriptions = null;
  await collector.run();
  assert.deepEqual(collector.statuses.map(s => s.scope), [sub(1), sub(2), 'all-subscriptions']);
  assert.match(collector.statuses[2].lastError, /無法列出訂閱/);
  assert.equal(store.list(tenantId).length, 2);
});
