import { zipFiles } from './archive.mjs';
import { variableKey } from './flow.mjs';
import { readWorkbook } from './workbooks.mjs';

const text = (key, label, value = '', help = '') => ({ key, label, type: 'text', default: value, help });
const number = (key, label, value = '', help = '') => ({ key, label, type: 'number', default: value, help });
const checkbox = (key, label, value = false) => ({ key, label, type: 'checkbox', default: value });
const multiline = (key, label, value = '') => ({ key, label, type: 'textarea', default: value });
const select = (key, label, value, options) => ({ key, label, type: 'select', default: value, options });
const book = text('book', 'Workbook alias');
const sheet = text('sheet', 'Worksheet', '', 'Blank uses the first worksheet.');
const variable = text('variable', 'Save answer as', 'answer', 'Use {{answer}} in later steps.');
const prompts = [text('title', 'Prompt title'), multiline('message', 'Instructions'), text('image', 'Instruction image (optional)', '', 'PNG, JPEG or WebP data URI. No external requests are made.')];
const optional = checkbox('optional', 'Allow this prompt to be skipped');
const labelFor = (p, fallback) => p.title || fallback;

function entry(id, category, label, description, fields, run) {
  return { id, category, label, description, fields, run };
}

function ask(id, label, description, type, additional = []) {
  return entry(id, 'Interactions', label, description, [...prompts, variable, optional, ...additional], async (ctx, p) => {
    const key = variableKey(p.variable);
    const options = String(p.options ?? '').split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    if ((type === 'select' || type === 'checklist') && !options.length) throw new Error('Enter at least one choice before running this prompt.');
    const fields = type === 'date-range' ? [
      { key: 'start', label: 'Start date', type: 'date', required: true },
      { key: 'end', label: 'End date', type: 'date', required: true },
    ] : [{ key: 'value', label, type, options, default: p.value, min: p.minimum, max: p.maximum, required: !p.optional }];
    const response = await ctx.prompt({ kind: 'form', title: labelFor(p, label), description: p.message, image: p.image, fields, optional: p.optional, dateRange: type === 'date-range' });
    ctx.vars[key] = response == null ? null : type === 'date-range' ? response : response.value;
    return response == null ? 'Prompt skipped.' : `Saved response as ${key}.`;
  });
}

function fileRequest(id, label, description, multiple, folder = false) {
  return entry(id, 'Interactions', label, description, [...prompts, text('alias', multiple ? 'List variable and alias prefix' : 'Workbook alias', multiple ? 'inputs' : 'Input'), text('pattern', 'Filename contains', '', 'Case-insensitive, optional.'), text('example', 'Example filename'), optional], async (ctx, p) => {
    const alias = String(p.alias ?? '').trim();
    if (!alias) throw new Error('Give the uploaded workbook an alias.');
    if (multiple) variableKey(alias);
    const received = await ctx.prompt({ kind: 'files', title: labelFor(p, label), description: p.message, image: p.image, multiple, folder, optional: p.optional, pattern: p.pattern, example: p.example });
    if (!received?.length) {
      if (multiple) ctx.vars[alias] = [];
      return 'File request skipped.';
    }
    const aliases = [];
    for (const [index, file] of received.entries()) {
      const nextAlias = multiple ? `${alias} ${index + 1}` : alias;
      ctx.note(`Reading ${file.name}`);
      const workbook = await readWorkbook(file.bytes, file.name);
      ctx.addBook(nextAlias, workbook, file.name);
      for (const warning of workbook.compatibilityWarnings || workbook.forgeWarnings || []) ctx.warn(warning);
      ctx.countFile();
      aliases.push(nextAlias);
    }
    if (multiple) ctx.vars[alias] = aliases;
    return `Loaded ${aliases.length} ${aliases.length === 1 ? 'workbook' : 'workbooks'} as ${aliases.join(', ')}.`;
  });
}

function control(id, label, description, fields = []) {
  return entry(id, 'Workflow Logic', label, description, fields);
}

export const coreActions = [
  entry('instructions', 'Interactions', 'Display instructions', 'Pause to show what the person running the flow needs to know.', prompts, async (ctx, p) => {
    await ctx.prompt({ kind: 'message', title: labelFor(p, 'Instructions'), description: p.message, image: p.image });
  }),
  fileRequest('request-file', 'Ask for a File', 'Request an Excel workbook, CSV file, or TSV file when the flow reaches this step.', false),
  fileRequest('request-files', 'Request multiple files', 'Request a set of workbooks and store their aliases for a later loop.', true),
  fileRequest('request-folder', 'Request folder', 'Import supported reports from a selected folder.', true, true),
  ask('enter-text', 'Enter text', 'Ask for a name, title or another text value.', 'text', [text('value', 'Default value')]),
  ask('enter-number', 'Enter number', 'Ask for a numeric value such as a goal or minimum sample size.', 'number', [number('value', 'Default number'), number('minimum', 'Minimum'), number('maximum', 'Maximum')]),
  ask('enter-date', 'Select date', 'Collect a reporting date as a YYYY-MM-DD value.', 'date', [text('value', 'Default date')]),
  ask('enter-date-range', 'Select date range', 'Store both dates using the variable’s .start and .end fields.', 'date-range'),
  ask('choose-option', 'Ask a Question', 'Let the person running the flow choose one answer from a list.', 'select', [multiline('options', 'Answers (one per line)')]),
  ask('choose-options', 'Select multiple options', 'Store a list of checked values for a later step or loop.', 'checklist', [multiline('options', 'Choices (one per line)')]),
  ask('request-output-name', 'Request output name', 'Use a custom name in later export actions.', 'text', [text('value', 'Default filename', 'Report')]),
  entry('select-worksheet', 'Interactions', 'Select worksheet', 'Let the person running the flow select a sheet from an imported workbook.', [book, ...prompts, variable, optional], async (ctx, p) => {
    const options = ctx.book(p.book).worksheets.map(worksheet => worksheet.name);
    if (!options.length) throw new Error('Add at least one worksheet first.');
    const answer = await ctx.prompt({ kind: 'form', title: labelFor(p, 'Select worksheet'), description: p.message, image: p.image, optional: p.optional, fields: [{ key: 'value', label: 'Worksheet', type: 'select', options, required: true }] });
    ctx.vars[variableKey(p.variable)] = answer?.value ?? null;
  }),
  entry('select-columns', 'Interactions', 'Select columns', 'Show detected headers and store selected column addresses as a list.', [book, sheet, number('headerRow', 'Header row', 1), ...prompts, variable, optional], async (ctx, p) => {
    const worksheet = ctx.sheet(p.book, p.sheet);
    const header = worksheet.getRow(Number(p.headerRow));
    const options = [];
    header.eachCell((cell, column) => {
      const letter = cell.address.replace(/\d+$/, '');
      options.push([letter, `${letter} · ${cell.text || `Column ${column}`}`]);
    });
    if (!options.length) throw new Error(`No headers were found in row ${p.headerRow} of ${worksheet.name}.`);
    const answer = await ctx.prompt({ kind: 'form', title: labelFor(p, 'Select columns'), description: p.message, image: p.image, optional: p.optional, fields: [{ key: 'value', label: 'Columns', type: 'checklist', options, required: true }] });
    ctx.vars[variableKey(p.variable)] = answer?.value ?? [];
  }),
  entry('confirm', 'Interactions', 'Ask a Yes/No Question', 'Ask for confirmation or use the answer to choose what happens next.', [...prompts, variable], async (ctx, p) => {
    ctx.vars[variableKey(p.variable)] = await ctx.prompt({ kind: 'confirm', title: labelFor(p, 'Continue?'), description: p.message, image: p.image });
  }),
  entry('review-data', 'Interactions', 'Review data', 'Show a sample of an intermediate worksheet and pause for approval.', [book, sheet, ...prompts], async (ctx, p) => {
    const preview = ctx.preview(ctx.sheet(p.book, p.sheet));
    const approved = await ctx.prompt({ kind: 'review', title: labelFor(p, 'Review data'), description: p.message, image: p.image, headers: preview.headers, rows: preview.rows, totalRows: preview.totalRows });
    if (!approved) throw new Error('Worksheet review was declined.');
  }),
  entry('display-results', 'Interactions', 'Display results', 'Show a configured summary and the current run totals.', prompts, async (ctx, p) => {
    const totals = ctx.totals();
    await ctx.prompt({ kind: 'message', title: labelFor(p, 'Results'), description: p.message, image: p.image, metrics: totals });
  }),
  entry('set-variable', 'Workflow Logic', 'Set variable', 'Store a constant or copy an earlier result into a variable.', [variable, select('valueType', 'Value type', 'auto', ['auto', 'text', 'number', 'boolean', 'list', 'empty']), text('value', 'Value')], (ctx, p) => {
    let value = p.value;
    if (p.valueType === 'number') {
      if (value == null || String(value).trim() === '' || !Number.isFinite(Number(value))) throw new Error('Enter a valid numeric value.');
      value = Number(value);
    }
    if (p.valueType === 'text') value = String(value ?? '');
    if (p.valueType === 'boolean') {
      const entered = String(value).toLowerCase();
      if (!['true', 'false'].includes(entered)) throw new Error('Enter true or false.');
      value = entered === 'true';
    }
    if (p.valueType === 'list' && !Array.isArray(value)) value = String(value ?? '').split(',').map(item => item.trim()).filter(Boolean);
    if (p.valueType === 'empty') value = null;
    ctx.vars[variableKey(p.variable)] = value;
  }),
  { ...control('if', 'If / Then / Else', 'Add paths based on an earlier answer or result.',
    [text('condition', 'Condition', '', 'Example: reportType = "Retail" AND opportunities >= 20')]),
  aliases: ['choose what happens next', 'conditional branch', 'decision'] },
  control('else-if', 'Else if', 'Check another condition when the earlier branch did not run.', [text('condition', 'Condition')]),
  control('else', 'Else', 'Run these steps when no earlier branch matched.'),
  control('end-if', 'End if', 'Close the current conditional block.'),
  control('repeat', 'Repeat', 'Repeat the enclosed steps a given number of times.', [number('count', 'Repeat count', 1), text('variable', 'Iteration variable', 'iteration')]),
  control('end-repeat', 'End repeat', 'Close the current repeat block.'),
  control('for-each', 'For each', 'Run enclosed steps once for each workbook, worksheet, list item, or distinct cell value.', [select('source', 'Items from', 'workbooks', ['workbooks', 'worksheets', 'list', 'column']), text('items', 'Alias or items', '', 'Blank includes all workbooks. For a list use comma-separated items or {{list}}.'), book, sheet, text('column', 'Column letter', 'A'), number('startRow', 'First data row', 2), text('variable', 'Current item variable', 'item')]),
  control('end-for-each', 'End for each', 'Close the current item loop.'),
  entry('stop-if', 'Validation', 'Require condition', 'Stop with a custom message when a required condition is false.', [text('condition', 'Required condition'), text('message', 'Failure message', 'Required criteria were not met.')], (ctx, p) => {
    if (!ctx.condition(p.condition)) throw new Error(p.message);
  }),
  entry('package-outputs', 'Output', 'Package outputs as ZIP', 'Create an archive from the files generated by earlier steps.', [text('name', 'ZIP filename', 'Excel Forge Reports.zip'), checkbox('replace', 'Show only the ZIP in the results', false)], (ctx, p) => {
    const files = ctx.outputFiles();
    if (!files.length) throw new Error('Add an export action before packaging outputs.');
    const bytes = zipFiles(files);
    ctx.emit({ name: `${String(p.name).replace(/\.zip$/i, '')}.zip`, bytes, type: 'application/zip', records: files.reduce((sum, file) => sum + (file.records || 0), 0) }, { replace: p.replace });
    return `Packaged ${files.length} files.`;
  }),
];
