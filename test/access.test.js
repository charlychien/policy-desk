import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roleResolver } from '../src/access.js';

const resourceId = '/subscriptions/22222222-2222-2222-2222-222222222222/resourceGroups/rg/providers/Microsoft.Web/sites/app';
const definition = id => `/subscriptions/22222222-2222-2222-2222-222222222222/providers/Microsoft.Authorization/roleDefinitions/${id}`;
const readerRoleId = 'bbbbbbbb-0000-0000-0000-000000000001';
const adminRoleId = 'bbbbbbbb-0000-0000-0000-000000000002';
const owner = '8e3af657-a8ff-443c-a75c-2fe8c4bcb635';
const user = 'AAAAAAAA-0000-0000-0000-000000000001';

function harness(initial) {
  const state = { roles: initial, time: 0, paths: [], fail: false };
  const resolve = roleResolver({
    resourceId, readerRoleId: definition(readerRoleId), adminRoleId: definition(adminRoleId), now: () => state.time,
    credential: { getToken: async () => ({ token: 't' }) },
    readerFactory: () => ({
      list: async path => {
        state.paths.push(path);
        if (state.fail) throw new Error('ARM unavailable');
        return state.roles.map((id, i) => ({ id: `${i}`, properties: { roleDefinitionId: definition(id.toUpperCase()) } }));
      }
    })
  });
  return { state, resolve };
}

test('access comes only from the Policy Desk roles assigned at or above the web app', async () => {
  for (const [roles, expected] of [[[readerRoleId], 'reader'], [[readerRoleId, adminRoleId], 'admin'], [[owner], null], [[], null]]) {
    const { state, resolve } = harness(roles);
    assert.equal(await resolve(user), expected);
    assert.equal(state.paths[0], `${resourceId}/providers/Microsoft.Authorization/roleAssignments?api-version=2022-04-01&$filter=atScope()+and+assignedTo('${user.toLowerCase()}')`);
  }
  const { state, resolve } = harness([adminRoleId]);
  assert.equal(await resolve("x') or ('1"), null);
  assert.equal(state.paths.length, 0);
});

test('lookups are cached briefly, shared by parallel requests and never cached on failure', async () => {
  const { state, resolve } = harness([]);
  state.fail = true;
  await assert.rejects(resolve(user), /ARM unavailable/);
  state.fail = false;
  assert.deepEqual(await Promise.all([resolve(user), resolve(user)]), [null, null]);
  assert.equal(state.paths.length, 2);
  state.roles = [readerRoleId];
  state.time += 31000;
  assert.equal(await resolve(user), 'reader');
  state.roles = [];
  state.time += 4 * 60000;
  assert.equal(await resolve(user), 'reader');
  state.time += 2 * 60000;
  assert.equal(await resolve(user), null);
});
