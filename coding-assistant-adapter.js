// Puente de solo lectura entre la interfaz Asistente de Código y los servicios de Raptor.
// No crea almacenes, historial, copias ni memoria paralelos.
import * as V from './vcs.js';

const MAX_FILE_BYTES=1024*1024;
const MAX_CONTEXT_FILES=4;
const MAX_CONTEXT_CHARS=12000;
const decoder=new TextDecoder('utf-8',{fatal:true});

function decodeText(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length>MAX_FILE_BYTES||bytes.subarray(0,Math.min(bytes.length,4096)).some(value=>value===0))return null;
 try{return decoder.decode(bytes)}catch{return null}
}

export function createCodingAssistantAdapter({projectId,core,vcs=V}={}){
 if(typeof projectId!=='string'||!projectId)throw Error('El puente necesita un proyecto de Raptor válido.');
 if(!core||typeof core!=='object')throw Error('El núcleo de Raptor no está disponible.');

 const currentHead=async()=>{
  if(typeof vcs.workspaceHead==='function')return vcs.workspaceHead(projectId);
  const [projects,snapshots]=await Promise.all([vcs.summaries(),vcs.snaps(projectId)]);
  const project=projects.find(item=>item.id===projectId);
  if(!project)throw Error('El proyecto ya no existe en Raptor.');
  const snapshot=snapshots.reduce((latest,item)=>!latest||item.n>latest.n?item:latest,null);
  if(!snapshot)throw Error('El proyecto todavía no tiene una versión guardada.');
  return{project,snapshot};
 };

 const getWorkspace=async()=>{
  const {project,snapshot}=await currentHead();
  let files;
  if(typeof vcs.inspectFiles==='function'){
   files=await vcs.inspectFiles(snapshot.id);
   files=files.map(file=>Object.freeze({path:file.path,size:file.size,editable:!file.binary&&file.validUtf8&&file.size<=MAX_FILE_BYTES}));
  }else{
   const all=await vcs.read(snapshot.id);
   files=Object.keys(all).map(path=>Object.freeze({path,size:all[path]?.byteLength??0,editable:decodeText(all[path])!==null}));
  }
  const latest=await currentHead();
  if(latest.snapshot.id!==snapshot.id)throw Error('El proyecto cambió mientras se preparaba el inventario. Actualiza el asistente.');
  return Object.freeze({
   project:Object.freeze({id:project.id,name:project.name}),
   version:Object.freeze({id:snapshot.id,number:snapshot.n}),
   files:Object.freeze(files.sort((a,b)=>a.path.localeCompare(b.path,'es')))
  });
 };

 const readSelectedContext=async(paths,{versionId,maxFiles=MAX_CONTEXT_FILES,maxChars=MAX_CONTEXT_CHARS}={})=>{
  if(!Array.isArray(paths)||!paths.length)throw Error('Selecciona al menos un archivo para preparar el contexto.');
  if(!Number.isSafeInteger(maxFiles)||maxFiles<1||maxFiles>MAX_CONTEXT_FILES||!Number.isSafeInteger(maxChars)||maxChars<1||maxChars>MAX_CONTEXT_CHARS)throw Error('Los límites del contexto no son válidos.');
  const {snapshot}=await currentHead();
  if(versionId&&versionId!==snapshot.id)throw Error('El proyecto cambió desde que abriste el asistente. Actualiza los archivos antes de continuar.');
  const unique=[...new Set(paths)];
  if(unique.length>maxFiles)throw Error('El contexto supera el máximo de '+maxFiles+' archivos seleccionados.');
  const files=typeof vcs.readMany==='function'?await vcs.readMany(snapshot.id,unique,{maxBytesPerFile:MAX_FILE_BYTES,maxTotalBytes:MAX_FILE_BYTES*MAX_CONTEXT_FILES}):await vcs.read(snapshot.id),selected=[];
  let remaining=maxChars;
  for(const path of unique){
   if(typeof path!=='string'||!Object.hasOwn(files,path))throw Error('El archivo seleccionado ya no existe: '+String(path));
   const content=decodeText(files[path]);
   if(content===null)throw Error('El archivo no es texto UTF-8 editable o supera el límite: '+path);
   if(remaining<=0)throw Error('El contexto alcanzó su límite de tamaño.');
   const value=content.slice(0,remaining);
   selected.push(Object.freeze({path,content:value,truncated:value.length<content.length}));
   remaining-=value.length;
  }
  const latest=await currentHead();
  if(latest.snapshot.id!==snapshot.id)throw Error('El proyecto cambió mientras se preparaba el contexto. Actualiza los archivos antes de continuar.');
  return Object.freeze({versionId:snapshot.id,files:Object.freeze(selected),totalChars:maxChars-remaining});
 };

 const reasonAboutIssue=async(issue,{versionId,signal}={})=>{
  const {snapshot}=await currentHead();
  if(versionId&&versionId!==snapshot.id)throw Error('El proyecto cambió desde el análisis. Vuelve a analizar la versión actual.');
  if(typeof core.reasonAboutIssue!=='function')throw Error('El razonamiento local de Raptor no está disponible.');
  return core.reasonAboutIssue(projectId,snapshot.id,issue,{signal});
 };

 const prepareExternalConsultation=options=>{
  if(typeof core.prepareExternalConsultation!=='function')throw Error('La preparación externa de Raptor no está disponible.');
  // El adaptador no añade código ni archivos al contexto por su cuenta.
  return core.prepareExternalConsultation(options);
 };
 const consultExternal=options=>{
  if(typeof core.consultExternal!=='function')throw Error('La consulta externa de Raptor no está disponible.');
  return core.consultExternal(options);
 };

 const capabilities=()=>Object.freeze({
  projectFiles:true,
  projectVersions:true,
  localAnalysis:true,
  localReasoning:typeof core.reasonAboutIssue==='function',
  guidedRepair:true,
  codeGeneration:false,
  generalCodeExplanation:false,
  externalModels:core.externalReady===true
 });

 return Object.freeze({getWorkspace,readSelectedContext,reasonAboutIssue,prepareExternalConsultation,consultExternal,capabilities});
}
