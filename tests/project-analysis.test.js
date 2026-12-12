import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectAnalysis } from '../project-analysis.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}};
function harness({analyze,readFiles=async id=>({id}),head={id:'v1',n:1},project='p1',onStateChange}={}){
 let currentHead=head,currentProject=project,reads=0,taskNo=0;
 const cancelled=[];
 const core={
  executeTask:async({type,signal,onTaskCreated,run})=>{
   const id='task-'+(++taskNo);onTaskCreated?.({id,type});
   if(signal?.aborted)throw Error('Tarea cancelada');
   return run({signal,taskId:id});
  },
  cancelTask:id=>{cancelled.push(id);return true}
 };
 const coordinator=createProjectAnalysis({
  getProjectId:()=>currentProject,
  getHead:async()=>currentHead,
  readFiles:async id=>{reads++;return readFiles(id)},
  analyze:analyze||(async(snapshot,files)=>({version:snapshot.id,files})),
  onStateChange,
  core
 });
 return{coordinator,setHead:value=>{currentHead=value},setProject:value=>{currentProject=value},get reads(){return reads},cancelled};
}

test('dos solicitudes simultáneas del mismo proyecto y versión comparten una ejecución',async()=>{
 const gate=deferred(),started=deferred();let calls=0;
 const h=harness({analyze:async(snapshot)=>{calls++;started.resolve();await gate.promise;return{version:snapshot.id}}});
 const a=h.coordinator.request(),b=h.coordinator.request();
 await started.promise;
 assert.equal(calls,1);
 gate.resolve();
 const [x,y]=await Promise.all([a,b]);
 assert.equal(x,y);
 assert.equal(h.reads,1);
});

test('un resultado terminado se reutiliza para la misma versión',async()=>{
 let calls=0;const h=harness({analyze:async(snapshot)=>({version:snapshot.id,run:++calls})});
 const a=await h.coordinator.request(),b=await h.coordinator.request();
 assert.equal(a,b);assert.equal(calls,1);
});

test('una versión nueva invalida el resultado anterior y analiza la nueva cabeza',async()=>{
 const first=deferred(),started=deferred();let calls=0;
 const h=harness({analyze:async(snapshot)=>{calls++;if(snapshot.id==='v1'){started.resolve();return first.promise}return{version:snapshot.id}}});
 const old=h.coordinator.request();
 await started.promise;
 h.setHead({id:'v2',n:2});
 const latest=await h.coordinator.request();
 assert.equal(latest.latest.id,'v2');
 await assert.rejects(old,/cambió|invalidado|cancelado/i);
 first.resolve({version:'v1'});
 await Promise.resolve();
 assert.equal(h.coordinator.inspect().cached.versionId,'v2');
 assert.equal(calls,2);
});

test('cancelar libera la solicitud aunque el analizador tarde en responder y permite reintentar',async()=>{
 const first=deferred(),started=deferred();let calls=0;
 const h=harness({analyze:async(snapshot)=>{calls++;if(calls===1){started.resolve();return first.promise}return{version:snapshot.id,run:calls}}});
 const pending=h.coordinator.request();
 await started.promise;
 assert.equal(h.coordinator.cancel(),true);
 await assert.rejects(pending,/cancelado/i);
 const retry=await h.coordinator.request();
 assert.equal(retry.report.run,2);
 first.resolve({version:'v1',run:1});
 await Promise.resolve();await Promise.resolve();
 assert.equal(h.coordinator.inspect().cached.versionId,'v1');
 assert.equal(h.coordinator.inspect().cached.status,'completed');
 assert.equal(h.cancelled.length,1);
});

test('cambiar de proyecto invalida la ejecución anterior y no mezcla resultados',async()=>{
 const first=deferred(),started=deferred();let calls=0;
 const h=harness({analyze:async(snapshot)=>{calls++;if(snapshot.id==='v1'){started.resolve();return first.promise}return{version:snapshot.id}}});
 const old=h.coordinator.request();
 await started.promise;
 h.setProject('p2');h.setHead({id:'v2',n:1});
 const next=await h.coordinator.request({projectId:'p2'});
 assert.equal(next.projectId,'p2');
 await assert.rejects(old,/cambió|invalidado|cancelado/i);
 first.resolve({version:'v1'});
 await Promise.resolve();
 assert.equal(h.coordinator.inspect().cached.projectId,'p2');
});

test('una respuesta tardía no sustituye el resultado vigente',async()=>{
 const first=deferred(),started=deferred();let calls=0;
 const h=harness({analyze:async(snapshot)=>{calls++;if(calls===1){started.resolve();return first.promise}return{version:snapshot.id}}});
 const old=h.coordinator.request();
 await started.promise;
 h.setHead({id:'v2',n:2});
 const current=await h.coordinator.request();
 first.resolve({version:'v1'});
 await assert.rejects(old,/cambió|invalidado|cancelado/i);
 await Promise.resolve();
 assert.equal(h.coordinator.inspect().cached.versionId,'v2');
 assert.equal(current.report.version,'v2');
});

test('un error no se conserva como resultado y permite reintentar',async()=>{
 let calls=0;const h=harness({analyze:async()=>{if(++calls===1)throw Error('fallo controlado');return{ok:true}}});
 await assert.rejects(h.coordinator.request(),/fallo controlado/);
 assert.equal(h.coordinator.inspect().cached,null);
 assert.equal((await h.coordinator.request()).report.ok,true);
 assert.equal(calls,2);
});

test('el coordinador descarta un resultado si la versión cambia antes de terminar',async()=>{
 const gate=deferred(),started=deferred();const h=harness({analyze:async()=>{started.resolve();await gate.promise;return{ok:true}}});
 const pending=h.coordinator.request();
 await started.promise;
 h.setHead({id:'v2',n:2});gate.resolve();
 await assert.rejects(pending,/cambió|invalidado|cancelado/i);
 assert.equal(h.coordinator.inspect().cached,null);
});

test('leer archivos para propuestas comprueba la versión antes y después y no los conserva',async()=>{
 const h=harness({readFiles:async id=>({id})});
 const files=await h.coordinator.readFiles('p1','v1');
 assert.equal(files.id,'v1');assert.equal(h.reads,1);
 h.setHead({id:'v2',n:2});
 await assert.rejects(h.coordinator.readFiles('p1','v1'),/cambió/);
 assert.equal(h.coordinator.inspect().cached,null);
});


test('la interfaz recibe el estado compartido y puede cancelar una tarea iniciada desde otra área',async()=>{
 const firstGate=deferred(),firstStarted=deferred(),secondGate=deferred(),secondStarted=deferred(),states=[];
 let calls=0;
 const h=harness({
  onStateChange:state=>states.push({active:Boolean(state.active),cached:Boolean(state.cached)}),
  analyze:async()=>{if(++calls===1){firstStarted.resolve();return firstGate.promise}secondStarted.resolve();return secondGate.promise}
 });
 const pending=h.coordinator.request();
 await firstStarted.promise;
 assert.deepEqual(states,[{active:true,cached:false}]);
 assert.equal(h.coordinator.cancel(),true);
 await assert.rejects(pending,/cancelado/i);
 assert.deepEqual(states,[{active:true,cached:false},{active:false,cached:false}]);
 firstGate.resolve({late:true});
 await Promise.resolve();
 const retry=h.coordinator.request();
 await secondStarted.promise;
 assert.deepEqual(states[2],{active:true,cached:false});
 secondGate.resolve({ok:true});
 await retry;
 assert.deepEqual(states[3],{active:false,cached:true});
});

test('clear cancela el análisis y elimina el informe retenido',async()=>{
 const gate=deferred(),started=deferred(),states=[];const h=harness({onStateChange:state=>states.push({active:Boolean(state.active),cached:Boolean(state.cached)}),analyze:async()=>{started.resolve();return gate.promise}});
 const pending=h.coordinator.request();
 await started.promise;
 h.coordinator.clear();
 await assert.rejects(pending,/invalidó|cancelado/i);
 assert.equal(h.coordinator.inspect().active,null);
 assert.equal(h.coordinator.inspect().cached,null);
 assert.deepEqual(states,[{active:true,cached:false},{active:false,cached:false}]);
 gate.resolve({ok:true});
});


test('el reanálisis posterior a una reparación usa los archivos verificados de la nueva versión y reutiliza el resultado',async()=>{
 const verifiedFiles={ 'game.html':new Uint8Array([60,104,116,109,108,62]) };
 let analyzed=0;
 const h=harness({
  head:{id:'v2',n:2},
  analyze:async(snapshot,files)=>{analyzed++;assert.equal(snapshot.id,'v2');assert.equal(files,verifiedFiles);return{version:snapshot.id,source:'verified-save'}}
 });
 const result=await h.coordinator.request({projectId:'p1',expectedVersionId:'v2',files:verifiedFiles});
 assert.equal(result.latest.id,'v2');
 assert.equal(result.report.source,'verified-save');
 assert.equal(h.reads,0,'no debe volver a leer archivos ya verificados al guardar');
 const reused=await h.coordinator.request({projectId:'p1',expectedVersionId:'v2'});
 assert.equal(reused,result);
 assert.equal(analyzed,1,'la nueva versión debe analizarse una sola vez');
 assert.equal(h.reads,0);
});
