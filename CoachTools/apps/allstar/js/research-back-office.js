/* Host Retail Back Office inside Research. The original editor, scoring,
 * name review, rule library and workbook export remain the source of truth. */
(function(root){
'use strict';
const I=root.ResearchInputs,base=root.RetailBackOfficeSources;
const prefix='research-source:';
const local=id=>String(id).startsWith(prefix);
function instance({sources,heads,configuration,chart,scope}){
  const pane=document.createElement('div'),shadow=pane.attachShadow({mode:'open'});
  pane.id='ri-back-office';
  shadow.innerHTML=root.ResearchBackOfficeView;
  const style=document.createElement('style');
  style.textContent=':host{display:block;background:transparent}.rbo-main{padding-top:0;width:100%;max-width:1250px}.rbo-workspace-nav{background:#fff;border-radius:14px;padding:10px}.rbo-card{border-radius:15px}.rbo-intro{margin-top:0}.rbo-rule-summary .rbo-muted{display:inline-block;margin-left:10px;font-size:12px;font-weight:500}#rbo-chart-results{background:#135daa;margin-left:auto}';
  shadow.append(style);
  const saved=root.CoachToolsAppData,initial=scope();
  const check=()=>{if(scope()!==initial)throw Error('The data view changed. Reopen the report.')};
  const adapter={
    getScopeKey:scope,getScope:()=>saved?.getScope?.(),
    getVersion:id=>local(id)?{datasetId:id}:saved?.getVersion?.(id),
    getHistory:(id,o)=>local(id)?[]:saved?.getHistory?.(id,o)||[],
    async *streamRows(id,o){
      if(!local(id)){
        if(saved?.streamRows){yield* saved.streamRows(id,o);return}
        const record=await saved?.get?.(id,{includeRecord:true,signal:o.signal});
        const book=(record?.data||record)?.workbook;
        for(const sheetName of book?.sheets||[])yield {sheetName,rows:book.data[sheetName]?.aoa||[],rowStart:0};
        return;
      }
      check();
      const src=id.slice(prefix.length),q=configuration()||{};
      if(I.sheet(src))await I.prepare(src,q,yieldToBrowser);
      const header=heads(src),rows=I.rows(src),sheetName=I.label(src);
      const fields=I.mapping(header),visible=allStarGlobalScopeMatcher();
      const owner=[q,...q.stats||[]].find(x=>x.source===src);
      const person=owner?.personField||fields.rep,coach=owner?.coachField||fields.coach;
      yield {sheetName,header,rows:[header],headerRow:0,rowStart:0,sourceRowCount:0};
      for(let i=0;i<rows.length;i+=750){
        check();
        const batch=rows.slice(i,i+750).filter(r=>!I.sheet(src)||visible({_rep:r[person],_team:r[coach]}));
        yield {sheetName,header,rowStart:i+1,headerRow:0,rows:batch.map(r=>header.map(k=>r[k]??''))};
      }
    }
  };
  const connected={
    ...base,
    datasetChoices:()=>[...sources().map(s=>({id:prefix+s.value,label:'Research · '+s.label})),...base.datasetChoices()],
    async loadStored(id,options){
      if(!local(id))return base.loadStored(id,options);
      const src=id.slice(prefix.length),header=heads(src);
      if(!header.length)throw Error('Load '+I.label(src)+' in Research and try again.');
      return [{name:I.label(src),rows:[header],headerIndex:0,columnCount:header.length,header}];
    },
    async parseWorkbook(file){
      const workbook=await base.parseWorkbook(file);
      check();I.shareWorkbook(workbook);
      return workbook;
    },
    async readConfigForRun(config,workbooks,options){
      check();
      const input=await base.readConfigForRun(config,workbooks,{...options,appData:adapter});
      check();
      return input;
    }
  };
  const engine=root.RetailBackOfficeReport.mount(shadow,{sources:connected,onChart(report,config,percentStat){
    check();
    const headers=['Representative','Coach','Place','Total points','Winner','Stats with values'];
    const measures=new Map(),percentages=[];
    function field(title){
      let name=title;
      for(let n=2;headers.includes(name);n++)name=title+' ('+n+')';
      headers.push(name);return name;
    }
    for(const team of report.teams)for(const stat of team.stats){
      if(measures.has(stat.id))continue;
      const title=stat.name||'Statistic',value=field(title),percent=percentStat(stat);
      if(percent)percentages.push(value);
      measures.set(stat.id,{value,rank:field(title+' rank'),points:field(title+' points'),percent});
    }
    const data=[];
    for(const team of report.teams)for(const rep of team.rows){
      const row={Representative:rep.name,Coach:team.name,Place:rep.rank,'Total points':rep.total,
        Winner:rep.winner?'Yes':'No','Stats with values':rep.observed};
      for(const stat of team.stats){
        const metric=rep.metrics[stat.id],f=measures.get(stat.id);
        row[f.value]=!metric||metric.missing?null:metric.value*(f.percent?100:1);
        row[f.rank]=metric?.rank;row[f.points]=metric?.points;
      }
      data.push(row);
    }
    if(!data.length){shadow.getElementById('rbo-run-status').textContent='No representatives to chart. Check the roster range.';return}
    const source=I.report(config.name,headers,data,percentages);
    chart(source,config.name);
  }});
  return {pane,engine};
}
root.ResearchBackOffice={instance};
})(window);
