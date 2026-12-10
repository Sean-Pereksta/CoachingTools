import { normalizeFlow } from './editor-storage.mjs';
import { prepareFlowInsertion } from './flow-insert.mjs';

const resource = { book: 'Excel file', variable: 'answer or result', data: 'set of rows', step: 'earlier step' };
const stepCount = count => `${count.toLocaleString()} ${count === 1 ? 'step' : 'steps'}`;

export function flowInsertEditor({ node, btn, field, filePicker }, {
  flows, target, index, source, onInsert, onCancel, getAction, parentGroups, settings,
}) {
  let chosen;
  let bindings;
  let selectionVersion = 0;
  const status = node('p', { class: 'muted', role: 'status', hidden: true });
  const configuration = node('div', { class: 'flow-insert-settings' });
  const invalid = node('p', { class: 'notice warning', role: 'alert', hidden: true });
  const submit = btn('Add This Flow', submitFlow, { tone: 'primary', disabled: true });
  const visible = (element, message) => {
    element.textContent = message;
    element.hidden = !message;
  };
  const library = node('select', { onchange: event => {
    const next = flows.find(flow => flow.id === event.target.value);
    choose(next);
  } }, node('option', { value: '' }, flows.length ? 'Choose a saved flow' : 'No saved flows yet'),
  ...flows.map(flow => node('option', { value: flow.id }, `${flow.name} · ${stepCount(flow.steps.length)}`)));
  library.disabled = !flows.length;
  if (source?.id && flows.some(flow => flow.id === source.id)) library.value = source.id;
  const picker = btn('Open Flow JSON', () => filePicker(async file => {
    choose(undefined);
    const version = selectionVersion;
    library.value = '';
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('Choose a flow JSON file smaller than 10 MB.');
      visible(status, `Reading ${file.name}…`);
      const content = await file.text();
      if (version === selectionVersion) choose(JSON.parse(content));
    } catch (error) {
      if (version !== selectionVersion) return;
      choose(undefined);
      visible(invalid, error instanceof SyntaxError ? 'Choose a valid Excel Forge flow JSON file.' : error.message);
    }
  }), { tone: 'subtle' });

  function prepare() {
    return prepareFlowInsertion(chosen, target, index, { bindings, getAction, parentGroups, settings });
  }

  function bindingField(issue) {
    const label = resource[issue.kind];
    if (issue.type === 'rename') {
      const control = node('input', {
        type: 'text', value: issue.suggested, oninput: event => { bindings[issue.id] = event.target.value; },
      });
      return field(`“${issue.name}” is already used. Name this ${label} in the copy`, control);
    }
    const name = issue.name ? `“${issue.name}”` : 'the Excel file';
    const description = issue.kind === 'step' ? 'Pick the earlier step this flow needs' : `Use an earlier ${label} for ${name}`;
    const use = event => { bindings[issue.id] = event.target.value; };
    if (issue.choices.length) {
      return field(description, node('select', { onchange: use },
        node('option', { value: '' }, issue.name ? 'Keep the current reference' : 'Choose an Excel file'),
        ...issue.choices.map(({ value, label: option }) => node('option', { value, selected: issue.suggested === value }, option))));
    }
    if (issue.kind === 'step') {
      return node('p', { class: 'muted' }, 'This flow requires a step you can connect after adding it.');
    }
    return field(description, node('input', { type: 'text', value: issue.name, oninput: use }),
      'There are no earlier choices at this spot. You can connect this in the flow editor.');
  }

  function choose(input) {
    selectionVersion++;
    chosen = undefined;
    bindings = {};
    submit.disabled = true;
    configuration.replaceChildren();
    visible(invalid, '');
    visible(status, '');
    if (!input) return;
    try {
      chosen = normalizeFlow(input);
      const { steps, issues, errors } = prepare();
      visible(status, `${chosen.name || 'Imported flow'} will add ${stepCount(steps.length)} here.`);
      if (issues.length) configuration.append(node('h3', {}, 'Connect this flow'), ...issues.map(bindingField));
      visible(invalid, errors.join(' '));
      submit.disabled = false;
    } catch (error) {
      visible(invalid, error.message);
    }
  }

  function submitFlow() {
    if (!chosen) return;
    try {
      const { steps, errors } = prepare();
      visible(invalid, errors.join(' '));
      if (!errors.length) onInsert(steps);
    } catch (error) {
      visible(invalid, error.message);
    }
  }

  choose(source);
  return node('div', { class: 'flow-insert-editor' },
    field('Choose a saved flow', library), node('div', { class: 'button-row' }, picker),
    status, configuration, invalid,
    node('div', { class: 'button-row' }, btn('Cancel', onCancel, { tone: 'subtle' }), submit));
}
