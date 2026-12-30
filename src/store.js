import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { collections, hash, key } from './model.js';

// A real snapshot is over 20 MB and verifying it blocks the server, so verified ones are kept in memory.
const CACHED_SNAPSHOTS = 3;
export const summarize = s => ({ id: s.id, tenantId: s.tenantId, scope: s.scope, label: s.label, createdAt: s.createdAt, coverage: s.coverage, digest: s.digest, warnings: s.warnings,
  counts: Object.fromEntries(collections.map(k => [k, s[k].length])) });

// Plain files with atomic replace: App Service /home is a network share, where SQLite WAL is unsupported.
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.snapshotDir = join(dir, 'snapshots');
    this.notesFile = join(dir, 'notes.json');
    this.auditFile = join(dir, 'audit.jsonl');
    this.settingsFile = join(dir, 'settings.json');
    this.summaries = new Map();
    this.loaded = new Map();
    this.lastCreated = 0;
    mkdirSync(this.snapshotDir, { recursive: true });
  }
  read(file, fallback) {
    try { return readFileSync(file, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
  }
  write(file, value) {
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
    renameSync(temp, file);
  }
  saveSnapshot(value) {
    this.lastCreated = Math.max(Date.now(), this.lastCreated + 1);
    const snapshot = { ...value, id: randomUUID(), schemaVersion: 1, createdAt: new Date(this.lastCreated).toISOString() };
    const digest = hash(snapshot);
    this.write(join(this.snapshotDir, `${snapshot.id}.json`), { digest, snapshot });
    this.write(join(this.snapshotDir, `${snapshot.id}.summary`), summarize({ ...snapshot, digest }));
    this.audit('snapshot-created', { id: snapshot.id, tenantId: snapshot.tenantId, scope: snapshot.scope, capturedBy: snapshot.capturedBy, digest });
    return { ...snapshot, digest };
  }
  importSnapshot(exported) {
    if (!exported || typeof exported !== 'object' || Array.isArray(exported)) throw new Error('備份快照格式無效。');
    const { digest, ...snapshot } = exported;
    if (!/^[0-9a-f-]{36}$/i.test(snapshot.id ?? '') || snapshot.schemaVersion !== 1 || typeof snapshot.tenantId !== 'string' ||
      typeof snapshot.scope !== 'string' || typeof snapshot.coverage !== 'string' || typeof snapshot.createdAt !== 'string' ||
      !collections.every(kind => Array.isArray(snapshot[kind])) || !Array.isArray(snapshot.warnings) || !Array.isArray(snapshot.unresolved) || hash(snapshot) !== digest) {
      throw new Error('備份快照驗證失敗，檔案可能不完整或已變更。');
    }
    const file = join(this.snapshotDir, `${snapshot.id}.json`);
    const current = statSync(file, { throwIfNoEntry: false });
    if (current) {
      if (this.snapshot(snapshot.id).digest === digest) return false;
      throw new Error(`快照 ID ${snapshot.id} 已存在但內容不同，拒絕覆寫。`);
    }
    this.write(file, { digest, snapshot });
    this.write(join(this.snapshotDir, `${snapshot.id}.summary`), summarize({ ...snapshot, digest }));
    return true;
  }
  restoreNotes(tenant, notes) {
    const seen = new Set();
    if (!Array.isArray(notes) || notes.some(n => {
      if (!n || typeof n.id !== 'string' || !n.id.startsWith('/') || !n.updatedAt ||
        !['pending', 'reviewing', 'accepted', 'action-required'].includes(n.status) || seen.has(key(n.id))) return true;
      seen.add(key(n.id));
      return false;
    })) {
      throw new Error('備份審查備註格式無效。');
    }
    const all = JSON.parse(this.read(this.notesFile, '{}'));
    if (all[tenant] && Object.keys(all[tenant]).length) throw new Error('目標資料目錄已有審查備註，拒絕覆寫。');
    all[tenant] = Object.fromEntries(notes.map(({ id, ...note }) => [key(id), note]));
    this.write(this.notesFile, all);
  }
  restoreAudits(tenant, audits) {
    const seen = new Set();
    if (!Array.isArray(audits) || audits.some(a => {
      if (!a || typeof a.id !== 'string' || !a.createdAt || typeof a.action !== 'string' || a.detail?.tenantId !== tenant || seen.has(a.id)) return true;
      seen.add(a.id);
      return false;
    })) {
      throw new Error('備份稽核紀錄格式無效。');
    }
    const existing = this.read(this.auditFile, '');
    if (existing.trim()) throw new Error('目標資料目錄已有稽核紀錄，拒絕覆寫。');
    // A backup lists the newest entry first; the file is appended to, so it holds the oldest first.
    writeFileSync(this.auditFile, audits.toReversed().map(a => JSON.stringify(a)).join('\n') + (audits.length ? '\n' : ''), { mode: 0o600 });
  }
  retentionPlan(tenant, keepPerScope) {
    if (!Number.isInteger(keepPerScope) || keepPerScope < 1) throw new Error('每個範圍至少要保留 1 個快照。');
    const groups = new Map();
    for (const summary of this.list(tenant)) {
      const group = `${key(summary.scope)}|${summary.coverage}`;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(summary);
    }
    const remove = [...groups.values()].flatMap(items => items.slice(keepPerScope));
    return remove.map(summary => {
      const file = join(this.snapshotDir, `${summary.id}.json`);
      return { id: summary.id, scope: summary.scope, createdAt: summary.createdAt, bytes: (statSync(file, { throwIfNoEntry: false })?.size ?? 0) +
        (statSync(join(this.snapshotDir, `${summary.id}.summary`), { throwIfNoEntry: false })?.size ?? 0) };
    });
  }
  pruneSnapshots(tenant, keepPerScope, archiveDir) {
    const target = resolve(archiveDir), source = resolve(this.dir), pathFromSource = relative(source, target);
    if (!pathFromSource || (!isAbsolute(pathFromSource) && pathFromSource !== '..' && !pathFromSource.startsWith(`..${sep}`))) {
      throw new Error('封存目錄必須在資料目錄之外。');
    }
    if (statSync(target, { throwIfNoEntry: false })) throw new Error('封存目錄必須是新的、不存在的目錄。');
    const plan = this.retentionPlan(tenant, keepPerScope);
    mkdirSync(target, { recursive: true });
    for (const item of plan) {
      this.snapshot(item.id);
      for (const suffix of ['json', 'summary']) {
        const sourceFile = join(this.snapshotDir, `${item.id}.${suffix}`);
        if (statSync(sourceFile, { throwIfNoEntry: false })) copyFileSync(sourceFile, join(target, `${item.id}.${suffix}`));
      }
    }
    for (const item of plan) {
      for (const suffix of ['json', 'summary']) {
        const file = join(this.snapshotDir, `${item.id}.${suffix}`);
        if (statSync(file, { throwIfNoEntry: false })) unlinkSync(file);
      }
      this.summaries.delete(item.id);
      this.loaded.delete(item.id);
    }
    if (plan.length) this.audit('snapshots-pruned', { tenantId: tenant, keepPerScope, ids: plan.map(item => item.id), archiveDir: target });
    return plan;
  }
  snapshot(id) {
    const file = join(this.snapshotDir, `${id}.json`);
    const info = /^[0-9a-f-]{36}$/i.test(id) ? statSync(file, { throwIfNoEntry: false }) : undefined;
    if (!info) throw Object.assign(new Error('找不到快照。'), { status: 404 });
    const version = `${info.mtimeMs}:${info.size}`;
    let entry = this.loaded.get(id);
    if (entry?.version !== version) {
      const { digest, snapshot } = JSON.parse(this.read(file));
      if (hash(snapshot) !== digest) throw new Error('快照完整性驗證失敗，請檢查資料檔案。');
      entry = { version, value: { ...snapshot, digest } };
    }
    this.loaded.delete(id);
    this.loaded.set(id, entry);
    if (this.loaded.size > CACHED_SNAPSHOTS) this.loaded.delete(this.loaded.keys().next().value);
    return { ...entry.value };
  }
  list(tenant) {
    const ids = readdirSync(this.snapshotDir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
    return ids.map(id => {
      // Snapshots are immutable, so the summary is stored beside them and never recomputed.
      if (!this.summaries.has(id)) {
        const file = join(this.snapshotDir, `${id}.summary`);
        let summary = JSON.parse(this.read(file, 'null'));
        if (!summary) {
          summary = summarize(this.snapshot(id));
          this.write(file, summary);
        }
        this.summaries.set(id, summary);
      }
      return this.summaries.get(id);
    }).filter(s => s.tenantId === tenant).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  notes(tenant) {
    const all = JSON.parse(this.read(this.notesFile, '{}'));
    return Object.entries(all[tenant] ?? {}).map(([id, note]) => ({ id, ...note }));
  }
  setNote(tenant, id, value) {
    const note = { ...value, updatedAt: new Date().toISOString() };
    const all = JSON.parse(this.read(this.notesFile, '{}'));
    all[tenant] = { ...all[tenant], [key(id)]: note };
    this.write(this.notesFile, all);
    this.audit('note-updated', { tenantId: tenant, resourceId: id, ...note });
    return note;
  }
  settings() {
    return JSON.parse(this.read(this.settingsFile, '{}'));
  }
  saveSettings(tenant, value, author) {
    this.write(this.settingsFile, { ...this.settings(), ...value, updatedAt: new Date().toISOString(), updatedBy: author });
    this.audit('settings-updated', { tenantId: tenant, ...value, author });
  }
  audit(action, detail) {
    appendFileSync(this.auditFile, `${JSON.stringify({ id: randomUUID(), createdAt: new Date().toISOString(), action, detail })}\n`, { mode: 0o600 });
  }
  audits(tenant) {
    return this.read(this.auditFile, '').split('\n').filter(Boolean).reverse()
      .map(line => JSON.parse(line)).filter(r => r.detail.tenantId === tenant).slice(0, 500);
  }
}
