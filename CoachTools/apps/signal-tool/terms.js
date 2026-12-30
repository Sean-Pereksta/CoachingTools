/* Shared search editor. A phrase is one chip, even when it contains spaces. */
(function(root){
'use strict';
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const split=s=>String(s||'').split(/[,;\n]+/).map(x=>x.trim().replace(/\s+/g,' ')).filter(x=>/[\p{L}\p{N}]/u.test(x));
function edit(){
 const M=SignalModel,c={...M.config},list=split(c.include);
 const dialog=document.createElement('dialog');
 dialog.className='sb-dialog';dialog.setAttribute('aria-labelledby','sb-title');
 const option=(v,label,cur)=>`<option value="${escape(v)}" ${cur===v?'selected':''}>${escape(label)}</option>`;
 dialog.innerHTML=`<form method="dialog">
 <div class="sb-line"><h2 id="sb-title">Search terms</h2><button value="cancel" type="button" data-act="cancel" aria-label="Close search">×</button></div>
 <p>Find coaching descriptions that mention these words or phrases. Remove every tag to include all coachings.</p>
 <label for="sb-term">Word or phrase</label>
 <div class="sb-line"><input id="sb-term" placeholder="e.g. call review" maxlength="200" autocomplete="off" autofocus><button type="button" class="sb-blue" data-act="add">+ Add</button></div>
 <div class="sb-tags" aria-live="polite"></div>
 <div class="sb-line"><select id="sb-rule" aria-label="Match terms">${option('any','Match any term',c.rule)}${option('all','Match all terms',c.rule)}</select><button type="button" data-act="clear">Clear terms</button></div>
 <label for="sb-window">Coaching dates</label>
 <select id="sb-window">${option('all','All available dates',c.window)}${option('after','After board dates',c.window)}${option('range','Choose a range',c.window)}</select>
 <div class="sb-line" id="sb-dates"><label>From<input type="date" id="sb-from" value="${escape(c.from)}"></label><label>Through<input type="date" id="sb-to" value="${escape(c.to)}"></label></div>
 <details ${c.exclude||c.field?'open':''}><summary>More filters</summary>
 <label for="sb-exclude">Exclude phrases, separated by commas</label><input id="sb-exclude" value="${escape(c.exclude)}">
 <label for="sb-type">Coaching type</label><select id="sb-type">${option('','All types',c.field)}${M.fields.map(t=>option(t,t,c.field)).join('')}</select>
 <label class="sb-check"><input type="checkbox" id="sb-confirm" ${c.confirm?'checked':''}> I have complete records. Count periods with no sessions as zero.</label>
 </details>
 <p class="sb-form-note" role="status"></p>
 <div class="sb-line sb-submit"><button type="button" data-act="cancel">Cancel</button><button class="sb-blue" type="submit">Apply search</button></div></form>`;
 document.body.append(dialog);
 const $=s=>dialog.querySelector(s),term=$('#sb-term'),note=$('.sb-form-note');
 function paint(){
  $('.sb-tags').innerHTML=list.map((x,i)=>`<button type="button" data-remove="${i}" aria-label="Remove ${escape(x)}">${escape(x)} <b>×</b></button>`).join('')||'<span>All coaching descriptions</span>';
  $('#sb-rule').disabled=list.length<2;
  $('#sb-dates').hidden=$('#sb-window').value!=='range';
  if(!list.length){$('#sb-exclude').value='';$('#sb-type').value=''}
  note.textContent=list.length?'A session counts once even when several terms match.':'All coaching descriptions in the selected dates will count.';
 }
 function add(){
  const newWords=split(term.value);
  if(!newWords.length&&term.value.trim()){note.textContent='Enter a word or phrase.';return false}
  for(const w of newWords)if(!list.some(t=>t.toLowerCase()===w.toLowerCase()))list.push(w);
  term.value='';paint();term.focus();return true;
 }
 term.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!e.isComposing)add()}};
 dialog.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.remove!=null){list.splice(+b.dataset.remove,1);paint();term.focus()}
  if(b.dataset.act==='cancel')dialog.close();
  if(b.dataset.act==='clear'){list.length=0;term.value='';paint();term.focus()}
  if(b.dataset.act==='add')add();
 };
 $('#sb-window').onchange=()=>{$('#sb-dates').hidden=$('#sb-window').value!=='range'};
 $('form').onsubmit=e=>{
  e.preventDefault();
  if(term.value.trim()&&!add())return;
  const from=$('#sb-from').value,to=$('#sb-to').value,win=$('#sb-window').value;
  if(win==='range'&&(!from||!to||from>to)){note.textContent='Select a start and end date in order.';return}
  if(win==='after'&&(!M.after.start||!M.after.end)){note.textContent='Set After dates in Periods, or choose a range.';return}
  const empty=!list.length;
  M.configure({include:list.join(', '),rule:$('#sb-rule').value,exclude:empty?'':$('#sb-exclude').value,
   field:empty?'':$('#sb-type').value,confirm:$('#sb-confirm').checked,window:win,from,to});
  dialog.close();window.signalRefreshBoard();
 };
 dialog.onclose=()=>dialog.remove();paint();dialog.showModal();
}
root.SignalTerms={edit,split};
})(globalThis);
