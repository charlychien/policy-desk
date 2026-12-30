import { AzureReader } from './azure.js';
import { ALL_SUBSCRIPTIONS, fingerprint, key } from './model.js';

const RETRY_MS = 5 * 60000;
const newStatus = (scope, label = '') => ({ scope, label, lastCheckedAt: null, lastChangedAt: null, lastError: null });

export class Collector {
  // discover: capture every subscription the identity can read, in addition to the configured scopes.
  constructor({ store, scopes, credential, discover = false, tenantId = null, readerFactory = token => new AzureReader(token) }) {
    this.store = store;
    this.credential = credential;
    this.discover = discover;
    this.configured = scopes;
    this.tenantId = tenantId?.toLowerCase() ?? null;
    this.readerFactory = readerFactory;
    this.statuses = [...scopes, ...(discover ? [ALL_SUBSCRIPTIONS] : [])].map(scope => newStatus(scope));
    // Snapshots never change, so each one's fingerprint is worked out once instead of reloading it on every pass.
    this.fingerprints = new Map();
    this.running = null;
    this.intervalHours = null;
    this.lastRunAt = null;
    this.nextRunAt = null;
  }
  exclusive(work) {
    this.running = work().finally(() => { this.running = null; });
    return this.running;
  }
  run() {
    return this.running ?? this.exclusive(() => this.captureAll());
  }
  async reader() {
    const { token } = await this.credential.getToken('https://management.azure.com/.default');
    this.tenantId ??= JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).tid.toLowerCase();
    return this.readerFactory(token);
  }
  async subscriptions() {
    return (await this.reader()).subscriptions();
  }
  async read(scope, label, includeDescendants) {
    const reader = await this.reader();
    const startedAt = new Date().toISOString();
    return { ...await reader.capture({ tenantId: this.tenantId, scope, label, includeDescendants }), startedAt };
  }
  // A manual capture always records a version; scheduled captures only record changes.
  captureOne(scope, { label, includeDescendants, requestedBy }) {
    return this.exclusive(async () => this.store.saveSnapshot({ ...await this.read(scope, label, includeDescendants), capturedBy: requestedBy }));
  }
  // Rebuilds the list of scopes on every pass, so new subscriptions are picked up without a redeployment.
  async discoverScopes() {
    const previous = new Map(this.statuses.map(s => [key(s.scope), s]));
    const targets = new Map(this.configured.map(scope => [key(scope), { scope, label: '' }]));
    let problem = null;
    try {
      const reader = await this.reader();
      const found = (await reader.subscriptions()).filter(s => s.state === 'Enabled' && s.tenantId?.toLowerCase() === this.tenantId);
      for (const s of found) targets.set(key(s.id), { scope: s.id, label: String(s.displayName || '').slice(0, 160) });
      if (!found.length) problem = '讀不到任何訂閱；請確認受控識別已取得訂閱的唯讀角色。';
    } catch (error) {
      problem = `無法列出訂閱：${error.message}`.slice(0, 500);
      // Keep capturing what was found last time.
      for (const [id, s] of previous) if (s.scope !== ALL_SUBSCRIPTIONS) targets.set(id, { scope: s.scope, label: s.label });
    }
    this.statuses = [...targets].map(([id, t]) => ({ ...(previous.get(id) ?? newStatus(t.scope)), ...t }));
    if (problem) {
      console.error(`[Policy Desk] discovery: ${problem}`);
      this.statuses.push({ ...newStatus(ALL_SUBSCRIPTIONS), lastCheckedAt: new Date().toISOString(), lastError: problem });
    }
  }
  fingerprintOf(id) {
    if (!this.fingerprints.has(id)) this.fingerprints.set(id, fingerprint(this.store.snapshot(id)));
    return this.fingerprints.get(id);
  }
  async captureAll() {
    if (this.discover) await this.discoverScopes();
    for (const status of this.statuses) {
      if (status.scope === ALL_SUBSCRIPTIONS) continue;
      try {
        const snapshot = await this.read(status.scope, status.label, true);
        const latest = this.store.list(this.tenantId).find(s => key(s.scope) === key(status.scope) && s.coverage === snapshot.coverage);
        const current = fingerprint(snapshot);
        const unchanged = latest && this.fingerprintOf(latest.id) === current;
        const version = unchanged ? latest : this.store.saveSnapshot({ ...snapshot, capturedBy: 'scheduler' });
        this.fingerprints.set(version.id, current);
        console.log(`[Policy Desk] captured ${status.scope}: ${unchanged ? 'unchanged' : 'new version'}, ${snapshot.assignments.length} assignments, ${snapshot.definitions.length} definitions, ${snapshot.warnings.length} warnings`);
        Object.assign(status, { lastCheckedAt: new Date().toISOString(), lastChangedAt: version.createdAt, lastError: null });
      } catch (error) {
        status.lastError = String(error.message).slice(0, 500);
        console.error(`[Policy Desk] capture ${status.scope}: ${status.lastError}`);
      }
      // Fingerprinting large snapshots is CPU bound; let waiting requests run between scopes.
      await new Promise(resolve => setImmediate(resolve));
    }
    return this.statuses;
  }
  start(intervalHours) {
    this.intervalHours = intervalHours;
    return this.tick();
  }
  async tick() {
    this.nextRunAt = null;
    // Wait for any manual capture first so the scheduled pass is never skipped.
    await this.running?.catch(() => {});
    try { await this.run(); }
    catch (error) { console.error(`[Policy Desk] scheduled capture failed: ${error.message}`); }
    this.lastRunAt = Date.now();
    this.schedule();
  }
  // Counts from the end of the last pass, so a shorter interval that is already overdue runs at once.
  schedule() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    // New role assignments take a few minutes to apply, so failures are retried soon.
    // With many discovered subscriptions, one permanently failing one must not cause constant re-captures.
    const failed = this.statuses.filter(s => s.lastError).length;
    const retry = this.discover ? failed === this.statuses.length : failed > 0;
    const next = Math.max(Date.now(), this.lastRunAt + (retry ? RETRY_MS : this.intervalHours * 3600000));
    this.nextRunAt = new Date(next).toISOString();
    this.timer = setTimeout(() => this.tick(), next - Date.now());
    this.timer.unref();
  }
  reschedule(intervalHours) {
    this.intervalHours = intervalHours;
    // While a pass is running, the new interval applies when it finishes.
    if (this.nextRunAt) this.schedule();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}
