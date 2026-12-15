'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),E=require('../js/research-impact.js');
const t=Date.UTC(2026,10,8),week=E.WEEK;
const base={filters:[],types:[],stats:[{name:'AR'}],before:3,after:3,min:1,timing:'around',anchor:'first',weight:'rep',count:'sessions'};
const event=(id,n=0)=>({id,rep:id,coach:'A',t:t+3*E.DAY+n*week,raw:{Region:'OH'},match:{hits:[],types:['AR']}});
const point=(id,i,value)=>({id,rep:id,t:t+i*week,value,n:value,d:100,coach:'A',raw:{Market:'East'}});
test('literal any, all, exclusion, word boundaries and case across selected columns',()=>{
  const rule={fields:['type','notes'],terms:'Cash AR\n$5.00',op:'all',exclude:'team meeting',whole:true,name:'Closing'};
  const f=E.compile({...base,types:[rule]});
  assert.equal(f({notes:'CASH AR $5.00 team meeting'}),null);
  assert.equal(f({notes:'Cash ARs $5.00'}),null);
  assert.equal(f({type:'Cash AR',notes:'$5.00 and $5.00'}).occurrences,3);
  assert.equal(E.matcher({...rule,sensitive:true})({notes:'cash ar $5.00'}),null);
  const both=E.compile({...base,types:[rule,{...rule,name:'Pricing',op:'any'}]});
  assert.deepEqual(both({notes:'Cash AR $5.00'}).types,['Closing','Pricing']);
  assert.equal(both({notes:'$5.00'}).types.length,1);
});
test('independent valid periods, skip the event period and preserve a true zero',async()=>{
  const a=E.index([-4,-3,-1,0,1,3,4].map((n,i)=>point('John',n,[40,42,44,99,45,45,45.6][i])),week);
  const b=E.index([point('John',-1,0),point('John',1,3)],week);
  const q={...base,stats:[...base.stats,{name:'Wipers'}]};
  const r=await E.analyze(q,[event('John')],[a,b]);
  const [x,y]=r.anchors[0].w;
  assert.equal(x.b,42);assert.equal(x.gaps,2);assert(Math.abs(x.change-3.2)<1e-8);assert.equal(x.at.value,99);
  assert.equal(y.partial,true);assert.equal(y.b,0);assert.equal(y.change,3);
  assert.equal(E.table(r,q,['s:Market'])[0].name,'East');
  const strict=await E.analyze({...q,min:3},[event('John')],[a,b]);
  assert.equal(strict.anchors[0].w[1].change,null);
});
test('event frequency, equal representative means and reusable nested groups',async()=>{
  const points=['x','y'].flatMap((id,i)=>[-1,0,1,2,3].map(j=>point(id,j,j>0?10+i*20:0)));
  const q={...base,before:1,after:1,anchor:'all'};
  const r=await E.analyze(q,[event('x'),event('x'),event('y')],[E.index(points,week)]);
  assert.equal(E.table(r,q,['overall'])[0].value,20);
  assert.equal(E.table(r,q,['f:Region','coach','rep']).length,4);
  assert.equal(E.table(r,q,['coach'])[0].stats[0].n,2);
  assert.equal(E.table(r,q,['type'])[0].name,'AR');
  assert(Math.abs(E.table(r,{...q,weight:'event'},['overall'])[0].value-50/3)<1e-8);
});
test('unexposed comparison needs confirmed coverage, and no missing week substitution',async()=>{
  const q={...base,controls:true,start:'2026-11-01',end:'2026-11-30',timing:'week',offset:0};
  const points=['x','y'].flatMap(id=>[-1,0,2].map(n=>point(id,n,10+n)));
  const idx=E.index(points,week);
  await assert.rejects(E.analyze(q,[event('x')],[idx]),/complete/);
  const r=await E.analyze({...q,complete:true},[event('x')],[idx]);
  assert.equal(r.controls.length,1);assert.equal(r.controls[0].rep,'y');assert.equal(r.controls[0].w[0].y,10);
  const absent=await E.analyze({...q,controls:false,offset:1},[event('x')],[idx]);
  assert.equal(absent.anchors[0].w[0].y,null);
});
test('daily and weekly conflict handling, coverage and ratio math',async()=>{
  const q={...base,timing:'day',offset:0};
  const p=point('A',0,15);p.t+=3*E.DAY;
  assert.equal((await E.analyze(q,[event('A')],[E.index([p],E.DAY)])).anchors[0].w[0].y,15);
  assert.equal((await E.analyze(q,[event('A')],[E.index([p,{...p}],E.DAY)])).anchors[0].w[0].y,null);
  assert.equal(E.rate([{n:1,d:1},{n:1,d:9}]),20);
  assert.equal(E.rate([{n:0,d:0}]),null);
  const r={events:[event('A'),event('A'),{...event('B'),match:null}]};
  assert.equal(E.table(r,{...q,stats:[]},['coach'])[0].counts.coverage,50);
  assert.equal(E.correlation([[1,2],[2,4],[3,6]]),1);
});

test('numeric filters accept exact boundaries, negatives, rates and valid zero, excluding missing values',()=>{
  const check=(op,terms,value)=>!!E.matcher({fields:['score'],op,terms})({score:value});
  assert.equal(check('eq','0',0),true);
  assert.equal(check('eq','0',''),false);
  assert.equal(check('gte','40','40%'),true);
  assert.equal(check('lte','-3.2','-3.2 pp'),true);
  assert.equal(check('between','0\n10',10),true);
  assert.equal(check('ne','45','—'),false);
  assert.equal(check('ne','1.5',-2),true);
  assert.equal(check('gt','1000','1,001'),true);
  assert.equal(check('lt','2','1, 2'),false);
  assert.equal(E.numericTest(0.1+0.2,'eq',0.3),true);
  assert.equal(E.numericTest(E.numericValue(null),'blank'),true);
  assert.equal(E.numericTest(E.numericValue(0),'filled'),true);
});
test('group cutoffs recompute totals, including overlapping coaching types',()=>{
  const q={...base,stats:[],count:'records',keys:['coach','type']};
  const shared={...event('a'),match:{types:['AR','Quality'],hits:[]}};
  const result={events:[shared,event('b'),{...event('c'),coach:'B'}],anchors:[],controls:[]};
  const view=E.filterGroups(result,q,r=>r.value>=2);
  assert.deepEqual(E.table(view,q,q.keys).map(r=>[r.name,r.value]),[['A',2],['AR',2]]);
  assert.equal(E.table(view,q,['overall'])[0].value,2);
  assert.deepEqual(shared.match.types,['AR','Quality']);
});

test('result filters distinguish empty teams, empty people, genuine zero and missing rates',()=>{
  const q={...base,stats:[],count:'ratio'};
  const result={events:[
    {...event('valid'),n:0,d:10},{...event('valid'),match:null},
    {...event('no rate'),n:5,d:0},{...event('no match'),coach:'B',match:null}
  ],anchors:[],controls:[]};
  assert.equal(E.visibleResults(result,q),result);
  const byCoach=E.visibleResults(result,{...q,hideEmptyCoaches:true});
  assert.deepEqual(byCoach.events.map(e=>e.id),['valid','valid','no rate']);
  const byRep=E.visibleResults(result,{...q,hideEmptyReps:true});
  assert.deepEqual(byRep.events.map(e=>e.id),['valid','valid']);
  assert.equal(E.table(byRep,q,['overall'])[0].value,0);
  assert.equal(result.events.length,4);
  assert.equal(E.visibleResults(result,{...q,count:'records',hideEmptyReps:true}).events.length,3);
});
test('team scope extends to comparison people, independent of zero change',async()=>{
  const q={...base,controls:true,complete:true,start:'2026-11-08',end:'2026-11-14',hideEmptyReps:true};
  const data=E.index(['covered','other','eligible'].flatMap(id=>[-1,0,1].map(i=>point(id,i,0))),week);
  const result=await E.analyze(q,[event('covered'),event('missing')],[data],async()=>{},p=>p.id==='eligible'?{coach:'A'}:null);
  const view=E.visibleResults(result,q);
  assert.deepEqual(view.anchors.map(e=>e.id),['covered']);
  assert.deepEqual(view.controls.map(e=>e.id),['eligible']);
  assert.equal(E.table(view,q,['overall'])[0].value,0);
  assert.equal(result.anchors.length,2);
});

test('phrase comparisons score distinct first matches, retain zero and keep separate evidence',async()=>{
  const q={...base,count:'phrases',phraseFields:['notes'],before:1,after:1,anchor:'byType',keys:['rep'],
    phrases:[{terms:'Book'}, {terms:'ask\nclarify',name:'Discovery'}, {terms:'Never seen'}]};
  const match=E.compile(q);
  const events=['Book','Book and ask','clarify'].map((notes,i)=>({...event('A',i),match:match({notes})}));
  events.push({...event('B',0),match:match({notes:'Book and ask'})});
  const stats=E.index(['A','B'].flatMap(id=>[-1,0,1,2].map((k,i)=>point(id,k,id==='A'?[10,20,15,20][i]:30))),week);
  const result=await E.analyze(q,events,[stats]);
  assert.equal(result.anchors.length,4);
  assert.deepEqual(result.anchors.map(a=>a.match.hits),[['Book'],['ask'],['Book'],['ask']]);
  const [first]=E.table(result,q,['rep']);
  const scored=E.phraseScores(first.part,q,0);
  assert.deepEqual(scored.map(s=>[s.b,s.y,s.value,s.sessions]),[[10,15,5,2],[20,20,0,2],[null,null,null,0]]);
  assert.deepEqual(E.phraseScores(result.anchors,q,0).map(s=>[s.sessions,s.n,s.value]),[[3,2,2.5],[3,2,0],[0,0,null]]);
  const filtered=E.filterGroups(result,q,r=>r.name==='B');
  assert.deepEqual(E.phraseScores(filtered.anchors,q,0).map(s=>s.sessions),[1,1,0]);
  assert.throws(()=>E.compile({...q,phrases:[{terms:'test'},{terms:'Book',name:'TEST'}]}),/different title/);
  assert.throws(()=>E.compile({...q,phrases:[{terms:''}]}),/Enter a phrase/);
});
test('phrase totals count the filtered sessions, while the selected rate method combines opportunities',async()=>{
  const q={...base,count:'phrases',phraseFields:['notes'],phrases:[{terms:'book'}],weight:'combined',before:1,after:1};
  const match=E.compile(q);
  const events=['One','Two'].map(id=>({...event(id),match:match({notes:'book'})}));
  const points=['One','Two'].flatMap((id,i)=>[-1,1].map(k=>{
    const d=i?80:20,n=k<0?d/2:i?40:15;
    return {...point(id,k,100*n/d),n,d};
  }));
  const result=await E.analyze(q,events,[E.index(points,week)]);
  const [score]=E.phraseScores(result.anchors,q,0);
  assert.deepEqual([score.b,score.y,score.value,score.sessions,score.n],[50,55,5,2,2]);
});
test('phrase volume follows each session’s coach even when a rep changes teams',async()=>{
  const q={...base,count:'phrases',phraseFields:['notes'],phrases:[{terms:'book'},{terms:'offer'}],showVolume:true,keys:['coach']};
  const match=E.compile(q);
  const events=['book book and offer','book','offer'].map((notes,i)=>({
    ...event('One',i),rowNumber:i+1,coach:i?'South':'North',match:match({notes})
  }));
  const result=await E.analyze(q,events,[E.index([point('One',-1,30),point('One',1,34)],week)]);
  const volume=r=>E.phraseScores(r.part,q,0,r.volumePart).map(s=>s.sessions);
  const byCoach=E.table(result,q,q.keys,false,true);
  assert.deepEqual(byCoach.map(r=>[r.name,volume(r)]),[['North',[1,1]],['South',[1,1]]]);
  assert.equal(byCoach[0].value,4);
  assert.equal(byCoach[1].value,null);
  assert.equal(E.table(result,q,q.keys).length,1);
  assert.deepEqual(volume(E.table(result,q,['rep'],false,true)[0]),[2,2]);
  const filtered=E.filterGroups(result,q,r=>r.name==='South');
  assert.deepEqual(volume(E.table(filtered,q,['overall'],false,true)[0]),[1,1]);
  assert.deepEqual(filtered.events.map(e=>e.rowNumber),[2,3]);
});

test('variable filters use inclusive source dates, skip missing values and keep zero',()=>{
  const rep={level:'rep',field:'Jobs',source:'Stats',start:'2026-11-01',end:'2026-11-08',aggregate:'sum',op:'gt',lo:30};
  const make=(id,date)=>({id,coach:'North',t:Date.parse(date)});
  const a=make('a',rep.start),b=make('b',rep.end),c=make('c',rep.start),d=make('d',rep.start);
  const acc=E.variableAccumulator(rep);
  acc.add(a,16);acc.add(make('a',rep.end),15);acc.add(b,30);acc.add(c,0);acc.add(d,null);
  for(const date of ['2026-10-31','2026-11-09',''])acc.add(make('b',date),100);
  const values=acc.finish();
  assert.deepEqual([...values],[['a',31],['b',30],['c',0]]);
  const variableValues=new Map([[E.variableKey(rep),values]]);
  const result={events:[a,b,c,d],anchors:[a,b],controls:[c,d],variableValues};
  const filter=rule=>E.visibleResults(result,{variableFilters:[{...rep,...rule}]});
  assert.deepEqual(filter({}).events,[a]);assert.deepEqual(filter({}).anchors,[a]);
  assert.deepEqual(filter({op:'blank'}).controls,[d]);assert.deepEqual(filter({op:'eq',lo:0}).controls,[c]);
  assert.deepEqual(filter({op:'gte'}).events,[a,b]);assert.equal(result.events.length,4);
});

test('separate rep and coach requirements use their own keys and aggregate values',()=>{
  const a={id:'a',coach:'North'},b={id:'b',coach:' NORTH '},c={id:'c',coach:'South'};
  const rules=[{level:'rep',aggregate:'average',op:'gte',lo:12},{level:'coach',aggregate:'sum',op:'gt',lo:30}];
  const variableValues=new Map();
  for(const rule of rules){
    const acc=E.variableAccumulator(rule);
    acc.add(a,10);acc.add(a,14);acc.add(b,10);acc.add(c,30);
    variableValues.set(E.variableKey(rule),acc.finish());
  }
  const result={events:[a,b,c],anchors:[],controls:[],variableValues};
  assert.deepEqual(E.visibleResults(result,{variableFilters:[rules[1]]}).events,[a,b]);
  assert.deepEqual(E.visibleResults(result,{variableFilters:rules}).events,[a]);
});
