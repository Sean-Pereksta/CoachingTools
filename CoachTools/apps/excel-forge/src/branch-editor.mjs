import {
  branchConditionSummary, branchPathLabel, branchQuestionOptions, branchStepValues, branchValuesAt,
  conditionOperators, guidedConditionExpression, guidedConditionFor, indexControls, operatorsForCondition,
} from './flow.mjs';

const newRule = () => ({ source: '', type: 'text', operator: 'is', value: '', label: '' });
const newGuidance = () => ({ mode: 'all', rules: [newRule()] });

function marker(makeId, action, { name, guidance, previous } = {}) {
  const step = { id: makeId(), action, title: name || '', enabled: true, params: {} };
  if (guidance) {
    step.params.guidedCondition = guidance;
    step.params.condition = guidedConditionExpression(guidance);
  }
  if (previous?.section) step.section = previous.section;
  if (previous?.importGroups?.length) step.importGroups = previous.importGroups.map(group => ({ ...group }));
  return step;
}

export function createDecisionSteps(makeId, questionStep) {
  const choice = branchStepValues(questionStep)[0];
  const answers = questionStep?.action === 'confirm' ? [true, false] :
    questionStep?.action === 'choose-option' ? branchQuestionOptions(questionStep) : [];
  if (questionStep?.action === 'choose-option' && !answers.length) throw new Error('Add answers to the question before creating its paths.');
  const paths = answers.map((value, index) => marker(makeId, index === 0 ? 'if' : 'else-if', {
    name: typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value,
    guidance: { mode: 'all', rules: [{ source: choice.source, label: choice.label, type: choice.type, operator: 'is', value }] },
    previous: questionStep,
  }));
  if (!paths.length) paths.push(marker(makeId, 'if', { guidance: newGuidance(), previous: questionStep }));
  return [...paths, marker(makeId, 'end-if', { previous: questionStep })];
}

function decisionAt(steps, index, links) {
  const endIndex = links.get(index)?.end;
  if (steps[index].action !== 'if' || endIndex == null) return null;
  const paths = [];
  for (let start = index; start < endIndex;) {
    const end = links.get(start)?.next;
    if (end == null || end <= start || end > endIndex) return null;
    paths.push({ step: steps[start], start, end });
    start = end;
  }
  return { index, endIndex, paths };
}

function replacePaths(steps, decision, paths) {
  const replacement = paths.flatMap(({ step, start, end }, index) => {
    const action = step.action === 'else' ? 'else' : index === 0 ? 'if' : 'else-if';
    return [{ ...step, action }, ...steps.slice(start + 1, end)];
  });
  steps.splice(decision.index, decision.endIndex - decision.index, ...replacement);
}

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function button(label, action, { disabled = false } = {}) {
  const node = el('button', 'btn subtle', label);
  node.type = 'button';
  node.disabled = disabled;
  node.addEventListener('click', action);
  return node;
}

function field(label, control) {
  return el('label', 'forge-field', el('span', 'field-label', label), control);
}

function select(items, value, change) {
  const node = el('select', '');
  for (const [key, label] of items) {
    const option = el('option', '', label);
    option.value = key;
    node.append(option);
  }
  node.value = String(value ?? '');
  node.addEventListener('change', () => change(node.value));
  return node;
}

function input(value, change, { type = 'text', multiline = false, placeholder = '' } = {}) {
  const node = el(multiline ? 'textarea' : 'input', '');
  if (!multiline) node.type = type;
  if (type === 'number') node.step = 'any';
  node.value = String(value ?? '');
  node.placeholder = placeholder;
  node.addEventListener('change', () => change(node.value));
  return node;
}

function pathRuleText(step) {
  if (step.action === 'else') return 'When none of the other paths match';
  const summary = branchConditionSummary(step.params);
  return summary ? `When ${summary}` : 'Choose a rule for this path';
}

function updatePathCard(step) {
  const card = [...document.querySelectorAll('.decision-path[data-step-id]')].find(node => node.dataset.stepId === step.id);
  if (!card) return;
  card.querySelector('.decision-path-title').textContent = branchPathLabel(step, card.dataset.pathNumber);
  card.querySelector('.decision-path-rule').textContent = pathRuleText(step);
}

export function renderBranchTimeline({
  steps, drawStep, addStepSlot, mutate, makeId, activateStep, renderSteps, activeStepId, closedPaths = new Set(),
}) {
  const { links } = indexControls(steps);

  function sequence(start, end, parentStep) {
    const entries = [];
    for (let index = start; index < end; index++) {
      const step = steps[index];
      const decision = decisionAt(steps, index, links);
      if (decision && decision.endIndex < end) {
        entries.push({ index, endIndex: decision.endIndex, step, node: decisionNode(decision) });
        index = decision.endIndex;
      } else {
        entries.push({ index, endIndex: index, step, node: drawStep(step, index) });
      }
    }
    if (renderSteps) return renderSteps(entries, { start, end, addStepSlot, importGroups: parentStep?.importGroups || [] });
    return [addStepSlot(start), ...entries.flatMap(entry => [entry.node, addStepSlot(entry.endIndex + 1)])];
  }

  function decisionNode(decision) {
    const { paths, endIndex } = decision;
    const first = paths[0].step;
    const hasOtherwise = paths.at(-1).step.action === 'else';
    const conditionalCount = paths.length - Number(hasOtherwise);
    const box = el('section', 'forge-decision', el('h3', 'decision-heading', 'Choose what happens next'));
    box.append(el('p', 'decision-order', 'The first path that matches runs.'));

    function addPath(action) {
      const step = marker(makeId, action, { guidance: action === 'else-if' ? newGuidance() : undefined, previous: first });
      const index = hasOtherwise ? paths.at(-1).start : endIndex;
      mutate(() => steps.splice(index, 0, step));
      if (action === 'else-if') activateStep(step.id);
    }

    for (const [index, path] of paths.entries()) {
      const { step, start, end } = path;
      const otherwise = step.action === 'else';
      const details = el('details', 'decision-path', el('summary', 'decision-path-heading',
        el('strong', 'decision-path-title', branchPathLabel(step, index + 1)),
        el('span', 'decision-path-rule', pathRuleText(step)),
      ));
      details.open = step.id === activeStepId || !closedPaths.has(step.id);
      details.dataset.stepId = step.id;
      details.dataset.activeStep = String(step.id === activeStepId);
      details.dataset.pathNumber = String(index + 1);
      details.addEventListener('toggle', () => {
        if (details.open) closedPaths.delete(step.id);
        else closedPaths.add(step.id);
      });
      const controls = el('div', 'decision-controls', button(otherwise ? 'Edit path' : 'Edit rule', () => activateStep(step.id)));
      if (!otherwise && conditionalCount > 1) {
        const move = offset => mutate(() => {
          const reordered = [...paths];
          [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
          replacePaths(steps, decision, reordered);
        });
        controls.append(button('Move path up', () => move(-1), { disabled: index === 0 }),
          button('Move path down', () => move(1), { disabled: index === conditionalCount - 1 }));
      }
      if (otherwise || conditionalCount > 1) {
        controls.append(button('Remove path and its steps', () => mutate(() => replacePaths(steps, decision, paths.filter(item => item !== path)))));
      }
      details.append(el('div', 'decision-path-body', controls, ...sequence(start + 1, end, step)));
      box.append(details);
    }

    box.append(el('div', 'decision-controls', button('Add another path', () => addPath('else-if')),
      button('Add otherwise', () => addPath('else'), { disabled: hasOtherwise }),
      button('Remove decision and its steps', () => mutate(() => steps.splice(decision.index, endIndex - decision.index + 1)))),
    el('div', 'decision-continue', 'After these paths'));
    return box;
  }

  return sequence(0, steps.length);
}

export function renderBranchCondition({ steps, step, mutate }) {
  if (!['if', 'else-if', 'else'].includes(step.action)) return null;
  const params = step.params;
  const panel = el('div', 'decision-condition');
  const updateName = value => mutate(() => { params.pathLabel = value; updatePathCard(step); }, { repaint: false });
  panel.append(field('Path name', input(params.pathLabel || step.title, updateName, { placeholder: branchPathLabel(step, 1) })));
  if (step.action === 'else') {
    panel.append(el('p', '', 'This path runs when none of the other rules match.'));
    return panel;
  }

  const guidance = guidedConditionFor(params);
  const setGuidance = (next, repaint = true) => mutate(() => {
    params.guidedCondition = next;
    params.condition = guidedConditionExpression(next);
    if (!repaint) updatePathCard(step);
  }, { repaint });

  const advanced = el('details', 'decision-advanced', el('summary', '', 'Advanced rule'));
  advanced.open = !guidance;
  advanced.append(field('Rule expression', input(params.condition, value => mutate(() => {
    params.condition = value;
    delete params.guidedCondition;
  }), { multiline: true, placeholder: 'reportType = "Retail"' })));
  if (!guidance) {
    panel.append(advanced, button('Build a new rule with choices', () => setGuidance(newGuidance())));
    return panel;
  }

  const sources = branchValuesAt(steps, steps.indexOf(step));
  if (!sources.length) panel.append(el('p', '', 'Add a question or a lookup before this decision to choose an answer or result.'));
  function updateRule(index, update, repaint = true) {
    const current = params.guidedCondition;
    setGuidance({ ...current, rules: current.rules.map((rule, position) => position === index ? { ...rule, ...update } : rule) }, repaint);
  }

  if (guidance.rules.length > 1) {
    panel.append(field('Run this path when', select([['all', 'All rules match'], ['any', 'Any rule matches']], guidance.mode,
      mode => setGuidance({ ...params.guidedCondition, mode }))));
  }

  for (const [index, rule] of guidance.rules.entries()) {
    const source = sources.find(item => item.source === rule.source);
    const sourceOptions = [['', 'Choose an answer or result'], ...sources.map(item => [item.source, item.context ? `${item.label} (${item.context})` : item.label])];
    if (!source && rule.source) sourceOptions.push([rule.source, `${rule.label || rule.source} (unavailable here)`]);
    const row = el('div', 'decision-rule', field('Check', select(sourceOptions, rule.source, selected => {
      const picked = sources.find(item => item.source === selected);
      updateRule(index, picked ? { ...newRule(), source: picked.source, type: picked.type, label: picked.label, operator: operatorsForCondition(picked.type)[0] } : newRule());
    })));

    if (rule.source) {
      const choices = operatorsForCondition(rule.type).map(operator => [operator, conditionOperators[operator].label]);
      row.append(field('Rule', select(choices, rule.operator, operator => updateRule(index, { operator }))));
      if (!conditionOperators[rule.operator]?.unary) {
        const changeValue = value => updateRule(index, { value }, false);
        let valueControl;
        if (rule.type === 'boolean') {
          valueControl = select([['', 'Choose Yes or No'], ['true', 'Yes'], ['false', 'No']], rule.value,
            value => changeValue(value === '' ? '' : value === 'true'));
        } else if (source?.options?.length) {
          const choices = [['', 'Choose an answer'], ...source.options.map(value => [value, value])];
          if (rule.value && !source.options.includes(rule.value)) choices.push([rule.value, `${rule.value} (unavailable)`]);
          valueControl = select(choices, rule.value, changeValue);
        } else {
          valueControl = input(rule.value, changeValue, { type: ['number', 'date'].includes(rule.type) ? rule.type : 'text' });
        }
        row.append(field('Compare with', valueControl));
      }
    }
    if (guidance.rules.length > 1) row.append(button('Remove rule', () => {
      const current = params.guidedCondition;
      setGuidance({ ...current, rules: current.rules.filter((_rule, position) => position !== index) });
    }));
    panel.append(row);
  }
  panel.append(button('Add another rule', () => {
    const current = params.guidedCondition;
    setGuidance({ ...current, rules: [...current.rules, newRule()] });
  }), advanced);
  return panel;
}
