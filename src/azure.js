import { key, validateScope } from './model.js';

const ARM = 'https://management.azure.com';
const POLICY_VERSION = '2023-04-01';
export class ArmError extends Error {
  constructor(status, code, message) {
    super(`Azure ${status} (${code}): ${message}`);
    this.status = status;
    this.code = code;
  }
}
export class AzureReader {
  constructor(token, fetcher = fetch, sleep = ms => new Promise(r => setTimeout(r, ms))) {
    this.token = token;
    this.fetcher = fetcher;
    this.sleep = sleep;
  }
  async get(path) {
    const url = new URL(path, ARM);
    if (url.origin !== ARM || url.username || url.password || url.hash) throw new Error('拒絕非 Azure Resource Manager 的 URL。');
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await this.fetcher(url, { method: 'GET', headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(45000) });
      if ((response.status === 429 || response.status >= 500) && attempt < 3) {
        const retry = response.headers.get('retry-after');
        const seconds = retry ? (Number(retry) || Math.max(0, (Date.parse(retry) - Date.now()) / 1000)) : 2 ** attempt;
        await this.sleep(Math.min(Number.isFinite(seconds) ? seconds : 2 ** attempt, 30) * 1000);
        continue;
      }
      if (!response.ok) {
        const text = await response.text();
        let detail;
        try { detail = JSON.parse(text).error; } catch { detail = { code: 'NonJsonResponse', message: 'Azure 回傳非 JSON 錯誤。' }; }
        throw new ArmError(response.status, detail?.code || 'RequestFailed', detail?.message || 'Azure 請求失敗。');
      }
      return response.json();
    }
  }
  async list(path) {
    const items = [], visited = new Set();
    let next = path;
    while (next) {
      const absolute = new URL(next, ARM).href;
      if (visited.has(absolute)) throw new Error('Azure 分頁出現循環，已中止擷取。');
      visited.add(absolute);
      const page = await this.get(next);
      if (!Array.isArray(page.value) || page.value.some(r => typeof r?.id !== 'string')) throw new Error('Azure 清單格式無效，未建立快照。');
      items.push(...page.value);
      if (page.nextLink && typeof page.nextLink !== 'string') throw new Error('Azure 分頁連結格式無效。');
      next = page.nextLink;
    }
    return [...new Map(items.map(r => [key(r.id), r])).values()];
  }
  subscriptions() { return this.list('/subscriptions?api-version=2022-12-01'); }
  async capture({ tenantId, scope, label = '', includeDescendants = true }) {
    validateScope(scope);
    const collectionPath = (kind, version = POLICY_VERSION, filter = '') =>
      `${scope}/providers/Microsoft.Authorization/${kind}?api-version=${version}${filter}`;
    // The unfiltered list includes inherited, exact-scope and descendant assignments.
    // Management group lists cannot be unfiltered (ARM returns FilterNotFound) and do not include descendants.
    const atScope = !includeDescendants || /^\/providers\/Microsoft\.Management\//i.test(scope);
    const filter = atScope ? '&$filter=atScope()' : '';
    const definitionScope = scope.replace(/\/resourceGroups\/[^/]+$/i, '');
    const warnings = [], unresolved = [];
    // The four lists do not depend on each other, so they are read at the same time.
    const [assignments, definitions, initiatives, exemptions] = await Promise.all([
      this.list(collectionPath('policyAssignments', POLICY_VERSION, filter)),
      this.list(`${definitionScope}/providers/Microsoft.Authorization/policyDefinitions?api-version=${POLICY_VERSION}`),
      this.list(`${definitionScope}/providers/Microsoft.Authorization/policySetDefinitions?api-version=${POLICY_VERSION}&$expand=LatestDefinitionVersion,EffectiveDefinitionVersion`),
      this.list(collectionPath('policyExemptions', '2022-07-01-preview', filter)).catch(error => {
        if (!(error instanceof ArmError) || ![403, 404].includes(error.status)) throw error;
        warnings.push({ kind: 'exemptions-unavailable', status: error.status, message: error.message });
        return [];
      })
    ]);
    const resources = new Map([...definitions, ...initiatives].map(r => [key(r.id), r]));
    const queue = assignments.map(a => a.properties?.policyDefinitionId).filter(Boolean);
    for (const i of initiatives) queue.push(...(i.properties?.policyDefinitions || []).map(r => r.policyDefinitionId));
    const visited = new Set();
    while (queue.length) {
      const id = queue.shift();
      if (typeof id !== 'string' || !/^\/(?:subscriptions\/[^/]+\/|providers\/Microsoft\.Management\/managementGroups\/[^/]+\/)?providers\/Microsoft\.Authorization\/policy(?:Set)?Definitions\/[^/?#\\]+(?:\/versions\/[^/?#\\]+)?$/i.test(id)) {
        throw new Error('Azure definition reference ID 格式無效。');
      }
      if (visited.has(key(id))) continue;
      visited.add(key(id));
      let resource = resources.get(key(id));
      if (!resource) {
        try {
          resource = await this.get(`${id}?api-version=${POLICY_VERSION}`);
          if (typeof resource?.id !== 'string' || key(resource.id) !== key(id)) throw new Error('Azure definition response ID 不符。');
          resources.set(key(id), resource);
          (/\/policySetDefinitions\//i.test(id) ? initiatives : definitions).push(resource);
        } catch (error) {
          if (!(error instanceof ArmError) || ![403, 404].includes(error.status)) throw error;
          unresolved.push({ id, status: error.status === 404 ? 'not-found' : 'inaccessible', evidence: error.message });
          warnings.push({ kind: 'definition-unresolved', id, status: error.status, message: error.message });
          continue;
        }
      }
      for (const reference of resource.properties?.policyDefinitions || []) queue.push(reference.policyDefinitionId);
    }
    const coverage = atScope ? 'at-scope' : 'inherited-and-descendants';
    return { tenantId, scope, label, coverage, assignments, definitions, initiatives, exemptions, warnings, unresolved,
      startedAt: new Date().toISOString(),
      versionResolution: 'Definition bodies are current GET results; assignment/reference definitionVersion patterns are preserved, not resolved to effective versions.' };
  }
}
