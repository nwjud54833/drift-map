import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import ts from 'typescript';
const read=file=>fs.readFileSync(file,'utf8').replaceAll('\r','');
const files=fs.readdirSync('src',{recursive:true}).filter(f=>/\.tsx?$/.test(f));
const all=files.map(f=>read('src/'+f)).join('\n');
assert.doesNotMatch(all,/Math\.random\(|Date\.now\(|requestAnimationFrame|setInterval\(|setTimeout\(|\bfetch\(|https?:\/\/|@keyframes/);
const src=read('src/data.ts'),mod={};
const code=ts.transpile(src,{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022});
new Function('exports','require',code)(mod,createRequire(resolve('src/data.ts')));
assert.deepEqual(mod.boundaries,[0,210,390,600,780,1200,1440,1620,1800]);
assert.equal(mod.duration,1800);assert.equal(mod.fps,30);
assert.equal(mod.report.join('\n'),read('public/product/stdout.txt').trimEnd());
assert.equal(mod.commentRows.length,4);
assert.deepEqual(mod.commentRows,read('public/product/comment.md').split('\n').filter(x=>/^\| (BREAKING|WARNING)/.test(x)).map(x=>x.split('|').slice(1,-1).map(s=>s.replaceAll('`','').trim())));
assert.equal(mod.typed(860),mod.command.length);
assert.equal(new Set(mod.keystrokes).size,mod.command.length);
assert.equal((Number(mod.v2.total)/100).toFixed(2),'0.13');
assert.equal((mod.v1.total/100).toFixed(2),'12.99');
assert(mod.copy.every(s=>s.split(' ').length<=6));
assert.equal(files.filter(x=>x.startsWith('scenes')).length,8);
assert.match(read('src/index.ts'),/registerRoot\(Root\)/);
assert.match(read('src/Root.tsx'),/id="DriftMap"/);
const lock=JSON.parse(read('package-lock.json'));
for(const [k,v] of Object.entries(lock.packages[''].dependencies))assert.equal(lock.packages['node_modules/'+k].version,v);
for(const f of ['Geist-Variable.woff2','GeistMono-Variable.woff2','space-grotesk-latin.woff2']){
 assert.equal(fs.readFileSync('public/fonts/'+f).toString('ascii',0,4),'wOF2');
}
for(const f of ['product/commands.png','branding/driftmap-icon.svg','music.wav','sfx/signature.wav'])assert(fs.statSync('public/'+f).size>128);
const cues=[...new Set([...read('src/audio/Soundtrack.tsx').matchAll(/\[(?:\d+|checkFail),'(\w+)'/g)].map(m=>m[1]).concat(['key0','key1','key2']))];
const missing=cues.filter(k=>!fs.existsSync('public/sfx/'+k+'.wav'));
if(process.argv.includes('--prepared'))assert.deepEqual(missing,[]);
else if(missing.length)console.log('Colab preparation pending for',missing.join(', '));
for(let f=0;f<1800;f++){
 const active=mod.boundaries.slice(0,-1).filter((a,i)=>f>=a-6 && f<mod.boundaries[i+1]+6);
 const inTransition=mod.boundaries.slice(1,-1).some(c=>f>=c-6&&f<c+6);
 assert.equal(active.length,inTransition?2:1);
}
console.log('OK: 1800 frames, 30 fps, 8 scenes, 7 x 12 frame handles, data, registration source, local inputs and pinned dependencies');
