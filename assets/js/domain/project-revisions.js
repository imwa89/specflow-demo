
/* SpecFlow local project revisions. Financial snapshots reproduce the project
 * as saved, not as the current catalog is priced. All operations return copies. */
(function (root) {
  'use strict';
  const LIMIT = 20;
  const isRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const clone = x => JSON.parse(JSON.stringify(x));
  // Project data is serializable JSON (also persisted in browser localStorage).
  function ownSnapshot(project) {
    const { id, updated, revisions, ...data } = isRecord(project) ? project : {};
    return clone(data);
  }
  function projectCopy(project) {
    if (!isRecord(project)) throw new TypeError('Expected a project object');
    return clone(project);
  }
  function list(project) {
    if (!isRecord(project) || !Array.isArray(project.revisions)) return [];
    const seen = new Set();
    const result = [];
    for (const rev of project.revisions) {
      if (!isRecord(rev) || typeof rev.id !== 'string' || !rev.id || seen.has(rev.id)
          || typeof rev.createdAt !== 'string' || !isRecord(rev.snapshot)) continue;
      seen.add(rev.id);
      result.push({
        id: rev.id,
        label: typeof rev.label === 'string' && rev.label.trim() ? rev.label : 'Версия',
        createdAt: rev.createdAt,
        snapshot: ownSnapshot(rev.snapshot),
      });
      if (result.length >= LIMIT) break;
    }
    return result;
  }
  let sequence = 0;
  function newId(history, time) {
    let candidate;
    // Crypto is optional in local/file or non-secure browsers. Sequence +
    // collision check covers rapid snapshots and duplicate imported IDs.
    do {
      const token = root.crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 14);
      sequence = (sequence + 1) % Number.MAX_SAFE_INTEGER;
      candidate = `rev-${time.toString(36)}-${sequence.toString(36)}-${token}`;
    } while (history.some(rev => rev.id === candidate));
    return candidate;
  }
  function create(project, label) {
    const copy = projectCopy(project);
    const history = list(copy);
    const now = new Date();
    const createdAt = now.toISOString();
    const rev = {
      id: newId(history, now.getTime()),
      label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 200) : 'Версия',
      createdAt,
      snapshot: ownSnapshot(copy),
    };
    copy.revisions = [rev, ...history].slice(0, LIMIT);
    return copy;
  }
  function restore(project, id) {
    const current = projectCopy(project);
    const history = list(current);
    const selected = history.find(rev => rev.id === id);
    if (!selected) return current;
    // Replace editable project state, preserving project identity and every
    // revision including the one being restored. Current catalog is untouched.
    return {
      ...ownSnapshot(selected.snapshot),
      id: current.id,
      updated: new Date().toISOString(),
      revisions: history,
    };
  }
  function remove(project, id) {
    const copy = projectCopy(project);
    const history = list(copy);
    if (!history.some(rev => rev.id === id)) return copy;
    copy.revisions = history.filter(rev => rev.id !== id);
    return copy;
  }
  const api = Object.freeze({ create, list, restore, remove, LIMIT });
  root.SpecRevisions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
