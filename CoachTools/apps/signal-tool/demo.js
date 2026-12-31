/* Fictional examples for offline walkthroughs. Never imported into MyOne. */
window.signalSample=()=>{
 const periods=[],stats=[],events=[],teams=[];
 const names=['Jordan Lee','Cameron White','Blair Chen','Marley Brooks','Sam Reed','Morgan Stone','Taylor Adams','Casey Walker','Reese Park','Kerry Fisher','River Nolan','Robin Cruz'];
 const email=n=>n.toLowerCase().replace(' ','.')+'@example.invalid';
 const pages=['Call search','Topic explorer','Save the Sale','Quality reviews','Trend board','Coaching hub','Call transcripts','Survey results','Team scorecard','Feedback','Appointment follow-up','Call details'];
 const start='2026-09-06',shift=SignalEngine.shift;
 let seed=957;
 function rnd(n){seed=seed*16807%2147483647;return Math.floor(seed/2147483647*n)}
 for(let t=0;t<16;t++){
  const date=shift(start,t*7),users=[],details=[];
  for(let i=0;i<names.length;i++){
   const name=names[i],id=email(name),coach=i===1?'C. White':i===5?'Milo Stone':i===7?'Casey Walkers':name;
   const logins=4+rnd(12),pagesSeen=logins*3+rnd(28),calls=i===0?45+rnd(12):i===9?1:15+i%4+rnd(7)+Math.floor(t/3);
   users.push({name,email:id,logins,pages:pagesSeen,calls});
   if(i===3){details.push({email:id,page:'Local performance explorer',count:pagesSeen});}else{
   let left=pagesSeen;
   for(const [j,page] of pages.entries()){
    const count=j===pages.length-1?left:Math.max(1,Math.min(left-(pages.length-j-1),1+rnd(Math.min(10,left))));
    left-=count;details.push({email:id,page,count});
   }
   }
   for(let r=0;r<6;r++){
    const rep='Associate '+(i*6+r+1),o=25+rnd(56),j=12+rnd(40);
    // Show both directions of change in the fictional coaching walkthrough.
    const cash=.31+Math.min(calls,32)*.005+rnd(8)*.01+t*.0018+([2,7].includes(i)?(.075-t*.010):0);
    stats.push({Date:date,Sheet:coach,Name:rep,'Consumer Appointments':Math.round(o*cash),'Consumer Opportunities':o,'Wiper Count':Math.round(j*(.16+(i%4)*.035+rnd(12)*.01)),'Wiper Jobs':j});
    if(rnd(10)<7)events.push({'Coaching Date':shift(date,rnd(7)),'Associate Name':rep,'Job Coach':name,'Coaching Type':r%2?'Call Quality':'Appt Rate',Description:rnd(34)<calls&&r!==5?'Reviewed a Qualtrics call and practiced a clarifying question.':r%3?'Role play on price objections and discounts.':'Discussed wipers and the appointment close.'});
   }
  }
  periods.push({file:'Sample week '+(t+1),start:date,end:shift(date,6),id:'demo-'+t,days:7,users,details});
 }
 for(const [i,name] of ['North','Central','West'].entries())teams.push({id:'team-'+i,name,members:names.slice(i*4,i*4+4).map(email)});
 // Include a review case with two possible names and a unique fuzzy spelling.
 stats.push({...stats[0],Sheet:'Madison Stone',Name:'Extra associate'});
 const referral=stats.map((s,i)=>({Name:s.Name,'Job Coach':s.Sheet,Date:s.Date,'Consumer Appointments':4+i%5,'Consumer Opportunities':24,'Wipers Asked':20,'Wipers Accepted':i%6}));
 const checks=stats.filter((_,i)=>i%7===0).map((s,i)=>({'Associate Name':s.Name,'Incident Date':s.Date,Incident:i%2?'Listening review':'Follow-up',Description:'Example action', 'Date Served':i%3?s.Date:''}));
 return {periods,teams,stats,events,checks,referral};
};
