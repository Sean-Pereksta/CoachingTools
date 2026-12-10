import {
  normalizeSwitchCaseValue, setSwitchCaseValue, setSwitchSource, switchCaseOptions,
  switchCaseValue, switchSourceFor, switchSources,
} from './switch-decision.mjs';

const displayValue = value => typeof value === 'boolean' ? value ? 'Yes' : 'No' : String(value);

export function renderSwitchCaseEditor({ steps, step, paths, sources, mutate, updatePathCard, el, field, select, input }) {
  const markers = paths.map(path => path.step);
  const available = switchSources(sources);
  const chosen = switchSourceFor(markers, available);
  const active = available.find(source => source.source === chosen?.source && source.type === chosen?.type);
  const options = [['', 'Choose an earlier answer or result'], ...available.map(source =>
    [source.source, source.context ? source.label + ' (' + source.context + ')' : source.label])];
  const unavailable = chosen && !available.some(source => source.source === chosen.source);
  if (unavailable) options.push([chosen.source, chosen.label + ' (unavailable here)']);
  const sourceControl = select(options, active?.source || (unavailable ? chosen.source : ''), value => {
    const next = available.find(source => source.source === value);
    const updated = setSwitchSource(markers, next);
    mutate(() => paths.forEach(({ start }, index) => Object.assign(steps[start], updated[index])));
  });
  const panel = el('div', 'decision-rule switch-case-editor', field('Switch on', sourceControl));
  if (!active) {
    panel.append(el('p', 'muted', available.length
      ? 'Choose the one answer or result that all cases should check.'
      : 'Add a question or a result that produces text, a number, a date, or Yes/No before the switch.'));
    return panel;
  }

  const used = new Set(markers.filter(marker => marker.id !== step.id && marker.action !== 'else')
    .map(marker => normalizeSwitchCaseValue(active, switchCaseValue(marker))));
  const current = switchCaseValue(step);
  const choices = switchCaseOptions(active);
  const availableValues = choices.filter(value => value === current || !used.has(value));
  const note = el('p', 'muted', 'Every case checks this same value.');
  const feedback = el('p', 'notice warning');
  feedback.setAttribute('role', 'status');
  let valueControl;

  function validate(value) {
    const normalized = normalizeSwitchCaseValue(active, value);
    if (normalized === undefined) {
      if (choices.length && !availableValues.length) return 'Every answer already has a case. Remove this case or choose a different answer to check.';
      return { number: 'Enter a number for this case.', date: 'Choose a valid date for this case.' }[active.type] || 'Enter a value for this case.';
    }
    return used.has(normalized) ? 'This value already has a case. Choose a different value.' : '';
  }

  function show(message) {
    feedback.hidden = !message;
    feedback.textContent = message;
    valueControl.setAttribute('aria-invalid', String(Boolean(message)));
  }

  function change(value) {
    const message = validate(value);
    const updated = setSwitchCaseValue(step, active, message ? undefined : value);
    mutate(() => {
      Object.assign(step, updated);
      updatePathCard(step);
    }, { repaint: false });
    show(message);
  }

  if (choices.length || ['boolean', 'choice'].includes(active.type)) {
    const entries = [['', 'Choose a case value'], ...availableValues.map(value => [String(value), displayValue(value)])];
    if (current !== '' && !availableValues.includes(current)) entries.push([String(current), displayValue(current) + ' (unavailable)']);
    valueControl = select(entries, current, selected => change(availableValues.find(value => String(value) === selected)));
  } else {
    valueControl = input(current, change, { type: ['number', 'date'].includes(active.type) ? active.type : 'text' });
  }
  show(validate(current));
  panel.append(note, field('Case value', valueControl), feedback);
  return panel;
}
