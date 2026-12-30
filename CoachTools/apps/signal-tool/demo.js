/* Fictional examples for offline walkthroughs. Never imported into MyOne. */
window.signalSample=()=>{
 const periods=[],stats=[],events=[],teams=[];
 const names=['Jordan Lee','Cameron White','Blair Chen','Marley Brooks','Sam Reed','Morgan Stone','Taylor Adams','Casey Walker','Reese Park','Kerry Fisher','River Nolan','Robin Cruz'];
 const email=n=>n.toLowerCase().replace(' ','.')+'@example.invalid';
 const pages=['Call search','Topic explorer','Save the Sale','Quality reviews','Trend board'];
 const start='2026-09-06',shift=SignalEngine.shift;
 let seed=957;
 function rnd(n){seed=seed*16807%2147483647;return Math.floor(seed/2147483647*n)}
 for(let t=0;t<16;t++){
  const date=shift(start,t*7),users=[],details=[];
  for(let i=0;i<names.length;i++){
   const name=names[i],id=email(name),coach=i===1?'C. White':name;
   const logins=4+rnd(12),pagesSeen=logins*2+rnd(28),calls=i===0?45+rnd(12):i===9?1:4+i+rnd(14)+Math.floor(t/3);
   users.push({name,email:id,logins,pages:pagesSeen,calls});
   for(const page of pages)details.push({email:id,page,count:rnd(9)+1});
   for(let r=0;r<6;r++){
    const rep='Associate '+(i*6+r+1),o=25+rnd(56),j=12+rnd(40);
    const cash=.31+Math.min(calls,32)*.005+rnd(8)*.01+t*.0018;
    stats.push({Date:date,Sheet:coach,Name:rep,'Consumer Appointments':Math.round(o*cash),'Consumer Opportunities':o,'Wiper Count':Math.round(j*(.16+(i%4)*.035+rnd(12)*.01)),'Wiper Jobs':j});
    if(rnd(10)<7)events.push({'Coaching Date':shift(date,rnd(7)),'Associate Name':rep,'Job Coach':name,'Coaching Type':r%2?'Call Quality':'Appt Rate',Description:rnd(34)<calls&&r!==5?'Reviewed a Qualtrics call and practiced a clarifying question.':r%3?'Role play on price objections and discounts.':'Discussed wipers and the appointment close.'});
   }
  }
  periods.push({file:'Sample week '+(t+1),start:date,end:shift(date,6),id:'demo-'+t,days:7,users,details});
 }
 for(const [i,name] of ['North','Central','West'].entries())teams.push({id:'team-'+i,name,members:names.slice(i*4,i*4+4).map(email)});
 return {periods,teams,stats,events};
};
