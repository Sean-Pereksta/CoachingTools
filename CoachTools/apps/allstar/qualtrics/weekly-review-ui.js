/* Weekly coaching workspace. The adapter and the archive feed one shared decision model. */
(function (global) {
  'use strict';
  const actions = ['Act today', 'Coach this week', 'Monitor', 'Recognize progress', 'Check data'];
  const pageSize = 30;
  const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const arr = value => Array.isArray(value) ? value : [];
  const uniq = values => [...new Set(values.filter(Boolean))];
  const uniqueText = values => uniq(values).sort((a,b) => String(a).localeCompare(String(b)));
  const scoped = (item, scope) => (!scope.team || item.team === scope.team) && (!scope.coach || item.coach === scope.coach);
  const day = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const pick = (value, selected) => value === selected ? ' selected' : '';
  const option = (value, label, selected) => '<option value="' + h(value) + '"' + pick(value, selected) + '>' + h(label) + '</option>';
  const options = (items, selected, all) => option('', all, selected) + items.map(v => option(v, v, selected)).join('');
  const button = (action, label, cls = '', attrs = '') => '<button type="button" data-act="' + action + '" class="' + cls + '" ' + attrs + '>' + h(label) + '</button>';
  const label = (name, input) => '<label>' + h(name) + input + '</label>';
  const target = (name, value) => 'data-' + name + '="' + h(value) + '"';
  const compact = value => value == null || value === '' ? '—' : typeof value === 'number' ? value.toLocaleString(undefined, {maximumFractionDigits:1}) : String(value);
  const numberWithUnit = (value, unit) => compact(value) + (value != null && ['%', 'percent', 'percentage'].includes(unit || '%') ? '%' : '');
  function resultText(c) {
    if (!c?.measured && (c?.gap || c?.result == null)) return c?.gap || 'No measured result';
    const sample = c.numerator != null && c.denominator != null ? [compact(c.numerator), compact(c.denominator)].join('/') : '';
    return [c.displayValue || numberWithUnit(c.result,c.unit), sample].filter(Boolean).join(' · ');
  }
  function actionText(c) {
    return c?.action === 'Monitor' && c.nextCheck ? 'Monitor until ' + c.nextCheck : c?.action || 'Check data';
  }
  const tone = action => ['urgent','due','monitor','good','gap'][actions.indexOf(action)] || 'gap';
  const badge = (value,kind) => '<span class="wr-badge wr-' + tone(kind || value) + '">' + h(value) + '</span>';
  const empty = value => '<p class="wr-empty">' + h(value) + '</p>';
  const dateNote = c => [c?.dueDate && 'First coaching due ' + c.dueDate, c?.nextCheck && 'Next check ' + c.nextCheck].filter(Boolean).join(' · ');
  const describe = value => typeof value === 'string' ? value : value?.label || value?.reason || JSON.stringify(value);
  function filterRows(rows, f = {}) {
    const search = String(f.search || '').trim().toLowerCase();
    return rows.filter(row => scoped(row, f) && (!f.needCoach || row.coach===f.needCoach && row.weeklyNeeds>0) && (!f.multiple || row.below >= 2) &&
      (!f.action || row.action === f.action) && (!search ||
        [row.repName,row.coach,row.team,...arr(row.cells).map(c => c.behavior)].some(s => String(s || '').toLowerCase().includes(search))));
  }
  const pageRows = (rows, page = 0, size = pageSize) => rows.slice(page * size, (page + 1) * size);
  const scopeLabel = s => [s?.organization,s?.team,s?.coach].filter(Boolean).join(' / ') || 'All teams and coaches';
  function download(filename, data, type) {
    const objectURL = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], {type}));
    const a = document.createElement('a');
    a.href = objectURL; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(objectURL), 30000);
  }
  function readSettings() {
    try { return JSON.parse(localStorage.getItem('qualtricsWeeklyReviewSettings.v1') || '{}') || {}; }
    catch { return {}; }
  }
  function compactModel(model) {
    const {week,cutoff,scope,behindDays,queue,behaviors,needs,coaches,totals,ruleDetails,ruleCatalog,improvementPairs} = model;
    return {week,cutoff,scope,behindDays,queue,behaviors,needs,coaches,totals,ruleDetails,ruleCatalog,improvementPairs,
      coachingSource:model.coachingSource,ruleGuidance:model.ruleGuidance,opportunityEmails:model.opportunityEmails,
      byRuleReview:model.byRuleReview};
  }
  function mount(root, hooks = {}) {
    if (!root) throw new Error('Weekly Review requires a workspace element.');
    if (root.__weeklyReview) return root.__weeklyReview;
    const archive = global.WeeklyReviewArchive, adapter = global.WeeklyReviewAdapter;
    const engine = global.WeeklyReviewModel, emails = global.WeeklyReviewEmails;
    root.classList.add('wr-workspace');
    const context = () => adapter.context?.() || {};
    const initial = context();
    const state = {
      week: initial.week || day(), team: initial.team || '', coach: initial.coach || '', tab:'Weekly Review',
      view:'queue', action:'', needCoach:'', multiple:false, search:'', page:0, columns:0, settings:readSettings(),
      model:null, weeks:[], availableTeams:[], availableCoaches:[], focus:new Map(), recipients:new Map(),
      exported:[], legacy:[], exclusions:[], readiness:[], roster:[], currentRows:null, history:null,
      selectedRep:'', selectedBehavior:'', queueScroll:0, activity:0, generation:0, cache:new Map(),
      currentArchive:null, currentRevision:null, merge:null, reviewMode:'coach', emailCoach:'', emailFormat:'byRule', lastNotice:''
    };
    const scope = () => ({team:state.team, coach:state.coach,...state.extraScope});
    const teamSettings = team => ({dueDays:7, checkDays:7, repeatThreshold:2, behindDays:14,
      ...(state.settings['*'] || {}), ...(state.settings[team || '*'] || {})});
    const settings = () => ({...teamSettings(state.team),teams:Object.fromEntries(Object.entries(state.settings).filter(([name]) => name !== '*').map(([name]) => [name,teamSettings(name)]))});
    const q = selector => root.querySelector(selector);
    const findRow = id => arr(state.model?.queue).find(r => r.repId === id);
    const findCell = (id,b) => arr(findRow(id)?.cells).find(c => c.behaviorId === b);
    const activity = () => ++state.activity;
    const isCurrent = id => state.activity === id;
    const note = msg => { state.lastNotice = msg; const slot = q('[data-slot="notice"]'); if(slot) slot.textContent = msg; };
    const getFocusKey = coach => JSON.stringify([state.week,state.team,coach]);
    function savePrefs(updated) {
      const all = {...state.settings,[state.team || '*']:updated};
      localStorage.setItem('qualtricsWeeklyReviewSettings.v1', JSON.stringify(all));
      state.settings = all;
    }
    function header() {
      if (hooks.manual || hooks.archiveOnly) {
        const tabs = state.tab === 'Weekly Archive' && !state.model ? ['Weekly Archive'] : ['Weekly Review','Rep History','Weekly Archive'];
        return '<nav class="wr-nav" aria-label="Weekly report">' + tabs.map(name => button('tab',
          name === 'Weekly Review' ? (hooks.archiveOnly ? 'Saved report' : 'Overview') : name,'wr-tab',
          target('tab',name) + (name===state.tab ? ' aria-current="page"' : ''))).join('') + '</nav>';
      }
      const nav = ['Weekly Review','Rep History','Weekly Archive'].map(name => button('tab',name,'wr-tab',target('tab',name) + (name === state.tab ? ' aria-current="page"' : ''))).join('');
      return '<header class="wr-header"><div><span class="wr-parent">All-Star Report / Qualtrics Email</span><h1>' + h(state.tab) +
        '</h1></div><div class="wr-inline">' + button('messages','Messages') + button('individual','Individual Messages') + button('tools','Tools') +
        '</div></header><nav class="wr-nav" aria-label="Coaching workspace">' + nav + '</nav>';
    }
    function shell(body) {
      root.innerHTML = header() + '<main class="wr-body">' + body + '</main><div role="status" aria-live="polite" data-slot="notice" class="wr-notice">' + h(state.lastNotice) + '</div>';
    }
    function scopeFields() {
      if (hooks.manual || hooks.archiveOnly) return '<p class="wr-meta">'+h((hooks.archiveOnly?'Saved week · ':'Week ending ')+state.week+' · '+scopeLabel(scope()))+'</p>';
      const last = state.weeks.filter(w => (!w.scope?.team || !state.team || w.scope.team === state.team) && (!w.scope?.coach || !state.coach || w.scope.coach === state.coach)).map(w => w.week).sort().pop();
      return '<div class="wr-scope">' + label('Reporting week ending','<input type="date" data-field="week" value="' + h(state.week) + '">') +
        label('Team','<select data-field="team">' + options(uniqueText([...state.availableTeams,state.team]),state.team,'All teams') + '</select>') +
        label('Coach','<select data-field="coach">' + options(uniqueText([...state.availableCoaches,state.coach]),state.coach,'All coaches') + '</select>') +
        '<div class="wr-meta"><span>Last archived week</span><strong>' + h(last || 'No archived weeks') + '</strong></div></div>';
    }
    function scheduleRender() {
      if (!state.model) { shell(empty('Loading the weekly coaching queue…')); return; }
      if (state.tab === 'Rep History') { renderHistory(); return; }
      if (state.tab === 'Weekly Archive') { renderArchive(); return; }
      if (state.view === 'settings') { renderSettings(); return; }
      if (state.view === 'email') { renderEmail(); return; }
      if (state.view === 'archive-review') { renderArchiveReview(); return; }
      renderQueue();
    }
    function mergeCurrent(stored, live) {
      const key = r => JSON.stringify([r.week,r.repId,r.behaviorId]);
      const replaced = new Set(live.map(key));
      return stored.filter(r => !replaced.has(key(r))).concat(live);
    }
    // Both the rule results and the report must use each team's saved sample and field settings.
    function sourceSettings(ids) {
      const config = {...teamSettings(''),teams:settings().teams};
      if (ids) {
        config.trackedRuleIds = ids;
        for (const team of Object.values(config.teams)) team.trackedRuleIds = ids;
      }
      return config;
    }
    async function liveInput(week,conf) {
      const result = await adapter.evaluate({week,settings:conf});
      for (const [team,policy] of Object.entries(conf.teams || {})) {
          const alternate = await adapter.evaluate({week,settings:policy});
          for (const key of ['observations','exclusions']) result[key] = arr(result[key]).filter(row => row.team !== team)
            .concat(arr(alternate[key]).filter(row => row.team === team));
          const ids = new Set(arr(alternate.roster).filter(row => row.team === team).map(row => row.repId));
          result.events = arr(result.events).filter(row => !ids.has(row.repId)).concat(arr(alternate.events).filter(row => ids.has(row.repId)));
      }
      result.observations = arr(result.observations).map(row => {
        const policy = conf.teams?.[row.team] || conf;
        const config = {...policy,...policy.behaviors?.[row.behaviorId],...policy.behaviors?.[row.ruleId]};
        const timing = Object.fromEntries(['dueDays','checkDays','critical','materialChange','repeatThreshold'].filter(k => config[k] != null).map(k => [k,config[k]]));
        return {...timing,...row};
      });
      return result;
    }
    async function refresh() {
      const id = activity(), ctx = context(), conf = settings(), sc = scope();
      if(hooks.manual && state.run){
        conf.trackedRuleIds=state.run.ids;
        conf.classification=state.run.inputs.classification;
      }
      const [weeks,epoch] = await Promise.all([archive.listWeeks(),archive.getEpoch()]);
      if (!isCurrent(id)) return;
      state.weeks = weeks; state.epoch = epoch;
      const weekExists = weeks.some(w => w.week === state.week);
      const liveWeek = !hooks.archiveOnly && (!ctx.week || ctx.week === state.week) && (!weekExists || state.liveOverride === state.week);
      const useSources = !!ctx.ready && liveWeek;
      if(hooks.manual && (!state.run || !useSources || !hooks.current())) throw Error('Inputs changed. Generate the weekly report again.');
      state.replacing = useSources && weekExists && state.liveOverride === state.week;
      const baseKey = JSON.stringify([state.week,sc,conf,useSources ? [ctx.revision,state.generation] : 'archived',day()]);
      const persistKey = 'review-v10:' + baseKey;
      const headlineKey = 'recent-queue:' + JSON.stringify([state.week,sc]);
      state.useSources = useSources;
      let saved = state.cache.get(baseKey);
      if (saved?.epoch !== epoch) saved = null;
      if (!saved && !useSources) saved = await archive.getReviewCache(persistKey);
      if (!isCurrent(id)) return;
      if (saved) {
        Object.assign(state,saved.data); scheduleRender(); return;
      }
      if (useSources && !state.model && state.tab === 'Weekly Review') {
        const previous = hooks.manual ? null : await archive.getReviewCache(headlineKey);
        if (!isCurrent(id)) return;
        if (previous) shell(scopeFields() + '<section class="wr-card" aria-busy="true"><h2>Checking loaded sources</h2>' +
          '<p>Previous evaluation · ' + h(previous.total) + ' representatives · ' + h(previous.urgent) + ' to act on today</p>' +
          '<ul>' + previous.first.map(v => '<li>' + h(v) + '</li>').join('') + '</ul></section>');
      }
      const cutoff = state.week < day() ? state.week : day();
      const exact = weeks.find(w => w.week === state.week && (w.scope?.team || '') === sc.team && (w.scope?.coach || '') === sc.coach);
      const sourceConfig = sourceSettings(hooks.manual ? state.run.ids : null);
      if(hooks.manual) hooks.stage('Evaluating selected rules and verifying coaching…',35);
      const evidenceKey = JSON.stringify([state.week,epoch,sourceConfig,useSources ? [ctx.revision,state.generation] : 'archived',cutoff]);
      const reuse = state.raw?.key === evidenceKey ? state.raw : {};
      const [prior,storedEvents,input,emailEvents,asSaved] = await Promise.all([
        reuse.prior || archive.listObservations({through:state.week}), reuse.events || archive.listEvents({through:cutoff}),
        reuse.input || (useSources ? liveInput(state.week,sourceConfig) : Promise.resolve({})),
        archive.listEvents({week:state.week,type:'email-exported'}), !useSources && exact ? archive.getWeek(exact.week,exact.scope) : Promise.resolve(null)
      ]);
      if (!isCurrent(id)) return;
      state.raw = {key:evidenceKey,prior,events:storedEvents,input};
      const roster = arr(input.roster || asSaved?.roster), events = [...storedEvents,...arr(input.events)];
      if(hooks.manual && !roster.length && !arr(input.observations).length)throw Error('No representatives matched the loaded data. Check the names, dates and report filters.');
      const live = arr(input.observations);
      const inReplacement = row => row.week === state.week && scoped(row,sc);
      const removed = [], ids = new Set(roster.map(row => row.repId)), recorded = new Set();
      let all;
      if (state.replacing) {
        const kept = prior.filter(row => {
          // A same-week archive from another team must not supply today's score
          // for a transferred or excluded person. Keep earlier weeks for history.
          if (!inReplacement(row)) return row.week !== state.week;
          if (!ids.has(row.repId) && !recorded.has(row.repId)) {
            recorded.add(row.repId);
            removed.push({repId:row.repId,repName:row.repName,team:row.team,coach:row.coach,
              reason:'Previously archived in this scope. Representative is absent from the replacement roster.'});
          }
          return false;
        });
        all = mergeCurrent(kept,live.filter(inReplacement));
      } else all = mergeCurrent(prior,live);
      if(hooks.manual) {
        if(!hooks.current())throw Error('Inputs changed. Generate the weekly report again.');
        hooks.stage('Comparing previous weeks and checking commitments…',78);
        await new Promise(resolve=>setTimeout(resolve,0));
        if(!isCurrent(id)||!hooks.current())return;
      }
      const modelScope=hooks.manual ? hooks.modelScope(sc,all,roster,live) : sc;
      const model = engine.build({week:state.week,cutoff,scope:modelScope,settings:asSaved?.settings || conf,observations:all,events,roster,
        priorConcerns:input.priorConcerns,scoreRows:input.scoreRows,legacyAppearances:input.legacyAppearances || asSaved?.legacyAppearances,
        coachingSource:input.coachingSource || asSaved?.assessment?.coachingSource,ruleGuidance:input.ruleGuidance || asSaved?.assessment?.ruleGuidance});
      if(hooks.manual && hooks.opportunityEmails){
        hooks.stage('Preparing coaching opportunity emails…',85);
        model.byRuleReview=global.WeeklyRuleReview.build(model,{ids:state.run.ids,settings:conf});
        model.opportunityEmails=await hooks.opportunityEmails(state.run,model,roster);
        if(!isCurrent(id)||!hooks.current())return;
      }
      if(hooks.manual && !model.queue.length && !model.coaches.length)throw Error('No representatives in this scope. Review team, coach and minimum size.');
      const currentRows = all.filter(o => o.week === state.week);
      const owners = [...currentRows,...roster,...model.queue];
      const data = {
        model:compactModel(model), currentRows:model.observations, roster,
        availableTeams:uniqueText([...all.map(r => r.team),...owners.map(r => r.team)]),
        availableCoaches:uniqueText([...all,...owners].filter(r => !sc.team || r.team === sc.team).map(r => r.coach)),
        legacy:arr(input.legacyAppearances || asSaved?.legacyAppearances),
        currentEvents:[...new Map([...storedEvents.filter(e => e.week === state.week && ['coaching','followup'].includes(e.type)),...arr(input.events || asSaved?.events)]
          .map(e => [e.id || JSON.stringify(e),e])).values()],
        exclusions:[...arr(input.exclusions || asSaved?.exclusions),...removed], readiness:arr(input.readiness), evaluatedSettings:asSaved?.settings || conf,
        exported:distinctReports([...arr(asSaved?.emails),...emailEvents.filter(e => e.type === 'email-exported' && e.report &&
          (!sc.team || (e.scope?.team || '') === sc.team) && (!sc.coach || e.report.coach === sc.coach || e.scope?.coach === sc.coach)).map(e => e.report)])
      };
      const entry = {epoch,data};
      state.cache.clear(); state.cache.set(baseKey,entry);
      Object.assign(state,data); scheduleRender();
      if (!useSources) await archive.setReviewCache(persistKey,entry,epoch);
      else await archive.setReviewCache(headlineKey,{
        total:model.queue.length, urgent:model.queue.filter(row => row.action === 'Act today').length,
        first:model.queue.slice(0,5).map(row => [row.repName,row.primary.behavior,actionText(row.primary)].join(' · '))
      },epoch);
    }
    function progress(message = 'Loading the weekly coaching queue…') { shell(scopeFields() + empty(message)); }
    function guards(fn) {
      return async (...args) => {
        try { await fn(...args); }
        catch (err) {
          if (!state.model) shell(empty('Weekly Review could not load.') + button('retry','Try again') + ' ' + button('tools','Open tools'));
          note(err?.message || String(err));
        }
      };
    }
    function activeBars() {
      const counts = new Map();
      for (const r of state.model.queue) {
        if (state.needCoach && (r.coach!==state.needCoach || !r.weeklyNeeds)) continue;
        counts.set(r.action,(counts.get(r.action) || 0) + 1);
      }
      return '<div class="wr-actions" aria-label="Filter by primary action">' + actions.map(a => button('action',a + ' · ' + (counts.get(a) || 0),'wr-chip wr-' + tone(a),target('value',a) + ' aria-pressed="' + (state.action === a) + '"')).join('') + '</div>';
    }
    function pager(page,total,action,size) {
      if (total <= size) return '';
      return '<div class="wr-pager">' + button(action,'Previous','',target('page',page-1) + (page <= 0 ? ' disabled' : '')) + '<span>' +
        (page*size+1) + '–' + Math.min((page+1)*size,total) + ' of ' + total + '</span>' +
        button(action,'Next','',target('page',page+1) + ((page+1)*size >= total ? ' disabled' : '')) + '</div>';
    }
    function rowButton(row,cell,labelText,cls='wr-link') {
      return button('person',labelText,cls,target('rep',row.repId) + ' ' + target('behavior',cell?.behaviorId || ''));
    }
    function recentBadge(r) {
      if (!r) return '';
      const kind={'Fully coached':'full','Partially coached':'partial','No matching coaching':'none'}[r.status] || 'unknown';
      return '<small class="wr-recent wr-recent-'+kind+'">' + h(r.status) + ' · ' + r.matched + '/' + r.flags +
        (r.unknown ? ' · ' + r.unknown + ' to verify' : '') + (r.last ? ' · ' + h(r.last) : '') + '</small>';
    }
    function concernNote(row) {
      const counts=[];
      if (row.priorConcernCount) counts.push('Prior concerns · '+row.priorConcernCount+'×');
      if (row.legacyConcernCount) counts.push('Concern History file · '+row.legacyConcernCount+'×');
      return counts.length ? '<small>'+h(counts.join(' · '))+'</small>' : '';
    }
    function queueBody(rows) {
      if (!rows.length) return empty('No representatives match this view.');
      return '<div class="wr-scroll"><table class="wr-table"><thead><tr><th>Representative</th><th>Behavior and evidence</th><th>Next action</th></tr></thead><tbody>' +
        pageRows(rows,state.page).map(row => {
          const c = (state.needCoach && row.cells.find(item=>item.weeklyNeed)) || row.primary || row.cells[0] || {};
          const other = row.cells.filter(item=>item.weeklyNeed && item.behaviorId!==c.behaviorId).map(item=>item.uncoveredRule || item.behavior);
          return '<tr><td>' + rowButton(row,c,row.repName) + '<small>' + h([row.coach,row.team].filter(Boolean).join(' · ')) +
            '</small>' + recentBadge(row.recent) + concernNote(row) + '<small>' + h(row.below + ' of ' + row.measured + ' measured behaviors below goal') + '</small></td><td><strong>' + h(c.uncoveredRule || c.behavior || 'Unattributed behavior') +
            '</strong><small>' + h(resultText(c)) + '</small>' + (other.length?'<small>Also needs coaching on '+h(other.join(', '))+'</small>':'') +
            '<small>' + h(arr(row.signals).join(' · ')) + '</small></td><td>' + badge(actionText(c),c.action) +
            '<small>' + h(c.reason || row.reason) + '</small><small>' + h(c.uncoveredRule?'':dateNote(c)) + '</small></td></tr>';
        }).join('') + '</tbody></table></div>' + pager(state.page,rows.length,'page',pageSize);
    }
    function matrixBody(rows) {
      const pins = arr(settings().pinned).slice(0,5);
      const items = state.model.behaviors, pinned = pins.map(id => items.find(b => b.behaviorId === id)).filter(Boolean);
      const rest = items.filter(b => !pins.includes(b.behaviorId)).sort((a,b) => (a.category || '').localeCompare(b.category || '') || a.behavior.localeCompare(b.behavior));
      state.columns = Math.min(state.columns, Math.max(0, Math.ceil(rest.length/5)-1));
      const shown = [...pinned,...pageRows(rest,state.columns,5)];
      if (!rows.length || !shown.length) return empty('No measured or tracked behaviors in this view.');
      return pager(state.columns,rest.length,'columns',5) + '<div class="wr-scroll"><table class="wr-table wr-matrix"><thead><tr><th>Representative</th>' +
        shown.map(b => '<th><small>' + h((pins.includes(b.behaviorId) ? 'Pinned · ' : '') + (b.category || 'Behavior')) + '</small>' + h(b.behavior) + '</th>').join('') +
        '</tr></thead><tbody>' + pageRows(rows,state.page).map(row => '<tr><th>' + h(row.repName) + '<small>' +
            h(row.below + ' of ' + row.measured + ' measured behaviors below goal') + '</small>' + recentBadge(row.recent) + concernNote(row) + '</th>' + shown.map(b => {
          const c = row.cells.find(cell => cell.behaviorId === b.behaviorId);
          return '<td>' + (c ? rowButton(row,c,resultText(c) + ' · ' + actionText(c),'wr-cell wr-' + tone(c.action)) : '<span class="wr-muted">No evidence</span>') + '</td>';
        }).join('') + '</tr>').join('') + '</tbody></table></div>' + pager(state.page,rows.length,'page',pageSize);
    }
    function renderResults() {
      const rows = filterRows(state.model.queue,state);
      state.page = Math.min(state.page,Math.max(0,Math.ceil(rows.length/pageSize)-1));
      const out = q('[data-slot="results"]');
      if (out) out.innerHTML = state.view === 'matrix' ? matrixBody(rows) : queueBody(rows);
    }
    function ruleSection(model, historical = false) {
      const details = arr(model.ruleDetails);
      state.ruleGroups = emails.ruleGroups({ruleDetails:details,ruleGuidance:model.ruleGuidance || model.assessment?.ruleGuidance});
      const coverage = emails.ruleCoverage(model);
      const coverageById = new Map(coverage.map(rule => [rule.ruleId,rule]));
      state.historicalGroups = historical;
      const titles = new Map();
      for (const g of state.ruleGroups) titles.set(g.ruleName,(titles.get(g.ruleName) || 0) + 1);
      const headings = state.ruleGroups.map((g,i) => {
        const total = g.rows.length;
        const outcomes = [g.verified + (g.rows.some(r=>r.recentStatus) ? ' recently coached' : ' verified'),g.uncoached + ' without matching coaching'];
        if (g.unknown) outcomes.push(g.unknown + ' unverified or unavailable');
        const dataGap = coverageById.get(g.ruleId)?.unknown;
        if (dataGap) outcomes.push(dataGap + ' without enough rule evidence');
        const name = titles.get(g.ruleName) > 1 ? g.ruleName + ' (' + g.ruleId + ')' : g.ruleName;
        return '<details class="wr-rule-group" data-rule-group="' + i + '"><summary><strong>' + h(name) +
          '</strong><span>' + h(total + (total === 1 ? ' rep' : ' reps') + ' · ' + outcomes.join(' · ')) +
          '</span></summary>' + (g.guidance ? '<div class="wr-coverage-note">'+g.guidance.html+'</div>' : '') + '<div data-rule-body></div></details>';
      }).join('');
      const hasDetails = Array.isArray(model.ruleDetails);
      const zero = coverage.filter(rule => !rule.pulled && rule.assessed > 0);
      const unassessed = coverage.filter(rule => !rule.pulled && !rule.assessed);
      const catalogNotes = (zero.length ? '<p><strong>Zero pulls</strong> · ' + zero.map(rule =>
        h(rule.ruleName + ' (0 of ' + rule.assessed + ' assessed' + (rule.unknown ? ', ' + rule.unknown + ' unassessed' : '') + ')')).join(' · ') + '</p>' : '') +
        (unassessed.length ? '<p><strong>Insufficient evidence</strong> · ' + unassessed.map(rule =>
          h(rule.ruleName + ' (' + rule.people + ' unassessed)')).join(' · ') + '</p>' : '');
      return '<section class="wr-card wr-rule-results"><h2>Representatives pulled by rule</h2>' +
        (headings || catalogNotes ? '<p>' + h('All saved-rule matches · ' + scopeLabel(model.scope) + ' · Week ending ' + model.week) + '</p>' + headings :
          empty(historical && !hasDetails ? 'This revision predates saved per-rule match details.' : 'No saved-rule matches available for this scope and week.')) +
        catalogNotes + '</section>';
    }
    function ruleList(values) {
      return arr(values).length ? '<ul>' + values.map(v => '<li>' + h(describe(v)) + '</li>').join('') + '</ul>' : '';
    }
    function renderRuleGroup(el, showAll = false) {
      const group = state.ruleGroups?.[Number(el.dataset.ruleGroup)];
      if (!group) return;
      const rows = group.rows, body = el.querySelector('[data-rule-body]');
      const count = showAll ? rows.length : Math.min(50,rows.length);
      const head = '<div class="wr-scroll"><table class="wr-table wr-rule-table"><thead><tr><th>Representative</th><th>Rule match</th><th>Coaching status</th><th>Coaching match evidence</th></tr></thead><tbody>';
      const result = rows.slice(0,count).map(r => {
        const person = state.historicalGroups ? '<strong>' + h(r.repName) + '</strong>' : rowButton(r,{behaviorId:r.behaviorId},r.repName);
        const evidenceList = entries => arr(entries).map(e => '<li><strong>' + h(e.date || '') + '</strong> ' + h(e.reason || '') +
          (e.matchedTerms?.length ? '<small>Matched terms · ' + h(e.matchedTerms.join(', ')) + '</small>' : '') +
          (e.source ? '<small>' + h(describe(e.source)) + '</small>' : '') + '</li>').join('');
        const evidence = evidenceList(r.matchedEvidence), prior = evidenceList(r.priorMatchedEvidence);
        const due = [r.firstFlagDate && 'First flagged ' + r.firstFlagDate,r.dueDate && 'Due ' + r.dueDate].filter(Boolean).join(' · ');
        return '<tr><td>' + person + (r.classification ? '<small><b>'+h(r.classification.title)+'</b> '+h(r.classification.tags.join(' · '))+'</small><small>'+h(r.classification.detail)+'</small>' : '') + '<small>' + h([r.coach,r.team].filter(Boolean).join(' · ')) + '</small>'+concernNote(r)+'</td><td><strong>' +
          h(r.behavior || r.ruleName) + '</strong><small>' + h(r.displayValue || resultText(r)) + '</small>' + ruleList(uniq([...arr(r.criteria),...arr(r.sourceEvidence)])) +
          (r.ruleVersion ? '<small>Rule version · ' + h(r.ruleVersion) + '</small>' : '') + '</td><td>' +
          (r.recentStatus ? 'Recent · ' + h([r.recentStatus,r.recentMatchedDate].filter(Boolean).join(' · ')) : '') +
          (r.recentMatch?.kind==='checklist'?'<small>Checklist incident</small>':'') +
          (r.recentReason && !r.recentMatchedDate ? '<small>'+h(r.recentReason)+'</small>' : '') +
          (r.matchedDate ? '<small>First match after flag · ' + h(r.matchedDate) + '</small>' : '') + '<small>' + h(due) + '</small></td><td>' +
          (evidence ? '<ul>' + evidence + '</ul>' : '') + (prior ? '<strong>Before the first flag</strong><ul>' + prior + '</ul>' : '') +
          (r.requirements?.length ? '<strong>Required match</strong>' + ruleList(r.requirements) : '') +
          (!evidence && !prior && !r.requirements?.length ? 'No matching evidence recorded.' : '') + '</td></tr>';
      }).join('');
      body.innerHTML = head + result + '</tbody></table></div>' + (count < rows.length ?
        button('all-rule-rows','Show all ' + rows.length + ' representatives','wr-link') : '');
    }
    function improvement(groups) {
      return arr(groups).length ? h(emails.improvementText(groups)) : 'No paired results';
    }
    function comparison(pair) {
      if (!pair) return '';
      const unit = pair.unit === 'pp' ? '%' : 'number';
      return '<p class="wr-comparison"><strong>After coaching on ' + h(pair.date) + '</strong> · ' +
        h(pair.label) + ' · ' + h(numberWithUnit(pair.beforeAvg,unit)) + ' → ' + h(numberWithUnit(pair.afterAvg,unit)) +
        ' · ' + improvement([pair]) + '</p>';
    }
    function coachingChecks(m) {
      const recent=m.totals.recent;
      if(!recent?.flags || !m.coachingSource)return '';
      const lines=Object.entries(m.coachingSource).map(([kind,counts])=>
        (kind==='checklist'?'Checklist incidents':'Documented coachings')+' · '+counts.inWindow+' of '+counts.loaded+' records in the window');
      const linked=new Set(m.ruleDetails.filter(r=>r.recentRecords>0).map(r=>r.repId)).size;
      const reasons=new Map();
      for(const r of m.ruleDetails){
        if(r.recentMatchedDate)continue;
        const reason=r.recentReason || r.recentStatus;
        reasons.set(reason,(reasons.get(reason)||0)+1);
      }
      const summary='Coaching match check · '+linked+' of '+recent.reps+' flagged reps have dated records in the selected files';
      return '<details class="wr-callout"'+(!recent.matched?' open':'')+'><summary>'+h(summary)+'</summary><p>'+h(lines.join(' · '))+'</p>'+
        [...reasons].map(([reason,n])=>'<p>'+h(n+(n===1?' flag · ':' flags · ')+reason)+'</p>').join('')+
        '<p>Open a rule below to see the saved phrases, match dates and sources for each rep.</p></details>';
    }
    function overview(m) {
      const r = m.totals.recent;
      const rate = row => row.rate==null?'—':row.rate+'%';
      const coaches = emails.reportableCoaches(m);
      const repeat = m.queue.filter(row=>row.cells.some(c=>c.measured && c.below && c.signals?.includes('Corrective concern'))).length;
      const tally = t => t ? t.full+' fully coached · '+t.partial+' partially coached · '+t.none+' without a match · '+t.unverified+' unable to verify' : '';
      const history=coaches.some(c=>c.lastSavedWeek || c.due || c.overdueNeeds || !c.weeklyNeed);
      const cards = [['Reps flagged',r?.reps ?? new Set(arr(m.ruleDetails).map(x=>x.repId)).size],
        ['Reps coached',emails.repText(r)],['Recent coaching by flag',emails.flagText(r)],
        ['Overdue reps',m.totals.overdueReps],['On time · 5 weeks',rate(m.totals)]];
      if(m.totals.weeklyNeed)cards[0]=['This week',emails.needText(m.totals)];
      if(!history)cards.splice(3,2,['Reps flagged',r?.reps ?? 0],['Flags to verify',r?.unknown ?? 0]);
      const windowLabel = r?.start ? r.start+' through '+m.cutoff : 'Selected coaching window';
      const note = !r ? 'This saved report predates coverage tracking. Generate from the source files to recalculate.' :
        windowLabel+' · '+tally(r)+' · '+repeat+' repeat concerns'+(r.unknown?' · '+r.unknown+' flags excluded pending verification':'');
      return '<div class="qt-stats">'+cards.map(([k,v])=>'<div><small>'+h(k)+'</small><strong>'+h(v)+'</strong></div>').join('')+'</div>'+
        '<p class="wr-coverage-note">'+h(note)+'</p>'+coachingChecks(m)+
        '<section class="wr-comparison"><h3>Average improvement after coaching</h3><strong>'+improvement(m.totals.improvement)+'</strong>'+
        '<small>Only comparable results before and after coaching count. Positive values mean improvement. Rates use percentage points (pp).</small></section>'+
        '<details class="wr-card" open><summary>Coach accountability · '+coaches.length+(coaches.length===1?' coach':' coaches')+'</summary>'+
        '<p class="wr-coverage-note">Select this week’s count to see who needs coaching. Each behavior counts once per rep. Coverage and improvement follow the current team. '+
        (history?'Deadlines follow the coach responsible when due.':'Timing history starts after the first saved week.')+'</p>'+
        '<div class="wr-scroll wr-coach-scroll"><table class="wr-table wr-coach-standings">'+
        '<thead><tr><th>Coach</th><th>This week</th><th>Reps coached</th><th>Recent coaching by flag</th><th>Avg. improvement</th>'+
        (history?'<th>Completed · 5 weeks</th><th>On time · 5 weeks</th><th>Overdue</th>':'')+'</tr></thead><tbody>'+
        coaches.map(c=>{
          const work=c.weeklyNeed?.reps?button('need-coach',emails.needText(c),'wr-link',target('coach',c.coach)):h(emails.needText(c));
          const saved=c.lastSavedWeek?'<small>'+h(emails.historyText(c))+'</small>':'';
          const timing=c.due || c.lastSavedWeek || c.overdueNeeds || !c.weeklyNeed ?
            '<td>'+h(emails.completionText(c))+(c.due?'<small>'+c.late+' late'+(c.unverified?' · '+c.unverified+' to verify':'')+'</small>':'')+'</td>'+
            '<td>'+rate(c)+(c.due?'<small>'+c.weekly.map(w=>'<span title="'+h(w.week)+'">'+rate(w)+'</span>').join(' · ')+'</small>':'')+'</td>'+
            '<td>'+c.overdueReps+' reps / '+c.overdueNeeds+' needs'+(c.oldestDays?'<small>Oldest '+c.oldestDays+' days</small>':'')+'</td>':
            '<td colspan="3">No earlier report</td>';
          return '<tr><th scope="row">'+h(c.coach)+'<small>'+h(c.status)+'</small>'+saved+'</th><td>'+work+
            (c.weeklyNeed?.urgentReps?'<small>'+c.weeklyNeed.urgentReps+' urgent</small>':'')+'</td>'+
            '<td title="'+h(tally(c.recent))+'">'+h(emails.repText(c.recent))+'</td>'+
            '<td>'+h(emails.flagText(c.recent))+(c.recent?.unknown?'<small>'+c.recent.unknown+' to verify</small>':'')+'</td>'+
            '<td><strong>'+improvement(c.improvement)+'</strong></td>'+(history?timing:'')+'</tr>';
        }).join('')+
          '</tbody></table></div></details>';
    }
    function renderQueue() {
      const m = state.model;
      const ctx = context(), weekExists = state.weeks.some(w => w.week === state.week);
      const sources = !hooks.archiveOnly && ctx.ready && !state.useSources ? '<div class="wr-callout">' + h(weekExists ? 'Showing archived evidence for ' + state.week + '. Reapplying loaded sources replaces this scope’s observations in the next revision.' :
        'Loaded sources are assigned to ' + ctx.week + '.') + ' ' + button('apply-live','Use loaded sources for ' + state.week,'wr-link') + '</div>' : '';
      const issues = state.readiness.length || state.exclusions.length ? '<details class="wr-callout"><summary>Source checks and exclusions (' +
        state.exclusions.length + ' excluded)</summary>' + state.readiness.map(v => '<p>' + h(v) + '</p>').join('') +
        state.exclusions.map(v => '<p>' + h([v.repName,v.source,v.reason].filter(Boolean).join(' · ')) + '</p>').join('') +
        button('tools','Open source and rules tools','wr-link') + '</details>' : '';
      shell(scopeFields() + overview(m) + '<div class="wr-toolbar"><div class="wr-inline">' +
        button('toggle-queue','Action queue',state.view === 'queue' ? 'wr-selected' : '') + button('toggle-matrix','Behavior matrix',state.view === 'matrix' ? 'wr-selected' : '') +
        (hooks.archiveOnly?'':button('settings','Tracked behaviors')) + '</div><div class="wr-inline">' + button('email','Review Emails','wr-primary') +
        (hooks.archiveOnly?savedHistoryButton():button('archive-review','Save to History')) + '</div></div>' +
        sources + issues + (!m.queue.length && !ctx.ready ? '<div class="wr-callout">Load the roster and rule sources to start this week. ' + button('tools','Open tools','wr-link') + '</div>' : '') +
        (state.needCoach?'<div class="wr-callout" data-slot="need-filter" tabindex="-1">'+h(state.needCoach)+' · This week’s coaching needs '+button('clear-need-coach','Clear filter','wr-link')+'</div>':'')+
        activeBars() + '<div class="wr-card"><div class="wr-controls">' +
        label('Find a rep or behavior','<input data-field="search" type="search" value="' + h(state.search) + '">') +
        '<label class="wr-check"><input type="checkbox" data-field="multiple"' + (state.multiple ? ' checked' : '') + '>Show only reps with 2+ behaviors below goal</label>' +
        (state.action ? button('reset-action','Clear action filter','wr-link') : '') + '</div><div data-slot="results"></div></div>' + ruleSection(m));
      renderResults();
    }
    async function selectHistory(repId, behaviorId, rememberScroll = false) {
      if (rememberScroll) state.queueScroll = global.scrollY;
      const id = activity();
      state.selectedRep = repId || ''; state.selectedBehavior = behaviorId || '';
      state.tab = 'Rep History'; state.history = null; renderHistory();
      if (!repId) return;
      const saved = await archive.history(repId);
      if (!isCurrent(id)) return;
      const live = arr(state.currentRows).filter(r => r.repId === repId);
      const row = findRow(repId);
      const events = [...arr(saved.events).filter(e=>!hooks.archiveOnly || (e.week<state.week && e.date<=state.model.cutoff)),...arr(state.currentEvents).filter(e => e.repId === repId)];
      const observations = mergeCurrent(arr(saved.observations).filter(r=>!hooks.archiveOnly || r.week<state.week),live);
      const model = engine.build({week:state.week,cutoff:state.model.cutoff,settings:state.evaluatedSettings || settings(),observations,events,roster:row ? [row] : []});
      state.selectedBehavior ||= row?.primary?.behaviorId || observations.at(-1)?.behaviorId || '';
      state.history = {observations, events, earlier:arr(saved.earlier), timeline:model.history(repId,state.selectedBehavior)};
      renderHistory();
    }
    function backToQueue() {
      activity(); state.tab = 'Weekly Review'; if (!['matrix','queue'].includes(state.view)) state.view = 'queue';
      renderQueue(); requestAnimationFrame(() => global.scrollTo(0,state.queueScroll));
    }
    function renderHistory() {
      const row = findRow(state.selectedRep), c = findCell(state.selectedRep,state.selectedBehavior), data = state.history;
      const activityRules = arr(c?.ruleEvidence).filter(r=>r.pulled===true);
      const repOptions = state.model.queue.slice().sort((a,b) => a.repName.localeCompare(b.repName));
      const behaviors = new Map(arr(row?.cells).map(v => [v.behaviorId,v.behavior]));
      for (const o of arr(data?.observations)) if (o.week <= state.week && o.behaviorId) behaviors.set(o.behaviorId,o.behavior);
      const selectors = '<div class="wr-controls">' + label('Representative','<select data-field="history-rep">' +
        option('','Choose a representative',state.selectedRep) + repOptions.map(r => option(r.repId,r.repName,state.selectedRep)).join('') + '</select>') +
        (state.selectedRep ? label('Behavior','<select data-field="history-behavior">' + [...behaviors].map(([id,name]) => option(id,name,state.selectedBehavior)).join('') + '</select>') : '') +
        button('queue','Return to queue','wr-link') + '</div>';
      const activityLabel = event => event.recordKind==='checklist'?'Checklist incident':eventName(event.type);
      const eventsOn = item => arr(item.events).map(event => '<div><strong>' + h(event.date) + '</strong> · ' + h(activityLabel(event)) +
        (event.topicVerified === false ? ' · Topic unverified' : '') + '<small>' +
        h([event.evidence,event.outcome,event.practice,event.owner && 'Owner ' + event.owner,event.nextCheck && 'Next check ' + event.nextCheck].filter(Boolean).join(' · ')) + '</small></div>').join('');
      let detail = '';
      if (data) {
        const legacyCount = row?.legacyConcernCount || data.earlier[0]?.count;
        const priorRules = arr(state.model.ruleDetails).filter(r=>r.repId===state.selectedRep && r.priorConcernCount);
        const prior = row?.priorConcernCount ? '<details><summary>Prior concerns · '+h(row.priorConcernCount)+'× across saved weeks</summary><p>'+
          h(arr(row.priorConcernWeeks).join(' · '))+'</p>'+priorRules.map(r=>'<p><strong>'+h(r.ruleName)+' · '+h(r.priorConcernCount)+'×</strong> '+
            h(arr(r.priorConcernWeeks).join(' · '))+'</p>').join('')+'</details>' : '';
        const timeline = arr(data.timeline).slice().reverse().map(item => {
          const o = item.observation;
          const sourceInfo = o ? [['Source',o.source],['Rule',o.ruleName || o.ruleId],['Version',o.ruleVersion],['Goal',o.goal == null ? '' : numberWithUnit(o.goal,o.unit)],['Direction',o.direction],['Minimum sample',o.minSample],
            ['Coach at assessment',o.coach],['Team at assessment',o.team],['Agreed practice',o.practice],['Owner',o.owner],['Next check',o.nextCheck]] : [];
          return '<li><strong>' + h(item.week) + '</strong><div>' + (o ? h(resultText(o)) : h(item.gap || 'Reporting week missing')) +
            (o?.historyAvailable === false ? ' · Coaching history unavailable' : '') + '</div>' + eventsOn(item) +
            (o ? '<details><summary>Source evidence</summary><dl>' + sourceInfo.filter(([,v]) => v !== undefined && v !== null && v !== '').map(([k,v]) => '<dt>' + h(k) + '</dt><dd>' + h(describe(v)) + '</dd>').join('') + '</dl>' +
              arr(o.evidence).map(e => '<p>' + h(describe(e)) + '</p>').join('') + '</details>' : '') + '</li>';
        }).join('');
        const notes = arr(data.events).filter(e => e.behaviorId === state.selectedBehavior && e.date <= state.model.cutoff);
        detail = '<div class="wr-card"><h2>' + h(row?.repName || state.selectedRep) + ' · ' + h(behaviors.get(state.selectedBehavior) || 'Behavior history') + '</h2>' +
          (c ? '<p>' + badge(actionText(c),c.action) + ' ' + h(c.reason) + '</p><p>' + h(dateNote(c)) + '</p>' + comparison(c.improvement) : '') +
          prior + (legacyCount ? '<p>Concern History file · ' + h(legacyCount) + '× across all rules. These entries may overlap saved weeks.</p>' : '') +
          (!prior && !legacyCount ? '<p>No prior concerns on file for this rep.</p>' : '') +
          '<ol class="wr-timeline">' + (timeline || '<li>No dated evidence for this behavior.</li>') + '</ol></div>' +
          (notes.length ? '<details class="wr-card"><summary>Dated activity (' + notes.length + ')</summary>' +
            notes.map(e => '<p>' + h(e.date + ' · ' + activityLabel(e)) + ' ' + h(e.evidence || e.practice || e.outcome || '') + '</p>').join('') + '</details>' : '') +
          (state.selectedBehavior && !hooks.archiveOnly ? '<details class="wr-card"><summary>Record coaching or complete a follow-up</summary><form data-form="activity" class="wr-form">' +
            label('Activity','<select name="type">' + option('coaching','Documented coaching','coaching') + option('followup','Follow-up completed','coaching') + '</select>') +
            (activityRules.length>1 ? label('Rule addressed by this coaching','<select name="addressedRule">'+
              option('','Choose the rule for a new coaching','')+activityRules.map(r=>option(r.ruleId,r.ruleName || r.ruleId,'')).join('')+'</select>') : '')+
            label('Date','<input type="date" required name="date" max="' + h(day()) + '" value="' + h(state.model.cutoff) + '">') +
            label('Owner','<input name="owner" value="' + h(c?.owner || row?.coach || '') + '">') +
            label('Agreed practice','<input required name="practice" maxlength="1000">') +
            label('Follow-up outcome, if completed','<input name="outcome" maxlength="1000">') + label('Next check','<input name="nextCheck" type="date">') +
            '<button class="wr-primary" type="submit">Save dated activity</button></form></details>' : '');
      } else detail = empty(state.selectedRep ? 'Loading dated behavior evidence…' : 'Choose a representative to see their behavior history.');
      shell(selectors + detail);
    }
    const eventName = type => ({coaching:'Documented coaching',followup:'Follow-up completed','email-exported':'Email exported',sent:'Manually confirmed sent'}[type] || type);
    function configField(ruleId,key,value,type='text',placeholder='') {
      return '<input data-rule="' + h(ruleId) + '" data-setting="' + h(key) + '" type="' + type +
        '" value="' + h(value ?? '') + '" placeholder="' + h(placeholder) + '"' + (type === 'number' ? ' step="any"' : '') + '>';
    }
    function renderSettings() {
      const config = settings(), rules = arr(adapter.rules(config));
      const settingsRows = rules.map(rule => {
        const r = config.behaviors?.[rule.id] || {};
        const enabled = hooks.manual ? state.run.ids.includes(rule.id) : Array.isArray(config.trackedRuleIds) ? config.trackedRuleIds.includes(rule.id) : rule.selected !== false;
        const pinned = arr(config.pinned).includes(r.behaviorId || rule.behaviorId || rule.id);
        return '<fieldset class="wr-rule" data-ruleid="' + h(rule.id) + '"><legend>' + h(rule.name || rule.id) + '</legend><div class="wr-inline">' +
          '<label class="wr-check"><input type="checkbox" data-setting="tracked"' + (enabled ? ' checked' : '') + '>Track behavior</label>' +
          '<label class="wr-check"><input type="checkbox" data-setting="pinned"' + (pinned ? ' checked' : '') + '>Pin column</label></div><div class="wr-grid">' +
          label('Behavior name',configField(rule.id,'name',r.name || rule.name)) +
          label('Shared behavior ID',configField(rule.id,'behaviorId',r.behaviorId || rule.behaviorId || rule.id)) +
          label('Category',configField(rule.id,'category',r.category || rule.category)) +
          label('Goal',configField(rule.id,'goal',r.goal ?? rule.goal,'number')) +
          label('Goal direction','<select data-setting="direction">' + option('higher','Higher is better',r.direction || rule.direction || 'higher') + option('lower','Lower is better',r.direction || rule.direction) + '</select>') +
          label('Minimum eligible sample',configField(rule.id,'minSample',r.minSample ?? rule.minSample,'number')) +
          label('First coaching due after (days)',configField(rule.id,'dueDays',r.dueDays,'number','Team setting')) +
          label('Follow-up after (days)',configField(rule.id,'checkDays',r.checkDays,'number','Team setting')) +
          label('Critical threshold',configField(rule.id,'critical',r.critical,'number')) +
          label('Material change',configField(rule.id,'materialChange',r.materialChange,'number')) +
          '</div><details><summary>Source column mapping</summary><div class="wr-grid">' +
          ['valueHeader','numeratorHeader','denominatorHeader'].map((key,i) => label(['Result column','Successful opportunities column','Eligible opportunities column'][i],configField(rule.id,key,r[key]))).join('') +
          '</div></details></fieldset>';
      }).join('');
      shell(scopeFields() + '<div class="wr-heading"><h2>Tracked behaviors</h2>' + button('queue','Return to queue','wr-link') +
        '</div><form data-form="settings" class="wr-card"><p>Rules with the same behavior ID share one observation per representative and week. Pin up to five behaviors.</p>' +
        '<div class="wr-grid">' + [['dueDays','First coaching due after (days)',0],['checkDays','Follow-up after (days)',1],['repeatThreshold','Repeated measured misses',1],['behindDays','Behind after overdue days',1]].map(([key,title,min]) =>
          label(title,'<input required type="number" min="' + min + '" step="1" data-default="' + key + '" value="' + h(config[key]) + '">')).join('') +
        '</div>' + (settingsRows || empty('No saved rules yet. Open Tools to create rules or select source files.')) +
        '<div class="wr-inline"><button type="submit" class="wr-primary">Save settings</button>' + button('tools','Open tools') + '</div></form>');
    }
    function saveSettings(form) {
      const old = settings(), updated = {...old,behaviors:{...old.behaviors},trackedRuleIds:[],pinned:[]};
      for (const el of form.querySelectorAll('[data-default]')) updated[el.dataset.default] = Number(el.value);
      for (const group of form.querySelectorAll('[data-ruleid]')) {
        const id = group.dataset.ruleid, cfg = {};
        for (const el of group.querySelectorAll('[data-setting]')) {
          const k = el.dataset.setting;
          if (k === 'tracked' || k === 'pinned') continue;
          if (el.value.trim() === '') continue;
          const val = el.type === 'number' ? Number(el.value) : el.value.trim();
          if (['dueDays','checkDays','minSample','materialChange'].includes(k) && (val < 0 || (!Number.isInteger(val) && k !== 'materialChange'))) throw new Error('Days and samples must be whole, nonnegative numbers.');
          cfg[k] = val;
        }
        if (group.querySelector('[data-setting="tracked"]').checked) {
          updated.trackedRuleIds.push(id);
          if (group.querySelector('[data-setting="pinned"]').checked) updated.pinned.push(cfg.behaviorId || id);
        }
        updated.behaviors[id] = cfg;
        if (cfg.behaviorId && cfg.behaviorId !== id) updated.behaviors[cfg.behaviorId] = {...updated.behaviors[cfg.behaviorId], ...cfg};
      }
      updated.pinned = uniq(updated.pinned);
      if (updated.pinned.length > 5) throw new Error('Choose up to five pinned behaviors.');
      delete updated.teams;
      savePrefs(updated); if(hooks.manual)return hooks.tracking(updated.trackedRuleIds); state.view = 'queue'; note('Tracking settings saved.'); return refresh();
    }
    function getPlan(coach) {
      const key = getFocusKey(coach);
      if (!state.focus.has(key)) state.focus.set(key,emails.defaultFocus(state.model,coach));
      const plan = state.focus.get(key);
      // A refreshed score or a coaching handoff can make an earlier selection invalid.
      for (const [i,pick] of plan.entries()) {
        if (!pick?.repId) continue;
        const row = findRow(pick.repId), cell = row?.cells.find(c => c.behaviorId===pick.behaviorId);
        if (row?.coach!==coach || !cell || !emails.eligibleFocus(cell)) plan[i] = {};
      }
      return plan;
    }
    const byRule = () => state.emailFormat === 'byRule' && !!state.model?.byRuleReview;
    const teamForEmail = () => state.model.byRuleReview.teams.find(team => team.coach === state.emailCoach);
    function emailCoaches() {
      return byRule() ? state.model.byRuleReview.teams.map(team => team.coach) : emails.emailCoachNames(state.model);
    }
    function setEmailFormat(format) {
      state.emailFormat = format === 'classic' ? 'classic' : 'byRule';
      if (!state.model) return;
      if (state.view === 'email' && state.tab === 'Weekly Review') renderEmail();
      hooks.emailFormatChanged?.(state.emailFormat,emailCoaches().length > 0);
    }
    function report(edition, coach) {
      const to = state.recipients.get(getFocusKey(edition === 'executive' ? 'Leadership' : coach)) || '';
      if (byRule()) return global.WeeklyRuleMail.report(state.model.byRuleReview,edition === 'executive' ? null : coach,to);
      return edition === 'executive' ? emails.executive(state.model,{to}) : emails.coach(state.model,coach,
        state.model.opportunityEmails ? {to} : {focus:getPlan(coach).filter(Boolean),to});
    }
    function getCurrentReport() { return report(state.reviewMode,state.emailCoach); }
    function renderCoachSummary(team) {
      // Always rebuild from the data. Do not inject a saved email's HTML.
      const content = document.createElement('template');
      content.innerHTML = global.WeeklyRuleMail.summary(team);
      for (const anchor of content.content.querySelectorAll('a[href^="#"]')) {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'wr-link';
        open.setAttribute('aria-haspopup','dialog');
        open.dataset.act = 'rule-history';
        open.dataset.key = anchor.getAttribute('href').slice(1);
        open.textContent = anchor.textContent;
        anchor.replaceWith(open);
      }
      q('.wr-rule-summary').replaceChildren(content.content);
    }
    function showRuleHistory(opener) {
      if (!byRule() || state.reviewMode !== 'coach') return;
      const team = teamForEmail();
      const person = global.WeeklyRuleMail.people(team).find(p => String(p.key) === opener.dataset.key);
      if (!person) return;
      const dialog = document.createElement('dialog');
      dialog.className = 'wr-rule-dialog';
      dialog.setAttribute('aria-label',person.name + ' progress by rule');
      dialog.innerHTML = '<div class="wr-heading"><h2>Progress by rule</h2>' +
        '<button type="button" autofocus>Close</button></div><div class="wr-scroll">' +
        global.WeeklyRuleMail.history(team,person.key,{popup:true}) + '</div>';
      dialog.querySelector('button').onclick = () => dialog.close();
      dialog.addEventListener('close',() => {
        dialog.remove();
        if (opener.isConnected) opener.focus({preventScroll:true});
      },{once:true});
      root.append(dialog);
      dialog.showModal();
    }
    function renderEmail() {
      const model = state.model, coaches = emailCoaches();
      if (!coaches.includes(state.emailCoach)) state.emailCoach = coaches.includes(state.coach) ? state.coach : coaches[0] || '';
      const isCoach = state.reviewMode === 'coach';
      const canReport = isCoach ? Boolean(state.emailCoach) : Boolean(coaches.length);
      const r = canReport ? getCurrentReport() : null;
      const clickable = canReport && isCoach && byRule();
      const choices = isCoach && !byRule() && !model.opportunityEmails ? model.queue.filter(o => o.coach === state.emailCoach).flatMap(row =>
        row.cells.filter(c => emails.eligibleFocus(c)).map(c => [JSON.stringify([row.repId,c.behaviorId]),row.repName + ' · ' + (c.uncoveredRule || c.behavior)])) : [];
      const plan = canReport && choices.length ? getPlan(state.emailCoach) : [];
      const focus = isCoach && canReport && choices.length ? '<details class="wr-card" open><summary>Coach focus · up to three representatives</summary><div class="wr-focus">' +
        [0,1,2].map(i => {
          const selected = plan[i] || {};
          return '<div>' + label('Representative and behavior ' + (i+1),'<select data-field="focus" data-index="' + i + '">' +
            option('','Leave this slot empty','') + choices.map(([k,v]) => option(k,v,JSON.stringify([selected.repId,selected.behaviorId]))).join('') + '</select>') +
            label('Coach focus wording','<textarea data-field="focus-note" data-index="' + i + '" maxlength="1200"' + (!selected.repId ? ' disabled' : '') + '>' + h(selected.note || '') + '</textarea>') +
            '</div>';
        }).join('') + '</div></details>' : '';
      shell('<div class="wr-heading"><h2>Review and generate</h2>' + button('queue','Return to queue','wr-link') +
        '</div><p>' + h(scopeLabel(scope()) + ' · Week ending ' + state.week) + '</p><div class="wr-controls">' +
        (model.byRuleReview ? label('Email format','<select data-field="email-format">' + option('byRule','Weekly by rule',state.emailFormat) +
          option('classic','Classic',state.emailFormat) + '</select>') : '') +
        label('Email edition','<select data-field="edition">' + option('coach','Coach team email',state.reviewMode) + option('executive',byRule()?'Executive review by rule':model.opportunityEmails?'Executive coaching opportunity review':'Executive coach standings',state.reviewMode) + '</select>') +
        (isCoach ? label('Coach','<select data-field="email-coach">' + coaches.map(name => option(name,name,state.emailCoach)).join('') + '</select>') : '') +
        label('Recipient (optional)','<input type="email" multiple data-field="recipient" value="' + h(r?.to || '') + '">') + '</div>' + focus +
        (r ? '<section class="wr-card"><h3>' + h(r.subject) + '</h3>' +
          (clickable ? '<p>Select a rule to read its description or a rep’s name to open ten weeks of history.</p><div class="wr-rule-summary wr-scroll"></div>' :
            '<pre class="wr-wording">' + h(r.text) + '</pre>') +
          '</section>' : empty('No eligible coach in this format. Check the report scope or choose another format.')) +
        '<div class="wr-toolbar"><div class="wr-inline">' +
        button('export-email','Generate EML','wr-primary',r ? '' : 'disabled') + button('export-package','Email + workbook ZIP','',r ? '' : 'disabled') +
        button('export-workbook','Full queue workbook') + button('export-all','All coach emails + executive ZIP','',coaches.length ? '' : 'disabled') +
        '</div>' + (hooks.archiveOnly?savedHistoryButton():button('archive-review','Save to History')) + '</div>');
      if (clickable) renderCoachSummary(teamForEmail());
    }
    const safeName = value => String(value || 'All').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').slice(0,100);
    const reportKey = r => JSON.stringify([r.audience,r.coach,r.to,r.subject,r.text]);
    function distinctReports(reports) { return [...new Map(reports.map(r => [reportKey(r),r])).values()]; }
    async function exportReport(kind) {
      if(hooks.manual && !hooks.current())throw Error('Generate the weekly report again before exporting.');
      const week = state.week, m = state.model, sc = scope(), stamp = new Date().toISOString();
      const all = kind === 'export-all', coach = !all && state.reviewMode === 'coach' ? state.emailCoach || undefined : undefined;
      if (kind === 'export-workbook') {
        global.XLSX.writeFile(emails.workbook(m,coach,global.XLSX), 'Coaching-queue-' + safeName(coach || sc.team) + '-' + week + '.xlsx');
        note('Full queue workbook generated.'); return;
      }
      if (q('[data-field="recipient"]')?.reportValidity() === false) return;
      const coaches = emailCoaches(), format = state.emailFormat;
      if (!coaches.length || (coach && !coaches.includes(coach))) throw Error('No eligible coach in this scope.');
      const reports = all ? [report('executive'),...coaches.map(c => report('coach',c))] : [getCurrentReport()];
      const r = reports[0];
      if (kind === 'export-email') download(r.filename,emails.eml(r,{time:stamp}),'message/rfc822');
      else {
        const isCurrent = () => state.model === m && state.week === week && state.emailFormat === format && (!hooks.manual || hooks.current());
        const blob = await emails.zip(reports,{model:m,coach,XLSX:global.XLSX,JSZip:global.JSZip,isCurrent});
        if (!isCurrent()) throw new Error('The reporting week or email format changed during export.');
        download((byRule() ? 'Coaching-by-rule-' : 'Coaching-') + safeName(coach || sc.team) + '-' + week + '.zip',blob,'application/zip');
      }
      if(hooks.archiveOnly){note('Saved report exported.');return;}
      for (const exported of reports) await archive.recordEvent({type:'email-exported',date:day(),at:stamp,week,scope:sc,report:exported});
      state.exported = distinctReports([...state.exported,...reports]);
      note(reports.length + (reports.length === 1 ? ' email exported.' : ' emails exported.'));
    }
    function snapshot() {
      const model = state.model, sc = scope();
      const byPair = new Map();
      for (const row of model.queue) for (const cell of row.cells) byPair.set(JSON.stringify([row.repId,cell.behaviorId]),cell);
      const observations = arr(state.currentRows).map(o => {
        const cell = byPair.get(JSON.stringify([o.repId,o.behaviorId]));
        const activeNeed = cell?.need;
        return {...o,...(activeNeed?.firstWeek === o.week ? {dueDate:activeNeed.dueDate || '',dueCoach:activeNeed.dueCoach,dueTeam:activeNeed.dueTeam} : {}),
          ...(activeNeed ? {linkedCoaching:activeNeed.coaching || null,owner:activeNeed.owner,practice:activeNeed.practice} : {}),
          ...(cell?.nextCheck ? {nextCheck:cell.nextCheck} : {})};
      });
      const errors = state.exclusions.filter(e => (!e.team || !sc.team || e.team === sc.team) && (!e.coach || !sc.coach || e.coach === sc.coach));
      // Keep a readable row for every rep and behavior; dated evidence lives in observations.
      const queue = model.queue.flatMap(row => row.cells.map(cell => ({
        repId:row.repId,repName:row.repName,coach:row.coach,team:row.team,behaviorId:cell.behaviorId,
        behavior:cell.behavior,category:cell.category,action:actionText(cell),reason:cell.reason,signals:row.signals.join(', '),
        result:cell.result,eligible:cell.denominator,successful:cell.numerator,measured:cell.measured,
        firstCoachingDue:cell.dueDate,nextCheck:cell.nextCheck,owner:cell.need?.owner || row.coach
      })));
      const summary = ({queue:rows,...metrics}) => metrics;
      const roster=state.roster.filter(r=>scoped(r,sc) && (!model.scope.allowedCoaches || model.scope.allowedCoaches.includes(r.coach)));
      const inScope=new Set([...roster,...observations,...model.queue].map(r=>r.repId));
      return {...(hooks.manual?{inputs:state.run.inputs,assessment:model}:{}),week:state.week,scope:sc,cutoff:model.cutoff,settings:state.evaluatedSettings || settings(),trackedBehaviors:model.behaviors,observations,
        queue,ruleDetails:model.ruleDetails,ruleCatalog:model.ruleCatalog,needs:model.needs,coaches:emails.reportableCoaches(model).map(summary),totals:summary(model.totals),roster,
        events:arr(state.currentEvents).filter(e => (!e.repId || inScope.has(e.repId)) && (!e.date || e.date <= model.cutoff)),
        emails:distinctReports(state.exported),exclusions:errors,legacyAppearances:state.legacy.filter(l => model.queue.some(r => r.repId === l.repId))};
    }
    function archiveManifest(s) {
      const obs = s.observations, measured = obs.filter(o => !o.gap && (o.result != null || o.measured === true));
      return '<dl class="wr-manifest">' + [
        ['Reporting week',s.week],['Scope',scopeLabel(s.scope)],['Tracked behaviors',arr(s.trackedBehaviors).map(b => b.behavior).join(', ') || 'None'],
        ['Assessed results',measured.length],['Missing data',obs.length - measured.length],['Exclusions',arr(s.exclusions).length],
        ...(s.inputs?.keyFiles ? [['Key files',s.inputs.keyFiles.map(f=>f.file).join(', ')],
          ['Report sources',arr(s.inputs.reports).map(f=>[f.file,f.sheet].filter(Boolean).join(' / ')).join(', ')],
          ['Selected rules',arr(s.inputs.rules).map(r=>r.title).join(', ')]]:[]),
        ...(arr(s.inputs?.skipped).length?[['Skipped rules',s.inputs.skipped.map(r=>r.title+' — '+r.reason).join(' · ')]]:[]),
        ['Exported emails',arr(s.emails).length]
      ].map(([k,v]) => '<dt>' + h(k) + '</dt><dd>' + h(v) + '</dd>').join('') + '</dl>' +
        (arr(s.exclusions).length ? '<details><summary>View exclusions</summary><ul>' + s.exclusions.map(v => '<li>' + h([v.repName,v.source,v.reason].filter(Boolean).join(' · ')) + '</li>').join('') + '</ul></details>' : '') +
        arr(s.emails).map(e => '<details><summary>' + h(e.subject) + '</summary><p>' + h(describe(e.included || {})) + '</p><pre class="wr-wording">' + h(e.text) + '</pre></details>').join('');
    }
    function renderArchiveReview() {
      const s = snapshot();
      shell('<div class="wr-heading"><h2>Archive this week</h2>' + button('queue','Return to queue','wr-link') + '</div><div class="wr-card">' +
        archiveManifest(s) + '<p>The archive includes every tracked result in scope, including strengths and representatives outside the email focus.</p>' +
        button('archive-save','Save weekly archive','wr-primary',state.replacing || s.observations.length || s.emails.length || s.needs.length ? '' : 'disabled') + '</div>');
    }
    async function saveArchive() {
      if(hooks.manual && !hooks.current())throw Error('Generate the weekly report again before saving.');
      const s = snapshot(), result = await archive.saveWeek(s);
      await adapter.historyChanged?.();
      state.currentArchive = null; state.tab = 'Weekly Archive'; state.view = 'queue';
      state.weeks = await archive.listWeeks();
      note(result.status === 'duplicate' ? 'This evidence is already archived. Counts are unchanged.' :
        result.status === 'revised' ? 'Correction saved as a new revision. The original is available below.' : 'Week archived.');
      renderArchive();
    }
    function savedHistoryButton(item=state.currentArchive) {
      return item?.revisions.some(r=>r.active && r.revision===item.revision) ?
        button('arch-history','Save to History','wr-primary') : '';
    }
    function archiveList() {
      if (!state.weeks.length) return empty('No weeks archived yet.');
      return '<div class="wr-scroll"><table class="wr-table"><thead><tr><th>Week ending</th><th>Scope</th><th>Coaches</th><th>Reps flagged</th><th>On time</th><th>Overdue reps</th><th>Observations</th><th>Revisions</th><th></th></tr></thead><tbody>' +
        state.weeks.map((w,i) => '<tr><td><strong>' + h(w.week) + '</strong></td><td>' + h(scopeLabel(w.scope)) + '</td><td>' +
          h(w.coachCount??'—')+'</td><td>'+h(w.flagged??'—')+'</td><td>'+h(w.onTimeRate==null?'—':w.onTimeRate+'%')+'</td><td>'+h(w.overdue??'—')+'</td><td>'+h(w.observationCount) +
          '</td><td>' + h(w.revisionCount) + '</td><td><div class="wr-inline">' + button('arch-open','Open week','wr-link',target('index',i)) + ' ' +
          button('arch-history','Save to History','wr-link',target('index',i)) + '</div></td></tr>').join('') + '</tbody></table></div>';
    }
    function renderArchive() {
      let content = archiveList();
      const a = state.currentArchive, file = state.merge;
      if (a) {
        const emailed = distinctReports([...arr(a.snap.emails),...arr(a.log).filter(e => e.type === 'email-exported' && e.report).map(e => e.report)]);
        const sent = arr(a.log).filter(e => e.type === 'sent');
        content = '<div class="wr-heading"><h2>' + h(a.snap.week + ' · ' + scopeLabel(a.snap.scope)) + '</h2>' + button('arch-close','All archived weeks','wr-link') + '</div>' +
          label('Revision','<select data-field="revision">' + a.revisions.map(rev => option(String(rev.revision),'Revision ' + rev.revision + (rev.savedAt ? ' · ' + String(rev.savedAt).slice(0,10) : ''),String(a.revision))).join('') +
          '</select>') + '<div class="wr-card">' + archiveManifest({...a.snap,emails:[]}).replace('<dt>Exported emails</dt><dd>0</dd>','') + '</div>' +
          '<section class="wr-card"><h3>View that week’s email</h3>' + (emailed.length ? emailed.map((r,i) => {
            const confirmed = sent.find(e => e.reportKey === reportKey(r));
            return '<details><summary>' + h(r.subject) + '</summary><pre class="wr-wording">' + h(r.text) +
              '</pre>' + (confirmed ? '<p>Manually confirmed sent · ' + h(confirmed.date) + '</p>' : button('confirm-sent','Manually confirm sent','',target('index',i))) + '</details>';
          }).join('') : empty('No exported email recorded for this revision.')) + '</section>' +
          (savedHistoryButton(a) || '<p>Choose the current revision to save this week to History.</p>') + ' ' +
          button('arch-xlsx','Download weekly Excel summary') + ' ' + button('arch-review','Open reporting week') + ruleSection(a.snap,true);
        a.reports = emailed;
      }
      if (file) {
        const p = file.preview;
        content += '<section class="wr-card"><h2>' + (file.restore ? 'Restore full backup' : 'Merge weekly archive') + '</h2><p>' + h(file.name) + '</p><p>' +
          h(p.additions + ' additions · ' + p.duplicates + ' duplicates · ' + p.conflicts + ' conflicts') + '</p>' +
          (p.details?.length ? '<details><summary>Review changes</summary><ul>' + p.details.map(d => '<li>' + h([d.change,d.kind,d.label || d.key].filter(Boolean).join(' · ')) + '</li>').join('') + '</ul></details>' : '') +
          (file.restore ? '<p>Restoring replaces all local weekly history with this backup, including saved emails and revisions.</p>' :
            (p.conflicts ? label('Overlapping conflicts','<select data-field="conflict"><option value="keep-local">Keep local as current</option><option value="use-incoming">Use incoming as current</option></select>') : '')) +
          '<div class="wr-inline">' + button('merge-confirm',file.restore ? 'Replace local history' : 'Apply merge','wr-primary') + button('merge-cancel','Cancel') + '</div></section>';
      }
      shell('<div class="wr-toolbar"><div class="wr-inline">' + button('backup','Export full backup') + button('import','Merge weekly archive','',target('mode','merge')) +
        button('import','Restore full backup','',target('mode','restore')) + '</div>' + button('legacy','Import earlier appearances','wr-link') +
        '</div><input hidden type="file" accept=".json,application/json" data-field="file"><div class="wr-archive">' + content + '</div>');
    }
    async function openArchive(index,revision) {
      const id = activity(), w = state.weeks[index]; if (!w) return;
      const [snap,revisions,log] = await Promise.all([archive.getWeek(w.week,w.scope,revision),archive.listRevisions(w.week,w.scope),archive.listEvents({week:w.week})]);
      if (!isCurrent(id) || !snap) return;
      const effective = revision || w.revision;
      state.currentArchive = {snap,revisions,revision:effective,index,
        log:log.filter(e => e.week === w.week && scopeLabel(e.scope) === scopeLabel(w.scope) &&
          (effective === w.revision || e.type === 'sent'))};
      renderArchive();
    }
    async function archivedAssessment(s) {
      const original = s.assessment?.queue ? s.assessment : null;
      const cutoff = s.cutoff || s.week;
      const config = s.settings || {}, rows = arr(s.observations);
      const [observations,index] = await Promise.all([archive.listObservations({through:s.week}),archive.reportHistory()]);
      const earlier = observations.filter(r=>r.week<s.week);
      // Register identities across scopes before looking up a prior name-only
      // score, even for reports saved before the by-rule edition existed.
      const scoreHistory=()=>engine.scoreHistory({week:s.week,cutoff,settings:config,roster:s.roster||[],
        observations:[...earlier,...rows],scoreRows:index.rows});
      if (original?.byRuleReview)
        return {...original,byRuleReview:global.WeeklyRuleReview.forDisplay(original.byRuleReview,scoreHistory(),rows)};
      const restored = original || compactModel(engine.build({
        week:s.week,cutoff,settings:config,scope:s.scope,observations:rows,events:s.events,roster:s.roster
      }));
      // Old snapshots retain their original email and dashboard. Build just
      // the new view, never reading live files or replacing the selected week.
      const events = await archive.listEvents({through:cutoff,beforeWeek:s.week});
      const people = new Set(rows.map(r => r.repId));
      const model = engine.build({
        week:s.week,cutoff,settings:config,scope:restored.scope || s.scope,roster:s.roster,
        observations:[...earlier.filter(r=>people.has(r.repId)),...rows],
        events:[...events.filter(e => people.has(e.repId)),...arr(s.events)],
        ruleGuidance:restored.ruleGuidance,coachingSource:restored.coachingSource,legacyAppearances:s.legacyAppearances
      });
      const ids = arr(s.inputs?.rules).length ? s.inputs.rules.map(rule => rule.id) :
        config.trackedRuleIds || uniq(rows.flatMap(row => [row.ruleId,...arr(row.ruleEvidence).map(rule => rule.ruleId)]));
      return {...restored,byRuleReview:global.WeeklyRuleReview.build({...model,scoreHistory},{ids,settings:config})};
    }
    async function legacyImport() {
      const data = await adapter.legacyHistory(settings());
      const records = [...arr(data.observations),...arr(data.legacyAppearances)];
      if (!records.length) {note('No earlier appearances found in the selected history.'); return;}
      await archive.importLegacy(records);
      state.cache.clear(); state.weeks = await archive.listWeeks();
      note('Imported earlier appearances. Name-only records retain unknown dates and behaviors.');
      renderArchive();
    }
    async function applyMerge() {
      const file = state.merge;
      if (!file) return;
      const conflict = q('[data-field="conflict"]')?.value || 'keep-local';
      if (file.restore) await archive.restoreBackup(file.data);
      else await archive.mergeBackup(file.data,{conflicts:conflict});
      await adapter.historyChanged?.();
      state.merge = state.currentArchive = null;
      state.cache.clear(); state.view = 'queue'; state.tab = 'Weekly Archive';
      if(hooks.manual || hooks.archiveOnly){
        hooks.invalidate('Weekly archive updated. Regenerate the report.');
        await root.__weeklyReview.showArchive();
      }else await refresh();
      note(file.restore ? 'Full backup restored.' : 'Weekly archive merged.');
    }
    async function onClick(event) {
      const b = event.target.closest('button[data-act]');
      if (!b || !root.contains(b)) return;
      const a = b.dataset.act;
      if (a === 'messages' || a === 'tools' || a === 'individual') {
        return hooks[{messages:'openMessages',tools:'openTools',individual:'openIndividual'}[a]]?.();
      }
      if (a === 'retry') return refresh();
      if (a === 'tab') {
        if (b.dataset.tab === 'Rep History') return selectHistory(state.selectedRep,state.selectedBehavior,state.tab === 'Weekly Review');
        activity(); state.tab = b.dataset.tab;
        if (state.tab === 'Weekly Archive') {state.weeks = await archive.listWeeks(); renderArchive();}
        else backToQueue();
        return;
      }
      if (a === 'queue') return backToQueue();
      if (a === 'toggle-queue' || a === 'toggle-matrix') {state.view = a.slice(7); renderQueue(); return;}
      if (a === 'need-coach' || a === 'clear-need-coach') {
        Object.assign(state,{needCoach:b.dataset.coach || '',page:0,columns:0,view:'queue',action:'',multiple:false,search:''});
        renderQueue();
        const panel=q('[data-slot="need-filter"]') || q('[data-slot="results"]');
        panel?.focus({preventScroll:true});
        panel?.scrollIntoView({block:'start'});
        return;
      }
      if (a === 'settings') {state.view = 'settings'; renderSettings(); return;}
      if (a === 'email') {state.view = 'email'; renderEmail(); return;}
      if (a === 'rule-history') return showRuleHistory(b);
      if (a === 'archive-review') {state.view = a; renderArchiveReview(); return;}
      if (a === 'action' || a === 'reset-action') {state.action = a === 'action' && state.action !== b.dataset.value ? b.dataset.value : ''; state.page = 0; renderQueue(); return;}
      if (a === 'page' || a === 'columns') {state[a] = Number(b.dataset.page); renderResults(); return;}
      if (a === 'person') return selectHistory(b.dataset.rep,b.dataset.behavior,true);
      if (a === 'all-rule-rows') return renderRuleGroup(b.closest('[data-rule-group]'),true);
      if (a === 'apply-live') {
        if (typeof adapter.setReportingWeek === 'function') await adapter.setReportingWeek(state.week);
        else {
          const date = document.getElementById('reportDate');
          if (!date) throw new Error('Open Tools and set the report date before evaluating this source.');
          date.value = state.week; date.dispatchEvent(new Event('change',{bubbles:true}));
        }
        state.liveOverride = state.week; state.generation++; state.cache.clear();
        note('Reviewing loaded sources for ' + state.week + '.'); return refresh();
      }
      if (a.startsWith('export-')) {
        b.disabled = true;
        try { await exportReport(a); } finally { b.disabled = false; }
        return;
      }
      if (a === 'archive-save') {
        b.disabled = true;
        try { await saveArchive(); } finally { b.disabled = false; }
        return;
      }
      if (a === 'arch-history') {
        b.disabled = true;
        try {
          const item=b.dataset.index==null?state.currentArchive:state.weeks[Number(b.dataset.index)];
          const {week,scope}=item.snap || item;
          const saved=await archive.saveToHistory(week,scope,item.revision);
          await adapter.historyChanged?.();
          if(hooks.archiveOnly)hooks.invalidate('History updated. Regenerate the report.');
          note(saved.week+' saved to History · '+saved.flags+' rule flags. Repeat saves count once.');
        } finally { b.disabled=false; }
        return;
      }
      if (a === 'arch-open') return openArchive(Number(b.dataset.index));
      if (a === 'arch-close') {state.currentArchive = null; renderArchive(); return;}
      if (a === 'arch-review') {
        if(hooks.archiveOnly || hooks.manual){
          const s=state.currentArchive.snap;
          if(hooks.manual)return hooks.openHistory(s);
          const id = activity();
          const restored = await archivedAssessment(s);
          if (!isCurrent(id) || state.currentArchive?.snap !== s) return;
          Object.assign(state,{week:s.week,team:s.scope?.team||'',coach:s.scope?.coach||'',extraScope:s.scope,tab:'Weekly Review',view:'queue',
            model:restored,currentRows:s.observations,currentEvents:s.events,evaluatedSettings:s.settings,roster:arr(s.roster),
            exclusions:arr(s.exclusions),legacy:arr(s.legacyAppearances),page:0,search:'',action:'',needCoach:'',focus:new Map(),recipients:new Map(),
            emailFormat:'byRule',reviewMode:'coach',emailCoach:''});
          return renderQueue();
        }
        const s = state.currentArchive.snap; state.week = s.week; Object.assign(state,{team:s.scope?.team || '',coach:s.scope?.coach || '',liveOverride:'',tab:'Weekly Review',view:'queue'});
        progress(); return refresh();
      }
      if (a === 'arch-xlsx') {
        const s = state.currentArchive.snap;
        return global.XLSX.writeFile(archive.buildWorkbook(s,global.XLSX),'Weekly-archive-' + s.week + '-r' + state.currentArchive.revision + '.xlsx');
      }
      if (a === 'confirm-sent') {
        b.disabled = true;
        try {
          const item = state.currentArchive, r = item.reports[Number(b.dataset.index)];
          await archive.recordEvent({type:'sent',date:day(),at:new Date().toISOString(),week:item.snap.week,scope:item.snap.scope,reportKey:reportKey(r),subject:r.subject});
          await openArchive(item.index,item.revision); note('Manually confirmed sent.');
        } finally { b.disabled = false; }
        return;
      }
      if (a === 'backup') {download('Weekly-coaching-backup-' + day() + '.json',JSON.stringify(await archive.exportBackup()),'application/json'); return;}
      if (a === 'import') {state.importMode = b.dataset.mode; q('[data-field="file"]').click(); return;}
      if (a === 'merge-cancel') {state.merge = null; renderArchive(); return;}
      if (a === 'merge-confirm') {b.disabled = true; try {await applyMerge();} finally {b.disabled = false;} return;}
      if (a === 'legacy') return legacyImport();
    }
    async function onChange(event) {
      const el = event.target, field = el.dataset.field;
      if (field === 'week' || field === 'team' || field === 'coach') {
        if (field === 'week' && !el.value) {el.value = state.week; return;}
        state[field] = el.value; state.liveOverride = ''; state.needCoach=''; state.page = state.columns = 0;
        if (field === 'team') state.coach = '';
        state.selectedRep = state.selectedBehavior = ''; state.tab = 'Weekly Review'; state.view = 'queue';
        progress(); return refresh();
      }
      if (field === 'multiple') {state.multiple = el.checked; state.page = 0; renderResults(); return;}
      if (field === 'history-rep') return selectHistory(el.value,'');
      if (field === 'history-behavior') return selectHistory(state.selectedRep,el.value);
      if (field === 'email-format') return setEmailFormat(el.value);
      if (field === 'edition' || field === 'email-coach') {state[field === 'edition' ? 'reviewMode' : 'emailCoach'] = el.value; renderEmail(); return;}
      if (field === 'recipient') {state.recipients.set(getFocusKey(state.reviewMode === 'executive' ? 'Leadership' : state.emailCoach),el.value.trim()); return;}
      if (field === 'focus') {
        const plan = getPlan(state.emailCoach).slice(), i = Number(el.dataset.index);
        const [repId,behaviorId] = el.value ? JSON.parse(el.value) : [];
        if (repId && plan.some((p,k) => k !== i && p?.repId === repId)) {
          renderEmail(); note('Choose a different representative for each focus slot.'); return;
        }
        plan[i] = repId ? {repId,behaviorId} : {};
        state.focus.set(getFocusKey(state.emailCoach),plan); renderEmail(); return;
      }
      if (field === 'revision') return openArchive(state.currentArchive.index,Number(el.value));
      if (field === 'file' && el.files?.length) {
        const file = el.files[0], data = JSON.parse(await file.text());
        const preview = await archive.previewMerge(data);
        state.merge = {restore:state.importMode === 'restore',name:file.name,data,preview};
        renderArchive(); q('[data-act="merge-confirm"]')?.focus(); return;
      }
    }
    function onInput(event) {
      const el = event.target;
      if (el.dataset.field === 'search') {state.search = el.value; state.page = 0; renderResults();}
      if (el.dataset.field === 'focus-note') {
        const plan = getPlan(state.emailCoach), item = plan[Number(el.dataset.index)];
        if (!item) return;
        item.note = el.value;
        const text = q('.wr-wording');
        if (text) text.textContent = getCurrentReport().text;
      }
    }
    async function onSubmit(event) {
      const form = event.target;
      if (!form.dataset.form) return;
      event.preventDefault();
      if(hooks.archiveOnly)throw Error('Saved reports are read-only. Record follow-up from a generated report.');
      if (form.dataset.form === 'settings') return saveSettings(form);
      const fields = Object.fromEntries(new FormData(form)), {date,nextCheck,type} = fields;
      if (nextCheck && nextCheck < date) throw new Error('Choose a next check on or after the activity date.');
      if (type === 'followup' && !fields.outcome.trim()) throw new Error('Enter the follow-up outcome.');
      const cell = findCell(state.selectedRep,state.selectedBehavior), need=cell?.need;
      const rules = arr(cell?.ruleEvidence).filter(r=>r.pulled===true);
      const addressed = rules.length===1 ? rules[0] : rules.find(r=>r.ruleId===fields.addressedRule);
      if (type==='coaching' && rules.length>1 && !addressed) throw Error('Choose which flagged rule this coaching addressed.');
      delete fields.addressedRule;
      const entry = {...fields,week:state.week,scope:scope(),repId:state.selectedRep,behaviorId:state.selectedBehavior,topicVerified:true,
        ...(need ? {needId:need.id} : {})};
      if (type==='coaching' && addressed) {
        entry.ruleMatches=[{ruleId:addressed.ruleId,ruleVersion:addressed.ruleVersion,topicVerified:true,
          reason:'Recorded for this rule in Weekly Report.',source:'Weekly Report'}];
      }
      const submit = form.querySelector('button[type="submit"]'); submit.disabled = true;
      try {
        await archive.recordEvent(entry);
        if(hooks.manual)return hooks.invalidate('Activity saved. Regenerate to update the report.');
        await refresh();
        await selectHistory(entry.repId,entry.behaviorId);
        note(eventName(type) + ' saved for ' + date + '.');
      } finally { submit.disabled = false; }
    }
    let refreshTimer, dirty = false;
    function changed() {
      if(hooks.archiveOnly)return;
      if(hooks.manual)return hooks.schedule();
      state.generation++; state.cache.clear(); dirty = true;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        if (!root.isConnected || !root.getClientRects().length || state.tab !== 'Weekly Review' || !['matrix','queue'].includes(state.view)) return;
        dirty = false; guards(refresh)();
      },100);
    }
    const onOpen = guards(async () => {
      if (dirty || (state.epoch !== undefined && state.epoch !== await archive.getEpoch())) {dirty = false; await refresh();}
    });
    root.addEventListener('weekly-review-open',onOpen);
    global.addEventListener('weekly-review-inputs-changed',changed);
    root.addEventListener('toggle',event => {
      const group = event.target;
      if (group.matches?.('[data-rule-group]') && group.open && !group.querySelector('[data-rule-body]').childElementCount) renderRuleGroup(group);
    },true);
    root.addEventListener('click',guards(onClick)); root.addEventListener('change',guards(onChange));
    root.addEventListener('input',guards(onInput)); root.addEventListener('submit',guards(onSubmit));
    if(hooks.archiveOnly || hooks.manual){
      const api = {
        reset(){
          activity(); state.generation++; state.cache.clear(); state.raw=null; state.model=null; state.run=null;
          state.currentRows=null; state.currentEvents=[]; state.roster=[]; state.history=state.currentArchive=null;
          state.exported=[];state.exclusions=[];state.legacy=[];state.focus.clear();root.replaceChildren();
        },
        async evaluateRules(week,ids){
          const [input,saved]=await Promise.all([liveInput(week,sourceSettings(ids)),archive.listEvents({through:week,type:'coaching'})]);
          return {...input,events:[...saved,...arr(input.events)]};
        },
        setEmailFormat,
        async generate(run){
          api.reset();
          Object.assign(state,{run,week:run.week,liveOverride:run.week,team:run.team,coach:run.coach,extraScope:run.extraScope,
          tab:'Weekly Review',view:'queue',page:0,columns:0,action:'',needCoach:'',search:'',multiple:false,lastNotice:'',selectedRep:'',selectedBehavior:'',reviewMode:'coach',emailCoach:''});
          await refresh();
          if(!state.model || !hooks.current())throw Error('Inputs changed. Generate the weekly report again.');
          return emailCoaches().length>0;
        },
        async showArchive(snap){
          const id=activity();
          const weeks=await archive.listWeeks();if(!isCurrent(id))return;
          Object.assign(state,{tab:'Weekly Archive',currentArchive:null,weeks});
          const index=snap?weeks.findIndex(w=>w.week===snap.week&&scopeLabel(w.scope)===scopeLabel(snap.scope)):-1;
          if(index>=0)return openArchive(index);
          renderArchive();
        },
        emails(){state.tab='Weekly Review';state.view='email';renderEmail();},
        save(){state.tab='Weekly Review';state.view='archive-review';renderArchiveReview();},
        excel(){global.XLSX.writeFile(emails.workbook(state.model,undefined,global.XLSX),'Weekly-report-'+state.week+'.xlsx');}
      };
      root.__weeklyReview=api;return api;
    }
    scheduleRender();
    const api = {refresh:guards(refresh),ready:null};
    root.__weeklyReview = api; api.ready = api.refresh();
    return api;
  }
  const api = {mount,filterRows,pageRows};
  global.QualtricsWeeklyReviewUI = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
