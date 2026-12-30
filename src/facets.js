import { assignmentImpacts, key } from './model.js';

const UNKNOWN = '無法判定';
const EFFECTS = new Map(['Append', 'Audit', 'AuditIfNotExists', 'Deny', 'DenyAction', 'DeployIfNotExists', 'Disabled', 'Manual', 'Modify', 'Mutate'].map(e => [e.toLowerCase(), e]));
// Order here is the order of the filters on the page.
const FACETS = [
  ['category', '官方類別'], ['effect', '效果（目前／預設）'], ['supports', '可選效果'], ['nature', '控制性質'], ['type', '原則類型'],
  ['lifecycle', '生命週期'], ['assigned', '指派狀態'], ['initiative', '所屬 Initiative'], ['provider', '資源提供者'], ['mode', '評估模式'],
  ['enforcement', '強制模式'], ['scope', '範圍層級'], ['exemption', '豁免類別'], ['expiry', '到期狀態'], ['review', '審查狀態']
];
const VALUE_LABELS = {
  nature: { technical: '技術原則', manual: '人工聲明 (Manual)', static: 'Microsoft 管理 (Static)' },
  lifecycle: { active: '一般', preview: '預覽', deprecated: '已淘汰' },
  assigned: { yes: '已指派（含經 Initiative）', no: '未指派' },
  enforcement: { Default: '強制執行', DoNotEnforce: '不強制 (DoNotEnforce)' },
  scope: { managementGroup: '管理群組', subscription: '訂閱', resourceGroup: '資源群組或資源' },
  expiry: { expired: '已到期', soon: '30 天內到期', later: '30 天後到期', none: '無到期日' },
  review: { pending: '待審查', reviewing: '審查中', accepted: '已接受', 'action-required': '需處置' }
};

const flag = value => value === true || value === 'true';
const effectName = value => typeof value === 'string' ? EFFECTS.get(value.toLowerCase()) ?? value : undefined;
// ARM parameter names are not case sensitive.
const named = (object, name) => Object.entries(object ?? {}).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
const level = scope => /\/resourceGroups\//i.test(scope) ? 'resourceGroup' : /^\/subscriptions\//i.test(scope) ? 'subscription' : 'managementGroup';

function effectOf(definition) {
  const raw = definition.properties?.policyRule?.then?.effect;
  if (typeof raw !== 'string') return { supports: [] };
  const parameter = /^\[parameters\('([^']+)'\)\]$/i.exec(raw)?.[1];
  if (!parameter) return raw.startsWith('[') ? { effect: '依運算式', supports: [] } : { effect: effectName(raw), supports: [effectName(raw)] };
  const declared = named(definition.properties.parameters, parameter);
  return { parameter, effect: effectName(declared?.defaultValue), supports: (declared?.allowedValues ?? [declared?.defaultValue]).map(effectName).filter(Boolean) };
}
// Resource providers named by type conditions, or else by the aliases the rule reads.
function providersOf(rule) {
  const typed = new Set(), aliases = new Set();
  const add = (set, value) => { const match = typeof value === 'string' && /^([a-z]\w*\.\w+)\//i.exec(value); if (match) set.add(match[1]); };
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.field === 'string') {
      if (node.field.toLowerCase() === 'type') for (const value of [node.equals, node.like, ...(Array.isArray(node.in) ? node.in : [])]) add(typed, value);
      else add(aliases, node.field);
    }
    Object.values(node).forEach(walk);
  };
  walk(rule?.if);
  return [...(typed.size ? typed : aliases)];
}
function common(resource) {
  const metadata = resource.properties?.metadata ?? {};
  const lifecycle = [flag(metadata.deprecated) && 'deprecated', flag(metadata.preview) && 'preview'].filter(Boolean);
  return { category: metadata.category || '（未標示）', lifecycle: lifecycle.length ? lifecycle : ['active'], type: resource.properties?.policyType || '（未標示）' };
}
function describe(snapshot, kind) {
  const definitions = new Map(snapshot.definitions.map(r => [key(r.id), r]));
  const initiatives = new Map(snapshot.initiatives.map(r => [key(r.id), r]));
  const labels = { provider: new Map(), initiative: new Map() };
  const assigned = assignmentImpacts(snapshot);
  const members = new Map();
  if (kind === 'definitions') for (const initiative of snapshot.initiatives) {
    const id = key(initiative.id);
    labels.initiative.set(id, initiative.properties?.displayName || initiative.name || initiative.id);
    for (const ref of initiative.properties?.policyDefinitions ?? []) {
      const member = key(ref.policyDefinitionId);
      if (!members.has(member)) members.set(member, new Set());
      members.get(member).add(id);
    }
  }
  const rows = snapshot[kind].map(resource => {
    const properties = resource.properties ?? {}, id = key(resource.id);
    if (kind === 'exemptions') return { exemption: properties.exemptionCategory, expiresOn: Date.parse(properties.expiresOn) || null, scope: level(resource.id) };
    if (kind === 'assignments') {
      const reference = key(properties.policyDefinitionId ?? '');
      const target = definitions.get(reference) ?? initiatives.get(reference);
      let effect = UNKNOWN;
      if (initiatives.has(reference)) effect = 'Initiative（依成員）';
      else if (target) {
        const { parameter, effect: fallback } = effectOf(target);
        const override = properties.overrides?.find(o => o.kind === 'policyEffect' && !o.selectors?.length)?.value;
        effect = effectName(override ?? (parameter ? named(properties.parameters, parameter)?.value : undefined)) ?? fallback ?? UNKNOWN;
      }
      return { ...(target ? common(target) : { category: UNKNOWN, lifecycle: [], type: UNKNOWN }), effect,
        enforcement: properties.enforcementMode || 'Default', scope: level(properties.scope || resource.id) };
    }
    const row = { ...common(resource), assigned: assigned.has(id) ? 'yes' : 'no' };
    if (kind !== 'definitions') return row;
    const { effect, supports } = effectOf(resource);
    const provider = providersOf(properties.policyRule).map(name => {
      if (!labels.provider.has(name.toLowerCase())) labels.provider.set(name.toLowerCase(), name);
      return name.toLowerCase();
    });
    const nature = row.type === 'Static' ? 'static' : supports.includes('Manual') ? 'manual' : 'technical';
    return { ...row, effect, supports, nature, provider, mode: properties.mode, initiative: [...(members.get(id) ?? [])] };
  });
  return { rows, labels, texts: snapshot[kind].map(r => JSON.stringify(r).toLowerCase()) };
}

// Snapshots never change, so each collection is analysed once.
const described = new WeakMap();
const describedById = new WeakMap();

function descriptions(snapshot, kind) {
  const items = snapshot[kind];
  if (!described.has(items)) {
    const result = describe(snapshot, kind);
    described.set(items, result);
    describedById.set(items, new Map(items.map((item, index) => [key(item.id), result.rows[index]])));
  }
  return described.get(items);
}

// Use the same derived values as the advanced filters when describing comparison changes.
export function classifyResource(snapshot, kind, resourceId) {
  const items = snapshot[kind];
  descriptions(snapshot, kind);
  return describedById.get(items).get(key(resourceId)) ?? null;
}

/**
 * Filters one collection by search words (all must match) and facet values.
 * Each facet's counts apply every other filter, so they show what choosing a value would return.
 * reviews: Map of lowercase resource ID to review status.
 */
export function queryItems(snapshot, kind, query, reviews = new Map(), now = Date.now()) {
  const items = snapshot[kind];
  const { rows, labels, texts } = descriptions(snapshot, kind);
  const words = typeof query.q === 'string' ? query.q.slice(0, 200).toLowerCase().split(/\s+/).filter(Boolean) : [];
  const selected = new Map(FACETS.map(([name]) => [name, query[name]]).filter(([, value]) => typeof value === 'string' && value));
  const valuesOf = (i, name) => {
    if (name === 'review') return [reviews.get(key(items[i].id)) ?? 'pending'];
    if (name === 'expiry') {
      const expires = rows[i].expiresOn;
      if (expires === undefined) return [];
      return [expires === null ? 'none' : expires < now ? 'expired' : expires < now + 30 * 86400000 ? 'soon' : 'later'];
    }
    return [rows[i][name] ?? []].flat();
  };
  const counts = new Map(FACETS.map(([name]) => [name, new Map()]));
  const matches = [];
  items.forEach((_, i) => {
    if (!words.every(word => texts[i].includes(word))) return;
    const failed = [...selected].filter(([name, value]) => !valuesOf(i, name).includes(value)).map(([name]) => name);
    if (!failed.length) matches.push(i);
    if (failed.length > 1) return;
    for (const name of failed.length ? failed : counts.keys()) {
      for (const value of new Set(valuesOf(i, name))) counts.get(name).set(value, (counts.get(name).get(value) ?? 0) + 1);
    }
  });
  const facets = FACETS.map(([name, label]) => {
    const tally = counts.get(name);
    // A chosen value stays listed even when the other filters leave nothing for it.
    if (selected.has(name) && !tally.has(selected.get(name))) tally.set(selected.get(name), 0);
    const options = [...tally].map(([value, count]) => ({ value, count, label: labels[name]?.get(value) ?? VALUE_LABELS[name]?.[value] ?? value }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return { key: name, label, options };
  }).filter(facet => facet.options.length);
  return { matches, facets, rows };
}
