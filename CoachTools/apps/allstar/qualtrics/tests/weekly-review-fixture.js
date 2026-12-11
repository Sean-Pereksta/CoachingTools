'use strict';

// Invented people and call counts. All four coaches use the same Saturday reporting cutoff.
const cutoff = '2026-12-12';
const weeks = ['2026-11-14', '2026-11-21', '2026-11-28', '2026-12-05', cutoff];
const behaviors = {
  wiper: ['Wiper Offer', 'Sales practice'],
  caller: ['Caller Name', 'Call quality'],
  clarify: ['Clarifying Question', 'Discovery'],
  next: ['Confirm Next Step', 'Call quality'],
  summary: ['Appointment Summary', 'Scheduling'],
  coverage: ['Coverage Explanation', 'Discovery']
};
const phrases = {
  wiper:['replacement wipers','offer wipers'], caller:['caller name','use the customer’s name'],
  clarify:['clarifying question','ask a follow-up question'], next:['confirm next step','next appointment step'],
  summary:['appointment summary','summarize the service'], coverage:['coverage explanation','explain the deductible']
};
function ruleEvidence(topic, pulled) {
  const phraseRequirement = terms => ['Coaching description contains any of '+terms.map(term=>'“'+term+'”').join(', ')+'.'];
  const row = {ruleId:'rule-'+topic,ruleName:behaviors[topic][0]+' under 85%',
    ruleVersion:'1',pulled,requirements:phraseRequirement(phrases[topic]),criteria:['Result below 85% on at least 5 eligible calls'],
    lookbackDays:42,
    canVerify:true,historyAvailable:true};
  return topic === 'wiper' ? [row,{...row,ruleId:'rule-wiper-blades',ruleName:'Replacement-blade wording review',
    requirements:phraseRequirement(['blade replacement','new blades'])}] : [row];
}

function shift(date, days) {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function observation(repName, coach, behaviorId, week, overrides = {}) {
  const [behavior, category] = behaviors[behaviorId];
  return {
    week, repId: repName.toLowerCase().replace(/ /g, '-'), repName, coach, team: 'Retail',
    behaviorId, behavior, category, numerator: 9, denominator: 12, goal: 85,
    result: 75, direction: 'higher', minSample: 5, historyAvailable: true,
    source: 'Retail Weekly / Call Behaviors', ruleVersion: '1', ...overrides
  };
}

function fixture() {
  const observations = [], events = [], people = new Map();
  const used = new Set();
  function add(rep, coach, topic, dueDate, state) {
    const key = [rep, coach, topic].join('|');
    if (used.has(key)) throw new Error('Duplicate fixture need ' + key);
    used.add(key);
    const weekEnd = new Date(dueDate + 'T12:00:00Z').getUTCDay();
    const first = shift(dueDate, -((weekEnd + 1) % 7 || 7));
    const coached = state === 'open' ? null : shift(dueDate, state === 'late' ? 1 : 0);
    const start = observation(rep, coach, topic, first, {dueDate});
    people.set(start.repId, {repId: start.repId, repName: rep, coach, team: 'Retail'});
    const stillPracticing = coach==='Taylor Brooks' && topic==='wiper' && ['Kai Chen','Nell Diaz'].includes(rep);
    const matchedRule = ruleEvidence(topic,true)[0];
    const practice = 'Review two eligible calls together and rehearse '+phrases[topic][0]+'.';
    const matches = [{ruleId:matchedRule.ruleId,ruleName:matchedRule.ruleName,ruleVersion:'1',topicVerified:true,
      matchedTerms:[phrases[topic][0]],reason:'Documented practice: '+practice,source:'Documented Coaching / Practice'}];
    if (stillPracticing && rep==='Nell Diaz') matches.push({ruleId:'rule-wiper-blades',
      ruleName:'Replacement-blade wording review',topicVerified:false,matchedTerms:[],
      reason:'A second coaching topic was mentioned without enough wording to verify it.',source:'Documented Coaching / Notes'});
    if (coached) events.push({
      id: 'coaching-' + start.repId + '-' + topic, type: 'coaching', repId: start.repId,
      behaviorId: topic, date: coached, topicVerified: true, owner: coach, practice, ruleMatches:matches,
      nextCheck: stillPracticing ? shift(cutoff,7) : shift(coached,7)
    });
    for (let week = first; week <= cutoff; week = shift(week, 7)) {
      const passed = coached && week >= coached && !stillPracticing;
      observations.push({...start, week,ruleEvidence:ruleEvidence(topic,!passed),
        ...(passed ? {numerator:14,denominator:16,result:87.5} : {})});
    }
  }

  const coaches = [
    {coach: 'Dana Ortiz', names: ['Nico Hall', 'Lena Pike', 'Owen Hale', 'Sid Ellis', 'Quinn Lake'],
      weekly: [[2,1],[2,0],[2,1],[2,1],[2,0]], opens: [
        ['Nico Hall','wiper','2026-11-06'], ['Lena Pike','wiper','2026-11-12'],
        ['Nico Hall','caller','2026-11-19'], ['Lena Pike','clarify','2026-11-26']]},
    {coach: 'Taylor Brooks', names: ['Morgan Reed', 'Jo Bell', 'Avery Cole', 'Arlo Singh', 'Nell Diaz', 'Kai Chen', 'Emery Fox', 'Sam Jones', 'Alex Park', 'Rae Lyons'],
      weekly: [[2,0],[3,1],[3,0],[4,1],[4,1]], opens: [
        ['Morgan Reed','wiper','2026-11-21'], ['Jo Bell','wiper','2026-11-25'],
        ['Arlo Singh','caller','2026-11-26'], ['Nell Diaz','clarify','2026-11-27']]},
    {coach: 'Cameron Mills', names: ['Jules Hart','Gia West','Kit Lane','Ash Shah','Mika Reed'],
      weekly: [[2,1],[2,1],[2,0],[3,0],[3,0]], opens: [['Jules Hart','next','2026-12-02']]},
    {coach: 'Chris Ellis', names: ['Jade Long','Remy Bell','Eli Hunt','Noah Day'],
      weekly: [[2,1],[2,0],[2,0],[2,0],[3,0]], opens: []}
  ];
  for (const {coach, names, weekly, opens} of coaches) {
    for (const [rep, topic, due] of opens) add(rep, coach, topic, due, 'open');
    const pairs = [];
    if (coach === 'Taylor Brooks') {
      pairs.push(...names.filter(n => n !== 'Arlo Singh').slice(0,7).map(n => [n, 'caller']));
      pairs.push(...['Avery Cole','Kai Chen','Nell Diaz'].map(n => [n, 'wiper']));
      pairs.push(...names.slice(0, 6).map(n => [n, 'next']));
      pairs.push(...['Arlo Singh','Alex Park','Morgan Reed'].map(n => [n, 'summary']));
    } else {
      for (const topic of Object.keys(behaviors))
        for (const rep of names) if (!used.has([rep,coach,topic].join('|'))) pairs.push([rep,topic]);
    }
    weekly.forEach(([onTime,late], i) => {
      for (let n = 0; n < onTime + late; n++) {
        const [rep,topic] = pairs.shift();
        add(rep,coach,topic,shift(weeks[i], -1), n < onTime ? 'on-time' : 'late');
      }
    });
  }
  for (const date of ['2026-09-30','2026-11-07']) events.push({
    id:'earlier-blades-'+date,type:'coaching',repId:'morgan-reed',behaviorId:'wiper',date,
    owner:'Taylor Brooks',topicVerified:true,practice:'Demonstrated the blade replacement question.',
    ruleMatches:[{ruleId:'rule-wiper-blades',ruleName:'Replacement-blade wording review',
      topicVerified:true,matchedTerms:['blade replacement'],reason:'Practice note includes “blade replacement”.',source:'Documented Coaching / Practice'}]
  });
  return {week: cutoff, cutoff, roster: [...people.values()], observations, events,
    settings: {dueDays:7, checkDays:7, repeatThreshold:2, behindDays:14}};
}

module.exports = {fixture, observation, shift, cutoff, weeks};
