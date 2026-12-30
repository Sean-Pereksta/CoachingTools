'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const U=require('../apps/signal-tool/usage-ingest.js');
const get=(sheets)=>U.parse({SheetNames:Object.keys(sheets),Sheets:sheets},'sample.xlsx',{
 readSheet:s=>{if(s===false)throw Error('bad sheet');return s},
 metadata:r=>r[0]?.[0]==='Week'?{start:r[0][1],end:r[0][2]}:{},named:p=>!!p&&!p.includes('@')});
const rows=[['User','Volume'],['Alex North',6],['Morgan East',0]];
test('missing and unreadable sheets leave known counts usable and missing fields blank',()=>{
 const p=get({'# of Calls Listened':rows,'Specific Details':false,'Logins':[['Wrong'],['name','description']]});
 assert.equal(p.users[0].calls,6);
 assert.equal(p.users[1].calls,0);
 assert.equal(p.users[0].logins,null);
 assert.equal(p.users[0].activity,null);
 assert.match(p.notes.join(' '),/unreadable.*headers.*Logins/);
});
test('combined columns, comma grouping, nonadjacent headers and partial measures',()=>{
 const p=get({'Main export':[['Week','2026-12-06','2026-12-12'],['Pages visited','Email','Notes','Logins','Calls listened to'],
  ['1,200','a@example.invalid','',10,'40'],['12','b@example.invalid','',0,'7'],[null,'c@example.invalid','',2,'n/a']],
 'Specific Details':[['User','Object','Volume'],['a@example.invalid','Feedback',32],['b@example.invalid','Calls','bad'],['a@example.invalid','Page one',3]],
 'Other':[null,['User','Note'],['a@example.invalid',8]]});
 assert.equal(p.days,7);assert.equal(p.users[0].activity,124);
 assert.equal(p.users[1].activity,null);
 assert.equal(p.users[2].calls,null);
 assert.equal(p.details.length,2);assert.match(p.notes.join(' '),/2 malformed/);
 assert.equal(U.count('2,2'),null);assert.equal(U.count(''),null);assert.equal(U.count('-5'),null);
 assert.equal(U.count('0'),0);
});
test('named pages can be reviewed independently without an invented total',()=>{
 const p=get({Anything:[['Volume','Page','Account'],['8','Call detail','a@example.invalid']]});
 assert.equal(p.users.length,1);assert.equal(p.users[0].pages,null);
 assert.equal(p.details[0].count,8);assert.equal(p.users[0].activity,null);
});
test('duplicate or differently dated sheets do not double a period',()=>{
 const p=get({'Logins':[['Week','2026-12-06','2026-12-12'],...rows],'Total Logins':rows,'Page Visits':[['Week','2026-12-13','2026-12-19'],...rows]});
 assert.equal(p.users[0].logins,6);assert.equal(p.users[0].pages,null);
 assert.match(p.notes.join(' '),/duplicate measure.*different dates/);
});
test('old teams work before an export and partial names and repeats are salvaged',()=>{
 const notes=[];
 const t=U.teams({version:1,teams:[{name:'East',members:['Jo Martin',null,'','Alex@example.invalid']},null,
 {id:'east',name:'East',members:[{name:'Kim Lee'},'jo martin']},{name:'New',members:[]}]},notes);
 assert.equal(t.length,2);assert.deepEqual(t[0].members,['jo martin','Alex@example.invalid','Kim Lee']);assert.equal(notes.length,3);
 assert.equal(U.aliases([['Kim Lee','K@example.invalid'],null,['No email']]).get('kim lee'),'k@example.invalid');
});
test('an impossible date cannot roll over and a single bad value leaves other valid rows',()=>{
 const p=U.prepare({start:'2026-02-31',end:'2026-03-10',users:[null,{name:'Jo Lee',calls:7,pages:-1},{name:'Jo Lee',calls:2},{name:'Sam Kim',logins:2,pages:0,calls:0}]});
 assert.equal(p.start,'');assert.equal(p.end,'');assert.equal(p.users.length,2);
 assert.equal(p.users[0].calls,7);assert.equal(p.users[0].pages,null);assert.equal(p.users[1].activity,0);
 assert.equal(U.date('2026-2-1'),'2026-02-01');assert.equal(U.date('2/29/2026'),'');
 assert.throws(()=>get({NoData:[['Wrong header']]}),/No usable/);
});
