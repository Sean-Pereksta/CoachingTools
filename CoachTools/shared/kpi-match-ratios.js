(function (root) {
  'use strict';

  function init({ onChange = () => {} } = {}) {
    const document = root.document;
    const form = document.getElementById('ratio-form');
    const numerator = document.getElementById('ratio-numerator');
    const denominator = document.getElementById('ratio-denominator');
    const add = document.getElementById('ratio-add');
    const status = document.getElementById('ratio-status');
    const list = document.getElementById('ratio-list');
    const definitions = new Map();
    let available = new Map();

    function metric(definition) {
      const top = available.get(definition.numerator);
      const bottom = available.get(definition.denominator);
      if (!top || !bottom) return null;
      return { ...definition, label: `${top} ÷ ${bottom}` };
    }

    function metrics() {
      return Array.from(definitions.values(), metric).filter(Boolean);
    }

    function draft() {
      const keys = [numerator.value, denominator.value];
      return metric({ key: `ratio:${JSON.stringify(keys)}`, numerator: keys[0], denominator: keys[1] });
    }

    function renderDraft(note = '') {
      const choice = draft();
      const duplicate = choice && definitions.has(choice.key);
      numerator.disabled = denominator.disabled = !available.size;
      add.disabled = !choice || duplicate;
      status.textContent = note || (!available.size ? 'No ratio fields are available in the current data.'
        : duplicate ? 'This ratio is already included.' : '');
    }

    function renderList() {
      const items = metrics().map(choice => {
        const item = document.createElement('li');
        const name = document.createElement('span');
        name.textContent = choice.label;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'secondary compact';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', `Remove ${choice.label}`);
        remove.addEventListener('click', () => {
          definitions.delete(choice.key);
          renderList();
          renderDraft(`Removed ${choice.label}.`);
          onChange();
          numerator.focus();
        });
        item.append(name, remove);
        return item;
      });
      list.replaceChildren(...items);
      list.hidden = !items.length;
    }

    function fillSelect(select, placeholder, fallback) {
      const previous = select.value;
      const options = new Map([['', placeholder], ...available]);
      select.replaceChildren(...Array.from(options, ([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        return option;
      }));
      select.value = available.has(previous) ? previous : fallback || '';
    }

    function keyForLabel(label) {
      for (const [key, fieldLabel] of available) {
        if (fieldLabel.toLowerCase() === label) return key;
      }
      return '';
    }

    function setFields(fields = []) {
      const before = metrics();
      const hadFields = available.size > 0;
      available = new Map(fields.filter(field => field.key && field.label).map(({ key, label }) => [key, label]));
      const accepted = !hadFields && keyForLabel('wipers accepted');
      const opportunities = !hadFields && keyForLabel('wiper opportunities');
      fillSelect(numerator, 'Choose a field', opportunities && accepted);
      fillSelect(denominator, 'Choose a field', accepted && opportunities);
      renderDraft();
      renderList();
      if (JSON.stringify(metrics()) !== JSON.stringify(before)) onChange();
    }

    numerator.addEventListener('change', () => renderDraft());
    denominator.addEventListener('change', () => renderDraft());
    form.addEventListener('submit', event => {
      event.preventDefault();
      const choice = draft();
      if (!choice || definitions.has(choice.key)) return;
      const { key, numerator: top, denominator: bottom } = choice;
      definitions.set(key, { key, numerator: top, denominator: bottom });
      renderList();
      renderDraft(`Added ${choice.label}.`);
      onChange();
      numerator.focus();
    });

    renderDraft();
    return { setFields, metrics };
  }

  root.KpiMatchRatios = { init };
})(globalThis);
