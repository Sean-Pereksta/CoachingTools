const column = (key, label, { help, placeholder } = {}) => ({ key, label, type: 'text', default: '', help, placeholder });
const choice = (key, label, defaultValue, options) => ({ key, label, type: 'select', default: defaultValue, options });
const toggle = (key, label) => ({ key, label, type: 'checkbox', default: false });
const sourceColumn = () => column('source', 'Source column', { placeholder: 'Rep ID|Agent ID' });
const optionalColumn = () => toggle('optional', 'Allow missing column');
const layouts = {
  'prepare-report': {
    columns: ['column', [
      sourceColumn(), column('name', 'Output name'),
      choice('type', 'Data type', 'keep', [
        ['keep', 'Keep original'], ['text', 'Text or ID'], ['number', 'Number'], ['integer', 'Whole number'],
        ['percent', 'Percentage'], ['date', 'Date'], ['boolean', 'TRUE or FALSE'],
      ]),
      optionalColumn(),
    ]],
  },
  'match-bring-columns': {
    matchRules: ['match rule', [
      column('left', 'Report column', { placeholder: 'Rep ID' }),
      column('right', 'Lookup column', { placeholder: 'Employee ID' }),
      choice('mode', 'Compare using', 'case', [
        ['case', 'Ignore case'], ['exact', 'Exact value'], ['name', 'Normalized name'],
      ]),
      optionalColumn(),
    ], true],
    fields: ['field to bring', [
      sourceColumn(), column('name', 'Output name'),
      column('populationColumn', 'Population column', { placeholder: 'Population', help: 'Use Lookup.Population to check the lookup column, or leave blank to bring this field for everyone.' }),
      { ...column('populations', 'Allowed populations', { placeholder: 'Retail, Referral' }), when: row => Boolean(row.populationColumn?.trim()) },
      column('when', 'Additional condition', { placeholder: '[Consumer Opportunities] >= 20' }),
      optionalColumn(),
    ]],
  },
  'update-master-report': {
    keys: ['key column', [sourceColumn(), column('destination', 'Master column')]],
    columns: ['mapped column', [sourceColumn(), column('destination', 'Master column')]],
  },
  'export-report-package': {
    columns: ['output column', [sourceColumn(), column('name', 'Export heading')]],
    formats: ['column format', [
      column('column', 'Export column'), column('format', 'Excel number format', { placeholder: '0.0%' }),
    ]],
  },
};
const defaultRows = {
  'match-bring-columns': {
    matchRules: [
      { left: 'Rep ID|Employee ID', right: 'Rep ID|Employee ID', mode: 'case', optional: true },
      { left: 'Rep Name|Employee Name', right: 'Rep Name|Employee Name', mode: 'name', optional: true },
    ],
  },
  'update-master-report': {
    keys: [{ source: 'Rep ID', destination: 'Rep ID' }, { source: 'Week Ending', destination: 'Week Ending' }],
  },
};

export function configureWorkflowFields(action) {
  const configured = layouts[action.id];
  if (!configured) return action;
  return {
    ...action,
    fields: action.fields.map(spec => {
      const setup = configured[spec.key];
      if (!setup) return spec;
      const [itemLabel, rowFields, ordered = false] = setup;
      return { ...spec, default: defaultRows[action.id]?.[spec.key] ?? spec.default, type: 'workflowRows', itemLabel, rowFields, ordered };
    }),
  };
}

function isVisible(field, row) {
  const rule = field.showWhen || field.when;
  if (typeof rule === 'function') return rule(row);
  if (!rule) return true;
  if ('key' in rule) return Array.isArray(rule.values) ? rule.values.includes(row[rule.key]) : 'value' in rule ? row[rule.key] === rule.value : Boolean(row[rule.key]);
  return Object.entries(rule).every(([key, value]) => Array.isArray(value) ? value.includes(row[key]) : row[key] === value);
}

export function workflowField(spec, value, setter, { node, btn, field, fieldControl, textControl, mutate }) {
  const label = spec.itemLabel || 'rule';
  const defaults = Object.fromEntries(spec.rowFields.map(input => [input.key, input.default]));
  const wrapper = node('fieldset', { class: 'workflow-rows' }, node('legend', {}, spec.label));
  const isText = typeof value === 'string' && Boolean(value.trim());
  if (isText) {
    wrapper.append(textControl(value, setter, { multiline: true }));
    if (spec.help) wrapper.append(node('small', {}, spec.help));
    wrapper.append(btn('Use editable rows', () => mutate(() => setter([{ ...defaults, ...spec.newRow }])), {
      tone: 'subtle', title: 'Start a new row configuration. Undo restores the text configuration.',
    }));
    return wrapper;
  }

  const rows = Array.isArray(value) ? value.slice() : [];
  const copyRows = () => rows.map(item => item && typeof item === 'object' ? { ...item } : item);
  const update = () => setter(copyRows());
  rows.forEach((record, index) => {
    const row = record && typeof record === 'object' && !Array.isArray(record) ? { ...defaults, ...record } : null;
    function move(target) {
      mutate(() => {
        [rows[index], rows[target]] = [rows[target], rows[index]];
        update();
      });
    }
    const controls = node('div', { class: 'workflow-row-controls' });
    if (spec.ordered) controls.append(
      btn('Move up', () => move(index - 1), { tone: 'subtle', disabled: !index }),
      btn('Move down', () => move(index + 1), { tone: 'subtle', disabled: index === rows.length - 1 }),
    );
    controls.append(btn('Remove', () => mutate(() => { rows.splice(index, 1); update(); }), {
      tone: 'subtle', 'aria-label': `Remove ${label} ${index + 1}`,
    }));
    const inputs = row ? spec.rowFields.filter(input => isVisible(input, row)).map(input => {
      const control = fieldControl(input, row[input.key], next => {
        row[input.key] = next;
        rows[index] = row;
        update();
      }, spec.rowFields.some(candidate => candidate.when || candidate.showWhen));
      return input.type === 'workflowRows' ? control : field(input.label, control, input.help);
    }) : [field('Specification', textControl(typeof record === 'string' ? record : '', next => {
      rows[index] = next;
      update();
    }))];
    wrapper.append(node('div', { class: 'workflow-row' },
      node('div', { class: 'workflow-row-heading' }, node('strong', {}, `${label.charAt(0).toUpperCase()}${label.slice(1)} ${index + 1}`), controls),
      node('div', { class: 'workflow-row-fields' }, inputs),
    ));
  });
  if (!rows.length && spec.help) wrapper.append(node('small', {}, spec.help));
  wrapper.append(btn(`Add ${label}`, () => mutate(() => { rows.push({ ...defaults, ...spec.newRow }); update(); }), { tone: 'subtle' }));
  return wrapper;
}
