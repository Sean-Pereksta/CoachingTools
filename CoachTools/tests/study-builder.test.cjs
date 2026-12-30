'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../apps/allstar/js/study-builder.js');
const session=(date,n,rep='Morgan Lee',coach='Alex West',topic='Qualtrics')=>({date,n,rep,coach,topic});
const warning=(date,n,level='Written',rep='Lee, Morgan',coach='West, Alex')=>({date,n,rep,coach,level});
const base={mode:'nth',counts:'3, 4, 5',match:'both',group:'coach',unit:'days',before:7,after:7,start:0,
 a:{date:'date',rep:'rep',coach:'coach',id:'n',text:'topic'},b:{date:'date',id:'n',rep:'rep',coach:'coach',kind:'warning',level:'level'}};
const rows={a:[1,3,6,9,12].map(i=>session('2026-10-'+i,i)),b:[warning('2026-09-01',1,'None'),warning('2026-10-11',2),warning('2026-10-12',3),warning('2026-10-25',4,'No warning')]};
test('third, fourth and fifth sessions use distinct anchors and exclude the session day',async()=>{
 const d=await S.analyze(rows,base);
 assert.deepEqual(d.levels,[3,4,5]);assert.deepEqual(d.total.map(c=>c.x),[1,1,0]);
 assert.deepEqual(d.total.map(c=>c.pre),[0,0,1]);
 assert.deepEqual(d.evidence.map(c=>c.post.n),[2,2,0]);
 assert.throws(()=>S.counts('3,4,blue'));assert.deepEqual(S.counts(' 5;3 3 1'),[1,3,5]);
});
test('same reporting week counts one matched key for a Tuesday coaching and Sunday stats',async()=>{
 const q={...base,mode:'same',period:'week',b:{...base.b,kind:'ratio',value:'appts',den:'opps'}};
 const data={a:[session('2026-11-03',1),session('2026-11-05',2)],b:[{...warning('2026-11-1',1),appts:1,opps:3},{...warning('2026-11-01',2),appts:2,opps:7}]};
 const d=await S.analyze(data,q);assert.equal(d.total[0].x,.3);assert.equal(d.total[0].n,1);assert.equal(d.total[0].activity,2);
 assert.equal((await S.analyze(data,{...q,start:1})).total[0].n,0);
 assert.equal((await S.analyze(data,{...q,period:'day'})).total[0].n,0);
 assert.equal((await S.analyze(data,{...q,start:1,shift:1})).total[0].n,1);
});
test('historical lookback counts previous sessions exactly or cumulatively',async()=>{
 const a=[session('2026-09-01',0),...rows.a,session('2026-11-01',10)];
 const q={...base,mode:'prior',lookback:14};
 const d=await S.analyze({...rows,a},q);assert.deepEqual(d.total.map(x=>x.matched),[2,2,0]);
 assert.deepEqual((await S.analyze({...rows,a},{...q,exact:true})).total.map(x=>x.matched),[0,2,0]);
 assert.equal((await S.analyze(rows,q)).total[0].n,0);
});
test('undated lookup adds a grouping without multiplying rows and marks conflicts',async()=>{
 const lookup={enabled:true,source:'roster',rep:'Rep',key:'rep',value:'Group'};
 const q={...base,group:'lookup',lookup};
 const match={Rep:'Morgan Lee',Group:'North'};
 const d=await S.analyze({...rows,lookup:[match,match]},q);
 assert.equal(d.byGroup[0].label,'North');assert.equal(d.total[0].n,1);
 const ambiguous=await S.analyze({...rows,lookup:[match,{...match,Group:'East'}]},q);
 assert.equal(ambiguous.byGroup[0].label,'Ambiguous group');assert.equal(ambiguous.stats.ambiguous,3);
});
test('undated roster to dated activity supports a timeline without inventing a date for the roster',async()=>{
 const q={...base,mode:'profile',group:'month',a:{rep:'rep',date:''},match:'person',b:{...base.b,kind:'count'}};
 const data={a:[{rep:'Morgan Lee'},{rep:'Morgan Lee'}],b:rows.b};
 const d=await S.analyze(data,q);assert.deepEqual(d.byGroup.map(g=>[g.label,g.values[0].x]),[['2026-09',1],['2026-10',3]]);
 const merged=await S.analyze(data,{...q,group:'person'});assert.equal(merged.total[0].x,4);
 assert.throws(()=>S.validate({...q,mode:'nth'}),/dates/);
 const neither=await S.analyze({...data,b:[{rep:'Lee, Morgan',Score:82}]},{...q,group:'person',b:{rep:'rep',kind:'mean',value:'Score'}});
 assert.equal(neither.total[0].x,82);
});
test('filters, coverage, duplicates and a common cohort apply before comparison',async()=>{
 const a=[...rows.a,rows.a[1],session('2026-10-15',30,'Morgan Lee','Alex West','other'),...rows.a.slice(0,3).map((r,i)=>({...r,rep:'Second Person',n:i+20}))];
 const q={...base,a:{...base.a,filters:[{field:'topic',op:'any',value:'Qualtrics'}]}};
 const all=await S.analyze({...rows,a},q);
 assert.equal(all.a.duplicate,1);assert.equal(all.a.filtered,1);assert.equal(all.total[0].n,2);
 const common=await S.analyze({...rows,a},{...q,common:true});assert.equal(common.total[0].n,1);
 const partial=await S.analyze({a,b:rows.b.slice(0,-1)},q);assert.equal(partial.total[2].x,null);
});
test('aligned numeric comparisons omit the anchor week and use paired participants',async()=>{
 const q={...base,counts:'3',unit:'weeks',before:1,after:1,b:{...base.b,kind:'ratio',value:'sales',den:'offers'}};
 const b=['2026-09-27','2026-10-04','2026-10-11'].map((date,i)=>({...warning(date,i+1),sales:[2,10,5][i],offers:10}));
 const d=await S.analyze({...rows,b},q);
 assert.equal(d.total[0].pre,.2);assert.equal(d.total[0].post,.5);assert.equal(d.total[0].change,.3);
});


test('partial files preserve split fields and the next good occurrence of a damaged record ID',async()=>{
 const q={...base,mode:'same',period:'week',b:{...base.b,kind:'ratio',value:'sales',den:'offers'}};
 const rec={...warning('2026-10-04',1),sales:5,offers:10};
 const a=[null,session('2026-02-30',1),session('no date',2),session('2026-10-08',3),session('2026-10-08',4,'')];
 const b=[{...rec,sales:'2,3'},rec,{...rec,n:3,offers:0},rec,undefined];
 const r=await S.analyze({a,b},q);
 assert.equal(r.total[0].x,.5);assert.equal(r.a.undated,2);assert.equal(r.a.unkeyed,1);assert.equal(r.b.duplicate,1);
 assert.equal(r.b.unusable,3);assert.equal(r.a.unusable,1);
});
test('an every-event study can combine same-week coachings or leave them separate',async()=>{
 const q={...base,unit:'weeks',before:1,after:1,every:true,counts:'',b:{...base.b,kind:'mean',value:'score'}};
 const b=['2026-09-27','2026-10-04','2026-10-11'].map((date,i)=>({...warning(date,i+1),score:[20,99,30][i]}));
 const data={a:[session('2026-10-06',1),session('2026-10-09',2)],b};
 const once=await S.analyze(data,q);
 assert.equal(once.stats.collapsed,1);assert.equal(once.total[0].n,1);assert.equal(once.total[0].change,10);
 assert.equal((await S.analyze(data,{...q,collapse:false})).total[0].n,2);
});
test('count earlier sessions by whole weeks even if a warning happens on Friday',async()=>{
 const q={...base,mode:'prior',counts:'1,2',priorUnit:'weeks',lookback:1,exact:true};
 const a=['2026-10-04','2026-10-10','2026-10-11','2026-10-15'].map((d,i)=>session(d,i));
 const d=await S.analyze({a,b:[warning('2026-10-16',5)]},q);
 assert.deepEqual(d.total.map(x=>x.x),[0,1]);assert.equal(d.evidence[0].activity,2);
});
test('recognize a quiet period, leave an unusable outcome file unmeasured',async()=>{
 const q={...base,mode:'same',period:'week'};
 const a=[session('2026-10-06',1)];
 const valid=await S.analyze({a,b:[warning('2026-10-07',1,'None')]},q);
 assert.equal(valid.total[0].x,0);
 const invalid=await S.analyze({a,b:[warning('2026-10-07',1,'Verbal','')]},q);
 assert.equal(invalid.total[0].x,null);
});
test('rate scales, medians and range are explicit',async()=>{
 const data={a:[session('2026-10-06',1)],b:[10,20,80,90].map((value,i)=>({...warning('2026-10-07',i),value}))};
 for(const [kind,expected] of [['median',50],['min',10],['max',90],['points',.5],['mean',50]]){
  const q={...base,mode:'same',period:'week',b:{...base.b,kind,value:'value'}};
  assert.equal((await S.analyze(data,q)).total[0].x,expected);
 }
});
