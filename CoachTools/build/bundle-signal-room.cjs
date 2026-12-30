// Keep the original offline document self-contained and its restrictive CSP unchanged.
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(__dirname,'../apps/signal-tool');
const read=name=>fs.readFileSync(path.join(dir,name),'utf8').replace(/\r\n/g,'\n').trimEnd();
const source=read('signal-room.html');
const start=source.lastIndexOf('<!-- signal host integration -->');
if(start<0)throw Error('Missing integrated room marker');
const result=source.slice(0,start)+'<!-- signal host integration -->\n<style>\n'+read('room-inline.css')+'\n</style>\n<script>\n'+read('report-audience.js')+'\n'+read('room-bridge.js')+'\n</script></body></html>\n';
if(process.argv.includes('--check')){
 if(result.trimEnd()!==source)throw Error('Run node build/bundle-signal-room.cjs to update the offline room.');
}else fs.writeFileSync(path.join(dir,'signal-room.html'),result);
