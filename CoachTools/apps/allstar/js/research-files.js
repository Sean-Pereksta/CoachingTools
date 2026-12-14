/* Offline workbook and paginated visual exports, shared with advanced Research. */
(function(){
'use strict';
const safe=s=>String(s||'Research').replace(/[\\/:*?"<>|]/g,'-').slice(0,90);
function xlsx(title,tabs){
  const wb=XLSX.utils.book_new();
  for(const [name,a] of Object.entries(tabs)){
    if(!a.length)continue;
    const sheet=XLSX.utils.aoa_to_sheet(a.map(row=>row.map(x=>typeof x==='string'?x.slice(0,32767):x)));
    const size=XLSX.utils.decode_range(sheet['!ref']||'A1');
    sheet['!cols']=Array.from({length:size.e.c+1},(_,i)=>({wch:Math.min(55,Math.max(15,...a.slice(0,80).map(r=>String(r[i]??'').length+3)))}));
    if(a.length>1&&!['Summary'].includes(name))sheet['!autofilter']={ref:sheet['!ref']};
    XLSX.utils.book_append_sheet(wb,sheet,safe(name).slice(0,31));
  }
  XLSX.writeFile(wb,safe(title)+'.xlsx',{compression:true});
}
async function picture(markup){
  const box=document.createElement('div');box.innerHTML=markup;
  const svg=box.querySelector('svg');
  let image;
  if(svg){
    const v=svg.viewBox.baseVal;
    svg.setAttribute('xmlns','http://www.w3.org/2000/svg');
    svg.setAttribute('width',v.width||1000);svg.setAttribute('height',v.height||380);
    image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));await image.decode();
  }
  return {image,cards:[...box.querySelectorAll('.ri-metrics button')].map(b=>[b.firstChild.textContent,b.lastChild.textContent]),
    heat:[...box.querySelectorAll('table tr')].map(r=>[...r.cells].map(c=>c.textContent)),caption:box.querySelector('.ri-plot > strong')?.textContent};
}
function download(canvas,name){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
    if(!blob)return reject(Error('Image too large. Try the PDF report.'));
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.download=safe(name)+'.png';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);resolve();
  }));
}
async function report(kind,title,summary,markup,table,scope){
  const original=scope(),pic=await picture(markup),pdf=kind==='pdf'?new jspdf.jsPDF({orientation:'landscape',unit:'pt',format:'a4',compress:true}):null;
  const check=()=>{if(original!==scope())throw Error('Data view changed. Export cancelled.')};
  const canvas=document.createElement('canvas');canvas.width=2100;canvas.height=1480;
  const c=canvas.getContext('2d');c.scale(1.5,1.5);
  let y=0,page=0;
  function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
  function write(v,x,y,w,size=16,color='#193550',bold=false){
    c.fillStyle=color;c.font=(bold?'bold ':'')+size+'px Segoe UI, Arial';c.fillText(String(v??'—'),x,y,w);
  }
  function start(){
    page++;rect(0,0,1400,987,'white');rect(0,0,1400,94,'#112e51');
    write('ALL-STAR    /    RESEARCH',44,31,900,15,'#94c7ff',true);write(title,44,72,1210,30,'white',true);write(page,1320,58,55,20,'white');
    y=123;
  }
  async function finish(){
    check();
    if(pdf){if(page>1)pdf.addPage();pdf.addImage(canvas.toDataURL('image/jpeg',.94),'JPEG',0,0,842,594)}
    else await download(canvas,safe(title).slice(0,77)+(page>1?' - '+page:''));
    await new Promise(r=>setTimeout(r,0));
  }
  async function next(){await finish();start()}
  start();
  for(const line of summary.match(/.{1,130}(?:\s|$)|\S+/g)||[]){
    if(y>916)await next();
    write(line,44,y,1310,17);y+=25;
  }
  y+=18;
  if(pic.cards.length){
    if(y>810)await next();
    pic.cards.forEach(([label,n],i)=>{
      const w=1310/pic.cards.length,x=44+w*i;rect(x,y,w-8,86,'#eef5fc');write(label,x+13,y+26,w-28,15);write(n,x+13,y+65,w-28,27,'#145aa3',true);
    });y+=111;
  }
  if(pic.image){
    if(y>459)await next();
    if(pic.caption){write(pic.caption,44,y+14,1310,16);y+=24}
    const h=Math.min(445,1300*pic.image.height/pic.image.width);c.drawImage(pic.image,44,y,1300,h);y+=h+20;
  }
  for(const data of [pic.heat,table]){
    if(!data.length)continue;
    for(let offset=1;offset<Math.max(2,data[0].length);offset+=6){
      const cols=[0,...Array.from({length:Math.min(6,data[0].length-offset)},(_,j)=>offset+j)];
      const width=1020/Math.max(1,cols.length-1);
      const draw=(r,head=false)=>{
        const lines=cols.map((i,j)=>{
          const v=r[i],s=typeof v==='number'?v.toLocaleString(undefined,{maximumFractionDigits:3}):String(v??'—');
          const len=Math.max(10,Math.floor((j?width:290)/9));
          return s.replace(/\s+/g,' ').match(new RegExp('.{1,'+len+'}','g'))||[''];
        });
        const h=20+20*Math.max(...lines.map(a=>a.length));
        return {h,paint(){
          for(const [j,a] of lines.entries()){
            const x=j?334+(j-1)*width:44,w=j?width:290;
            let fill=head?'#215584':j%2?'#f1f6fc':'#e7eff8';
            if(data===pic.heat&&!head&&j)fill=a[0].startsWith('-')?'#ffe7e1':'#e0f5ef';
            rect(x,y,w-1,h-1,fill);
            a.forEach((l,k)=>write(l,x+9,y+23+k*20,w-18,15,head?'white':'#173553',head||!j));
          }y+=h;
        }};
      };
      const header=draw(data[0],true);
      if(y+header.h+68>951)await next();
      header.paint();
      for(const r of data.slice(1)){
        const row=draw(r);
        if(row.h+header.h>820)throw Error('A long text record exceeds a page. Export the complete record in Excel.');
        if(y+row.h>951){await next();header.paint()}row.paint();
      }
      y+=18;
    }
  }
  await finish();check();if(pdf)pdf.save(safe(title)+'.pdf');
}
async function advanced(item,container,kind,res){
  const result=res||item.renderedResult?.result||await researchRenderedResultGet(item.id);
  if(!result)throw Error('Refresh this research item before exporting.');
  const d=result.snapshotDefinition||item,rows=result.data||[],viewer=state.researchConversationViewers?.get(item.id);
  let data;
  if(viewer&&d.outputType==='conversation')data=[viewer.columns.map(c=>c.label||c.field),...viewer.rows.map(r=>viewer.columns.map(c=>researchConversationCellValue(r,c,viewer.item)))];
  else if(d.datedStats)data=[['Period','Group','Value','Unit','Eligible reps','Missing reps','Numerator','Denominator'],...rows.map(r=>[r.label,r.line,r.value,r.unit,r.eligibleRepresentatives,r.missingRepresentatives,r.numerator,r.denominator])];
  else data=[['Group','Series','Panel',...(result.columns||[]).map(c=>c.displayTitle||c.label||c.field||'Value')],...rows.map(r=>[r.label,r.secondary,r.panel,...(r.values||[r.value])])];
  if(data.length<2)throw Error('Open the rendered item before exporting its records.');
  if(kind==='xlsx')return xlsx(d.title,{Results:data,Settings:[['Source','Description'],[labelSource(d.source),result.description]]});
  const plot=container.querySelector('[data-research-svg],svg[viewBox]');
  return report(kind,d.title,result.description||labelSource(d.source),plot?.outerHTML||'',data,()=>allStarGlobalScopeKey());
}
function attach(container,item,result){
  if(!item||!container||container.querySelector('.ri-file-menu'))return;
  const menu=document.createElement('select');menu.className='ri-file-menu';menu.setAttribute('aria-label','Export result');
  menu.innerHTML='<option value="">Export result</option><option value="xlsx">Excel</option><option value="pdf">PDF</option><option value="png">PNG</option>';
  menu.onchange=()=>{const kind=menu.value;menu.value='';if(kind)advanced(item,container,kind,result).catch(e=>alert(e.message))};
  (container.querySelector('.researchCardHead')||container).append(menu);
}
window.ResearchFiles={xlsx,report,attach};
})();
