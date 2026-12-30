import { createReadStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import chain from 'stream-chain';
import { parser } from 'stream-json';
import { pick } from 'stream-json/filters/pick.js';
import { streamArray } from 'stream-json/streamers/stream-array.js';
import { streamValues } from 'stream-json/streamers/stream-values.js';
import { Store } from './store.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function* selectedArray(file, name) {
  const stream = chain([createReadStream(file), parser(), pick({ filter: name }), streamArray()]);
  for await (const item of stream) yield item.value;
}

async function manifest(file) {
  const stream = chain([
    createReadStream(file),
    parser(),
    pick({ filter: /^(format|schemaVersion|tenantId)$/ }),
    streamValues()
  ]);
  const values = [];
  for await (const item of stream) values.push(item.value);
  const result = { format: values[0], schemaVersion: values[1], tenantId: values[2] };
  if (result.format !== 'policy-desk-workspace' || result.schemaVersion !== 1 || !uuid.test(result.tenantId ?? '')) {
    throw new Error('備份格式、版本或 tenant ID 無效。');
  }
  return result;
}

export async function restoreWorkspace(backupFile, dataDir) {
  const target = resolve(dataDir);
  if (existsSync(target)) throw new Error('還原目標目錄必須不存在；請使用新的資料目錄，避免覆寫現有資料。');
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(join(dirname(target), '.policy-desk-restore-'));
  let snapshots = 0, notes = [], audits = [];
  try {
    const info = await manifest(backupFile);
    const store = new Store(staging);
    for await (const snapshot of selectedArray(backupFile, 'snapshots')) {
      if (snapshot?.tenantId !== info.tenantId) throw new Error('備份包含不同 tenant 的快照，已中止還原。');
      store.importSnapshot(snapshot);
      snapshots++;
    }
    for await (const note of selectedArray(backupFile, 'notes')) notes.push(note);
    for await (const audit of selectedArray(backupFile, 'audit')) audits.push(audit);
    store.restoreNotes(info.tenantId, notes);
    store.restoreAudits(info.tenantId, audits);
    renameSync(staging, target);
    return { tenantId: info.tenantId, snapshots, notes: notes.length, audits: audits.length, dataDir: target };
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}

function argumentsOf(argv) {
  const [command, ...parts] = argv, options = {};
  for (let i = 0; i < parts.length; i++) {
    const arg = parts[i];
    if (arg === '--apply') options.apply = true;
    else if (arg.startsWith('--') && parts[i + 1] && !parts[i + 1].startsWith('--')) options[arg.slice(2)] = parts[++i];
    else throw new Error(`無效參數：${arg}`);
  }
  return { command, options };
}

async function main(argv) {
  const { command, options } = argumentsOf(argv);
  if (command === 'restore') {
    if (!options.backup || !options['data-dir']) throw new Error('用法：node src/maintenance.js restore --backup <workspace.json> --data-dir <new-empty-path>');
    console.log(JSON.stringify(await restoreWorkspace(options.backup, options['data-dir']), null, 2));
    return;
  }
  if (command !== 'prune' || !options['data-dir'] || !options['tenant-id']) {
    throw new Error('用法：node src/maintenance.js prune --data-dir <path> --tenant-id <id> --keep-per-scope <n> [--apply --archive-dir <new-path>]');
  }
  const keep = Number(options['keep-per-scope'] ?? 30);
  if (!Number.isInteger(keep) || keep < 1) throw new Error('--keep-per-scope 必須是大於 0 的整數。');
  const store = new Store(options['data-dir']);
  const plan = store.retentionPlan(options['tenant-id'], keep);
  console.log(JSON.stringify({ mode: options.apply ? 'apply' : 'preview', keepPerScope: keep, count: plan.length,
    bytes: plan.reduce((sum, item) => sum + item.bytes, 0), snapshots: plan }, null, 2));
  if (!options.apply) return;
  if (!options['archive-dir']) throw new Error('--apply 必須同時提供 --archive-dir；封存成功後才會刪除原快照。');
  const removed = store.pruneSnapshots(options['tenant-id'], keep, options['archive-dir']);
  console.log(`已封存並移除 ${removed.length} 個舊快照。`);
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch(error => {
    console.error(`[Policy Desk maintenance] ${error.message}`);
    process.exitCode = 1;
  });
}
