'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../apps/signal-tool/calendar.js'),X=require('../vendor/xlsx.full.min.js');
const open=()=>C.calendarEngine(X);
test('multi-sheet exports detect separate real header rows and discard malformed values only',()=>{
 const c=open(),memo=[['Export'],['Periods'],['Text','03/04/2023 - 03/26/2023'],[]];
 const a=c.inspect([...memo,['Week (Document Date)','Rate','Calls'],['2023-02-26',.1,10],['2023-03-05',.2,11],['bad',.3,1],['2023-03-12','bad',12]],'unusual name','A');
 const b=c.inspect([['Title'],['Date','Other'],['2023-03-05',3],['2023-03-12',4]],'unusual name','B');
 assert.equal(a.h,4);assert.equal(b.h,1);assert.equal(a.fields[0].u,'%');
 const d=c.build([0,1]);assert.equal(d.rows[0].partial,true);assert.equal(d.rows[1].partial,false);
 assert.equal(d.rows[2].v[1],12);assert.equal(d.rows[2].v[2],4);assert.ok(!Number.isFinite(d.rows[2].v[0]));
 assert(d.notes.some(s=>s.includes('nonnumeric')));assert(d.notes.some(s=>s.includes('without a usable date')));
});
test('CSV dates retain their calendar day, daily values support sums, weighted means, exclusions and last observation',()=>{
 const c=open(),p=c.load(Buffer.from('Date,Calls,Cash Rate,Volume,Snapshot\n2024-12-29,4,20%,10,1\n2024-12-29,6,35%,20,5\n2025-01-04,3,60%,30,3'),'events.csv')[0];
 assert.equal(p.from,'2024-12-29');assert(p.daily);assert.equal(p.estimated,1);
 c.describe(0,{agg:{2:'weighted',3:'skip',4:'last'},weights:{2:'3'}});
 const d=c.build([0]);assert.equal(d.rows.length,1);assert.equal(d.rows[0].partial,false);
 assert.deepEqual(d.rows[0].v,[13,.45,3]);
});
test('dates across columns and long data can be joined on reporting week',()=>{
 const c=open();
 const a=c.inspect([['Metric','2026-01-04','2026-01-11','2026-01-18'],['Calls',8,9,10],['Appointment Rate',.3,.4,.5]],'X','Wide');
 const b=c.inspect([['Week','Metric','Value'],['2026-01-04','X',1],['2026-01-04','Y',2],['2026-01-11','X',3],['2026-01-11','Y',4]],'X','Long');
 assert.equal(a.layout,'wide');assert.equal(b.layout,'long');
 const d=c.build([0,1]);assert.deepEqual(d.rows[1].v,[9,.4,3,4]);
});
test('bad sheets and missing weights do not stop the remaining measures',()=>{
 const c=open();
 c.inspect([['Title'],['Not data']],'X','bad');
 c.inspect([['Week','Calls','Rate'],['2025-01-05',12,.75],['2025-01-12',8,.8]],'X','A');
 c.describe(1,{agg:{2:'weighted'}});
 c.inspect([['Week','Appointments'],['2025-01-06',6],['2025-01-13',4]],'X','B');
 const d=c.build([0,1,2]);assert.deepEqual(d.rows[0].v,[12,6]);assert.equal(d.rows.length,2);
 assert(d.notes.some(n=>n.includes('aligned')));assert(d.notes.some(n=>n.includes('weight')));
});
test('ISO weeks, localized date ranges, invalid dates and week ending are handled explicitly',()=>{
 const c=open();
 assert.equal(c.parseDay('2026-W02'),c.parseDay('2026-01-05'));assert.equal(c.parseDay('2026-W54'),null);
 assert.equal(c.parseDay('Week of 1/4/26'),c.parseDay('2026-01-04'));assert.equal(c.parseDay('2/29/2025'),null);
 const p=c.inspect([['Week Ending','Score'],['2026-01-10',4],['2026-01-17',8]],'A','B');
 assert(p.end);assert.equal(c.build([0]).rows[0].label,'2026-01-04');
});
