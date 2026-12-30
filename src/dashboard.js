import { classifyResource } from './facets.js';
import { key } from './model.js';

const TREND_POINTS = 30;
const label = resource => resource.properties?.displayName || resource.name;

/**
 * Builds the overview dashboard from the newest version of every scope. An assignment inherited by several
 * scopes appears once, listing those scopes. load(id) returns a snapshot.
 */
export function createDashboard(load) {
  // Snapshots never change, and reading a large one is slow, so only the needed values are kept.
  const cache = new Map();
  function factsOf(id) {
    if (!cache.has(id)) {
      const snapshot = load(id);
      cache.set(id, {
        assignments: snapshot.assignments.map(resource => {
          const { category, effect, enforcement, scope } = classifyResource(snapshot, 'assignments', resource.id);
          return { id: resource.id, name: label(resource), category, effect, enforcement, level: scope, resource };
        }),
        exemptions: snapshot.exemptions.map(r => ({ id: r.id, name: label(r), expiresOn: r.properties?.expiresOn ?? null }))
      });
    }
    return cache.get(id);
  }
  // list is newest first; present holds the keys of the scopes still monitored, or null while that is unknown.
  return async function build({ list, present, points, reviews, nameOf }) {
    const newest = new Map();
    for (const s of list) if ((!present || present.has(key(s.scope))) && !newest.has(key(s.scope))) newest.set(key(s.scope), s);
    const assignments = new Map(), exemptions = new Map();
    const merge = (target, item, scope) => {
      const id = key(item.id);
      if (!target.has(id)) target.set(id, { ...item, scopes: [] });
      target.get(id).scopes.push(scope);
    };
    for (const [scope, summary] of newest) {
      await new Promise(resolve => setImmediate(resolve));
      const facts = factsOf(summary.id);
      for (const item of facts.assignments) merge(assignments, item, scope);
      for (const item of facts.exemptions) merge(exemptions, item, scope);
    }
    const current = new Set([...newest.values()].map(s => s.id));
    for (const id of cache.keys()) if (!current.has(id)) cache.delete(id);
    // The trend only needs the counts already stored in each summary, so old snapshots are never read.
    const trend = points.slice(0, TREND_POINTS).reverse().map(time => {
      const counts = {};
      for (const s of list) if (s.createdAt <= time && newest.has(key(s.scope))) counts[key(s.scope)] ??= s.counts.assignments;
      return { time, counts };
    });
    return {
      scopes: [...newest].map(([scope, summary]) => ({ key: scope, name: nameOf(summary) })),
      assignments: [...assignments].map(([id, item]) => ({ ...item, review: reviews.get(id) ?? 'pending' })),
      exemptions: [...exemptions.values()],
      trend
    };
  };
}
