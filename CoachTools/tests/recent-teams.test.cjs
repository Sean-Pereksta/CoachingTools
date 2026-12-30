'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../shared/coachtools-recent-teams.js'),'utf8');
const retail={datasetId:'r1',importedAt:'2026-12-11T18:00:00Z'},referral={datasetId:'f1',importedAt:'2026-12-11T18:00:02Z'};
function load(data,storage=new Map()){
 const window={CoachToolsData:data,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}};
 vm.runInNewContext(code,{window});
 return window.CoachToolsRecentTeams;
}
const rows=rows=>({rows,header:['Date','Job Coach','Employee ID','Representative'],rowStart:1,headerRow:0});
const five=Array.from({length:5},(_,i)=>['2026-12-06T00:01:00Z','Alex North',i+1,'Rep '+(i+1)]);
test('recent teams use Sunday reporting weeks, distinct people and normalized aliases',()=>{
 const api=load(),scan=api.collector('weeklyRetail',retail);
 scan.append(rows(five.map(r=>['2026-12-05','Old Coach',r[2],r[3]])));
 scan.append(null);scan.append({});scan.append(rows([...five,null,[],['Totals','Old Coach',3,'Agent 3']]));
 scan.append(rows([['12/08/26','Alex North',1,'Rep 1'],['12/08/26','Alex North','','Rep 1'],
  ['2026-12-09','Other',6,'Rep 6'],['2026-12-10','Other',7,'Rep 7'],['2026-12-12','West',7,'Rep 7'],
  ['2026-12-12','West',8,'Rep 8'],['2026-12-12','East',8,'Rep 8'],
  ['2026-12-37','Wrong month',99,'Bad'],['31/77/88','Invalid',1,'Bad'],['2026-12-27','Team Total',999,'Team Total']]));
 const current=scan.result(),n=api.countsFor(current);
 assert.equal(current.latestWeek,Date.UTC(2026,11,6));
 assert.equal(n({label:'A. North',aliases:['Alex North']}),5);
 assert.equal(n({label:'Other'}),1);
 assert.equal(n({label:'West'}),1);
 assert.equal(n({label:'East'}),0);assert.equal(n({label:'Old Coach'}),0);
});
test('an undated roster stays available and an Excel date takes priority when present',()=>{
 const api=load(),scan=api.collector('weeklyReferral',referral);
 scan.append(rows(five.map(r=>['',...r.slice(1)])));
 assert.equal(api.countsFor(scan.result())({label:'Alex North'}),5);
 const serial=Date.UTC(2026,11,6)/86400000+25569;
 scan.append(rows([[serial,'Alex North',1,'Rep 1'],['W/E 12/12/2026','Alex North',2,'Rep 2']]));
 assert.equal(api.countsFor(scan.result())({label:'Alex North'}),2);
 assert.equal(scan.result().latestWeek,Date.UTC(2026,11,6));
});
test('the picker uses the most recent lane and reuses a scan until the import changes',async()=>{
 let reads=0;
 const versions={weeklyRetail:retail,weeklyReferral:referral},store=new Map();
 const data={getDatasetVersion:k=>versions[k],async *streamRows(k){reads++;yield rows(five)}};
 const api=load(data,store);
 assert.equal(api.latest().type,'weeklyReferral');
 assert.equal((await Promise.all([api.read(),api.read()]))[0].type,'weeklyReferral');
 await load(data,store).read();
 assert.equal(reads,1);
 versions.weeklyRetail={...retail,datasetId:'r2',importedAt:'2026-12-12T11:00:00Z'};
 assert.equal((await api.read()).type,'weeklyRetail');assert.equal(reads,2);
 assert.equal(api.capture('weeklyRetail',{datasetId:'r1'}),null);
});
