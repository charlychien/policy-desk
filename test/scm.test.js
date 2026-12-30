import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scmAccess } from '../scripts/scm-access.mjs';

const env = { ALLOW_TEMPORARY_SCM_ACCESS: 'true', AZURE_SUBSCRIPTION_ID: '00000000-0000-0000-0000-000000000000', AZURE_RESOURCE_GROUP: 'rg-test', WEB_APP_NAME: 'app-test', DEPLOYER_IP: '203.0.113.10' };
function stubs(failOn) {
  const commands = [];
  return { commands, exec: command => { commands.push(command); if (failOn?.test(command)) throw new Error('az failed'); }, wait: async () => {}, log: () => {} };
}

test('SCM access does nothing unless opted in and rejects unsafe input before calling az', async () => {
  const off = stubs();
  await scmAccess('open', { ...env, ALLOW_TEMPORARY_SCM_ACCESS: undefined }, off);
  assert.equal(off.commands.length, 0);
  for (const bad of [{ DEPLOYER_IP: '0.0.0.0/0' }, { WEB_APP_NAME: 'x" & whoami & "' }]) {
    const s = stubs();
    await assert.rejects(scmAccess('open', { ...env, ...bad }, s));
    assert.equal(s.commands.length, 0);
  }
});
test('SCM access allows one address on the SCM site and closes public access first', async () => {
  const open = stubs();
  await scmAccess('open', env, open);
  assert.match(open.commands[1], /access-restriction add --scm-site true .*--ip-address 203\.0\.113\.10\/32 /);
  assert.match(open.commands[2], /publicNetworkAccess=Enabled/);
  const close = stubs();
  await scmAccess('close', env, close);
  assert.match(close.commands[0], /publicNetworkAccess=Disabled/);
  assert.match(close.commands[1], /access-restriction remove/);
});
test('SCM access closes again when enabling public access fails', async () => {
  const s = stubs(/=Enabled/);
  await assert.rejects(scmAccess('open', env, s), /az failed/);
  assert.ok(s.commands.some(c => c.includes('publicNetworkAccess=Disabled')));
});
