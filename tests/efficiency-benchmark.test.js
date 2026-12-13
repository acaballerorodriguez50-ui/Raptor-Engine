import 'fake-indexeddb/auto';
import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import * as db from '../db.js';
import { analyzeSnapshot } from '../analyzer.js';
import { newProject, commit, read, readMany, inspectFiles, sha, mergeFiles } from '../vcs.js';
import { zip, unzip } from '../zip.js';
import { preparePatch } from '../patch.js';
import { saveLesson, findRelevantLessons } from '../learning.js';

let activeDb;
beforeEach(async()=>{
 await db.close();
 activeDb=db.TEMP+crypto.randomUUID().replaceAll('-','');
 db.use(activeDb);
});
afterEach(async()=>{
 await db.close();
 await db.dropTemp(activeDb);
 db.use('oc-assistant');
});

const encoder=new TextEncoder();
const makeFiles=(prefix,count,size=4096)=>{
 const files=Object.create(null);
 for(let i=0;i<count;i++){
  const path=prefix+'/'+String(i).padStart(3,'0')+'.js';
  const line='// fixed efficiency fixture '+i+'\nconst value = '+i+';\n';
  files[path]=encoder.encode(line.repeat(Math.ceil(size/line.length)).slice(0,size));
 }
 return files;
};
const median=values=>{
 const sorted=[...values].sort((a,b)=>a-b);
 return sorted[Math.floor(sorted.length/2)];
};
const measure=async(fn,rounds=5,operationsPerSample=10)=>{
 await fn(); // calentamiento fuera de la muestra
 const samples=[];
 let result;
 for(let i=0;i<rounds;i++){
  const start=performance.now();
  for(let j=0;j<operationsPerSample;j++)result=await fn();
  samples.push((performance.now()-start)/operationsPerSample);
 }
 return{medianMs:Number(median(samples).toFixed(3)),minMs:Number(Math.min(...samples).toFixed(3)),maxMs:Number(Math.max(...samples).toFixed(3)),samplesMs:samples.map(x=>Number(x.toFixed(3))),operationsPerSample,result};
};
const record=(id,fixture,data,measurement)=>console.log('EFFICIENCY_BENCHMARK '+JSON.stringify({
 id,fixture,environment:{node:process.version,platform:process.platform,arch:process.arch},
 ...data,operationsPerSample:measurement.operationsPerSample,medianMs:measurement.medianMs,minMs:measurement.minMs,maxMs:measurement.maxMs,samplesMs:measurement.samplesMs
}));

test('EFF-01 benchmark informativo: análisis estático de fixture fija',async()=>{
 const files=makeFiles('src',32,2048);
 const result=await measure(()=>analyzeSnapshot({n:1,msg:'EFF-01 fixture v1'},files));
 assert.equal(result.result.fileCount,32);
 assert.equal(result.result.totalBytes,Object.values(files).reduce((n,b)=>n+b.length,0));
 record('EFF-01','32 archivos JS × 2 KiB',{files:32,totalBytes:result.result.totalBytes},result);
});

test('EFF-02 benchmark informativo: commit y lectura verificada de snapshot',async()=>{
 const files=makeFiles('src',24,4096);
 const project=await newProject('EFF-02 fixture');
 let expected=project.id+':0';
 const result=await measure(async()=>{
  const saved=await commit(project.id,files,'EFF-02 benchmark','dev',expected);
  expected=saved.id;
  const actual=await read(saved.id);
  assert.deepEqual(Object.keys(actual).sort(),Object.keys(files).sort());
  for(const path of Object.keys(files))assert.equal(await sha(actual[path]),await sha(files[path]));
  return saved;
 });
 assert.equal(result.result.n,51);
 record('EFF-02','24 archivos JS × 4 KiB',{files:24,totalBytes:Object.values(files).reduce((n,b)=>n+b.length,0),rounds:5},result);
});


test('EFF-02A benchmark informativo: commit aislado',async()=>{
 const files=makeFiles('src',24,4096);
 const project=await newProject('EFF-02A fixture');
 let expected=project.id+':0';
 const result=await measure(async()=>{
  const saved=await commit(project.id,files,'EFF-02A commit','dev',expected);
  expected=saved.id;
  return saved;
 });
 assert.equal(result.result.n,51);
 record('EFF-02A','24 archivos JS × 4 KiB; commit aislado',{files:24,totalBytes:Object.values(files).reduce((n,b)=>n+b.length,0),rounds:5},result);
});


test('EFF-02C benchmark informativo: commit con blobs nuevos',async()=>{
 const project=await newProject('EFF-02C fixture');
 let expected=project.id+':0',sequence=0;
 const result=await measure(async()=>{
  sequence++;
  const files=makeFiles('src',24,4096);
  const tag=encoder.encode(String(sequence).padStart(4,'0'));
  for(const path of Object.keys(files)){
   const bytes=files[path].slice();
   bytes.set(tag,0);
   files[path]=bytes;
  }
  const saved=await commit(project.id,files,'EFF-02C new blobs','dev',expected);
  expected=saved.id;
  return saved;
 });
 assert.equal(result.result.n,51);
 record('EFF-02C','24 archivos JS × 4 KiB; contenidos nuevos en cada commit',{files:24,totalBytes:24*4096,rounds:5},result);
});

test('EFF-02B benchmark informativo: lectura verificada aislada',async()=>{
 const files=makeFiles('src',24,4096);
 const project=await newProject('EFF-02B fixture');
 const saved=await commit(project.id,files,'EFF-02B base','dev',project.id+':0');
 const expected=Object.keys(files).sort();
 const result=await measure(async()=>{
  const actual=await read(saved.id);
  assert.deepEqual(Object.keys(actual).sort(),expected);
  for(const path of expected)assert.equal(await sha(actual[path]),await sha(files[path]));
  return actual;
 });
 assert.equal(Object.keys(result.result).length,24);
 record('EFF-02B','24 archivos JS × 4 KiB; read aislado',{files:24,totalBytes:Object.values(files).reduce((n,b)=>n+b.length,0),rounds:5},result);
});


test('EFF-02D benchmark informativo: SHA-256 secuencial de 24 archivos',async()=>{
 const files=makeFiles('src',24,4096);
 const result=await measure(async()=>{
  const hashes=[];
  for(const path of Object.keys(files))hashes.push(await sha(files[path]));
  assert.equal(hashes.length,24);
  assert.ok(hashes.every(x=>/^[a-f0-9]{64}$/.test(x)));
  return hashes;
 });
 record('EFF-02D','24 hashes SHA-256 secuenciales × 4 KiB',{files:24,totalBytes:24*4096,rounds:5},result);
});

test('EFF-03 benchmark informativo: ZIP sin compresión y validación de ida y vuelta',async()=>{
 const files=makeFiles('files',24,4096);
 const result=await measure(async()=>{
  const blob=zip(files);
  const packed=new Uint8Array(await blob.arrayBuffer());
  const actual=unzip(packed);
  assert.deepEqual(Object.keys(actual).sort(),Object.keys(files).sort());
  for(const path of Object.keys(files))assert.deepEqual(actual[path],files[path]);
  return{zipBytes:packed.length};
 });
 record('EFF-03','24 archivos JS × 4 KiB',{files:24,totalBytes:Object.values(files).reduce((n,b)=>n+b.length,0),zipBytes:result.result.zipBytes,rounds:5},result);
});

test('EFF-04 benchmark informativo: preparación de patch controlado',async()=>{
 const files=makeFiles('src',24,2048);
 const target='src/000.js';
 files[target]=encoder.encode('const title = "Old";\\n// stable patch fixture\\n');
 const original=files[target];
 const text=new TextDecoder().decode(original);
 const find='Old',replace='New';
 assert.ok(text.includes(find));
 const snapshot={id:'efficiency-fixture:1',n:1};
 const proposal={baseVersionId:snapshot.id,changes:[{path:target,expectedHash:await sha(original),operations:[{find,replace}]}]};
 const result=await measure(()=>preparePatch(snapshot,files,proposal));
 assert.equal(result.result.changedFiles,1);
 assert.equal(result.result.requiresApproval,true);
 assert.ok(new TextDecoder().decode(result.result.files[target]).includes(replace));
 record('EFF-04','24 archivos JS × 2 KiB; 1 cambio',{files:24,changedFiles:1,totalBytes:Object.values(files).reduce((n,b)=>n+b.length,0)},result);
});

test('EFF-05 benchmark informativo: recuperación de lecciones MEM',async()=>{
 const projectId='efficiency-mem-fixture';
 for(let i=0;i<50;i++){
  await saveLesson({
   scope:'project',projectId,title:(i<10?'Lección relevante ':'Lección distractora ')+i,
   summary:'Fixture fija de recuperación',
   observations:'Caso sintético de benchmark',
   tags:i<10?['eval','js']:['json','css']
  });
 }
 const issue={code:'Eval',path:'src/app.js',detail:'revisar eval dinámica'};
 const result=await measure(()=>findRelevantLessons(projectId,issue),7);
 assert.equal(result.result.length,5);
 assert.ok(result.result.every(x=>x.title.startsWith('Lección relevante ')));
 record('EFF-05','50 lecciones; 10 relevantes; 40 distractoras',{lessons:50,relevant:10,distractors:40,rounds:7},result);
});


test('EFF-07 benchmark informativo: lectura de contexto seleccionado frente a lectura completa',async()=>{
 const files=makeFiles('src',24,4096),project=await newProject('EFF-07 fixture');
 const saved=await commit(project.id,files,'EFF-07 base','dev',project.id+':0');
 const paths=Object.keys(files).slice(0,4);
 const full=await measure(()=>read(saved.id),5,5);
 const selected=await measure(()=>readMany(saved.id,paths),5,5);
 assert.equal(Object.keys(selected.result).length,4);
 const totalBytes=Object.values(files).reduce((n,b)=>n+b.length,0),selectedBytes=paths.reduce((n,path)=>n+files[path].length,0);
 record('EFF-07A','lectura completa para 24 archivos × 4 KiB',{files:24,bytesLoaded:totalBytes,scope:'full-snapshot'},full);
 record('EFF-07B','contexto seleccionado de 4 archivos × 4 KiB',{files:4,projectFiles:24,bytesLoaded:selectedBytes,scope:'selected-only',fullReadMedianMs:full.medianMs},selected);
 assert.equal(selectedBytes,totalBytes/6);
});

test('EFF-08 benchmark informativo: inventario sin conservar el contenido de los archivos',async()=>{
 const files=makeFiles('src',24,4096),project=await newProject('EFF-08 fixture');
 const saved=await commit(project.id,files,'EFF-08 base','dev',project.id+':0');
 const result=await measure(()=>inspectFiles(saved.id),5,5);
 assert.equal(result.result.length,24);
 assert.ok(result.result.every(file=>file.size===4096&&file.validUtf8));
 record('EFF-08','inventario de 24 archivos × 4 KiB; devuelve metadatos',{files:24,totalBytes:24*4096,retainedContentBytes:0},result);
});

test('EFF-06 benchmark informativo: combinación de archivos locales',async()=>{
 const base=makeFiles('src',20,2048);
 const incoming=[];
 for(let i=0;i<5;i++)incoming.push(['src/'+String(i).padStart(3,'0')+'.js',base['src/'+String(i).padStart(3,'0')+'.js']]);
 for(let i=5;i<15;i++)incoming.push(['src/'+String(i).padStart(3,'0')+'.js',encoder.encode('const replaced = '+i+';')]);
 for(let i=0;i<5;i++)incoming.push(['new/'+i+'.js',encoder.encode('const added = '+i+';')]);
 const result=await measure(()=>mergeFiles(base,incoming));
 assert.equal(result.result.unchanged.length,5);
 assert.equal(result.result.replaced.length,10);
 assert.equal(result.result.added.length,5);
 record('EFF-06','20 archivos base; 5 sin cambios, 10 reemplazos, 5 añadidos',{baseFiles:20,incomingFiles:20,unchanged:5,replaced:10,added:5},result);
});
