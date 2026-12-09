const aliases = {
  id: 'Employee ID|Rep ID|Agent ID|Representative ID',
  name: 'Employee Name|Rep Name|Representative|Agent Name|Employee|Name',
  team: 'Team|Team Name',
  supervisor: 'Supervisor|Manager|Team Lead',
  department: 'Department|Channel|Business Unit',
};

function step(action, title, params = {}, section = '') {
  return { action, title, params, section, description: '', enabled: true };
}

function template(id, name, description, category, steps, tags = []) {
  return {
    schemaVersion: 1,
    id: `template-${id}`,
    name,
    description,
    author: 'Excel Forge',
    version: '1.0.0',
    category,
    tags,
    steps: steps.map((action, index) => ({ id: `${id}-${index + 1}`, ...action })),
  };
}

function instructions(title, message, section = 'Inputs') {
  return step('instructions', title, { title, message }, section);
}

function upload(alias, title, message, section = 'Inputs') {
  return step('request-file', title, { alias, title, message, optional: false }, section);
}

function join(title, book, sheet, rightBook, {
  rightSheet = '', leftKeys = aliases.id, rightKeys = aliases.id, columns = '',
  joinType = 'left', match = 'case', duplicates = 'review', outputBook = '', outputSheet = 'Joined', auditSheet = '',
} = {}, section = 'Match records') {
  return step('join', title, {
    book, sheet, headerRow: 1, rightBook, rightSheet, rightHeaderRow: 1,
    leftKeys, rightKeys, columns, joinType, match, duplicates, outputBook, outputSheet, auditSheet,
  }, section);
}

function field(book, sheet, name, expression, outputSheet, section = 'Calculate') {
  return step('calculate-field', `Calculate ${name}`, {
    book, sheet, headerRow: 1, name, expression, outputBook: '', outputSheet,
  }, section);
}

function filter(book, sheet, condition, outputSheet, title = 'Keep matching rows', section = 'Analyze') {
  return step('filter-rows', title, { book, sheet, headerRow: 1, condition, outputBook: '', outputSheet }, section);
}

function summary(book, sheet, groups, measures, outputSheet, title = 'Build grouped summary') {
  return step('summarize', title, { book, sheet, headerRow: 1, groups, measures, outputBook: '', outputSheet }, 'Analyze');
}

function ranking(book, sheet, metrics, groups, outputSheet, title = 'Rank records') {
  return step('rank', title, { book, sheet, headerRow: 1, metrics, groups, ties: 'dense', result: 'Rank', outputBook: '', outputSheet }, 'Analyze');
}

function review(book, sheet, title = 'Review report', message = 'Confirm that the columns and values are ready to export.') {
  return step('review-data', title, { book, sheet, title, message }, 'Review and export');
}

function exportBook(book, name, sheet = '') {
  return step('export-workbook', 'Prepare Excel download', { book, sheet, name, format: 'xlsx', safeCSV: true }, 'Review and export');
}

function groupBooks(book, sheet, groups, prefix, outputSheet = 'Report') {
  return step('group-workbooks', 'Create separate reports', { book, sheet, headerRow: 1, groups, prefix, outputSheet, autoExport: true }, 'Review and export');
}

function inMemory(action, outputData) {
  return { ...action, params: { ...action.params, outputSheet: '', outputData } };
}

function fromMemory(action, sourceData) {
  return { ...action, params: { ...action.params, sheet: '', sourceData } };
}

function formatHeader(book, sheet, title = 'Style the report header') {
  return step('format-header', title, { book, sheet, range: '1:1', fill: '#0F4D43', fontColor: '#FFFFFF', fontSize: 11, freeze: true, filter: true }, 'Format reports');
}

function formatPercent(book, sheet, column) {
  return step('format-number-column', `Format ${column} as a percentage`, { book, sheet, column, headerRow: 1, format: '0.0%' }, 'Format reports');
}

function addChart(book, sheet, title, categories, values, anchor, seriesName) {
  return step('add-chart', `Chart ${seriesName}`, {
    book, sheet, type: 'column', title, categories, values, seriesName, anchor, widthColumns: 9, heightRows: 18,
  }, 'Format reports');
}

const roster = upload('Roster', 'Upload employee roster',
  'Use a workbook whose first sheet contains one row per employee, with Employee ID, Employee Name, Department, Team, and Supervisor on the first row. Use Retail or Referral in Department.');

const repColumns = `${aliases.name}=>Employee Name, ${aliases.team}=>Team, ${aliases.supervisor}=>Supervisor, ${aliases.department}=>Department`;
const appointmentColumns = 'Consumer Appointments|Cash Appointments=>Consumer Appointments, Consumer Opportunities|Cash Opportunities=>Consumer Opportunities, Referral Appointments=>Referral Appointments, Referral Opportunities=>Referral Opportunities';
const wiperColumns = 'Wiper Count|Retail Wipers Sold=>Wiper Count, Wiper Jobs|Retail Wiper Jobs=>Wiper Jobs, Wipers Accepted|Referral Wipers Accepted=>Wipers Accepted, Wipers Asked|Referral Wipers Asked=>Wipers Asked';

const inputPerformance = () => upload('Performance', 'Upload performance data',
  'Use the first worksheet with column headers on row 1. Review and customize the configured headers in the editor for your reports.');

const inputTable = (alias, title, message) => upload(alias, title,
  `${message} Use the first worksheet with column headers on row 1.`);

const flagship = template('representative-scorecard', 'Multi-source representative performance report',
  'Match three workbooks by employee ID, calculate Retail and Referral KPIs, rank eligible reps within teams, and create supervisor reports.',
  'Scorecards', [
    instructions('Build a representative scorecard', 'Use one reporting period across the roster, appointment data, and wiper data. Employee IDs should be consistent across the three files. The workflow will pause for each file as it is needed.'),
    step('enter-date', 'Set reporting date', { variable: 'reportingDate', title: 'Reporting date', message: 'This date will appear in the output filenames.' }, 'Inputs'),
    step('enter-number', 'Set opportunity minimum', { variable: 'minimumOpportunities', title: 'Minimum opportunities for ranking', message: 'Reps below this minimum remain in the scorecard and are listed on the Needs Review sheet.', value: 20, minimum: 1 }, 'Inputs'),
    step('enter-number', 'Set appointment-rate goal', { variable: 'appointmentGoal', title: 'Appointment-rate goal', message: 'Enter the goal as a decimal. Enter 0.75 for 75%.', value: 0.75, minimum: 0, maximum: 1 }, 'Inputs'),
    roster,
    step('create-workbook', 'Create scorecard workbook', { alias: 'Scorecard', sheetName: '' }, 'Inputs'),
    upload('Appointments', 'Upload appointment performance', 'On the first sheet, provide Employee ID, Consumer Appointments, Consumer Opportunities, Referral Appointments, and Referral Opportunities. Include the raw counts. Each employee should appear once.', 'Appointment data'),
    inMemory(join('Match appointment counts to the roster', 'Roster', '', 'Appointments', { columns: appointmentColumns, outputBook: 'Scorecard', auditSheet: 'Appointment Match Audit' }, 'Appointment data'), 'AppointmentMatch'),
    upload('Wipers', 'Upload wiper performance', 'On the first sheet, provide Employee ID, Wiper Count, Wiper Jobs, Wipers Accepted, and Wipers Asked. Each employee should appear once.', 'Wiper data'),
    fromMemory(inMemory(join('Match wiper counts to the scorecard', 'Scorecard', '', 'Wipers', { columns: wiperColumns, auditSheet: 'Wiper Match Audit' }, 'Wiper data'), 'SourceCounts'), 'AppointmentMatch'),
    fromMemory(inMemory(field('Scorecard', '', 'Appointment Opportunities', 'IF([Department|Channel] = "Retail", [Consumer Opportunities], IF([Department|Channel] = "Referral", [Referral Opportunities], NULL))', ''), 'Opportunities'), 'SourceCounts'),
    fromMemory(inMemory(field('Scorecard', '', 'Scheduled Appointments', 'IF([Department|Channel] = "Retail", [Consumer Appointments], IF([Department|Channel] = "Referral", [Referral Appointments], NULL))', ''), 'AppointmentCounts'), 'Opportunities'),
    fromMemory(inMemory(field('Scorecard', '', 'Appointment Rate', 'IF([Appointment Opportunities] > 0, [Scheduled Appointments] / [Appointment Opportunities], NULL)', ''), 'AppointmentRates'), 'AppointmentCounts'),
    fromMemory(inMemory(field('Scorecard', '', 'Wiper Rate', 'IF([Department|Channel] = "Retail", IF([Wiper Jobs] > 0, [Wiper Count] / [Wiper Jobs], NULL), IF([Department|Channel] = "Referral", IF([Wipers Asked] > 0, [Wipers Accepted] / [Wipers Asked], NULL), NULL))', ''), 'WiperRates'), 'AppointmentRates'),
    fromMemory(field('Scorecard', '', 'Appointment Rate vs Goal', 'IF(ISBLANK([Appointment Rate]), NULL, [Appointment Rate] - {{appointmentGoal}})', 'All Representatives'), 'WiperRates'),
    inMemory(filter('Scorecard', 'All Representatives', '[Appointment Opportunities] >= {{minimumOpportunities}} AND NOT ISBLANK([Appointment Rate])', '', 'Select eligible representatives'), 'RankEligible'),
    fromMemory(ranking('Scorecard', '', 'Appointment Rate desc, Appointment Opportunities desc', 'Department|Channel, Team|Team Name', 'Team Rankings', 'Rank within departments and teams'), 'RankEligible'),
    filter('Scorecard', 'Team Rankings', '[Rank] <= 3', 'Top Performers', 'Identify top performers'),
    filter('Scorecard', 'All Representatives', 'ISBLANK([Appointment Rate]) OR [Appointment Opportunities] < {{minimumOpportunities}} OR [Appointment Rate vs Goal] < 0', 'Needs Review', 'Flag gaps and below-goal results'),
    fromMemory(summary('Scorecard', '', 'Department|Channel, Team|Team Name', `Scheduled Appointments:sum:Total Appointments, Appointment Opportunities:sum:Total Opportunities, Scheduled Appointments:ratio:Weighted Appointment Rate:Appointment Opportunities, Wiper Rate:avg:Mean Rep Wiper Rate, ${aliases.id}:count:Ranked Reps`, 'Team Summary', 'Summarize eligible volumes by team'), 'RankEligible'),
    filter('Scorecard', 'All Representatives', '[Department|Channel] = "Retail"', 'Retail', 'Build Retail worksheet'),
    filter('Scorecard', 'All Representatives', '[Department|Channel] = "Referral"', 'Referral', 'Build Referral worksheet'),
    ...['All Representatives', 'Team Rankings', 'Team Summary', 'Top Performers', 'Needs Review', 'Retail', 'Referral'].map((sheet) => formatHeader('Scorecard', sheet, `Style ${sheet}`)),
    ...['All Representatives', 'Team Rankings', 'Retail', 'Referral'].flatMap((sheet) => [
      formatPercent('Scorecard', sheet, 'Appointment Rate'),
      formatPercent('Scorecard', sheet, 'Wiper Rate'),
    ]),
    formatPercent('Scorecard', 'Team Summary', 'Weighted Appointment Rate'),
    formatPercent('Scorecard', 'Team Summary', 'Mean Rep Wiper Rate'),
    step('find-position', 'Check for eligible team data', { book: 'Scorecard', sheet: 'Team Summary', mode: 'last-used', scope: 'used', store: 'teamSummaryEnd' }, 'Format reports'),
    step('if', 'Add a chart when the team summary has records', { condition: 'teamSummaryEndRow > 1' }, 'Format reports'),
    addChart('Scorecard', 'Team Summary', 'Appointment rate by team', 'B2:B', 'E2:E', 'I2', 'Weighted Appointment Rate'),
    step('end-if', 'Finish conditional chart', {}, 'Format reports'),
    review('Scorecard', 'Appointment Match Audit', 'Review appointment matches', 'Check unmatched employee IDs and any ambiguous matches from the appointment workbook.'),
    review('Scorecard', 'Wiper Match Audit', 'Review wiper matches', 'Check unmatched employee IDs and any ambiguous matches from the wiper workbook.'),
    review('Scorecard', 'Needs Review', 'Review gaps and below-goal results', 'Check records with missing source counts, low opportunities, or performance below goal. The complete scorecard preserves all roster records.'),
    groupBooks('Scorecard', 'All Representatives', 'Supervisor|Manager|Team Lead', '{{reportingDate}} Supervisor - ', 'Representative Results'),
    exportBook('Scorecard', 'Representative Scorecard - {{reportingDate}}.xlsx'),
    step('display-results', 'Review generated reports', { title: 'Scorecard complete', message: 'The scorecard contains all representatives, eligibility results, team ranks, a summary, and Retail and Referral sheets.' }, 'Review and export'),
  ], ['Retail', 'Referral', 'Employee matching', 'Ranking']);

const nameMatcher = template('employee-name-matcher', 'Employee name matcher',
  'Add team, department, and supervisor information to a report by matching employee names. Review ambiguous matches during the run.', 'Matching', [
    inputPerformance(),
    roster,
    join('Match names to the roster', 'Performance', '', 'Roster', { leftKeys: aliases.name, rightKeys: aliases.name, columns: repColumns, match: 'name', outputSheet: 'Matched Employees' }),
    review('Performance', 'Matched Employees'),
    exportBook('Performance', 'Employee Name Match.xlsx'),
  ], ['Roster', 'Names']);

const performanceRank = template('performance-ranking', 'Performance ranking generator',
  'Rank representatives within each team by appointment rate, using opportunity volume as the secondary metric.', 'Scorecards', [
    inputPerformance(),
    ranking('Performance', '', 'Appointment Rate desc, Opportunities desc', 'Team', 'Team Rankings'),
    review('Performance', 'Team Rankings'),
    exportBook('Performance', 'Performance Rankings.xlsx'),
  ], ['Ranking', 'Teams']);

const supervisorReports = template('supervisor-reports', 'Supervisor report generator',
  'Create an individual workbook for every supervisor from a report with a Supervisor column.', 'Reporting', [
    inputPerformance(),
    groupBooks('Performance', '', 'Supervisor', 'Team Scorecard', 'Team Results'),
  ], ['Supervisor', 'Split']);

function periodInputs() {
  return [
    inputTable('Current', 'Upload current report', 'Include Employee ID and Appointment Rate.'),
    inputTable('Prior', 'Upload prior report', 'Include Employee ID and Appointment Rate for the previous period.'),
    join('Match the prior-period appointment rate', 'Current', '', 'Prior', { columns: 'Appointment Rate|Cash Appointment Rate=>Previous Rate', outputSheet: 'Period Match' }),
  ];
}

const monthlyCompare = template('monthly-comparison', 'Monthly comparison',
  'Compare current and prior appointment rates by employee ID. Missing prior rates remain empty.', 'Analytics', [
    ...periodInputs(),
    step('period-change', 'Calculate percentage-point change', { book: 'Current', sheet: 'Period Match', current: 'Appointment Rate|Cash Appointment Rate', previous: 'Previous Rate', result: 'Rate Change', mode: 'difference', outputSheet: 'Monthly Comparison' }, 'Analyze'),
    review('Current', 'Monthly Comparison'),
    exportBook('Current', 'Monthly Comparison.xlsx'),
  ], ['Time period', 'Change']);

const duplicateCleaner = template('duplicate-cleaner', 'Duplicate record cleaner',
  'Keep the first record for each employee ID. Review the cleaned table before downloading.', 'Cleaning', [
    inputTable('Employees', 'Upload employee records', 'Include an employee identifier.'),
    step('dedupe-table', 'Remove duplicate employee IDs', { book: 'Employees', keys: aliases.id, keep: 'first', outputSheet: 'Unique Employees' }, 'Clean'),
    review('Employees', 'Unique Employees'),
    exportBook('Employees', 'Employee Records - Deduplicated.xlsx'),
  ], ['Duplicates']);

const lookup = template('lookup', 'Multi-column lookup',
  'Pull selected fields from a second workbook by employee ID. Edit the field list to reuse this lookup for other reports.', 'Matching', [
    inputTable('Primary', 'Upload primary workbook', 'Include Employee ID and the fields you want to keep.'),
    roster,
    join('Look up department, team, and supervisor', 'Primary', '', 'Roster', { columns: 'Department|Channel=>Roster Department, Team|Team Name=>Roster Team, Supervisor|Manager=>Roster Supervisor', outputSheet: 'Lookup Results' }),
    exportBook('Primary', 'Roster Lookup.xlsx'),
  ], ['Lookup', 'Join']);

const missingEmployee = template('missing-employees', 'Missing employee finder',
  'List roster employees who are absent from a performance report using employee IDs.', 'Matching', [
    roster,
    inputPerformance(),
    join('Find roster IDs missing from performance data', 'Roster', '', 'Performance', { joinType: 'anti', outputSheet: 'Missing Employees' }),
    review('Roster', 'Missing Employees'),
    exportBook('Roster', 'Missing Employees.xlsx'),
  ], ['Coverage', 'Anti join']);

const masterUpdater = template('master-workbook', 'Master workbook updater',
  'Append new records to an existing workbook by matching column headers. The original upload stays separate.', 'Workbooks', [
    inputTable('Master', 'Upload master workbook', 'Include the current master records.'),
    inputTable('New Records', 'Upload new records', 'Use the same column headers as the master report. Column order can differ.'),
    join('Append records to a new sheet', 'Master', '', 'New Records', { leftKeys: '', rightKeys: '', joinType: 'append', outputSheet: 'Updated Records' }),
    review('Master', 'Updated Records'),
    exportBook('Master', 'Master Workbook - Updated.xlsx'),
  ], ['Append', 'Master data']);

const goalComparison = template('goal-comparison', 'Appointment-rate goal comparison',
  'Calculate each representative’s gap to a shared appointment-rate goal and identify records below target.', 'Scorecards', [
    inputPerformance(),
    step('enter-number', 'Enter appointment-rate goal', { variable: 'goal', title: 'Appointment-rate goal', message: 'Enter the goal as a decimal. Enter 0.75 for 75%.', value: 0.75, minimum: 0, maximum: 1 }, 'Inputs'),
    field('Performance', '', 'Gap to Goal', 'IF(ISBLANK([Appointment Rate]), NULL, [Appointment Rate] - {{goal}})', 'Goal Results'),
    filter('Performance', 'Goal Results', 'NOT ISBLANK([Gap to Goal]) AND [Gap to Goal] < 0', 'Below Goal'),
    review('Performance', 'Below Goal'),
    exportBook('Performance', 'Appointment Goal Comparison.xlsx'),
  ], ['Goals', 'Appointments']);

const weightedRanking = template('weighted-ranking', 'Weighted performance ranking',
  'Combine appointment rate and wiper rate using editable weights, then rank records within teams.', 'Scorecards', [
    inputPerformance(),
    step('enter-number', 'Set appointment-rate weight', { variable: 'appointmentWeight', title: 'Appointment weight', message: 'Enter a share from 0 to 1. Wiper Rate receives the remaining weight.', value: 0.7, minimum: 0, maximum: 1 }, 'Inputs'),
    field('Performance', '', 'Composite Score', 'IF(ISBLANK([Appointment Rate]) OR ISBLANK([Wiper Rate]), NULL, [Appointment Rate] * {{appointmentWeight}} + [Wiper Rate] * (1 - {{appointmentWeight}}))', 'Weighted Scores'),
    ranking('Performance', 'Weighted Scores', 'Composite Score desc, Appointment Rate desc', 'Team', 'Weighted Rankings'),
    exportBook('Performance', 'Weighted Performance Rankings.xlsx'),
  ], ['Composite', 'Ranking']);

const attendance = template('attendance-summary', 'Attendance summary',
  'Total missed and scheduled hours and calculate each team’s weighted attendance rate.', 'Analytics', [
    inputTable('Attendance', 'Upload attendance records', 'Include Team, Scheduled Hours, and Missed Hours.'),
    summary('Attendance', '', 'Team', 'Scheduled Hours:sum:Scheduled Total, Missed Hours:sum:Missed Total', 'Attendance Totals'),
    field('Attendance', 'Attendance Totals', 'Attendance Rate', 'IF([Scheduled Total] > 0, 1 - [Missed Total] / [Scheduled Total], NULL)', 'Team Attendance'),
    exportBook('Attendance', 'Team Attendance Summary.xlsx'),
  ], ['Attendance', 'Grouping']);

const dataQuality = template('quality-audit', 'Data quality audit',
  'Check representative records for missing key fields, nonnumeric opportunity counts, and duplicate employee IDs.', 'Validation', [
    inputPerformance(),
    step('audit-table', 'Audit performance data', { book: 'Performance', required: 'Employee ID, Team', numericColumns: 'Opportunities', uniqueKeys: 'Employee ID', outputSheet: 'Audit Findings' }, 'Analyze'),
    review('Performance', 'Audit Findings', 'Review data quality findings'),
    exportBook('Performance', 'Performance Data Quality Audit.xlsx'),
  ], ['Audit', 'Duplicates']);

const individualReports = template('employee-reports', 'Individual workbook generator',
  'Prepare a separate workbook for each employee ID. Use this on a small dataset before running it on a large roster.', 'Reporting', [
    inputPerformance(),
    groupBooks('Performance', '', 'Employee ID', 'Employee Results', 'Performance'),
  ], ['Split', 'Individual reports']);

const trend = template('trend-analysis', 'Period trend analysis',
  'Calculate the relative change from a prior report and sort representatives by improvement within each team.', 'Analytics', [
    ...periodInputs(),
    step('period-change', 'Calculate relative rate change', { book: 'Current', sheet: 'Period Match', current: 'Appointment Rate|Cash Appointment Rate', previous: 'Previous Rate', result: 'Relative Change', mode: 'percent', outputSheet: 'Rate Change' }, 'Analyze'),
    ranking('Current', 'Rate Change', 'Relative Change desc', 'Team', 'Improvement Ranking'),
    exportBook('Current', 'Performance Trend Analysis.xlsx'),
  ], ['Trend', 'Ranking']);

const pivot = template('pivot-report', 'Team performance pivot table',
  'Generate a summary grid with teams as rows and departments as columns, using total appointment volume.', 'Analytics', [
    inputTable('Performance', 'Upload performance data', 'Include Team, Department, and Appointments.'),
    step('pivot', 'Pivot appointment totals by department', { book: 'Performance', groups: 'Team', pivotColumn: 'Department', measures: 'Appointments:sum:Total Appointments', outputSheet: 'Team Pivot' }, 'Analyze'),
    review('Performance', 'Team Pivot'),
    exportBook('Performance', 'Team Appointment Pivot.xlsx'),
  ], ['Pivot-style summary', 'Appointments']);

const formulas = template('formula-range', 'Formula fill in an explicit range',
  'Write Excel formulas into C2:C100 using an adjustable range and relative references. Blank inputs in B produce empty results.', 'Formulas', [
    inputTable('Report', 'Upload a workbook to fill', 'Use a worksheet with source numbers in column B and an empty destination in column C. Edit the scope, range, formula, or worksheet in the editor.'),
    step('formula.apply', 'Fill the selected range', {
      book: 'Report', sheet: '', scope: 'range', target: 'C2:C100', eligible: 'blank',
      formula: '=IF(B2="","",B2*1.05)', anchor: 'C2', relative: true,
      allowOverwrite: false, mode: 'excel', includeFormulaResults: false,
    }, 'Calculate'),
    exportBook('Report', 'Report - Formula Fill.xlsx'),
  ], ['Formula targeting', 'Relative references']);

const formulaNumeric = template('formula-column-numbers', 'Apply a formula to populated numeric cells',
  'Increase numeric cells in column B by 5% using their original values. Text, blanks, and existing formulas are skipped.', 'Formulas', [
    inputTable('Report', 'Upload the report to adjust', 'Check that the numbers you plan to replace are in column B. This flow writes over matching numeric cells in the downloadable copy.'),
    step('formula.apply', 'Apply the adjustment to numeric cells', {
      book: 'Report', sheet: '', scope: 'column', target: 'B', eligible: 'number',
      formula: '={value}*1.05', anchor: '', relative: false,
      allowOverwrite: true, mode: 'cached', includeFormulaResults: false,
    }, 'Calculate'),
    exportBook('Report', 'Report - Numeric Adjustment.xlsx'),
  ], ['Formula targeting', 'Populated cells']);

const merger = template('merge-workbooks', 'Universal workbook merger',
  'Copy every worksheet from a selection of workbooks into one downloadable Excel file.', 'Workbooks', [
    step('request-files', 'Upload workbooks to combine', { alias: 'uploadedBooks', title: 'Workbooks to combine', message: 'Select the workbooks to combine. The combined workbook keeps the original worksheet names and adds suffixes for duplicates.', optional: false }, 'Inputs'),
    step('combine-workbooks', 'Copy the worksheets into one workbook', { sources: '{{uploadedBooks}}', alias: 'Merged' }, 'Combine'),
    exportBook('Merged', 'Combined Workbook.xlsx'),
  ], ['Multiple files', 'Worksheets']);

const batchCsv = template('batch-sheet-csv', 'Export every worksheet as CSV',
  'Loop through uploaded workbooks and export each worksheet as a separate CSV with its worksheet name in the filename.', 'Workbooks', [
    step('request-files', 'Upload workbooks to convert', { alias: 'uploadedBooks', title: 'Workbooks to convert', message: 'Select the workbooks whose worksheets you want as CSV files.', optional: false }, 'Inputs'),
    step('for-each', 'Process each uploaded workbook', { source: 'list', items: '{{uploadedBooks}}', variable: 'inputBook' }, 'Convert'),
    step('for-each', 'Process each source worksheet', { source: 'worksheets', book: '{{inputBook}}', variable: 'inputSheet' }, 'Convert'),
    step('export-workbook', 'Prepare the worksheet CSV', { book: '{{inputBook}}', sheet: '{{inputSheet}}', format: 'csv', name: 'Workbook {{inputBook_index}} - {{inputSheet}}.csv', safeCSV: true }, 'Convert'),
    step('end-for-each', 'Finish source worksheets', {}, 'Convert'),
    step('end-for-each', 'Finish uploaded workbooks', {}, 'Convert'),
  ], ['CSV', 'Loops']);

const multiSheet = template('consolidate-sheets', 'Multi-sheet consolidator',
  'Stack identically structured worksheets into one worksheet and keep a single header row.', 'Workbooks', [
    upload('Source', 'Upload a multi-sheet workbook', 'Use sheets with the same columns in the same order. Change the worksheet selector in the editor to include specific sheets.'),
    step('consolidate-worksheets', 'Consolidate matching worksheets', { book: 'Source', sheet: '*', destinationBook: 'Source', name: 'Consolidated', headerRow: 1 }, 'Combine'),
    formatHeader('Source', 'Consolidated'),
    review('Source', 'Consolidated'),
    exportBook('Source', 'Consolidated Worksheets.xlsx'),
  ], ['Append', 'Worksheets']);

const formatter = template('format-workbook', 'Workbook formatter',
  'Style the first worksheet’s header, freeze it, and enable filtering for the populated range.', 'Reporting', [
    upload('Report', 'Upload workbook to format', 'Use a first worksheet with headers on row 1. The template applies a deep green fill and white text to the header.'),
    formatHeader('Report', ''),
    exportBook('Report', 'Formatted Report.xlsx'),
  ], ['Header styling', 'Freeze panes', 'Auto-filter']);

const chartReport = template('chart-report', 'Workbook chart generator',
  'Build a native Excel column chart from a worksheet with labels in column A and numeric values in column B.', 'Reporting', [
    upload('Report', 'Upload chart data', 'Place the category headers on row 1, labels in column A, and numbers in column B. Give every category one numeric value.'),
    formatHeader('Report', ''),
    addChart('Report', '', 'Results by category', 'A2:A', 'B2:B', 'D2', 'Results'),
    exportBook('Report', 'Report - Excel Chart.xlsx'),
  ], ['Chart', 'Dashboard']);

const tableFromLabel = template('table-from-label', 'Create a table next to a label',
  'Find Team Results in column A, turn the two columns beside it into an Excel table, and stop at the first blank in the left table column.', 'Workbooks', [
    upload('Report', 'Upload a workbook with a section label', 'Use a worksheet with Team Results in column A and the two table headers immediately to its right. Change the wording or layout in the table step.'),
    step('native-table', 'Create the table beside Team Results', {
      book: 'Report', sheet: '', name: 'TeamResults',
      rangePicker: {
        mode: 'find', anchor: 'cell-text', text: 'Team Results', searchRange: 'A:A', match: 'contains',
        columnOffset: 1, rowOffset: 0, width: 2, widthMode: 'fixed', heightMode: 'first-column-blank',
      },
    }, 'Create table'),
    exportBook('Report', 'Report - Team Results.xlsx'),
  ], ['Excel table', 'Find wording', 'Stop at blank']);

const filteredScoreFormulas = template('filter-score-formulas', 'Apply a formula to included scores',
  'Increase numeric scores by 5% and leave rows marked TRUE in the Exclude column as entered.', 'Formulas', [
    upload('Report', 'Upload a workbook with scores and exclusions', 'Use an XLSX report with Score in column B and an Exclude header on row 1. Set Exclude to the Excel Boolean TRUE for rows to skip.'),
    step('formula.apply', 'Increase the selected scores by 5%', {
      book: 'Report', sheet: '', scope: 'range', eligible: 'all',
      formula: '={value}*1.05', relative: false, allowOverwrite: true, mode: 'cached',
      rangePicker: {
        mode: 'find', anchor: 'fixed-cell', cell: 'B2', widthMode: 'fixed', width: 1, heightMode: 'used-edge',
        includeRules: [{ source: 'cell', operator: 'is-number' }],
        excludeRules: [{ source: 'column', operator: 'is-true', column: 'Exclude' }],
        headerRow: 1,
      },
    }, 'Update scores'),
    exportBook('Report', 'Report - Adjusted Scores.xlsx'),
  ], ['Formula targeting', 'Include rules', 'Exclude rules']);

const weeklyVolume = [
  ['Consumer Appointments', 'Cash Appointments'],
  ['Consumer Opportunities', 'Cash Opportunities'],
  ['Referral Appointments'],
  ['Referral Opportunities'],
  ['Wiper Count', 'Retail Wipers Sold'],
  ['Wiper Jobs', 'Retail Wiper Jobs'],
  ['Wipers Accepted', 'Referral Wipers Accepted'],
  ['Wipers Asked', 'Referral Wipers Asked'],
];
const weeklyMetrics = [
  ['Cash Appointment Rate', 'Retail', 'Consumer Appointments', 'Consumer Opportunities', 20],
  ['Referral Appointment Rate', 'Referral', 'Referral Appointments', 'Referral Opportunities', 20],
  ['Retail Wiper Rate', 'Retail', 'Wiper Count', 'Wiper Jobs', 1],
  ['Referral Wiper Rate', 'Referral', 'Wipers Accepted', 'Wipers Asked', 1],
].map(([name, population, numerator, denominator, minimum]) => ({
  name, population, type: 'rate', numerator, denominator, minimum, direction: 'desc', ties: 'dense',
}));
const repIdentity = [
  { source: aliases.id, name: 'Rep ID', type: 'text', optional: true },
  { source: aliases.name, name: 'Rep Name', type: 'text', optional: true },
];

const weeklyRepScorecard = template('weekly-rep-scorecard', 'Weekly rep scorecard by supervisor',
  'Prepare a weekly performance file and roster, match reps by ID or name, calculate and rank Retail and Referral KPIs, and export a workbook per supervisor.', 'Scorecards', [
    step('enter-date', 'Set the week ending date', {
      variable: 'weekEnding', title: 'Week ending date', message: 'The report filenames will include this date.',
    }, 'Prepare inputs'),
    upload('Weekly', 'Upload weekly performance', 'Use a Retail Weekly, Referral Weekly, or combined export with rep IDs or names and raw KPI counts. Title rows, repeated headers, and totals are skipped.', 'Prepare inputs'),
    step('prepare-report', 'Standardize weekly performance columns', {
      book: 'Weekly', headerRow: 0, outputData: 'WeeklyPerformance', keepOtherColumns: false,
      excludeTotals: true, excludeFooters: true, skipRepeated: true,
      columns: [...repIdentity, ...weeklyVolume.map(([name, ...alternate]) => ({
        source: [name, ...alternate].join('|'), name, type: 'number', optional: true,
      }))],
    }, 'Prepare inputs'),
    upload('Roster', 'Upload weekly roster', 'Include rep IDs or names, Retail or Referral in the population column, team, and supervisor.', 'Prepare inputs'),
    step('prepare-report', 'Standardize roster columns', {
      book: 'Roster', headerRow: 0, outputData: 'WeeklyRoster', keepOtherColumns: false,
      excludeTotals: true, excludeFooters: true, skipRepeated: true,
      columns: [...repIdentity,
        { source: `Population|${aliases.department}`, name: 'Population', type: 'text' },
        { source: aliases.team, name: 'Team', type: 'text' },
        { source: aliases.supervisor, name: 'Supervisor', type: 'text' },
      ],
    }, 'Prepare inputs'),
    step('match-bring-columns', 'Add population, team, and supervisor from the roster', {
      sourceData: 'WeeklyPerformance', rightData: 'WeeklyRoster', outputData: 'ScorecardRosterMatch',
      matchRules: [
        { left: 'Rep ID', right: 'Rep ID', mode: 'case' },
        { left: 'Rep Name', right: 'Rep Name', mode: 'name' },
      ],
      fields: ['Population', 'Team', 'Supervisor'].map(source => ({ source, name: source })),
      auditData: 'WeeklyRosterReview', matchStatus: 'Roster Match', review: true,
    }, 'Match roster'),
    step('calculate-rank', 'Calculate and rank weekly KPIs within teams', {
      sourceData: 'ScorecardRosterMatch', outputData: 'RankedWeeklyScorecard', teamOutputData: 'WeeklyTeamRates',
      groups: 'Team', population: 'Population', metrics: weeklyMetrics, includeTeam: true,
    }, 'Calculate metrics'),
    step('export-report-package', 'Package the supervisor scorecards', {
      sourceData: 'RankedWeeklyScorecard', groups: 'Supervisor', format: 'zip', layout: 'scorecard',
      outputSheet: 'Scorecard', filename: 'Weekly Rep Scorecard - {group} - {{weekEnding}}', zipName: 'Weekly Rep Scorecards - {{weekEnding}}',
      columns: [
        'Rep ID', 'Rep Name', 'Population', 'Team', 'Supervisor', 'Roster Match',
        ...weeklyMetrics.flatMap(({ name }) => [name, `${name} Rank`, `${name} Team`]),
      ],
      formats: weeklyMetrics.flatMap(({ name }) => [{ column: name, format: '0.0%' }, { column: `${name} Team`, format: '0.0%' }]),
    }, 'Export scorecards'),
  ], ['Weekly report', 'Roster', 'Rank', 'Supervisor reports']);

const dynamicAppend = template('append-first-open-row', 'Append after the last populated row',
  'Find the first row below an occupied range, then paste data from a second file into that location.', 'Workbooks', [
    upload('Master', 'Upload the destination workbook', 'Use the first worksheet for the destination. The workflow starts the paste on column A in the first row below the populated data.'),
    step('find-position', 'Find the first row after the data', { book: 'Master', sheet: '', mode: 'next-row', scope: '1:1048576', store: 'firstOpenRow' }, 'Locate destination'),
    upload('NewRows', 'Upload the rows to append', 'Use the first worksheet with headers on row 1 and data starting on row 2. Keep the same column order as the destination.', 'Append'),
    step('find-position', 'Find the last populated source cell', { book: 'NewRows', sheet: '', mode: 'last-used', scope: 'used', store: 'sourceEnd' }, 'Append'),
    step('if', 'Continue if the source contains data rows', { condition: 'sourceEndRow > 1' }, 'Append'),
    step('find-position', 'Find the rightmost source column', { book: 'NewRows', sheet: '', mode: 'next-column', columnOffset: -1, scope: 'used', store: 'sourceRight' }, 'Append'),
    step('copy-range', 'Append source values', { book: 'NewRows', sheet: '', range: 'A2:{{sourceRightColumnLetter}}{{sourceEndRow}}', destinationBook: 'Master', destinationSheet: '', destination: '{{firstOpenRow}}', paste: 'values', overwrite: false }, 'Append'),
    step('end-if', 'Finish conditional append', {}, 'Append'),
    exportBook('Master', 'Master Workbook - Appended.xlsx'),
  ], ['Dynamic position', 'Open row']);

const dynamicColumns = template('append-first-open-column', 'Paste columns to the right of the existing data',
  'Find a secure paste location immediately after the rightmost populated column, then copy the incoming workbook’s populated range.', 'Workbooks', [
    upload('Master', 'Upload the destination workbook', 'Use the first worksheet for the destination. The workflow pastes at the top of the first open column.'),
    step('find-position', 'Find the first column after the data', { book: 'Master', sheet: '', mode: 'next-column', scope: 'A:XFD', store: 'firstOpenColumn' }, 'Locate destination'),
    upload('NewColumns', 'Upload the columns to paste', 'Use the first worksheet for the incoming columns. Keep the rows in the same order as the destination.', 'Append'),
    step('copy-range', 'Paste source columns', { book: 'NewColumns', sheet: '', range: 'used', destinationBook: 'Master', destinationSheet: '', destination: '{{firstOpenColumn}}', paste: 'values', overwrite: false }, 'Append'),
    exportBook('Master', 'Master Workbook - Extra Columns.xlsx'),
  ], ['Dynamic position', 'Open column']);

const columnMapping = template('column-mapping', 'Column mapping tool',
  'Recognize common header alternatives and produce a consistently ordered table with standardized names.', 'Cleaning', [
    inputTable('Source', 'Upload a roster', 'Include an employee ID, employee name, team, and supervisor. The flow supports common equivalent headers.'),
    step('select-table-columns', 'Select and standardize roster columns', {
      book: 'Source',
      columns: `${aliases.id}=>Employee ID, ${aliases.name}=>Employee Name, ${aliases.team}=>Team, ${aliases.supervisor}=>Supervisor`,
      outputSheet: 'Standardized Roster',
    }, 'Clean'),
    formatHeader('Source', 'Standardized Roster'),
    review('Source', 'Standardized Roster'),
    exportBook('Source', 'Standardized Roster.xlsx'),
  ], ['Header aliases', 'Roster']);

const formulaText = template('formula-text-cells', 'Apply a formula to populated text cells',
  'Trim and uppercase text in A2:D20. Edit the formula scope to target a row, a column, or an explicit range.', 'Formulas', [
    inputTable('Report', 'Upload workbook to standardize', 'Check that A2:D20 contains the text you plan to clean. Matching text cells are replaced by formula results in the downloadable copy.'),
    step('formula.apply', 'Clean text in the selected range', {
      book: 'Report', sheet: '', scope: 'range', target: 'A2:D20', eligible: 'text',
      formula: '=UPPER(TRIM({value}))', anchor: '', relative: false,
      allowOverwrite: true, mode: 'values', includeFormulaResults: false,
    }, 'Calculate'),
    exportBook('Report', 'Report - Standardized Text.xlsx'),
  ], ['Text', 'Formula targeting']);

const formulaNewColumn = template('formula-first-open-column', 'Calculate rates in the first open column',
  'Find the next available column and fill it with an Excel formula that resolves source fields by header name.', 'Formulas', [
    inputTable('Volume', 'Upload appointment volume', 'Include numeric Appointments and Opportunities columns. Their positions can vary. Use a different header in the editor if your report uses other names.'),
    step('find-position', 'Find the last data row', { book: 'Volume', sheet: '', mode: 'last-used', scope: 'used', store: 'rateDataEnd' }, 'Locate destination'),
    step('find-position', 'Find the next open report column', { book: 'Volume', sheet: '', mode: 'next-column', scope: 'A:XFD', store: 'rateDestination' }, 'Locate destination'),
    step('set-cell', 'Name the new result column', { book: 'Volume', sheet: '', range: '{{rateDestination}}', value: 'Calculated Appointment Rate', valueType: 'text', overwrite: false }, 'Calculate'),
    step('if', 'Calculate rates when records are present', { condition: 'rateDataEndRow > 1' }, 'Calculate'),
    step('formula.apply', 'Fill only the blank destination column', {
      book: 'Volume', sheet: '', scope: 'range', target: '{{rateDestinationColumnLetter}}2:{{rateDestinationColumnLetter}}{{rateDataEndRow}}',
      eligible: 'blank', filters: [{ kind: 'column-blank', within: 'target' }], filterLogic: 'all',
      formula: '=IFERROR({header:Appointments}/{header:Opportunities},"")', anchor: '', relative: true,
      allowOverwrite: false, mode: 'cached', includeFormulaResults: false,
    }, 'Calculate'),
    step('end-if', 'Finish rate calculations', {}, 'Calculate'),
    formatPercent('Volume', '', 'Calculated Appointment Rate'),
    exportBook('Volume', 'Appointment Volume - Calculated Rates.xlsx'),
  ], ['Formula targeting', 'Open column', 'Header references']);

export const templates = [
  weeklyRepScorecard, tableFromLabel, filteredScoreFormulas, flagship, nameMatcher, performanceRank, supervisorReports, monthlyCompare, duplicateCleaner,
  lookup, missingEmployee, masterUpdater, goalComparison, weightedRanking, attendance,
  dataQuality, individualReports, trend, pivot, formulas, formulaNumeric, merger,
  multiSheet, formatter, chartReport, dynamicAppend, dynamicColumns, columnMapping, formulaText, formulaNewColumn, batchCsv,
];
