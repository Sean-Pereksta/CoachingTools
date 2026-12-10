const STORAGE_KEY = 'excel-forge-workspace-v1';
const VERSION_LIMIT = 15;

export const id = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const clone = value => structuredClone(value);

export function workspace() {
  const empty = {
    flows: [], history: [], revisions: {}, presets: [],
    settings: { theme: 'light', keepHistory: true, historyLimit: 30, maxIterations: 1000, maxOutputMB: 250, safeCSV: true, formulaMode: 'excel' },
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved) return empty;
    return {
      flows: Array.isArray(saved.flows) ? saved.flows : [],
      history: Array.isArray(saved.history) ? saved.history : [],
      revisions: saved.revisions && typeof saved.revisions === 'object' ? saved.revisions : {},
      presets: Array.isArray(saved.presets) ? saved.presets.filter(preset =>
        preset && typeof preset.id === 'string' && typeof preset.action === 'string' && typeof preset.name === 'string' &&
        preset.params && typeof preset.params === 'object' && !Array.isArray(preset.params)) : [],
      settings: { ...empty.settings, ...saved.settings }
    };
  } catch {
    return empty;
  }
}

export function persist(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function newFlow() {
  const timestamp = new Date().toISOString();
  return { schemaVersion: 1, id: id(), name: 'Untitled flow', description: '', author: '', version: 1, category: '', tags: [], createdAt: timestamp, updatedAt: timestamp, steps: [] };
}

function settingsObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key]) => !['__proto__', 'prototype', 'constructor'].includes(key)));
}

export function flowGroupLineage(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.flatMap(group => {
    if (typeof group?.id !== 'string' || !group.id || typeof group.name !== 'string' || !group.name.trim() || seen.has(group.id)) return [];
    seen.add(group.id);
    return [{ id: group.id, name: group.name.trim() }];
  });
}

export function normalizeFlow(raw, { importFlow = false } = {}) {
  const original = raw?.flow ?? raw;
  if (!original || typeof original !== 'object' || !Array.isArray(original.steps)) throw new Error('This JSON file does not contain an Excel Forge flow.');
  if (original.schemaVersion !== undefined && original.schemaVersion !== 1) throw new Error(`Flow schema ${original.schemaVersion} is not supported by this release.`);
  if (original.steps.length > 5000) throw new Error('This flow exceeds the 5,000-step import limit.');
  const flow = newFlow();
  for (const key of ['name', 'description', 'author', 'category', 'icon', 'createdAt', 'updatedAt']) {
    if (typeof original[key] === 'string') flow[key] = original[key];
  }
  if (!importFlow && typeof original.id === 'string' && original.id) flow.id = original.id;
  if (typeof original.version === 'number' && Number.isSafeInteger(original.version) && original.version > 0) flow.version = original.version;
  if (Array.isArray(original.tags)) flow.tags = original.tags.filter(tag => typeof tag === 'string');
  if (typeof original.favorite === 'boolean') flow.favorite = original.favorite;
  if (original.settings) flow.settings = settingsObject(original.settings);
  const seen = new Set();
  flow.steps = original.steps.map((rawStep, i) => {
    if (typeof rawStep?.action !== 'string' || !rawStep.action.trim()) throw new Error(`Step ${i + 1} is missing its action ID.`);
    const step = { id: rawStep.id && typeof rawStep.id === 'string' && !seen.has(rawStep.id) ? rawStep.id : id(), action: rawStep.action, enabled: rawStep.enabled !== false, params: settingsObject(rawStep.params) };
    seen.add(step.id);
    for (const key of ['title', 'description', 'section', 'onError', 'runWhen']) {
      if (typeof rawStep[key] === 'string') step[key] = rawStep[key];
    }
    if (typeof rawStep.breakpoint === 'boolean') step.breakpoint = rawStep.breakpoint;
    if (Array.isArray(rawStep.dependsOn)) step.dependsOn = rawStep.dependsOn.filter(value => typeof value === 'string');
    const groups = flowGroupLineage(rawStep.importGroups);
    if (groups.length) step.importGroups = groups;
    return step;
  });
  return flow;
}

export function sameFlow(left, right) {
  const strip = ({ updatedAt, version, favorite, ...content }) => content;
  const canonical = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value;
  return JSON.stringify(strip(left), canonical) === JSON.stringify(strip(right), canonical);
}

export function saveFlow(data, flow) {
  const existing = data.flows.find(item => item.id === flow.id);
  if (existing) {
    if (sameFlow(existing, flow)) return clone(existing);
    data.revisions[flow.id] = [clone(existing), ...(data.revisions[flow.id] || [])].slice(0, VERSION_LIMIT);
  }
  const saved = { ...clone(flow), version: existing ? Math.max(existing.version + 1, flow.version) : flow.version, updatedAt: new Date().toISOString() };
  if (existing) saved.favorite = existing.favorite;
  data.flows = [saved, ...data.flows.filter(item => item.id !== saved.id)];
  return clone(saved);
}

export function duplicateFlow(flow) {
  const copy = normalizeFlow(flow, { importFlow: true });
  const timestamp = new Date().toISOString();
  return { ...copy, name: `${flow.name} copy`, version: 1, favorite: false, createdAt: timestamp, updatedAt: timestamp };
}

export function saveActionPreset(data, action, rawName, params, presetId) {
  const name = String(rawName ?? '').trim();
  if (!name) throw new Error('Give the preset a name.');
  if (data.presets.some(item => item.id !== presetId && item.action === action && item.name.toLowerCase() === name.toLowerCase())) {
    throw new Error('A preset with that name already exists for this action.');
  }
  const preset = { id: presetId || id(), action, name, params: clone(settingsObject(params)) };
  const index = data.presets.findIndex(item => item.id === preset.id);
  if (index < 0) data.presets.push(preset);
  else data.presets.splice(index, 1, preset);
  return preset;
}

export function downloadJson(flow) {
  const { favorite, ...portable } = flow;
  const blob = new Blob([`${JSON.stringify(portable, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${flow.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'Excel Forge flow'}.flow.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
