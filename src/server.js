import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { AzureCliCredential, ManagedIdentityCredential } from '@azure/identity';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Store, summarize } from './store.js';
import { ArmError } from './azure.js';
import { Collector } from './collector.js';
import { roleResolver } from './access.js';
import { easyAuthUser } from './auth.js';
import { ALL_SUBSCRIPTIONS, collections, compare, key, lifecycle, parsePolicyScopes, validateScope } from './model.js';
import { capturePoints, compareEstate, estateSnapshots } from './estate.js';
import { queryItems } from './facets.js';
import { analyzeOverview, buildEvidence, createAnalyzer } from './analysis.js';
import { createDashboard } from './dashboard.js';

const here = dirname(fileURLToPath(import.meta.url));
const PAGE_SIZE = 30;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const text = (value, max) => {
  if (typeof value !== 'string' || value.length > max) throw fail(`文字欄位必須是字串且不超過 ${max} 字元。`);
  return value.trim();
};

/**
 * mode: 'easyauth' (App Service authentication), 'local' (loopback developer use), 'locked' (hosted without authentication or access configuration).
 * resolveAccess(objectId) returns 'admin', 'reader' or null; used in easyauth mode.
 */
export function createApp({ store, collector, mode, hosts, resolveAccess, analyze = null, defaultIntervalHours = 6 }) {
  const app = express();
  const local = mode === 'local';
  const secret = randomBytes(32);
  const csrfToken = name => createHmac('sha256', secret).update(name).digest('hex');
  app.disable('x-powered-by');
  // App Service authentication rejects cookie-authenticated POSTs that lack a Referer (its CSRF mitigation),
  // so the referrer is sent to this origin only instead of helmet's default of never.
  app.use(helmet({ referrerPolicy: { policy: 'same-origin' }, ...(local && { contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } } }) }));
  // The status response carries the CSRF token and stays uncompressed.
  app.use(compression({ filter: (req, res) => req.path !== '/api/status' && compression.filter(req, res) }));
  app.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (mode === 'locked') return res.status(503).send('App Service authentication or access control is not configured; refusing to serve data.');
    if (!hosts.includes(req.headers.host)) return res.status(403).send('Unexpected Host header.');
    if (local) {
      req.user = { name: 'local-user', canAdmin: true };
      req.actorId = 'local-user';
      return next();
    }
    const user = easyAuthUser(req.headers);
    if (!user) return res.status(401).send('Sign-in required.');
    let access;
    try { access = await resolveAccess(user.objectId); }
    catch (error) {
      console.error(`[Policy Desk] access check failed: ${error.message}`);
      return res.status(503).send('暫時無法向 Azure 確認存取權限，請稍後再試。 (Access check failed.)');
    }
    if (!access) return res.status(403).send('此帳號沒有這個 web app 的 Policy Desk 角色，請聯絡管理員。 (No Policy Desk role on this web app.)');
    req.user = { name: user.name, canAdmin: access === 'admin' };
    req.actorId = user.objectId;
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.headers.origin !== `${local ? 'http' : 'https'}://${req.headers.host}` || !equal(req.headers['x-csrf-token'], csrfToken(req.user.name))) return next(fail('來源或 CSRF 驗證失敗。', 403));
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return next(fail('請提供 JSON object。'));
    next();
  });
  app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.user.canAdmin) return next();
    next(fail('需要 Policy Desk Admin 角色。', 403));
  });
  const tenant = () => collector.tenantId;
  function ownSnapshot(id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw fail('快照 ID 無效。');
    const s = store.snapshot(id);
    if (s.tenantId !== tenant()) throw fail('快照不屬於目前的 tenant。', 403);
    return s;
  }
  app.get('/api/status', (req, res) => res.json({
    user: req.user, csrf: csrfToken(req.user.name), local, capturing: Boolean(collector.running), scopes: collector.statuses
  }));
  app.get('/api/subscriptions', async (req, res) => res.json(await collector.subscriptions()));
  app.post('/api/snapshots', async (req, res) => {
    const scope = validateScope(req.body.scope), label = text(req.body.label ?? '', 160);
    if (typeof req.body.includeDescendants !== 'boolean') throw fail('includeDescendants 必須是 boolean。');
    if (collector.running) throw fail('已有擷取工作執行中，請稍後再試。', 409);
    // Only the summary goes back; the full snapshot is tens of megabytes.
    const saved = await collector.captureOne(scope, { label, includeDescendants: req.body.includeDescendants, requestedBy: req.user.name });
    res.status(201).json({ ...summarize(saved), capturedBy: saved.capturedBy });
  });
  app.get('/api/snapshots', (req, res) => res.json(store.list(tenant())));
  app.get('/api/snapshots/:id', (req, res) => res.json(ownSnapshot(req.params.id)));
  // One page of one collection, so the browser never downloads a whole snapshot to show a list.
  app.get('/api/snapshots/:id/items', (req, res) => {
    const { kind } = req.query;
    if (!collections.includes(kind)) throw fail('不支援的清單類型。');
    const snapshot = ownSnapshot(req.params.id);
    const reviews = new Map(store.notes(tenant()).map(note => [note.id, note.status]));
    const { matches, facets, rows } = queryItems(snapshot, kind, req.query, reviews);
    const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    const page = Math.min(Math.max(0, Math.trunc(Number(req.query.page)) || 0), pages - 1);
    const shown = matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    res.json({ total: matches.length, page, pages, items: shown.map(i => snapshot[kind][i]),
      details: shown.map(i => ({ category: rows[i].category, effect: rows[i].effect })), facets, warnings: snapshot.warnings });
  });
  // Snapshots never change, so a comparison of the same two is computed only once.
  const comparisons = new Map();
  function diffOf(beforeId, afterId) {
    const before = ownSnapshot(beforeId), after = ownSnapshot(afterId), pair = `${before.id}|${after.id}`;
    if (!comparisons.has(pair)) {
      if (comparisons.size >= 20) comparisons.clear();
      comparisons.set(pair, compare(before, after));
    }
    return comparisons.get(pair);
  }
  app.get('/api/compare', (req, res) => {
    const diff = diffOf(req.query.before, req.query.after);
    // The overview only shows the counts.
    res.json(req.query.summary ? { beforeId: diff.beforeId, afterId: diff.afterId, totals: diff.totals, textOnly: diff.textOnly } : diff);
  });
  async function analyzeChange(req, res, kind) {
    if (!analyze) throw fail('尚未設定 AI 分析。', 503);
    if (!collections.includes(kind)) throw fail('不支援的變更類型。');
    const language = req.body.language === undefined ? 'zh' : req.body.language;
    if (!['zh', 'en'].includes(language)) throw fail('不支援的分析語言。');
    const before = ownSnapshot(req.body.before), after = ownSnapshot(req.body.after);
    const id = text(req.body.id, 2048);
    const change = diffOf(before.id, after.id).changes.find(c => c.kind === kind && key(c.id) === key(id));
    if (!change) throw fail('指定的項目不在版本差異中。', 404);
    const data = buildEvidence(before, after, change);
    res.json({ analysis: await analyze(data, language), evidence: data.evidence, beforeId: before.id, afterId: after.id,
      resourceId: change.id, kind, scope: after.scope, coverage: after.coverage, limitations: data.limitations });
  }
  app.post('/api/analyze-change', (req, res) => analyzeChange(req, res, req.body.kind));
  app.post('/api/analyze-definition', (req, res) => analyzeChange(req, res, 'definitions'));
  // Whole-estate view: all scopes at one point in time against all scopes at another.
  const monitored = () => new Set(collector.statuses.filter(s => s.scope !== ALL_SUBSCRIPTIONS).map(s => key(s.scope)));
  const estate = () => estateSnapshots(store.list(tenant()), monitored());
  const estateDiffs = new Map();
  app.get('/api/capture-points', (req, res) => res.json(capturePoints(estate())));
  // A scope counts as missing only after a capture pass has been through everything it listed.
  const presentScopes = () => collector.statuses.length > 0 && collector.statuses.every(s => s.scope !== ALL_SUBSCRIPTIONS && (s.lastCheckedAt || s.lastError)) ? monitored() : null;
  const scopeNamer = () => {
    const names = new Map(collector.statuses.filter(s => s.label).map(s => [key(s.scope), s.label]));
    return s => names.get(key(s.scope)) || s.label || s.scope;
  };
  const dashboard = createDashboard(ownSnapshot);
  app.get('/api/dashboard', async (req, res) => {
    const list = estate();
    res.json(await dashboard({ list, present: presentScopes(), points: capturePoints(list), nameOf: scopeNamer(),
      reviews: new Map(store.notes(tenant()).map(note => [note.id, note.status])) }));
  });
  const settingsView = () => {
    const saved = store.settings();
    return { captureIntervalHours: saved.captureIntervalHours ?? defaultIntervalHours, defaultIntervalHours,
      nextRunAt: collector.nextRunAt, updatedAt: saved.updatedAt ?? null, updatedBy: saved.updatedBy ?? null };
  };
  app.get('/api/settings', (req, res) => res.json(settingsView()));
  app.post('/api/settings', (req, res) => {
    const hours = req.body.captureIntervalHours;
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw fail('擷取間隔必須是 1 到 168 的整數小時。');
    store.saveSettings(tenant(), { captureIntervalHours: hours }, req.user.name);
    collector.reschedule(hours);
    res.json(settingsView());
  });
  async function estateDiff(before, after) {
    if (![before, after].every(t => typeof t === 'string' && Number.isFinite(Date.parse(t))) || !(before < after)) throw fail('請選擇兩個不同時間點，基準需早於目標。');
    const list = estate();
    const present = presentScopes();
    const cacheKey = [before, after, list[0]?.id, present && [...present].sort()].join('|');
    if (!estateDiffs.has(cacheKey)) {
      const result = await compareEstate({ list, before, after, present, load: ownSnapshot, diffOf, nameOf: scopeNamer() });
      if (estateDiffs.size >= 10) estateDiffs.clear();
      estateDiffs.set(cacheKey, result);
    }
    return estateDiffs.get(cacheKey);
  }
  app.get('/api/compare-all', async (req, res) => {
    const diff = await estateDiff(req.query.before, req.query.after);
    res.json(req.query.summary ? { totals: diff.totals, textOnly: diff.textOnly, compared: diff.compared, newScopes: diff.newScopes, goneScopes: diff.goneScopes } : diff);
  });
  const analysisJobs = new Map();
  function pruneAnalysisJobs() {
    for (const [id, job] of analysisJobs) {
      if (job.finishedAt && Date.now() - job.finishedAt > 30 * 60 * 1000) analysisJobs.delete(id);
    }
  }
  app.post('/api/analyze-comparison', async (req, res) => {
    if (!analyze) throw fail('尚未設定 AI 分析。', 503);
    const { mode, before, after } = req.body;
    const language = req.body.language === undefined ? 'zh' : req.body.language;
    if (!['zh', 'en'].includes(language)) throw fail('不支援的分析語言。');
    if (!['all', 'one'].includes(mode)) throw fail('不支援的比對範圍。');
    const diff = mode === 'all' ? await estateDiff(before, after) : diffOf(before, after);
    const snapshotPairs = new Map();
    const addPair = (scope, beforeId, afterId) => {
      const id = key(scope);
      const pair = snapshotPairs.get(id) ?? { scope };
      if (beforeId) pair.before = ownSnapshot(beforeId);
      if (afterId) pair.after = ownSnapshot(afterId);
      snapshotPairs.set(id, pair);
    };
    if (mode === 'one') addPair(diff.scope ?? ownSnapshot(before).scope, before, after);
    else {
      for (const change of diff.changes) {
        if (change.textOnly) continue;
        for (const source of change.scopes ?? []) {
          if (source.beforeId || source.afterId) addPair(source.scope, source.beforeId, source.afterId);
        }
      }
      for (const source of diff.newScopes) addPair(source.scope, null, source.snapshotId);
      for (const source of diff.goneScopes) addPair(source.scope, source.snapshotId, null);
    }
    pruneAnalysisJobs();
    if ([...analysisJobs.values()].some(job => job.status === 'running')) throw fail('已有整體 AI 分析進行中，請稍後再試。', 409);
    if (analysisJobs.size >= 20) analysisJobs.delete(analysisJobs.keys().next().value);
    const id = randomUUID();
    const job = { owner: req.actorId, tenantId: tenant(), status: 'running', progress: null };
    analysisJobs.set(id, job);
    Promise.resolve().then(() => analyzeOverview(diff, analyze, language,
      progress => { job.progress = progress; }, [...snapshotPairs.values()]))
      .then(result => { job.result = result; job.status = 'complete'; }, error => {
        console.error(`[Policy Desk] comparison analysis failed: ${error.status ? `HTTP ${error.status}` : error.code || error.name}`);
        job.error = error.status === 429 ? 'AI 模型目前流量受限，請稍後再試。' : 'AI 分析失敗。';
        job.status = 'failed';
      }).finally(() => { job.finishedAt = Date.now(); });
    res.status(202).json({ jobId: id });
  });
  app.get('/api/analysis-jobs/:id', (req, res) => {
    if (!req.user.canAdmin) throw fail('需要 Policy Desk Admin 角色。', 403);
    pruneAnalysisJobs();
    const job = analysisJobs.get(req.params.id);
    if (!job || job.owner !== req.actorId || job.tenantId !== tenant()) throw fail('找不到分析工作，請重新執行。', 404);
    res.json({ status: job.status, progress: job.progress, ...(job.status === 'complete' && { result: job.result }),
      ...(job.status === 'failed' && { error: job.error }) });
  });
  app.get('/api/lifecycle/:id', (req, res) => res.json(lifecycle(ownSnapshot(req.params.id))));
  app.get('/api/notes', (req, res) => res.json(store.notes(tenant())));
  // What each governance note is about, looked up in the newest version of every scope.
  let subjects = { key: null, value: {} };
  app.get('/api/note-subjects', (req, res) => {
    const wanted = new Set(store.notes(tenant()).map(note => note.id));
    const newest = new Map();
    for (const s of store.list(tenant())) if (!newest.has(key(s.scope))) newest.set(key(s.scope), s);
    const cacheKey = [...[...newest.values()].map(s => s.id), ...[...wanted].sort()].join('|');
    if (wanted.size && subjects.key !== cacheKey) {
      const names = new Map(collector.statuses.filter(s => s.label).map(s => [key(s.scope), s.label]));
      const label = resource => resource?.properties?.displayName || resource?.name;
      const value = {};
      for (const [scope, summary] of newest) {
        const snapshot = ownSnapshot(summary.id);
        const named = new Map(collections.flatMap(kind => snapshot[kind].map(r => [key(r.id), r])));
        for (const kind of collections) for (const resource of snapshot[kind]) {
          const id = key(resource.id);
          if (!wanted.has(id)) continue;
          // The definition behind an assignment, or the assignment behind an exemption.
          const reference = resource.properties?.policyDefinitionId ?? resource.properties?.policyAssignmentId;
          value[id] ??= { kind, name: label(resource), reference: reference ? label(named.get(key(reference))) ?? reference.split('/').at(-1) : null, resource, scopes: [] };
          value[id].scopes.push(names.get(scope) || summary.scope);
        }
      }
      subjects = { key: cacheKey, value };
    }
    res.json(wanted.size ? subjects.value : {});
  });
  app.post('/api/notes', (req, res) => {
    if (!tenant()) throw fail('尚未完成第一次擷取。', 409);
    const id = text(req.body.id, 2048);
    if (!id.startsWith('/')) throw fail('Resource ID 格式錯誤。');
    const status = req.body.status;
    if (!['pending', 'reviewing', 'accepted', 'action-required'].includes(status)) throw fail('不支援的審查狀態。');
    const dueDate = text(req.body.dueDate ?? '', 10);
    const parsedDate = new Date(`${dueDate}T00:00:00Z`);
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== dueDate)) throw fail('到期日期無效。');
    res.json(store.setNote(tenant(), id, {
      status, owner: text(req.body.owner ?? '', 160), note: text(req.body.note ?? '', 5000), dueDate, author: req.user.name
    }));
  });
  app.get('/api/audit', (req, res) => res.json(store.audits(tenant())));
  app.get('/api/export/:id', (req, res) => {
    const s = ownSnapshot(req.params.id);
    res.attachment(`policy-snapshot-${s.createdAt.slice(0, 10)}-${s.id}.json`).json(s);
  });
  app.get('/api/export-workspace', (req, res) => {
    const tenantId = tenant();
    res.attachment(`policy-workspace-${new Date().toISOString().slice(0, 10)}.json`);
    // Written one snapshot at a time: all versions in one string would exceed memory and string limits.
    const head = JSON.stringify({ format: 'policy-desk-workspace', schemaVersion: 1, exportedAt: new Date().toISOString(), tenantId });
    res.write(`${head.slice(0, -1)},"snapshots":[`);
    store.list(tenantId).forEach((s, index) => res.write(`${index ? ',' : ''}${JSON.stringify(store.snapshot(s.id))}`));
    res.end(`],"notes":${JSON.stringify(store.notes(tenantId))},"audit":${JSON.stringify(store.audits(tenantId))}}`);
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'API 不存在。' }));
  app.use(express.static(join(here, '..', 'public'), { etag: false }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error instanceof ArmError ? 502 : (Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500);
    console.error(`[Policy Desk] ${req.method} ${req.path}: ${error.name} ${error.code || ''}`);
    const message = error instanceof ArmError || status < 500 ? error.message : '服務發生錯誤，請檢查應用程式紀錄與資料檔案。';
    res.status(status).json({ error: message, code: error.code || error.name });
  });
  return app;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const env = process.env;
  const hosted = Boolean(env.WEBSITE_SITE_NAME);
  const port = Number(env.PORT || 4310);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be an integer from 1024 to 65535.');
  const intervalHours = Number(env.CAPTURE_INTERVAL_HOURS || 6);
  if (!(intervalHours >= 1 && intervalHours <= 168)) throw new Error('CAPTURE_INTERVAL_HOURS must be from 1 to 168.');
  const { scopes, discover } = parsePolicyScopes(env.POLICY_SCOPES);
  if (!scopes.length && !discover) console.warn('[Policy Desk] POLICY_SCOPES is empty; nothing will be captured.');
  const store = new Store(env.DATA_DIR || (hosted ? '/home/data/policy-desk' : join(here, '..', 'data')));
  const credential = hosted ? new ManagedIdentityCredential() : new AzureCliCredential();
  const collector = new Collector({ store, scopes, discover, credential, tenantId: env.AZURE_TENANT_ID });
  const accessConfigured = Boolean(env.WEB_APP_RESOURCE_ID && env.READER_ROLE_ID && env.ADMIN_ROLE_ID);
  const mode = !hosted ? 'local' : env.WEBSITE_AUTH_ENABLED?.toLowerCase() === 'true' && accessConfigured ? 'easyauth' : 'locked';
  const hosts = hosted ? [env.WEBSITE_HOSTNAME, ...(env.ALLOWED_HOSTS || '').split(',')].filter(Boolean) : [`localhost:${port}`];
  const resolveAccess = roleResolver({ credential, resourceId: env.WEB_APP_RESOURCE_ID, readerRoleId: env.READER_ROLE_ID, adminRoleId: env.ADMIN_ROLE_ID });
  const analyze = createAnalyzer({ endpoint: env.AZURE_OPENAI_ENDPOINT, deployment: env.AZURE_OPENAI_DEPLOYMENT, credential });
  const app = createApp({ store, collector, mode, hosts, resolveAccess, analyze, defaultIntervalHours: intervalHours });
  const server = app.listen(port, hosted ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`Policy Desk listening on port ${port} (${mode}, Azure read-only)`);
    // An interval saved on the settings page takes precedence over the deployment default.
    collector.start(store.settings().captureIntervalHours ?? intervalHours);
  });
  server.on('error', error => { console.error(`Cannot start Policy Desk: ${error.message}`); process.exitCode = 1; });
}
