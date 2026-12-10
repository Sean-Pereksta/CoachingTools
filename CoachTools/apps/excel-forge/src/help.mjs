export const helpTopics = [
  {
    id: 'saved-data',
    title: 'Pull saved CoachingTools data',
    intro: 'Open Excel Forge from CoachingTools Data Management and add Pull from saved data to a flow. Browse files and headings while editing. The action scans data rows in batches during the run.',
    sections: [
      {
        title: 'Find a representative by name',
        steps: [
          'Search for Retail Weekly, select the saved file and worksheet, and choose the name column as the match column.',
          'Choose a typed value and enter a representative name. Select the columns to return, such as Cash Appointment Rate and Consumer Opportunities.',
          'To use the result in a later step, save it to a variable such as retailStats. You can also spill the selected columns starting at a worksheet cell.',
        ],
        examples: [
          { caption: 'Read the first returned value in a later step', value: '{{retailStats.value}}' },
          { caption: 'Read all returned rows', value: '{{retailStats.rows}}' },
          { caption: 'Use the number of matches in a workflow condition', value: 'retailStats.count > 0' },
        ],
      },
      {
        title: 'Fill scores next to a roster',
        steps: [
          'Choose a worksheet range as the lookup value. Enter the workbook alias, roster worksheet, and the names range, such as A2:A100. To pull for just one roster cell, choose a cell and enter A2.',
          'Choose First match to keep the result aligned with the roster. Missing matches leave blank results. Choose All matches if each name can have several rows and you want the results to expand.',
          'Spill into the roster worksheet at D2 and leave column headers off to align with the first name on row 2. The flow checks the destination for occupied cells before writing.',
        ],
      },
      {
        title: 'List unique values across a worksheet row',
        steps: [
          'To list unique names or values in a saved column, return that column and turn on Keep only unique results. If you return multiple columns, a row is a duplicate when all its returned values match an earlier row.',
          'Set Spill direction to Across columns and enter the first destination cell, such as D5. A single return column fills across row 5. With multiple return columns, each field uses a separate worksheet row.',
          'To list unique values from one row of the saved worksheet, choose Use one source row, enter its Excel row number, and select the columns to read.',
        ],
      },
      {
        title: 'Filter by date and reuse data',
        paragraphs: [
          'Choose Date range for fixed boundaries, or Last N days for a rolling period such as the last 30 days including today. Choose the saved date column to compare against in either case.',
          'Date range accepts a start date, an end date, or both. Both limits include their boundary dates. Use a Select date range prompt earlier in the flow to choose the dates each time.',
          'To let a person enter the name at run time, add an Enter text step to collect the name and choose that variable as the lookup value.',
          'Save the result as a named dataset to use the records in compatible report actions. If an older file has no stored headings, choose Read column headers to check that file or enter its worksheet and columns directly.',
        ],
        examples: [
          { caption: 'Start date from a prompt saved as reportingPeriod', value: '{{reportingPeriod.start}}' },
          { caption: 'End date from the same prompt', value: '{{reportingPeriod.end}}' },
        ],
      },
    ],
  },
  {
    id: 'worksheet-scores',
    title: 'Add report columns and rank scores',
    intro: 'Use Add Columns from Another Report to fill in stats next to your names. Use Build Scorecard to combine and rank several metrics.',
    sections: [
      {
        title: 'Add columns from another report',
        steps: [
          'Choose the report you want to fill and its Agent Name or Agent ID column. Choose the stats sheet or a saved CoachingTools report, then pick the column with the same names or IDs.',
          'Use Copy a column to bring a stat over as it appears. Use Calculate a value to divide Cash Appointments by Consumer Opportunities and display the result as a percentage.',
          'Choose a starting column or add the columns to the right. Use Check matches to test the step and see missing names, repeat matches and unavailable calculations before writing.',
          'For weekly results, use a date column to set a date range or rolling window. Choose the latest matching row or combine matching weeks. Combined rates total the counts before dividing.',
        ],
      },
      {
        title: 'Build a scorecard on one worksheet',
        steps: [
          'Choose the main names worksheet and enter its first data cell, such as A2.',
          'Add a metric for each stat. Choose its worksheet, enter its first name cell, and enter the score column. A letter such as F starts on the same row as the first name. An address such as F5 pairs that value with the first name and pairs the following rows by position.',
          'Choose Rank the scores, Use existing ranks, or Award points by score. Choose an overall score calculation and an output worksheet or cell.',
        ],
        paragraphs: [
          'For scores at or above 85%, enter At least 85% and 10 points. For scores between 70% and 85%, enter Between with both limits and 5 points. Put the 85% rule first because it wins where the ranges overlap.',
          'For ranking points, give rank 1 a higher award and use an inclusive range such as 2 through 5 for the next award. Unmatched scores or ambiguous names stay blank. By default, the overall score stays blank when any contributing metric is missing.',
          'Use an average or sum to combine existing rank columns. Lower overall scores place higher when the calculation combines ranks.',
          'Choose Overall score column on the names worksheet to put the overall result next to the existing names. Enter the first output cell, or leave it blank to add the score on the right.',
        ],
      },
      {
        title: 'Use the individual actions',
        paragraphs: [
          'In Extract Unique Values, enter the first name cell, such as C4. To paste to Data!A1, choose Fixed cell and set the destination worksheet and cell.',
          'In Rank by a Column, choose the score column and whether the highest or lowest score places first. Ranks follow the original row order.',
          'Choose Advanced settings to work with saved ranges, additional matching rules, grouping, or ranking tie-break columns.',
        ],
      },
    ],
  },
  {
    id: 'building-paths',
    title: 'Build paths and combine flows',
    intro: 'Use the timeline to choose where a step or a copy of an existing flow goes.',
    sections: [
      {
        title: 'Build an If / Then / Else decision',
        steps: [
          'Add If / Then / Else and choose Edit rule. Use a preset for a Yes answer, missing data, a number threshold, a date window, a text match, or a list of choices.',
          'Choose the earlier answer or result to check. Fill in any values, then choose whether all or any rules must match.',
          'Use Add Step inside the first path for what happens when the rule matches. Add Else If to check more rules in order. Else handles every remaining result.',
          'Test Flow shows the path that ran and the rule that selected it.',
        ],
      },
      {
        title: 'Route a single value with a Switch',
        steps: [
          'Use Switch on a Value to pick one answer or result and create a case for each exact value you want to handle.',
          'For a multiple-choice or Yes/No question, select Create a switch from the answers to insert its cases automatically.',
          'Add the work for each case. Default runs for unmatched values. Add shared steps after the switch, such as Save the Excel File.',
        ],
      },
      {
        title: 'Add an existing flow',
        steps: [
          'Use Add an Existing Flow where you want its steps, then choose a saved flow or open a flow JSON file. You can also drag a saved flow from the Step Library to a drop area.',
          'Review any file or answer connections, then insert the copy. Open the named group to edit its steps. Use Undo to remove the whole insertion.',
        ],
      },
    ],
  },
  {
    id: 'native-counts',
    title: 'Count cells and matching rows',
    intro: 'Count steps calculate during the flow. A later step can read, sort, or rank the numeric results immediately.',
    sections: [
      {
        title: 'Count coaching types per person',
        steps: [
          'Add Count Matching Rows. Choose the summary sheet and its name column, or paste one name per line.',
          'Choose the source sheet. Enter Coach as the name column and Coaching Type as the category column if those are the headings in the log.',
          'Add a count for Appointment Rate and a second count for Call Quality. Choose a starting output column or let Forge add the counts to the right.',
          'Run the flow. Each summary row gets a separate number for each type. Names with no matches get zero.',
        ],
      },
      {
        title: 'Get one total',
        paragraphs: [
          'Use Count Cells to count numbers, filled or blank cells, distinct values, or nonempty rows in a range.',
          'Use Count If for one condition such as Status is Complete. Use Count Ifs for several conditions and choose whether all or any of them must match the same row.',
          'Choose a cell to receive the result, give the count a name to reuse it in later steps, or do both.',
        ],
      },
    ],
  },
  {
    id: 'visual-formatting',
    title: 'Format an Excel sheet',
    intro: 'Add a step from Formatting before saving the Excel file. Use XLSX to keep the formatting editable in Excel.',
    sections: [
      {
        title: 'Compare values to targets',
        paragraphs: [
          'In Apply data bars, set a fixed percentage scale so 60% fills 60% of the cell. Choose custom bounds for a measure such as 0 to 200 calls.',
          'In Apply color scale, choose fixed goal values to compare the same thresholds across different sheets. Use a gradient for gradual changes or three bands for distinct colors.',
          'Use Highlight full rows to shade a row when a column meets a text or number rule. For example, test whether Status equals Overdue.',
        ],
      },
      {
        title: 'Reuse styles and target changing columns',
        paragraphs: [
          'For supported actions, choose Choose a column by heading in Range selection, enter a heading such as Completion %, and specify the row that contains it. The step finds the column even if it moves.',
          'Use Style a Sheet to set headers, font, banded rows, column widths, and frozen rows in one step. Open Saved sheet styles to save your settings or reuse a style on another range.',
        ],
      },
      {
        title: 'Show a trend in one cell',
        paragraphs: [
          'Use Add mini trend charts (sparklines) to select a block such as B2:I20 with one period per column. Choose where to place the charts. Forge puts one chart beside each row of values.',
        ],
      },
    ],
  },
  {
    id: 'destinations',
    title: 'Choose where results go',
    intro: 'Use Place output at to select an address, find a location in the worksheet, or create a new sheet.',
    sections: [
      {
        title: 'Start in an available cell',
        paragraphs: [
          'First blank cell in column uses the first available block that fits the output, beginning at the row you select. After last populated cell appends below the data in the destination columns.',
          'First empty column uses the first available column or adjacent empty columns. After last populated column places the output beside the right edge of the existing data.',
        ],
      },
      {
        title: 'Use wording, a name, or an earlier selection',
        paragraphs: [
          'Relative to wording can find Discount Results and start two rows below it. Find matching row can look for a representative in A:A and write into column D on the matching row.',
          'Previously saved selection takes the upper-left included cell of an earlier Find Cell Range result. Create new sheet adds a worksheet and starts at A1.',
        ],
      },
      {
        title: 'Extract a unique list',
        paragraphs: [
          'In Extract Unique Values, select only the name column beneath View Discounts. Choose Fixed cell, enter Data as the destination worksheet, and enter A1. To add to the existing list on another run, choose After last populated cell and column A.',
        ],
      },
    ],
  },
  {
    id: 'ranges',
    title: 'Select cells and ranges',
    intro: 'Set a fixed address, find the range in each file, or use a selection saved by an earlier step.',
    sections: [
      {
        title: 'Enter an Excel address',
        paragraphs: [
          'Use Enter an address when the target stays in the same place. Whole columns and open-ended ranges use the last used worksheet row. Choose a blank worksheet field to use the first sheet.',
        ],
        examples: [
          { caption: 'One cell', value: 'B2' },
          { caption: 'A rectangle from B2 through D20', value: 'B2:D20' },
          { caption: 'Column D from row 2 through the last used row', value: 'D2:D' },
          { caption: 'All used rows in columns B through D', value: 'B:D' },
          { caption: 'Rows 2 and 3 across the used columns', value: '2:3' },
          { caption: 'The whole used area', value: 'used' },
          { caption: 'Separate ranges for actions that support them', value: 'B2:B6,D2:D6' },
        ],
      },
      {
        title: 'Pick a cell or rectangle from a sample',
        steps: [
          'Select Pick from a sample workbook in the action. Open a local workbook or choose a worksheet from a recent test.',
          'Click a single cell. For a rectangle, drag across the grid or select the first corner and Shift-click the opposite corner.',
          'Choose Use address to reuse those coordinates. To locate the area by its contents, choose a cell with recognizable wording and select Find by wording. Excel Forge sets the size and offsets from the sample.',
          'Adjust the search area, match behavior, and stopping rules for the next file. A Request File step still supplies the workbook when the flow runs.',
        ],
      },
      {
        title: 'Find a table beside Team Results',
        steps: [
          'Open Create Excel Table and choose Find cells when the flow runs.',
          'Start from a cell containing wording. Enter Team Results and search A:A if the label is always in column A.',
          'Set Columns to the right to 1. Leave Rows below at 0 to start on the label’s row.',
          'Choose a fixed width of 2 and stop before the first blank in the leftmost column. The first selected row supplies the table headers.',
        ],
        paragraphs: [
          'Open More range settings if the label appears more than once. Narrow the search to one section, require the entire cell to match, or choose the first or last match.',
        ],
      },
      {
        title: 'Choose where a dynamic selection stops',
        paragraphs: [
          'Start at wording, a specific cell, the first or last cell with data, or the first row or column after the data. A negative offset moves left or up.',
          'Across the sheet, use a fixed width, stop before the first blank on the starting row, or use the last used column.',
          'Down the sheet, stop before a blank in the leftmost column, a completely blank row, the first row with any blank, or a row containing end wording. You can also count a fixed number of rows or use the last used row. The end wording must appear inside the selected columns below the starting row.',
          'Under More range settings, choose whether whitespace or saved blank formula results count as blank. Numeric zero counts as data.',
        ],
      },
      {
        title: 'Include some cells and skip others',
        paragraphs: [
          'Include rules keep matching cells inside the range. Exclude rules remove cells from that selection. Within each group, choose whether all rules or any rule must match.',
          'A rule can check the selected cell, another column on its row, a nearby cell at an offset, or one fixed cell. For same-row rules, use a column header or enter #D to always check column D. Set the header row if headings start below row 1.',
          'To protect specific cells, enter their addresses under Always skip these addresses. Use Include only these addresses to restrict a wider search to one or more output columns.',
        ],
        examples: [
          { caption: 'Protect one cell and a block of cells', value: 'D2, E5:E8' },
          { caption: 'Limit edits to column D from row 2 down', value: 'D2:D' },
        ],
      },
      {
        title: 'Reuse a selection and resolve gaps',
        paragraphs: [
          'Use a standalone Find Cell Range step when two or more actions need the same selection. Give it a name in Save selection as. In a later picker, choose Use a saved selection and select that name.',
          'Formulas and compatible cleaning and formatting actions edit only the included cells. Actions that need one rectangle, such as Create Excel Table, ask you to choose an included area or enter a rectangle made entirely of included cells. You can skip the action in that prompt. An Excel table needs a header and at least one data row.',
        ],
        examples: [{ caption: 'Refer to a named selection in a compatible address field', value: '{{foundRange}}' }],
      },
    ],
  },
  {
    id: 'formulas',
    title: 'Apply formulas to the right cells',
    intro: 'Choose the cells to fill, the stopping point, and how Excel Forge should calculate the result.',
    sections: [
      {
        title: 'Fill to a known row',
        steps: [
          'In Apply Formula, choose One or more A1 ranges and enter the target address.',
          'Write the formula as it would appear in the top-left target cell. Leave Adjust relative references enabled to fill the pattern across the selection. Use $ to hold a column or row fixed.',
          'Choose Blank cells only when filling an empty result column. Enable Replace existing cell contents when making intentional edits to values already in the target.',
        ],
        examples: [
          { caption: 'Fill column D from row 2 through row 50', value: 'D2:D50' },
          { caption: 'Calculate a rate with a blank result for division errors', value: '=IFERROR(B2/C2,"")' },
          { caption: 'Divide by a goal stored in a fixed cell', value: '=B2/$H$1' },
        ],
      },
      {
        title: 'Fill a blank output column until the first missing rep',
        steps: [
          'Suppose rep IDs are in column B and formulas go in column D. Choose Find cells when the flow runs and start from the specific cell B2.',
          'Set a fixed width of 3 and stop before the first blank in the leftmost column. This lets column B determine where the data ends.',
          'Under Include and exclude cells, enter D2:D in Include only these addresses. Choose Blank cells only in the formula settings and put D2 in Formula anchor cell.',
          'Enter the formula as it should appear in D2. This fills column D while leaving the source columns available for calculating the stopping point.',
        ],
        paragraphs: [
          'Use Before a row containing specific wording to stop above a totals row. Include the column containing the label in the search width and restrict the edits to the output column.',
        ],
      },
      {
        title: 'Skip rows flagged TRUE and keep zeroes',
        steps: [
          'For scores in column B, start at B2, use one column, and choose To the last used worksheet row.',
          'Open Include and exclude cells. Add an include rule for This cell that contains a number.',
          'Add an exclude rule for Another column on the same row. Pick Exclude as the column and choose is TRUE. Set the rule header row if Exclude is below row 1.',
          'Enter the formula and enable Replace existing cell contents to update the scores in place. Zeroes are included. Rows flagged TRUE keep their existing values.',
        ],
        examples: [{ caption: 'Increase an existing score by 5 percent', value: '={value}*1.05' }],
      },
      {
        title: 'Use headers and choose a formula output',
        paragraphs: [
          'Use a header reference when source columns may move between files. Set Header row to the row with those headings. The formula also accepts {value} for the original cell value and {row}, {col}, or {cell} for its location.',
          'Write Excel formula lets Excel calculate after opening the export. Calculate locally and write values saves the calculated values. Write formula and local result saves both. The formula builder shows available examples and local support.',
        ],
        examples: [
          { caption: 'Use the current row’s appointment counts by header', value: '=IFERROR({header:Consumer Appointments}/{header:Consumer Opportunities},"")' },
        ],
      },
    ],
  },
  {
    id: 'shortcuts',
    title: 'Build recurring reports',
    intro: 'Chain report actions with named datasets so each step can reuse the previous results.',
    sections: [
      {
        title: 'Prepare input files and join the roster',
        paragraphs: [
          'Use Prepare Report to detect headers and skip repeated headings. Add the columns you want and use | between alternate names. Pick Text or ID for rep IDs with leading zeroes. Clear Keep other columns if the result should contain just the configured columns.',
          'Under Add Columns from Another Report, choose the advanced matching setup to compare Rep ID first and name second. Add Supervisor, Team, and each metric you want to bring in. Set a population column and allowed values to limit a metric to the intended reps. Review duplicate, ambiguous, and missing matches together.',
        ],
        examples: [{ caption: 'Three headings for the same ID column', value: 'Rep ID|Employee ID|Agent ID' }],
      },
      {
        title: 'Rank, compare, and review',
        paragraphs: [
          'Use Calculate & Rank to add named metrics, separate Retail and Referral, rank within teams, and set a minimum volume for each rank. For a count-based rate, the team calculation divides the summed numerator by the summed denominator.',
          'Use Compare Periods to match the current week to the prior week. Add a metric and optionally a goal or goal column. Missing results stay blank, and measured zeroes contribute to change and trend.',
          'Use Find & Review Exceptions to check required fields, duplicates, invalid values, and reference matches together. To review a Caller Name score, choose an unmatched check, add the rep ID keys, and set the scored field to Caller Name. If the reference workbook includes several scoring items, add a reference row condition to use only the Caller Name records. A score of zero is still reviewed when the reference record is missing.',
        ],
      },
      {
        title: 'Update the master and export supervisor reports',
        paragraphs: [
          'In Update Master Report, choose the master workbook and key columns. Rep ID plus Week Ending identifies a weekly record. Choose whether an incoming blank keeps or clears an existing value. The run log reports inserted, updated, unchanged, and flagged rows.',
          'In Export Report Package, group by Supervisor or Team. Set the column order, worksheet name, and number formats, then choose individual XLSX files or a ZIP. Use {group} in the filename to identify each report.',
        ],
        examples: [{ caption: 'Add the group and a workflow date to each filename', value: 'Weekly Scorecard - {group} - {{weekEnding}}' }],
      },
    ],
  },
  {
    id: 'testing',
    title: 'Test through a selected step',
    intro: 'Run a short test and inspect the workbook at the point you want to check.',
    sections: [
      {
        title: 'Check one formula or selection before exporting',
        steps: [
          'Select the formula or range step on the timeline and choose Test through selected step.',
          'Supply your test workbook when prompted. The earlier steps prepare the workbook and data for the selected step.',
          'Open the workbook inspector to check the result. For Find Cell Range, inspect the saved selection and its boundaries. For a formula, check the first eligible row, an excluded row, and the last row before the boundary.',
        ],
        paragraphs: [
          'Choose Pause after this step during testing to inspect the result before continuing. Use the run log to find missing labels, empty selections, and other settings that need attention.',
        ],
      },
    ],
  },
  {
    id: 'presets',
    title: 'Save and reuse action settings',
    intro: 'Save a setup you use repeatedly, such as a Retail Weekly column mapping or a supervisor export layout.',
    sections: [
      {
        title: 'Create and apply an action preset',
        steps: [
          'Configure the action and open Action presets in its settings.',
          'Choose Save as preset and enter a name that identifies the report or workbook layout.',
          'In a later step of the same action type, select the preset and apply it. Choose to keep the current workbook and worksheet when reusing the setup on another input.',
        ],
        paragraphs: ['Use Manage presets to rename or delete saved setups. Applied settings are editable on each step.'],
      },
      {
        title: 'Reuse just an export layout',
        paragraphs: [
          'In Export Report Package, select a preset and choose Apply layout only. This reuses the worksheet name, styling, column selection, and number formats.',
        ],
      },
    ],
  },
];

const reportActions = new Set([
  'prepare-report', 'match-bring-columns', 'calculate-rank', 'update-master-report',
  'compare-periods', 'find-review-exceptions', 'export-report-package',
]);

export function helpTopicFor(actionId) {
  if (actionId === 'storage.lookup') return 'saved-data';
  if (['count-cells', 'count-if', 'count-ifs', 'count-matching-rows'].includes(actionId)) return 'native-counts';
  if (['conditional-color-scale', 'conditional-data-bar', 'conditional-row-highlight', 'sheet-style', 'add-sparklines'].includes(actionId)) return 'visual-formatting';
  if (['choose-option', 'confirm', 'if', 'else-if', 'else'].includes(actionId)) return 'building-paths';
  if (['extract-unique', 'match-bring-columns', 'rank', 'build-scorecard'].includes(actionId)) return 'worksheet-scores';
  if (actionId === 'formula.apply') return 'formulas';
  if (actionId === 'find-cell-range') return 'ranges';
  if (reportActions.has(actionId)) return 'shortcuts';
  return undefined;
}
