import{test}from'node:test';
import assert from'node:assert/strict';
import{createCodingAssistantAdapter}from'../coding-assistant-adapter.js';

const bytes=value=>new TextEncoder().encode(value);
function fixture({externalReady=false}={}){
 const project={id:'project-1',name:'Proyecto de prueba'};
 const snapshots=[{id:'project-1:1',pid:'project-1',n:1},{id:'project-1:2',pid:'project-1',n:2}];
 const content={
  'project-1:1':{'index.html':bytes('<h1>antiguo</h1>')},
  'project-1:2':{'index.html':bytes('<h1>actual</h1>'),'src/app.js':bytes('console.log("actual")'),'image.bin':new Uint8Array([0,1,2])}
 };
 const calls=[],vcsCalls={read:0,readMany:[],limits:null,inspectFiles:0};
 const vcs={
  workspaceHead:async()=>({project,snapshot:snapshots[1]}),
  inspectFiles:async id=>{vcsCalls.inspectFiles++;return Object.entries(content[id]||{}).map(([path,value])=>({path,size:value.length,binary:value.subarray(0,Math.min(value.length,4096)).some(x=>x===0),validUtf8:!value.subarray(0,Math.min(value.length,4096)).some(x=>x===0)}))},
  readMany:async(id,paths,limits)=>{vcsCalls.readMany.push([...paths]);vcsCalls.limits=limits;return Object.fromEntries(paths.map(path=>[path,content[id]?.[path]]).filter(([,value])=>value))},
  read:async id=>{vcsCalls.read++;return content[id]||{}}
 };
 const core={
  externalReady,
  reasonAboutIssue:async(...args)=>{calls.push(['reason',...args]);return{title:'Revisar señal local'}},
  prepareExternalConsultation:options=>{calls.push(['prepare',options]);return{preview:{question:options.question}}},
  consultExternal:options=>{calls.push(['consult',options]);return Promise.resolve({content:'respuesta'})}
 };
 return{adapter:createCodingAssistantAdapter({projectId:project.id,core,vcs}),calls,content,vcsCalls};
}

test('el puente lee la última versión desde VCS sin crear un almacén paralelo',async()=>{
 const{adapter,vcsCalls}=fixture();
 const workspace=await adapter.getWorkspace();
 assert.deepEqual(workspace.project,{id:'project-1',name:'Proyecto de prueba'});
 assert.deepEqual(workspace.version,{id:'project-1:2',number:2});
 assert.deepEqual(workspace.files.map(x=>x.path),['image.bin','index.html','src/app.js']);
 assert.equal(workspace.files.find(x=>x.path==='image.bin').editable,false);
 assert.equal(workspace.files.find(x=>x.path==='index.html').editable,true);
 assert.equal(vcsCalls.inspectFiles,1);
 assert.equal(vcsCalls.read,0,'el inventario no debe cargar el proyecto completo');
});

test('el contexto solo contiene archivos elegidos y respeta límites',async()=>{
 const{adapter,vcsCalls}=fixture();
 const context=await adapter.readSelectedContext(['src/app.js','index.html'],{versionId:'project-1:2',maxChars:30});
 assert.deepEqual(context.files.map(x=>x.path),['src/app.js','index.html']);
 assert.equal(context.totalChars,30);
 assert.equal(context.files[0].content,'console.log("actual")');
 assert.equal(context.files[1].content,'<h1>actua');
 assert.equal(context.files[1].truncated,true);
 assert.deepEqual(vcsCalls.readMany,[['src/app.js','index.html']]);
 assert.deepEqual(vcsCalls.limits,{maxBytesPerFile:1024*1024,maxTotalBytes:4*1024*1024});
 assert.equal(vcsCalls.read,0,'el contexto no debe cargar archivos no seleccionados');
});

test('rechaza contexto con versión obsoleta, rutas inexistentes y exceso de archivos',async()=>{
 const{adapter}=fixture();
 await assert.rejects(adapter.readSelectedContext(['index.html'],{versionId:'project-1:1'}),/cambió/i);
 await assert.rejects(adapter.readSelectedContext(['secret.js']),/no existe/i);
 await assert.rejects(adapter.readSelectedContext(['index.html','src/app.js','a','b','c']),/máximo/i);
 await assert.rejects(adapter.readSelectedContext(['image.bin']),/no es texto/i);
});

test('el razonamiento local se delega a RaptorCore con la versión actual',async()=>{
 const{adapter,calls}=fixture();
 const result=await adapter.reasonAboutIssue({code:'Eval'},{versionId:'project-1:2'});
 assert.equal(result.title,'Revisar señal local');
 assert.equal(calls[0][0],'reason');
 assert.equal(calls[0][2],'project-1:2');
});

test('el adaptador no afirma disponer de generación ni de proveedores desconectados',()=>{
 const{adapter}=fixture();
 assert.deepEqual(adapter.capabilities(),{
  projectFiles:true,projectVersions:true,localAnalysis:true,localReasoning:true,
  guidedRepair:true,codeGeneration:false,generalCodeExplanation:false,externalModels:false
 });
});

test('la preparación externa delega la consulta sin añadir código de archivos automáticamente',()=>{
 const{adapter,calls}=fixture();
 const prepared=adapter.prepareExternalConsultation({task:'code',question:'Revisa la propuesta',context:{issueSummary:'Señal local'}});
 assert.equal(prepared.preview.question,'Revisa la propuesta');
 assert.deepEqual(calls[0][1].context,{issueSummary:'Señal local'});
});
