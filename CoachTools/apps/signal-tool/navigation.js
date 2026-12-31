/* Single navigation tree for the live board and the original report workspace. */
(function(root){
'use strict';
const titles={
 usage:'Qualtrics Usage',research:'Qualtrics Usage · Detailed study',history:'Usage trends',
 tracking:'Trend Tracking',strategy:'Most Successful Strategies',
 library:'Dataset Library',data:'Data & sources',atlas:'Atlas','map-library':'Map Library',daily:'Build report',combo:'Combined reports',
 correlations:'Correlations',causes:'Causes',solutions:'Solutions',settings:'Settings',importRules:'File import rules',
 columnRules:'Column priorities',templates:'Saved report setups',backup:'Backup & restore',audit:'Alignment audit'
};
const legacy=new Set(['library','data','atlas','map-library','daily','combo','correlations','causes','solutions','settings','importRules','columnRules','templates','backup','audit']);
const sections=[
 ['Analytics',['correlations','history','tracking','strategy','causes','solutions']],
 ['Reports',['daily','combo','templates']],
 ['Data & maps',['library','data','atlas','map-library']],
 ['Settings',['settings','importRules','columnRules','backup']]
];
const svg={
 daily:'M5 3H15L20 8V21H5Z M14 3V9H19 M9 13H16 M9 17H14',
 combo:'M3 4H15V16H3Z M9 17V21H21V9H16 M6 8H12M6 12H10',
 library:'M3 4H9V10H3Z M15 4H21V10H15Z M3 14H9V20H3Z M15 14H21V20H15Z',
 data:'M4 6C4 2 20 2 20 6C20 10 4 10 4 6V18C4 22 20 22 20 18V6M4 12C4 16 20 16 20 12',
 atlas:'M2 6L9 3L15 6L22 3V18L15 21L9 18L2 21Z M9 3V18 M15 6V21',
 'map-library':'M12 21S4 14 4 9A8 8 0 1 1 20 9C20 14 12 21 12 21M15 9A3 3 0 1 1 9 9A3 3 0 1 1 15 9',
 correlations:'M3 19L20 5 M9 6A2 2 0 1 0 5 6A2 2 0 1 0 9 6 M19 17A2 2 0 1 0 15 17A2 2 0 1 0 19 17',
 causes:'M4 3H10V9H4Z M14 15H20V21H14Z M7 9V18H14 M12 6H17V12',
 solutions:'M9 17V15C3 10 6 3 12 3S21 10 15 15V17Z M10 21H14 M12 16V11',
 history:'M3 19H21M5 15V10M10 15V5M15 15V9M20 15V3',
 settings:'M3 6H21 M3 12H21 M3 18H21 M8 4V8 M16 10V14 M9 16V20',
 importRules:'M5 12V21H19V12M7 8L12 13L17 8 M12 2V13',
 columnRules:'M5 3H19V21H5Z M5 8H19 M12 8V21',
 templates:'M4 3H20V21H4Z M4 9H20 M10 9V21',
 backup:'M3 9A9 9 0 1 1 4 17 M3 3V9H9 M12 7V12L16 15'
};
const icons={usage:'qualtrics-usage',correlations:'trends-analytics',tracking:'trend-tracking',strategy:'successful-strategies'};
const icon=k=>icons[k]?`<img src="${icons[k]}.png" alt="">`:`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${svg[k]||svg.daily}"/></svg>`;
const $=id=>document.getElementById(id);
const button=id=>`<button data-go="${id}">${icon(id)}${titles[id]}</button>`;
function init(){
 $('nav').innerHTML=button('usage')+sections.map(([title,ids],i)=>`<details ${i<=1?'open':''}><summary>${title}</summary><div>${ids.map(button).join('')}</div></details>`).join('')+
 '<button data-go="roomHelp">How it works</button>';
 $('findTools').onclick=find;
 document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!e.target.closest('input,textarea,select,[contenteditable]')&&!document.querySelector('dialog[open]')){e.preventDefault();find()}
  if(e.key==='Escape')$('workspace').classList.remove('open');
 });
}
function show(id){
 if(id==='analytics')id='correlations';
 const item=id==='research'?'usage':id;
 for(const b of $('nav').querySelectorAll('button')){
  const on=b.dataset.go===item;b.classList.toggle('is-on',on);
  if(on){b.setAttribute('aria-current','page');const parent=b.closest('details');if(parent)parent.open=true}
  else b.removeAttribute('aria-current');
 }
 $('currentView').textContent=titles[id];
 document.body.dataset.tab=id;
 if(innerWidth<850)$('workspace').classList.remove('open');
}
function find(){
 const d=document.createElement('dialog');d.className='sb-dialog';
 d.innerHTML='<div class="sb-line"><h2>Find a tool</h2><button aria-label="Close">×</button></div><input type="search" aria-label="Search Signal Room" placeholder="Try cash, coaching, import, maps…" autofocus><div class="sr-results"></div>';
 const extra={usage:'match names logins calls before after cash coaching teams',research:'search descriptions sessions improvement',daily:'report compare',tracking:'workbook excel dates holidays calendar',library:'datasets charts',data:'files upload import',correlations:'trends & analytics compare charts graphs relationships rank pairs association impact saved data cash',history:'qualtrics graphs activity pages',strategy:'rapport banter rapport sales insurance repair'};
 const results=()=>{
  const terms=d.querySelector('input').value.toLowerCase().split(/\s+/);
  d.querySelector('.sr-results').innerHTML=Object.keys(titles).filter(k=>k!=='audit'&&terms.every(t=>(titles[k]+' '+(extra[k]||'')).toLowerCase().includes(t))).map(button).join('')||'<p>No matches. Try a shorter search.</p>';
 };
 d.oninput=results;d.onclick=e=>{if(e.target.closest('button'))d.close()};
 d.onkeydown=e=>{if(e.key==='Enter'&&e.target.matches('input'))d.querySelector('[data-go]')?.click()};
 d.onclose=()=>d.remove();results();document.body.append(d);d.showModal();
}
root.SignalNavigation={init,show,legacy,titles};
})(globalThis);
