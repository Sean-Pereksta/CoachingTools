const blankCount = () => ({ value: '', heading: '' });
const field = (key, label, type, defaultValue, extra = {}) => ({ key, label, type, default: defaultValue, ...extra });
const summary = 'Names to count';
const source = 'Rows to count';
const destination = 'Where the counts go';

export const countMatchingNewStepParams = {
  nameMode: 'column',
  summaryHeaderRow: 1,
  sourceHeaderRow: 1,
  counts: [blankCount()],
};

export const countMatchingFields = [
  field('book', 'Summary file', 'text', '', { section: summary }),
  field('sheet', 'Summary sheet', 'text', '', { section: summary, placeholder: 'Coaching summary', help: 'Choose the sheet that will receive the counts.' }),
  field('nameMode', 'Where are the names to count?', 'select', 'column', {
    section: summary,
    options: [['column', 'Use names already on the summary sheet'], ['list', 'Type or paste names']],
  }),
  field('nameColumn', 'Column with names on the summary', 'text', '', {
    section: summary, showWhen: { nameMode: 'column' }, placeholder: 'Coach',
    help: 'Enter the column heading or the first name cell, such as A2.',
  }),
  field('names', 'Names to include', 'textarea', '', {
    section: summary, showWhen: { nameMode: 'list' }, placeholder: 'John Doe\nSally Seashell',
    help: 'Enter one name per line. Excel Forge writes the list beside the counts.',
  }),
  field('summaryHeaderRow', 'Summary header row', 'number', 1, { section: summary, min: 1, step: 1 }),
  field('sourceBook', 'File with the coaching log or data', 'text', '', {
    section: source, help: 'Leave blank to use the same file as the summary.',
  }),
  field('sourceSheet', 'Sheet with the coaching log or data', 'text', '', { section: source, placeholder: 'Coachings' }),
  field('sourceHeaderRow', 'Source header row', 'number', 1, { section: source, min: 1, step: 1 }),
  field('sourceNameColumn', 'Which column has the matching names?', 'text', '', {
    section: source, placeholder: 'Coach', help: 'Use the column for the person you want to count, such as the coach who gave the coaching.',
  }),
  field('categoryColumn', 'Which column has the type or category?', 'text', '', {
    section: source, placeholder: 'Coaching Type',
  }),
  field('counts', 'Counts to add', 'workflowRows', [blankCount()], {
    section: 'What to count', itemLabel: 'count', ordered: true, newRow: blankCount(),
    rowFields: [
      field('value', 'Match this type or category', 'text', '', { placeholder: 'Appointment Rate' }),
      field('heading', 'New column heading (optional)', 'text', '', {
        placeholder: 'Appointment Rate count', help: 'Leave blank to use the category as the heading.',
      }),
    ],
  }),
  field('outputColumn', 'Start writing in column', 'text', '', {
    section: destination, placeholder: 'D', help: 'Use a column letter. Leave blank to add the counts to the right of your existing data.',
  }),
  field('overwrite', 'Replace existing cells in the count area', 'checkbox', false, { section: destination }),
];
