import 'fake-indexeddb/auto';
import {beforeEach,afterEach,test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as db from '../db.js';
import {fetchGitHubProject,importGitHubProject,findGitHubNameConflict,GITHUB_IMPORT_LIMITS} from '../github-import.js';
import {snaps,read,commit} from '../vcs.js';
import {createRaptorCore} from '../raptor-core.js';

const owner='sample-owner',repo='sample-project',commitSha='1'.repeat(40),treeSha='2'.repeat(40);
const base='https://api.github.com/repos/'+owner+'/'+repo;
beforeEach(()=>db.use(db.TEMP+crypto.randomUUID()));
afterEach(async()=>{db.inject(0);await db.drop()});
const bytes=value=>new TextEncoder().encode(value);
const gitSha=value=>createHash('sha1').update(Buffer.concat([Buffer.from('blob '+Buffer.byteLength(value)+'\0'),Buffer.from(value)])).digest('hex');
const response=(data,{status=200}={})=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const rawResponse=value=>({ok:true,status:200,headers:new Headers(),body:new ReadableStream({start(controller){controller.enqueue(new Uint8Array(Buffer.from(value)));controller.close()}})});
const entry=(path,value,mode='100644')=>({path,type:'blob',mode,size:bytes(value).length,sha:gitSha(value)});
const makeFetch=(files,{truncated=false,extra=[],remoteCommitSha=commitSha,remoteTreeSha=treeSha,ref='main'}={})=>{
 const calls=[];
 const entries=files.map(x=>entry(x.path,x.content,x.mode));
 const fetchImpl=async(url,options={})=>{
  calls.push({url,options});
  if(url===base+'/commits/'+ref)return response({sha:remoteCommitSha,commit:{tree:{sha:remoteTreeSha}}});
  if(url===base+'/git/trees/'+remoteTreeSha+'?recursive=1')return response({sha:remoteTreeSha,truncated,tree:[...entries,...extra]});
  const item=files.find(x=>url==='https://raw.githubusercontent.com/'+owner+'/'+repo+'/'+remoteCommitSha+'/'+x.path);
  if(item)return rawResponse(item.content);
  throw new Error('URL inesperada: '+url);
 };
 return{fetchImpl,calls,entries};
};

test('importa todos los archivos del commit fijo y conserva sus rutas',async()=>{
 const sample=[{path:'README.md',content:'Proyecto de prueba'},{path:'src/main.js',content:'export const ok=true;'},{path:'assets/empty.bin',content:''}];
 const {fetchImpl,calls}=makeFetch(sample);
 const result=await fetchGitHubProject({owner,repo,ref:'main',fetchImpl});
 assert.equal(result.commitSha,commitSha);
 assert.equal(result.treeSha,treeSha);
 assert.equal(result.fileCount,3);
 assert.deepEqual(Object.keys(result.files).sort(),['README.md','assets/empty.bin','src/main.js']);
 assert.equal(new TextDecoder().decode(result.files['src/main.js']),'export const ok=true;');
 assert.equal(calls.filter(x=>x.url.includes('/commits/')).length,1);
 assert.equal(calls.filter(x=>x.url.includes('/git/trees/')).length,1);
 assert.equal(calls.filter(x=>x.url.startsWith('https://raw.githubusercontent.com/')).length,3);
});

test('informa las fases y el avance de descarga sin alterar el resultado de importación',async()=>{
 const {fetchImpl}=makeFetch([{path:'README.md',content:'hello'},{path:'src/main.js',content:'ok'}]);
 const events=[];const result=await fetchGitHubProject({owner,repo,fetchImpl,onProgress:event=>events.push(event)});
 assert.deepEqual(events.map(event=>event.phase),['resolving','tree','downloading','downloading','downloading']);
 assert.equal(events.at(-1).completed,2);assert.equal(events.at(-1).total,2);
 assert.equal(result.fileCount,2);
});

test('limita la lectura del JSON de metadatos de GitHub antes de parsearlo',async()=>{
 const{fetchImpl}=makeFetch([{path:'README.md',content:'hello'}]);
 const oversized=async(url,options)=>url===base+'/commits/main'?new Response(new ReadableStream({start(controller){for(let i=0;i<81;i++)controller.enqueue(new Uint8Array(65536));controller.close()}}),{status:200}):fetchImpl(url,options);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:oversized}),/respuesta demasiado extensa/i);
});

test('rechaza árbol truncado sin descargar ni importar archivos',async()=>{
 const {fetchImpl,calls}=makeFetch([{path:'a.txt',content:'a'}],{truncated:true});
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl}),/truncó el árbol/);
 assert.equal(calls.filter(x=>x.url.startsWith('https://raw.githubusercontent.com/')).length,0);
});

test('rechaza enlaces simbólicos y submódulos',async()=>{
 const symlink=makeFetch([{path:'link',content:'target',mode:'120000'}]);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:symlink.fetchImpl}),/enlace simbólico/);
 const submodule=makeFetch([],{extra:[{path:'vendor/lib',type:'commit',mode:'160000',sha:'3'.repeat(40)}]});
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:submodule.fetchImpl}),/submódulos/);
});

test('rechaza rutas inseguras y colisiones de nombres',async()=>{
 const unsafe=makeFetch([{path:'../escape.txt',content:'x'}]);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:unsafe.fetchImpl}),/Ruta no permitida/);
 const collision=makeFetch([{path:'Assets/logo.png',content:'a'},{path:'assets/Logo.png',content:'b'}]);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:collision.fetchImpl}),/Nombres que solo se diferencian/);
});

test('rechaza tamaño excedido antes de descargar blobs',async()=>{
 const {fetchImpl,calls}=makeFetch([{path:'large.bin',content:'12345'}]);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl,limits:{...GITHUB_IMPORT_LIMITS,fileBytes:4}}),/supera el límite móvil/);
 assert.equal(calls.filter(x=>x.url.startsWith('https://raw.githubusercontent.com/')).length,0);
});

test('rechaza un blob cuya huella no coincide',async()=>{
 const {fetchImpl}=makeFetch([{path:'a.txt',content:'contenido' }]);
 const bad=async(url,options)=>{
  if(url.startsWith('https://raw.githubusercontent.com/'))return rawResponse('manipulado');
  return fetchImpl(url,options);
 };
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:bad}),/descarga supera el límite|tamaño recibido|huella Git no coincide/);
});


test('detiene una descarga que supera el tamaño anunciado sin almacenar el resto',async()=>{
 const {fetchImpl}=makeFetch([{path:'small.txt',content:'abc'}]);
 const oversized=async(url,options)=>{
  if(url.startsWith('https://raw.githubusercontent.com/'))return rawResponse('contenido-mucho-mayor');
  return fetchImpl(url,options);
 };
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:oversized}),/descarga supera el límite permitido/);
});

test('Content-Length comprimido no rechaza archivos vacíos, diminutos o descomprimidos',async()=>{
 const sample=[{path:'README.md',content:'hello world!!'},{path:'.gitkeep',content:''},{path:'tiny.txt',content:'x'}],{fetchImpl}=makeFetch(sample);
 const encodedLengths={'README.md':'33','.gitkeep':'20','tiny.txt':'21'};
 const withEncodedLength=async(url,options)=>{
  if(!url.startsWith('https://raw.githubusercontent.com/'))return fetchImpl(url,options);
  const path=url.split('/').pop(),item=sample.find(x=>x.path===path);
  return{ok:true,status:200,headers:new Headers({'content-length':encodedLengths[path]}),
   body:new ReadableStream({start(c){c.enqueue(bytes(item.content));c.close()}})};
 };
 const result=await fetchGitHubProject({owner,repo,fetchImpl:withEncodedLength});
 assert.equal(result.totalBytes,14);assert.equal(result.files['.gitkeep'].byteLength,0);
 assert.equal(new TextDecoder().decode(result.files['tiny.txt']),'x');
});
test('Content-Length malformado se rechaza y el límite se aplica al cuerpo real',async()=>{
 const sample=[{path:'a.txt',content:'abc'}],{fetchImpl}=makeFetch(sample);
 const malformed=async(url,options)=>url.startsWith('https://raw.githubusercontent.com/')?
  {ok:true,status:200,headers:new Headers({'content-length':'3, 3'}),body:new ReadableStream({start(c){c.enqueue(bytes('abc'));c.close()}})}:fetchImpl(url,options);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:malformed}),/Content-Length no válido/);
 let cancelled=0;
 const oversized=async(url,options)=>url.startsWith('https://raw.githubusercontent.com/')?
  {ok:true,status:200,headers:new Headers({'content-length':'1'}),body:new ReadableStream({start(c){c.enqueue(bytes('abcde'))},cancel(){cancelled++}})}:fetchImpl(url,options);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:oversized}),/supera el límite permitido/);
 assert.equal(cancelled,1);
});
test('cancela las lecturas restantes al fallar una descarga',async()=>{
 const sample=[{path:'a.txt',content:'a'},{path:'b.txt',content:'b'},{path:'c.txt',content:'c'}],{fetchImpl}=makeFetch(sample);
 let cancelled=0;const signals=[];
 const streaming=async(url,options)=>{
  if(!url.startsWith('https://raw.githubusercontent.com/'))return fetchImpl(url,options);
  signals.push(options.signal);const path=url.split('/').pop();
  return{ok:true,status:200,headers:new Headers(),body:new ReadableStream({start(c){c.enqueue(bytes(path==='a.txt'?'too-long':path[0]))},cancel(){cancelled++}})};
 };
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:streaming}),/supera el límite/);
 assert.equal(signals.length,3);assert.ok(signals.every(s=>s.aborted));assert.ok(cancelled>=1);
});

test('rechaza referencias inválidas y repositorios vacíos',async()=>{
 await assert.rejects(fetchGitHubProject({owner:'bad owner',repo,fetchImpl:async()=>{throw Error('no')}}),/válidos/);
 const empty=makeFetch([]);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl:empty.fetchImpl}),/no contiene archivos/);
});

test('rechaza punteros Git LFS sin importar contenido incompleto',async()=>{
 const pointer='version https://git-lfs.github.com/spec/v1\n oid sha256:'+('a'.repeat(64))+'\n size 999\n';
 const {fetchImpl}=makeFetch([{path:'large-model.bin',content:pointer}]);
 await assert.rejects(fetchGitHubProject({owner,repo,fetchImpl}),/Git LFS/);
});

test('importGitHubProject registra done y conserva el projectId e identidad idempotente',async()=>{
 const {fetchImpl}=makeFetch([{path:'README.md',content:'hello'}]);
 const result=await importGitHubProject({owner,repo,ref:'main',fetchImpl});
 assert.equal(result.project.id,result.operation.projectId);
 assert.equal(result.project.source.idempotencyKey,result.operation.idempotencyKey);
 assert.equal((await db.get('meta',result.operation.k)).st,'done');
 assert.equal((await db.all('projects')).length,1);
});
test('importGitHubProject registra failed si la descarga no termina',async()=>{
 const {fetchImpl}=makeFetch([{path:'README.md',content:'hello'}]);
 const broken=async(url,options)=>{
  if(url.startsWith('https://raw.githubusercontent.com/'))throw Error('red simulada');
  return fetchImpl(url,options);
 };
 await assert.rejects(importGitHubProject({owner,repo,ref:'main',fetchImpl:broken}),/No se pudo descargar/);
 const records=(await db.all('meta')).filter(x=>x.op==='github-import');
 assert.equal(records.length,1);assert.equal(records[0].st,'failed');
 assert.equal((await db.all('projects')).length,0);
});
test('importGitHubProject confirma el registro de forma atómica sin falso trackingWarning',async()=>{
 const {fetchImpl}=makeFetch([{path:'README.md',content:'hello'}]);
 const result=await importGitHubProject({owner,repo,ref:'main',fetchImpl});
 assert.equal(result.trackingWarning,null);
 assert.equal(result.project.id,result.operation.projectId);
 const record=await db.get('meta',result.operation.k);
 assert.equal(record.st,'done');
 assert.equal((await db.all('projects')).length,1);
 assert.equal((await db.all('snaps')).length,1);
});
test('cancelar una importación durante la descarga no crea proyecto ni versión parcial',async()=>{
 const controller=new AbortController(),{fetchImpl}=makeFetch([{path:'README.md',content:'hello'}]);
 const cancelling=async(url,options)=>{
  if(url.startsWith('https://raw.githubusercontent.com/')){controller.abort();return rawResponse('hello')}
  return fetchImpl(url,options);
 };
 await assert.rejects(importGitHubProject({owner,repo,ref:'main',fetchImpl:cancelling,signal:controller.signal}),/Importación cancelada/);
 const records=(await db.all('meta')).filter(x=>x.op==='github-import');
 assert.equal(records.length,1);assert.equal(records[0].st,'interrupted');
 assert.equal((await db.all('projects')).length,0);assert.equal((await db.all('snaps')).length,0);
});

test('RaptorCore coordina la importación GitHub y propaga su cancelación sin crear una versión parcial',async()=>{
 const core=createRaptorCore(),{fetchImpl}=makeFetch([{path:'README.md',content:'hello'}]);
 let task=null,markStarted;
 const started=new Promise(resolve=>{markStarted=resolve});
 const delayed=async(url,options={})=>{
  if(url.startsWith('https://raw.githubusercontent.com/'))return new Promise((resolve,reject)=>{
   markStarted();
   if(options.signal?.aborted){reject(Error('aborted'));return}
   options.signal?.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
  });
  return fetchImpl(url,options);
 };
 const pending=core.executeTask({type:'github-import',onTaskCreated:value=>{task=value},run:({signal})=>importGitHubProject({owner,repo,ref:'main',fetchImpl:delayed,signal})});
 await started;
 assert.equal(task.status,'running');
 assert.equal(core.cancelTask(task.id),true);
 await assert.rejects(pending,/Tarea cancelada/);
 assert.equal(core.getTaskStatus(task.id).status,'cancelled');
 const records=(await db.all('meta')).filter(x=>x.op==='github-import');
 assert.equal(records.length,1);assert.equal(records[0].st,'interrupted');
 assert.equal((await db.all('projects')).length,0);
 assert.equal((await db.all('snaps')).length,0);
});

test('la comprobación de nombre permite el mismo repositorio GitHub para consultar si el commit cambió',()=>{
 const summaries=[{name:'octocat/Hello-World',source:{type:'github',owner:'octocat',repo:'Hello-World',commitSha:'7fd1'}}];
 assert.equal(findGitHubNameConflict(summaries,'octocat/Hello-World','octocat','Hello-World'),null);
});

test('la comprobación de nombre bloquea otro repositorio o un proyecto sin procedencia GitHub',()=>{
 const github=[{name:'octocat/Hello-World',source:{type:'github',owner:'someone-else',repo:'Hello-World'}}];
 const local=[{name:'octocat/Hello-World',source:null}];
 assert.equal(findGitHubNameConflict(github,'octocat/Hello-World','octocat','Hello-World'),github[0]);
 assert.equal(findGitHubNameConflict(local,'octocat/Hello-World','octocat','Hello-World'),local[0]);
});

test('la identidad del repositorio no depende de mayúsculas ni de normalización Unicode del nombre',()=>{
 const summaries=[{name:'OCTOCAT/hello-world',source:{type:'github',owner:'OCTOCAT',repo:'HELLO-WORLD'}}];
 assert.equal(findGitHubNameConflict(summaries,'octocat/Hello-World','octocat','hello-world'),null);
});

test('una referencia ya importada con el mismo commit no descarga blobs ni crea otra versión',async()=>{
 const first=makeFetch([{path:'README.md',content:'hello'}]);
 const imported=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 const repeat=makeFetch([{path:'README.md',content:'hello'}]);
 const result=await importGitHubProject({owner,repo,ref:'main',fetchImpl:repeat.fetchImpl});
 assert.equal(result.unchanged,true);
 assert.equal(result.project.id,imported.project.id);
 assert.equal((await snaps(imported.project.id)).length,1);
 assert.equal(repeat.calls.filter(x=>x.url.includes('/git/trees/')).length,0);
 assert.equal(repeat.calls.filter(x=>x.url.startsWith('https://raw.githubusercontent.com/')).length,0);
});

test('la finalización de una importación sin cambios admite cancelar antes de cerrar su registro',async()=>{
 const first=makeFetch([{path:'README.md',content:'hello'}]);
 const imported=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 const controller=new AbortController(),phases=[],repeat=makeFetch([{path:'README.md',content:'hello'}]);
 await assert.rejects(importGitHubProject({owner,repo,ref:'main',fetchImpl:repeat.fetchImpl,signal:controller.signal,onPhase:phase=>{phases.push(phase);if(phase==='finalizing')controller.abort()}}),/Importación cancelada/);
 assert.ok(phases.includes('finalizing'));
 const record=(await db.all('meta')).find(x=>x.op==='github-import');
 assert.equal(record.st,'interrupted');
 assert.equal((await snaps(imported.project.id)).length,1);
});

test('un no-op rechaza un historial sin snapshot de cabeza y no lo marca como done',async()=>{
 const first=makeFetch([{path:'README.md',content:'hello'}]);
 const imported=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 await db.tx(['projects'],async o=>{const project=await o.projects.get(imported.project.id);project.seq=2;await o.projects.put(project)});
 const repeat=makeFetch([{path:'README.md',content:'hello'}]);
 await assert.rejects(importGitHubProject({owner,repo,ref:'main',fetchImpl:repeat.fetchImpl}),
  /historial local/);
 const operation=(await db.all('meta')).find(x=>x.op==='github-import');
 assert.equal(operation.st,'failed');
 assert.equal((await db.get('projects',imported.project.id)).seq,2);
 assert.equal((await snaps(imported.project.id)).length,1);
});

test('una rama avanzada actualiza el mismo proyecto con snapshot inmutable y procedencia por versión',async()=>{
 const first=makeFetch([{path:'README.md',content:'v1'},{path:'remove.txt',content:'retirar'}]);
 const initial=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 const second=makeFetch([{path:'README.md',content:'v2'},{path:'added.txt',content:'nuevo'}],
  {remoteCommitSha:'4'.repeat(40),remoteTreeSha:'5'.repeat(40)});
 const updated=await importGitHubProject({owner,repo,ref:'main',fetchImpl:second.fetchImpl});
 assert.equal(updated.project.id,initial.project.id);
 assert.equal(updated.project.seq,2);
 assert.equal(updated.snapshot.id,initial.project.id+':2');
 assert.equal(updated.snapshot.parent,1);
 assert.equal(updated.snapshot.source.commitSha,'4'.repeat(40));
 assert.equal(updated.project.source.commitSha,'4'.repeat(40));
 const history=await snaps(initial.project.id);
 assert.equal(history.length,2);
 assert.equal(history[0].source.commitSha,commitSha);
 assert.equal(history[1].source.commitSha,'4'.repeat(40));
 const v1=await read(initial.project.id+':1');
 const v2=await read(initial.project.id+':2');
 assert.equal(new TextDecoder().decode(v1['README.md']),'v1');
 assert.equal(new TextDecoder().decode(v1['remove.txt']),'retirar');
 assert.equal(new TextDecoder().decode(v2['README.md']),'v2');
 assert.equal(new TextDecoder().decode(v2['added.txt']),'nuevo');
 assert.equal(Object.hasOwn(v2,'remove.txt'),false);
 assert.equal((await db.all('projects')).length,1);
});

test('no-op remoto conserva y reconoce cambios locales sin crear otra versión',async()=>{
 const first=makeFetch([{path:'README.md',content:'v1'}]);
 const initial=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 await commit(initial.project.id,{'README.md':bytes('local')},'cambio local', 'dev',initial.snapshot.id);
 const repeat=makeFetch([{path:'README.md',content:'v1'}]);
 const result=await importGitHubProject({owner,repo,ref:'main',fetchImpl:repeat.fetchImpl});
 assert.equal(result.unchanged,true);
 assert.equal(result.localChanges,true);
 assert.equal((await snaps(initial.project.id)).length,2);
 assert.equal(repeat.calls.filter(x=>x.url.startsWith('https://raw.githubusercontent.com/')).length,0);
 const local=await read(initial.project.id+':2');
 assert.equal(new TextDecoder().decode(local['README.md']),'local');
});

test('una rama remota avanzada no reemplaza cambios locales sin confirmación',async()=>{
 const first=makeFetch([{path:'README.md',content:'v1'}]);
 const initial=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 await commit(initial.project.id,{'README.md':bytes('local')},'cambio local','dev',initial.snapshot.id);
 const next=makeFetch([{path:'README.md',content:'v2'}],{remoteCommitSha:'4'.repeat(40),remoteTreeSha:'5'.repeat(40)});
 await assert.rejects(
  importGitHubProject({owner,repo,ref:'main',fetchImpl:next.fetchImpl}),
  error=>error.code==='LOCAL_CHANGES'
 );
 assert.equal(next.calls.filter(x=>x.url.includes('/git/trees/')).length,0);
 assert.equal(next.calls.filter(x=>x.url.startsWith('https://raw.githubusercontent.com/')).length,0);
 assert.equal((await snaps(initial.project.id)).length,2);
 assert.equal((await db.get('projects',initial.project.id)).source.commitSha,commitSha);
 const local=await read(initial.project.id+':2');
 assert.equal(new TextDecoder().decode(local['README.md']),'local');
});

test('con autorización explícita actualiza y conserva la versión con cambios locales',async()=>{
 const first=makeFetch([{path:'README.md',content:'v1'}]);
 const initial=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 await commit(initial.project.id,{'README.md':bytes('local')},'cambio local','dev',initial.snapshot.id);
 const next=makeFetch([{path:'README.md',content:'v2'}],{remoteCommitSha:'4'.repeat(40),remoteTreeSha:'5'.repeat(40)});
 const updated=await importGitHubProject({owner,repo,ref:'main',fetchImpl:next.fetchImpl,allowLocalChanges:true});
 assert.equal(updated.project.id,initial.project.id);
 assert.equal(updated.project.seq,3);
 assert.equal(updated.snapshot.id,initial.project.id+':3');
 assert.equal(updated.localChangesReplaced,true);
 const history=await snaps(initial.project.id);
 assert.equal(history.length,3);
 const local=await read(initial.project.id+':2'),remote=await read(initial.project.id+':3');
 assert.equal(new TextDecoder().decode(local['README.md']),'local');
 assert.equal(new TextDecoder().decode(remote['README.md']),'v2');
 assert.equal(history[1].source,undefined);
 assert.equal(history[2].source.commitSha,'4'.repeat(40));
});

test('una actualización repetida del commit nuevo es no-op y no duplica snapshots',async()=>{
 const first=makeFetch([{path:'README.md',content:'v1'}]);
 const initial=await importGitHubProject({owner,repo,ref:'main',fetchImpl:first.fetchImpl});
 const next=makeFetch([{path:'README.md',content:'v2'}],{remoteCommitSha:'6'.repeat(40),remoteTreeSha:'7'.repeat(40)});
 await importGitHubProject({owner,repo,ref:'main',fetchImpl:next.fetchImpl});
 const repeat=makeFetch([{path:'README.md',content:'v2'}],{remoteCommitSha:'6'.repeat(40),remoteTreeSha:'7'.repeat(40)});
 const result=await importGitHubProject({owner,repo,ref:'main',fetchImpl:repeat.fetchImpl});
 assert.equal(result.unchanged,true);
 assert.equal((await snaps(initial.project.id)).length,2);
 assert.equal(repeat.calls.filter(x=>x.url.startsWith('https://raw.githubusercontent.com/')).length,0);
});
