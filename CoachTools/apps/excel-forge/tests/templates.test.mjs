import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeFlow } from '../src/editor-storage.mjs';
import { actions, executeFlow, validateFlow } from '../src/engine.mjs';
import { templates } from '../src/templates.mjs';
import { createWorkbook, readWorkbook, writeWorkbook } from '../src/workbooks.mjs';
import { XlsxArchive } from '../src/xlsx-zip.mjs';

const template = (id) => templates.find((flow) => flow.id === `template-${id}`);
const file = (name, text) => ({ name, bytes: new TextEncoder().encode(text) });

function table(workbook, sheetName) {
  const sheet = workbook.getWorksheet(sheetName);
  assert.ok(sheet, `Missing worksheet ${sheetName}`);
  const headers = sheet.getRow(1).values.slice(1);
  const rows = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    rows.push(Object.fromEntries(headers.map((name, column) => [name, row.getCell(column + 1).value])));
  });
  return rows;
}

test('every template uses supported actions and visible, configurable fields', () => {
  const registered = new Map(actions.map((action) => [action.id, action]));
  assert.ok(templates.length >= 20);
  assert.equal(new Set(templates.map((flow) => flow.id)).size, templates.length);
  for (const flow of templates) {
    assert.deepEqual(validateFlow(flow).errors, [], flow.name);
    for (const step of flow.steps) {
      const action = registered.get(step.action);
      const fields = new Set(action.fields.map((input) => input.key));
      for (const key of Object.keys(step.params)) assert.ok(fields.has(key), `${flow.name}: ${step.action}.${key} is not editable`);
    }
  }
});

test('the representative report matches renamed columns, calculates channel-specific rates, and exports supervisor reports', async () => {
  const files = {
    'Upload employee roster': file('roster.csv', [
      'Rep ID,Employee Name,Department,Team,Supervisor',
      'a1,Alice,Retail,North,Jules',
      'b2,Ben,Retail,North,Jules',
      'c3,Carly,Referral,South,Morgan',
      'd4,Diego,Referral,South,Morgan',
      'e5,Eve,Retail,North,Jules',
      'f6,Finn,Retail,North,Jules',
    ].join('\n')),
    'Upload appointment performance': file('appointments.csv', [
      'Referral Opportunities,Rep ID,Cash Appointments,Referral Appointments,Cash Opportunities',
      ',a1,60,,75',
      ',b2,19,,20',
      '20,c3,,12,',
      ',e5,0,,100',
      ',f6,4,,5',
    ].join('\n')),
    'Upload wiper performance': file('wipers.csv', [
      'Wipers Asked,Employee ID,Wiper Jobs,Wipers Accepted,Wiper Count',
      ',a1,10,,4',
      ',b2,10,,5',
      '5,c3,,4,',
      ',e5,10,,0',
      ',f6,1,,1',
    ].join('\n')),
  };
  const formValues = { 'Reporting date': '2026-12-08', 'Minimum opportunities for ranking': 20, 'Appointment-rate goal': 0.75 };
  const filePrompts = [];
  const result = await executeFlow(template('representative-scorecard'), {}, {
    prompt(request) {
      if (request.kind === 'files') {
        filePrompts.push(request.title);
        assert.ok(files[request.title], `Unexpected file request ${request.title}`);
        return [files[request.title]];
      }
      if (request.kind === 'form') {
        assert.ok(Object.hasOwn(formValues, request.title), `Unexpected form ${request.title}`);
        return { value: formValues[request.title] };
      }
      return true;
    },
  });
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(filePrompts, Object.keys(files));
  assert.equal(result.outputs.length, 3);
  const main = result.outputs.find((output) => output.name === 'Representative Scorecard - 2026-12-08.xlsx');
  assert.ok(main);
  const archive = new XlsxArchive(main.bytes);
  const chartPart = [...archive.entries.keys()].find((name) => /^xl\/charts\/chart\d+-\d+\.xml$/.test(name));
  assert.ok(chartPart, 'The scorecard workbook must contain a native chart part');
  const chartXml = await archive.text(chartPart);
  assert.match(chartXml, /<c:barChart>/);
  assert.match(chartXml, /Appointment rate by team/);
  const scorecard = await readWorkbook(main.bytes, main.name);
  const people = Object.fromEntries(table(scorecard, 'All Representatives').map((row) => [row['Rep ID'], row]));
  assert.equal(people.a1['Appointment Rate'], 0.8);
  assert.equal(people.c3['Appointment Rate'], 0.6);
  assert.equal(people.c3['Wiper Rate'], 0.8);
  assert.equal(people.e5['Appointment Rate'], 0);
  assert.equal(people.d4['Appointment Rate'], null);
  const ranks = Object.fromEntries(table(scorecard, 'Team Rankings').map((row) => [row['Rep ID'], row.Rank]));
  assert.deepEqual(ranks, { b2: 1, a1: 2, e5: 3, c3: 1 });
  assert.deepEqual(table(scorecard, 'Appointment Match Audit').map((row) => row['Source key']), ['d4']);
  const north = table(scorecard, 'Team Summary').find((row) => row.Team === 'North');
  assert.equal(north['Weighted Appointment Rate'], 79 / 195);
});

test('the weekly workflow prepares messy exports, falls back to names, and exports formatted supervisor workbooks', async () => {
  const files = {
    'Upload weekly performance': file('weekly.csv', [
      'Week Ending 2026-12-05',
      '',
      'Agent ID,Agent Name,Cash Appointments,Cash Opportunities,Referral Appointments,Referral Opportunities',
      '0001,Alice Kim,60,100,,',
      ',Ben Moss,10,20,,',
      'Agent ID,Agent Name,Cash Appointments,Cash Opportunities,Referral Appointments,Referral Opportunities',
      '0003,Carly Lan,,,0,25',
      '0004,Drew Park,,,,20',
      'Grand Total,,70,120,0,45',
      'Generated by Excel Forge sample',
    ].join('\n')),
    'Upload weekly roster': file('roster.csv', [
      'Rep Roster',
      'Rep ID,Employee Name,Channel,Team Name,Manager',
      '0001,Alice Kim,Retail,North,Jules',
      '0002,"Moss, Ben",Retail,North,Jules',
      '0003,Carly Lan,Referral,South,Morgan',
      '0004,Drew Park,Referral,South,Morgan',
    ].join('\n')),
  };
  const prompts = [];
  const flow = template('weekly-rep-scorecard');
  const exportedFlow = normalizeFlow(JSON.parse(JSON.stringify({ flow })), { importFlow: true });
  const result = await executeFlow(exportedFlow, {}, {
    prompt(request) {
      prompts.push(request.title);
      if (request.kind === 'files') return [files[request.title]];
      if (request.kind === 'form') return { value: '2026-12-05' };
      throw new Error(`Unexpected review: ${request.title}`);
    },
  });
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(prompts, ['Week ending date', ...Object.keys(files)]);
  assert.deepEqual(result.outputs.map(output => output.name), ['Weekly Rep Scorecards - 2026-12-05.zip']);
  const archive = new XlsxArchive(result.outputs[0].bytes);
  const workbookNames = [...archive.entries.keys()];
  assert.deepEqual(workbookNames, ['Weekly Rep Scorecard - Jules - 2026-12-05.xlsx', 'Weekly Rep Scorecard - Morgan - 2026-12-05.xlsx']);
  const [jules, morgan] = await Promise.all(workbookNames.map(async name => readWorkbook(await archive.read(name), name)));
  const [alice, ben] = table(jules, 'Scorecard');
  assert.equal(alice['Rep ID'], '0001');
  assert.equal(alice['Roster Match'], 'Matched');
  assert.equal(alice['Cash Appointment Rate'], 0.6);
  assert.equal(alice['Cash Appointment Rate Rank'], 1);
  assert.equal(alice['Cash Appointment Rate Team'], 70 / 120);
  assert.equal(ben['Rep Name'], 'Ben Moss');
  assert.equal(ben['Supervisor'], 'Jules');
  assert.equal(ben['Cash Appointment Rate Rank'], 2);
  assert.equal(ben['Referral Appointment Rate'], null);
  const [carly, drew] = table(morgan, 'Scorecard');
  assert.equal(carly['Referral Appointment Rate'], 0);
  assert.equal(carly['Referral Appointment Rate Rank'], 1);
  assert.equal(drew['Referral Appointment Rate'], null);
  assert.equal(drew['Referral Appointment Rate Rank'], null);
  const sheet = morgan.getWorksheet('Scorecard');
  const rateColumn = sheet.getRow(1).values.indexOf('Referral Appointment Rate');
  assert.equal(sheet.getCell(2, rateColumn).numFmt, '0.0%');
  assert.equal(table(jules, 'Scorecard').length + table(morgan, 'Scorecard').length, 4);
});

test('the nested CSV workflow visits each worksheet and produces separate downloads', async () => {
  const result = await executeFlow(template('batch-sheet-csv'), {}, {
    prompt() {
      return [file('first.csv', 'Name,Amount\nAlice,2'), file('second.csv', 'Name,Amount\nBen,4')];
    },
  });
  assert.equal(result.status, 'completed', result.message);
  assert.deepEqual(result.outputs.map((output) => output.name), ['Workbook 1 - Data.csv', 'Workbook 2 - Data.csv']);
  const decoded = result.outputs.map((output) => new TextDecoder().decode(output.bytes));
  assert.match(decoded[0], /Alice,2/);
  assert.match(decoded[1], /Ben,4/);
});

test('the dynamic row workflow keeps wider earlier records and skips source headers', async () => {
  const result = await executeFlow(template('append-first-open-row'), {}, {
    prompt(request) {
      if (request.title === 'Upload the destination workbook') return [file('master.csv', 'Name,Team,Score\nAlice,North,5')];
      return [file('source.csv', 'Name,Team,Score\nBen,West,9\nCarly')];
    },
  });
  assert.equal(result.status, 'completed', result.message);
  const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
  assert.deepEqual(table(workbook, 'Data'), [
    { Name: 'Alice', Team: 'North', Score: 5 },
    { Name: 'Ben', Team: 'West', Score: 9 },
    { Name: 'Carly', Team: null, Score: null },
  ]);
});

test('each remaining template runs against the sample report shape and prepares an output', async (suite) => {
  const performance = file('performance.csv', [
    'Employee ID,Employee Name,Team,Department,Supervisor,Appointment Rate,Opportunities,Wiper Rate,Appointments',
    'E1,Alice,North,Retail,Jules,0.8,100,0.5,80',
    'E2,Ben,North,Referral,Jules,0.7,100,0.4,70',
  ].join('\n'));
  const roster = file('roster.csv', 'Employee ID,Agent Name,Team Name,Channel,Manager\nE1,Alice,North,Retail,Jules\nE2,Ben,North,Referral,Jules');
  const prior = file('prior.csv', 'Employee ID,Appointment Rate\nE1,0.7\nE2,0.75');
  const rawFormula = file('orders.csv', 'Employee,Amount\nAlice,2\nBen,4');
  const textFormula = file('labels.csv', 'Employee,Team\n Alice , North \n Ben , West ');
  const attendance = file('attendance.csv', 'Team,Scheduled Hours,Missed Hours\nNorth,40,2\nNorth,20,1');
  const labeledSection = file('team-results.csv', 'Intro,,\nTeam Results,Rep,Appointments\n,Alice,2\n,Bob,0\n,,Note\n,Separate Section,15');
  const scores = createWorkbook();
  scores.addWorksheet('Scores').addRows([
    ['Name', 'Score', 'Exclude'],
    ['Alice', 20, false], ['Bob', 30, true], ['Casey', 'N/A', false], ['Drew', 0, false], ['Evan', 40, false],
  ]);
  const scoreFile = { name: 'scores.xlsx', bytes: await writeWorkbook(scores) };
  const multiSheet = createWorkbook();
  multiSheet.addWorksheet('North').addRows([['Rep', 'Score'], ['Alice', 15]]);
  multiSheet.addWorksheet('West').addRows([['Rep', 'Score'], ['Ben', 20]]);
  const multitabFile = { name: 'regions.xlsx', bytes: await writeWorkbook(multiSheet) };
  const explicitFile = {
    'Upload employee roster': roster,
    'Upload a roster': roster,
    'Upload prior report': prior,
    'Upload attendance records': attendance,
    'Upload a workbook to fill': rawFormula,
    'Upload the report to adjust': rawFormula,
    'Upload workbook to standardize': textFormula,
    'Upload a multi-sheet workbook': multitabFile,
    'Upload chart data': rawFormula,
    'Upload a workbook with a section label': labeledSection,
    'Upload a workbook with scores and exclusions': scoreFile,
  };
  const testedSeparately = new Set(['weekly-rep-scorecard', 'representative-scorecard', 'batch-sheet-csv', 'append-first-open-row'].map((id) => `template-${id}`));
  for (const flow of templates.filter((flow) => !testedSeparately.has(flow.id))) {
    await suite.test(flow.name, async () => {
      const result = await executeFlow(flow, {}, {
        prompt(request) {
          if (request.kind === 'files') {
            if (request.multiple) return [performance, multitabFile];
            return [explicitFile[request.title] || performance];
          }
          if (request.kind === 'form') return { value: request.fields[0].default };
          return true;
        },
      });
      assert.equal(result.status, 'completed', result.message);
      assert.ok(result.outputs.length > 0, 'No outputs were produced');
      if (flow.id === 'template-table-from-label') {
        const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
        const worksheet = workbook.worksheets[0];
        assert.equal(worksheet.getTable('TeamResults').ref, 'B2:C4');
        assert.equal(worksheet.getCell('C4').value, 0);
        assert.equal(worksheet.getCell('B6').value, 'Separate Section');
      }
      if (flow.id === 'template-filter-score-formulas') {
        const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
        const worksheet = workbook.worksheets[0];
        assert.deepEqual(worksheet.getCell('B2').value, { formula: '20*1.05', result: 21 });
        assert.equal(worksheet.getCell('B3').value, 30);
        assert.equal(worksheet.getCell('C3').value, true);
        assert.equal(worksheet.getCell('B4').value, 'N/A');
        assert.deepEqual(worksheet.getCell('B5').value, { formula: '0*1.05', result: 0 });
        assert.deepEqual(worksheet.getCell('B6').value, { formula: '40*1.05', result: 42 });
      }
      if (flow.id === 'template-formula-range') {
        const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
        assert.equal(workbook.worksheets[0].getCell('C2').value.formula, 'IF(B2="","",B2*1.05)');
        assert.equal(workbook.worksheets[0].getCell('C3').value.formula, 'IF(B3="","",B3*1.05)');
      }
      if (flow.id === 'template-formula-column-numbers') {
        const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
        assert.equal(workbook.worksheets[0].getCell('B1').value, 'Amount');
        assert.deepEqual(workbook.worksheets[0].getCell('B2').value, { formula: '2*1.05', result: 2.1 });
      }
      if (flow.id === 'template-formula-text-cells') {
        const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
        assert.equal(workbook.worksheets[0].getCell('A2').value, 'ALICE');
        assert.equal(workbook.worksheets[0].getCell('B3').value, 'WEST');
      }
      if (flow.id === 'template-formula-first-open-column') {
        const workbook = await readWorkbook(result.outputs[0].bytes, result.outputs[0].name);
        const worksheet = workbook.worksheets[0];
        assert.equal(worksheet.getCell('J1').value, 'Calculated Appointment Rate');
        assert.equal(worksheet.getCell('J2').value.result, 0.8);
        assert.match(worksheet.getCell('J2').value.formula, /I2\/\$?G2/);
      }
    });
  }
});
