'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {progressRing, eml} = require('../qualtrics/weekly-review-emails.js');

const stamp = {time:'2026-12-12T12:00:00Z',suffix:'weekly-rings'};
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6oAAAAABJRU5ErkJggg==';

function parts(message, type){
  const boundary = message.match(new RegExp('Content-Type: multipart/'+type+'; boundary="([^"]+)"'))[1];
  const split = message.split('--'+boundary);
  assert.equal(split.pop().trim(),'--');
  return split.slice(1).map(p=>p.trim());
}
function body(part){
  assert.match(part,/Content-Transfer-Encoding: base64\r\n\r\n/);
  const lines = part.split('\r\n\r\n')[1].trim().split('\r\n');
  for(const line of lines)assert.ok(line.length<=76);
  return Buffer.from(lines.join(''),'base64');
}

test('three coach rings use the actual fraction and embedded PNG parts scoped to HTML',t=>{
  const strokes=[];
  let arc;
  const ctx={
    beginPath(){},arc(x,y,r,start,end){arc=(end-start)/(2*Math.PI);},
    stroke(){strokes.push([arc,this.strokeStyle]);}
  };
  const canvas={getContext:()=>ctx,toDataURL:()=>'data:image/png;base64,'+png};
  const original=globalThis.document;
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
  globalThis.document={createElement:()=>canvas};
  const numbers=[[12,17,'#995406'],[10,12,'#006575'],[9,12,'#087450']];
  const images=numbers.map(args=>progressRing(...args));
  assert.deepEqual([canvas.width,canvas.height],[84,84]);
  assert.equal(strokes.length,6);
  numbers.forEach(([value,total,color],i)=>{
    assert.equal(strokes[2*i][0],1);
    assert.ok(Math.abs(strokes[2*i+1][0]-value/total)<1e-10);
    assert.equal(strokes[2*i+1][1],color);
    assert.match(images[i],/width="42" height="42" alt=""/);
  });
  const text='71% | 10 of 12 | 9 of 12';
  const report={subject:'Coaching',text,html:text+images.join('')};
  const [plain,related]=parts(eml(report,stamp),'alternative');
  assert.equal(body(plain).toString(),text);
  const [rich,...attachments]=parts(related,'related');
  assert.equal(attachments.length,3);
  const html=body(rich).toString();
  assert.ok(html.includes(text));
  assert.doesNotMatch(html,/data:image|https?:\/\//);
  const ids=[...html.matchAll(/src="cid:([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,3);
  for(const [i,part] of attachments.entries()){
    assert.match(part,/Content-Type: image\/png/);
    assert.match(part,/Content-Disposition: inline;/);
    assert.ok(part.includes('Content-ID: <'+ids[i]+'>'));
    assert.equal(body(part).toString('base64'),png);
  }
  assert.equal(report.html,text+images.join(''),'archive HTML stays self-contained');
  assert.equal(progressRing(0,0),'');
  assert.equal(progressRing(null,3),'');
  assert.equal(strokes.length,6,'missing comparisons have no ring');
  assert.ok(progressRing(0,3));
  assert.equal(strokes.length,7,'a measured zero has only a neutral track');
});

test('no canvas or no rings leaves plain and HTML alternatives intact',()=>{
  assert.equal(progressRing(12,17),'');
  const report={subject:'Saved message',text:'Existing report',html:'<img src="data:image/png;base64,'+png+'">'};
  const message=eml(report,stamp);
  assert.doesNotMatch(message,/multipart\/related|Content-ID:|Content-Type: image\//);
  const [plain,rich]=parts(message,'alternative');
  assert.equal(body(plain).toString(),report.text);
  assert.equal(body(rich).toString(),report.html);
});
