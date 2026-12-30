import { changeCounts, collections, key } from './model.js';

const PASS_GAP_MS = 10 * 60000;
// Loading large snapshots is slow; this lets other requests run in between.
const breathe = () => new Promise(resolve => setImmediate(resolve));

// The snapshots that describe the whole estate: every subscription with what it inherits, plus other monitored scopes.
// Narrower manual captures remain for comparing that one scope with itself.
export function estateSnapshots(list, monitored) {
  return list.filter(s => /^\/subscriptions\/[^/]+$/i.test(s.scope) ? s.coverage === 'inherited-and-descendants'
    : monitored.has(key(s.scope)) && (s.coverage === 'inherited-and-descendants' || /^\/providers\/Microsoft\.Management\//i.test(s.scope)));
}

// Scopes are captured one after another, so versions saved close together form one point in time.
export function capturePoints(list) {
  const points = [];
  let scopes = new Set(), last;
  for (const s of [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (last && (Date.parse(s.createdAt) - Date.parse(last) > PASS_GAP_MS || scopes.has(key(s.scope)))) {
      points.push(last);
      scopes = new Set();
    }
    scopes.add(key(s.scope));
    last = s.createdAt;
  }
  if (last) points.push(last);
  return points.reverse();
}

// The list is newest first, so the first version at or before the time is what the scope looked like then.
function stateAt(list, time) {
  const state = new Map();
  for (const s of list) if (s.createdAt <= time && !state.has(key(s.scope))) state.set(key(s.scope), s);
  return state;
}

/**
 * Compares two points in time across all scopes. Each scope is compared with its own earlier version and the same
 * change seen from several scopes is listed once. A scope that only appears later reports as added whatever no
 * scope had before.
 * present: keys of the scopes still monitored, or null while that is unknown.
 */
export async function compareEstate({ list, before, after, present, load, diffOf, nameOf }) {
  const from = stateAt(list, before), to = stateAt(list, after);
  // Only the current state can show that a scope is no longer visible.
  const gone = present && list.length && after >= list[0].createdAt ? [...to.keys()].filter(scope => !present.has(scope)) : [];
  const merged = new Map(), inconclusive = new Map(), warnings = new Map(), newScopes = [], goneScopes = [];
  const describe = s => ({ scope: s.scope, name: nameOf(s) });
  const record = (change, s, previous = null) => {
    const id = [change.kind, key(change.id), change.change, JSON.stringify(change.fields),
      change.fields.length ? '' : JSON.stringify([change.before, change.after])].join('|');
    if (!merged.has(id)) merged.set(id, { ...change, scopes: [] });
    merged.get(id).scopes.push({ ...describe(s), ...(previous && { beforeId: previous.id, afterId: s.id }) });
  };
  // Every object that some scope in these versions already has.
  const objectsIn = async versions => {
    const ids = new Set();
    for (const s of versions) {
      await breathe();
      const snapshot = load(s.id);
      for (const kind of collections) for (const r of snapshot[kind]) ids.add(key(r.id));
    }
    return ids;
  };
  // A scope that arrives or disappears brings or takes only what no other scope has, inherited or its own.
  const wholeScope = (s, change, scopes, elsewhere) => {
    const snapshot = load(s.id);
    scopes.push({ ...describe(s), snapshotId: s.id, assignments: snapshot.assignments.length });
    for (const warning of snapshot.warnings) warnings.set(warning.message, warning);
    for (const kind of collections) for (const r of snapshot[kind]) {
      if (elsewhere.has(key(r.id))) continue;
      record({ kind, id: r.id, name: r.properties?.displayName || r.name, change, fields: [], before: change === 'removed' ? r : null, after: change === 'added' ? r : null }, s);
    }
  };
  const arrived = [...to].some(([scope]) => !from.has(scope) && !gone.includes(scope));
  const known = arrived ? await objectsIn(from.values()) : null;
  const remaining = gone.length ? await objectsIn([...to].filter(([scope]) => !gone.includes(scope)).map(([, s]) => s)) : null;
  for (const [scope, current] of to) {
    const previous = from.get(scope), missing = gone.includes(scope);
    if (!missing && previous?.id === current.id) continue;
    await breathe();
    if (missing) wholeScope(current, 'removed', goneScopes, remaining);
    else if (!previous) wholeScope(current, 'added', newScopes, known);
    else {
      const diff = diffOf(previous.id, current.id);
      for (const change of diff.changes) record(change, current, previous);
      for (const item of diff.inconclusive) inconclusive.set(`${item.kind}|${key(item.id)}`, item);
      for (const warning of diff.warnings) warnings.set(warning.message, warning);
    }
  }
  const changes = [...merged.values()].sort((a, b) => a.kind.localeCompare(b.kind) || key(a.id).localeCompare(key(b.id)));
  return { before, after, compared: to.size - gone.length, changes, ...changeCounts(changes),
    inconclusive: [...inconclusive.values()], warnings: [...warnings.values()], newScopes, goneScopes };
}
