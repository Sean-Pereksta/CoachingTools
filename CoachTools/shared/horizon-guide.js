/* Local, searchable task help. No data or search phrases leave the browser. */
(function(root){
 'use strict';
 const $=id=>document.getElementById(id);
 const motion=$('hzMotion'), media=root.matchMedia?.('(prefers-reduced-motion: reduce)');
 let paused=false;
 try{paused=localStorage.getItem('horizon.pauseSky')==='1'}catch(_){}
 function sky(){
   const quiet=media?.matches||paused;
   document.body.classList.toggle('hz-quiet',!!quiet);
   document.body.classList.toggle('hz-suspended',document.hidden||$('desktop').hidden);
   motion.setAttribute('aria-pressed',String(!quiet));
   motion.textContent=media?.matches?'Reduced motion':quiet?'Play sky':'Pause sky';
   motion.title=media?.matches?'Sky animation is off because reduced motion is enabled on this device.':quiet?'Resume the animated sky and sunrise':'Pause the animated sky and sunrise';
   motion.disabled=!!media?.matches;
 }
 motion.addEventListener('click',()=>{paused=!paused;try{localStorage.setItem('horizon.pauseSky',paused?'1':'0')}catch(_){}sky()});
 media?.addEventListener?.('change',sky);
 document.addEventListener('visibilitychange',sky);
 new MutationObserver(sky).observe($('desktop'),{attributes:true,attributeFilter:['hidden']});sky();
 const launch=(app,page)=>root.CoachToolsDesktop.launchTool(app,page);
 $('hzResearch').onclick=()=>launch('allstar','research');
 $('hzImpact').onclick=()=>launch('signal-tool','outcomes');
 const help=$('uploadHelpDialog'), query=$('hzQuestion'), result=$('hzAnswers');
 $('hzFixImport').onclick=()=>{$('importClose').click();$('hzFixImport').hidden=true;document.querySelector('[data-action="clean-upload-data"]').click()};
 const guide=[
  ['How do I compare the third, fourth and fifth coaching?', 'Open Coachings & Correctives, then Study Builder. Choose After a selected count. Type 3, 4, 5 or any other counts. Pick the result, set the time on each side and run. Use Same people at every count for a consistent comparison group.', 'after 3 4 5 coachings milestones nth event count third fourth fifth compare every session setup','Compare milestones','allstar','study'],
  ['Can two different dates be in the same week?', 'Choose Same reporting week. Pick a matching field on each side and set Week starts to your reporting day. A Tuesday coaching can match Sunday stats. Shift the result date if the export is stamped a week after the period it covers.', 'research same week match align different dates weekly day time sunday monday shift period timing','Match weeks','allstar','study-week'],
  ['How do I use an undated workbook?', 'Attach a roster and choose Match by person or key. Connect a name or ID on each side. To add groups to a dated study, expand Optional roster or extra grouping. A roster can identify members without assigning dates to them.', 'undated no dates list department static mix lookup related connect workbook research file join','Match a list','allstar','study-profile'],
  ['What does a warning after coaching mean?', 'A later warning for the same person and coach falls within your chosen follow-up period. The percentage counts sessions followed by a warning. Warnings per 100 coachings compares two totals. Neither measure tells you what caused the warning.', 'meaning warning follow up corrective correctives per 100 coaching why after checklist','Inspect sessions','allstar','activity'],
  ['What if only some rows are usable?', 'Look under Skipped records and matching details. Review dates, sample sizes, duplicates and rows without a matching key. Valid rows stay available. If the result source is missing, the study can still show the activity count.', 'missing malformed ignored data partial blank skipped rows research errors coverage results unavailable','Open Study Builder','allstar','study'],
  ['How do I count earlier sessions before a warning?', 'Choose Count earlier events. Select Documented Coaching for activity and Checklist for results. Use a lookback in days or complete weeks. Select Exactly or At least, then enter one or more counts.', 'prior before warning earlier coachings days weeks count lookback corrective','Count earlier events','allstar','study-prior'],
  ['How often do correctives follow coaching?', 'Open Coachings & Correctives in Research. Set the comparison periods and search descriptions. Select a coach for their weekly chart, then inspect individual warnings to check which sessions came before or after.', 'corrective warnings follow per 100 sessions verbal written final trend coach checklist','Compare coaches','allstar','activity'],
  ['How do I link a coach to Cash?', 'In Qualtrics Usage choose Retail and Cash. Select the coach, choose Match, then search the Weekly Retail list and save the correct name. Check weekly dates and opportunity counts in Options. If no full week overlaps, the automatic setting can show all available weekly dates.', 'cash missing link attach wrong name appointment rate manually match person alias', 'Open Qualtrics','signal-tool','usage'],
  ['Which Qualtrics numbers went up or down?', 'Select Before and After. Read the small number under each After value. Plus means an increase, minus means a decrease, and zero means no change. A dash means unavailable. Use Sort by change, then choose a heading. Cash and Wipers changes use percentage points.', 'positive negative signed difference board deltas logins pages usage per login calls change before after', 'Compare usage','signal-tool','usage'],
  ['Where are my saved coaching studies?', 'Use Research, then Library. Studies includes coach comparisons, Study Builder setups and guided studies. Filter to Coachings & Correctives to see the first two together. Search by name or folder. Run uses current data.', 'library saved studies setup favorites builder coachings correctives find edit', 'Open study library','allstar','study-library'],
  ['How do I pause the animated background?', 'Under Your tools, choose Pause sky or Play sky. MyOne remembers your choice on this device. A reduced motion setting on your device also turns off the sky animation.', 'living wallpaper sunset background animation star motion menu sky main home pause stop play', 'Find sky control','sky'],
  ['Did my coaching help?', 'Select Change under Coaching in the usage table. Check the before and after rates, how many pairs improved, and how many still lack follow-up. The comparison uses the same associate and excludes the coaching week.', 'outcomes performance success results change impact growth did this help coaching improved before after','See outcomes','signal-tool','outcomes'],
  ['How do I include all coachings?', 'Open Search terms and remove every tag. Apply the change. For a narrower question, type one word or phrase at a time and choose Add. Check the description filter before comparing the results.', 'keywords tags terms phrases descriptions qualtrics sessions coaching narrow','Open Usage','signal-tool','usage'],
  ['How do I see the pages a coach visits?', 'Select their name in the usage table. The right panel ranks up to ten pages. Choose View all for the full list, or Back to overall for the combined list. Named pages need Specific Details in your Qualtrics export.', 'website visits usage logins calls ten top pages','Open Usage','signal-tool','usage'],
  ['Who stands out on this team?', 'Choose a team and open Outliers below the usage table. Pick a name to see the comparison chart. Page mix checks where people spend their visits. Low or high activity is a reason to investigate.', 'outliers flagged low high unusual peers activity per login calls','Compare coaches','signal-tool','usage'],
  ['How do I restore a Qualtrics team?', 'Open the team builder and import your saved JSON. You can load it before adding a usage workbook. Names stay on the team until their records arrive. Back up your usage before switching browsers or computers.', 'json saved roster backup import usage coach names team builder','Open Usage','signal-tool','usage'],
  ['Where are my other coaches?', 'Choose Change under Your Data View. The default list shows coaches with five or more distinct team members in the latest week of your newest weekly upload. Turn on Show all coaches to see the rest. Apply your selected coaches to connected tools.', 'missing few all hidden five recent coach directory scope select people team filter switch','Choose teams','scope'],
  ['How do I compare directors?', 'In Build report select a grouping column, then check names or choose Only. Use separate sections for individual results, or choose the combined total and verify count and rate rollups. Use Next to review each section.', 'multiple director reports leaders group build export rollup combine','Build report','signal-tool','daily'],
  ['What changes around a holiday?', 'Open Trend Tracking, add a dated workbook and select a measure. Check which dates were available on each side of the holiday. One holiday shows local movement. Several years help establish a repeated pattern.', 'trend tracking christmas time series seasonal holidays excel weeks dates growing falling','Track trends','signal-tool','tracking'],
  ['Can I compare usage changes with Cash changes?', 'Select separate Before and After boards with matched weekly data. Search for coaches or select a team. Expand What moves together on Qualtrics Usage and choose Compare board changes. Review the number of paired observations in Correlations.', 'usage change correlations gain logins coaching impact cash wipers filtered selected team outcome', 'Compare usage','signal-tool','usage'],
  ['Which measures move together?', 'Open Signal Room, expand Analytics and choose Correlations. Pick a target such as Cash and a source. Saved datasets opens the Signal Room library. Exclude unrelated measures and compare the strongest links. Check the number of shared weeks and the graph. A relationship alone cannot establish cause.', 'correlation graph chart discount analytics compare variables relationship strongest','Explore correlations','signal-tool','correlations'],
  ['Where do I compare sales strategies?', 'Open Most Successful Strategies and load the Save the Sale exports. Check the number of opportunities before comparing rates across repair, replacement or rapport groups.', 'save sale success rates heatmaps rapport insurance best strategies','Study strategies','signal-tool','strategy'],
  ['How do I start a research question?', 'Open Research, choose a starting question, then check the metric, terms and dates before running it. Use the results to inspect the number of associates behind each comparison.', 'research allstar study group compare question coaching','Open Research','allstar','research'],
  ['Who still needs coaching?', 'Open Coaching Gaps and verify the team and dates. Review the available coverage for documented coaching, checklist and weekly stats before deciding which follow-ups are due.', 'coaching gaps who needs overdue follow up checklist review','Open Coaching Gaps','coaching-gaps'],
  ['How do I load my first files?', 'Use Clean Upload, choose your Storage folder and review the detected reports before importing. Open Data Manager to check dates, missing files and warnings.', 'upload import folder clean data manager start new files first setup','Open Data Manager','weekly-data'],
  ['How do I refresh saved reports?', 'Choose Update Data after a successful Clean Upload. If the folder has moved, use Clean Upload to select it again. Check the source dates in Data Manager to confirm what changed.', 'update refresh quick upload failed error source saved replace storage data','Open Data Manager','weekly-data'],
  ['Where are the original Signal Room tools?', 'Expand Analytics for Correlations, Causes and Solutions. Reports contains the report builder and saved setups. Data & maps contains the dataset library and Atlas. Use Find a tool to search every section.', 'find original old signal library settings atlas maps tabs','Open Library','signal-tool','library']
 ];
 const stop=new Set('do to how a an i me my is are can in the for of on at and with get you where why what it we does there'.split(' '));
 const words=s=>s.toLowerCase().split(/[^a-z0-9]+/).filter(x=>x&&!stop.has(x)).map(x=>x.replace(/(?:es|s)$/,''));
 const create=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n};
 function search(){
  const tokens=words(query.value);
  result.replaceChildren();
  const active=!!query.value.trim();
  const cards=help.querySelector('.upload-help-options');
  const showUpload=!active||/upload|import|update|refresh/i.test(query.value);
  cards.hidden=$('hzUploadTitle').hidden=!showUpload;
  if(!active)return;
  const ranked=guide.map(row=>{
   const [title,answer,keys]=row, text=title.toLowerCase(),extra=keys.toLowerCase();
   const score=tokens.reduce((n,key)=>n+(text.includes(key)?5:extra.includes(key)?4:answer.toLowerCase().includes(key)?1:0),0);
   return {row,score};
  }).filter(g=>g.score>0).sort((a,b)=>b.score-a.score);
  if(!ranked.length)result.append(create('p','No instructions found. Try “Cash”, “directors”, “teams” or “upload”.'));
  for(const {row:[title,answer,keys,action,app,page]} of ranked.slice(0,4)){
   const card=create('article',''),b=create('button',action+' →');b.type='button';
   b.onclick=()=>{help.close();if(app==='scope')$('changeScope').click();else if(app==='sky'){motion.scrollIntoView({block:'center'});motion.focus()}else launch(app,page)};
   card.append(create('h3',title),create('p',answer),b);result.append(card);
  }
 }
 for(const label of ['First upload','Coach list','Cash matching','Outliers','Directors','Research','Saved studies','Same week','Undated','Holidays']){
   const b=create('button',label);b.type='button';b.onclick=()=>{query.value=label;search();query.focus()};$('hzTopics').append(b);
 }
 query.addEventListener('input',search);
 help.addEventListener('close',()=>{query.value='';search()});
 document.querySelector('[data-action="upload-help"]').addEventListener('click',()=>requestAnimationFrame(()=>query.focus()));
 document.addEventListener('keydown',event=>{
   if(event.key!=='?'||event.ctrlKey||event.altKey||event.metaKey||$('desktop').hidden||document.querySelector('dialog[open]')||event.target.closest?.('input,textarea,select,[contenteditable]'))return;
   event.preventDefault();help.showModal();query.focus();
 });
})(window);
