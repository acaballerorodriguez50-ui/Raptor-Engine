// Importación controlada de copias de Asistente de Código v1.
// La vista previa no escribe. La aceptación guarda archivos, historial legado y lecciones
// en una única transacción de IndexedDB; nunca ejecuta el código importado.
import * as db from './db.js';
import * as V from './vcs.js';
import {checkPath,checkCollisions,nul,LIM} from './zip.js';
import {redactSecrets} from './security.js';

const MAX_JSON=8*1024*1024,MAX_HISTORY=100,MAX_HISTORY_ENTRY=250000,MAX_LESSONS=40;
const enc=new TextEncoder(),own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const safeText=(v,max,label)=>{if(typeof v!=='string')throw Error(label+' debe ser texto.');const s=redactSecrets(v).value;if(s.length>max)throw Error(label+' supera el límite permitido.');return s};
const cloneJSON=value=>JSON.parse(JSON.stringify(value));
const suffixed=(path,n)=>{const i=path.lastIndexOf('.'),dot=i>path.lastIndexOf('/')?i:path.length;return path.slice(0,dot)+'-'+n+path.slice(dot)};
function uniquePath(path,used){
 let candidate=path,n=2;
 while(used.has(candidate.toLocaleLowerCase('en-US')))candidate=suffixed(path,n++);
 checkPath(candidate);used.add(candidate.toLocaleLowerCase('en-US'));return candidate;
}
function validateHistory(hist){
 if(!Array.isArray(hist))throw Error('El historial antiguo no tiene el formato esperado.');
 if(hist.length>MAX_HISTORY)throw Error('El historial supera el límite de '+MAX_HISTORY+' entradas.');
 return hist.map((row,i)=>{
  if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.c!=='string')throw Error('La entrada '+(i+1)+' del historial no es válida.');
  if(row.c.length>MAX_HISTORY_ENTRY)throw Error('La entrada '+(i+1)+' del historial es demasiado grande.');
  if(row.d!==undefined&&(!Number.isFinite(Number(row.d))||Number(row.d)<0))throw Error('La fecha de la entrada '+(i+1)+' no es válida.');
  if(row.n!==undefined){if(typeof row.n==='string'){safeText(row.n,300,'Referencia de archivo del historial '+(i+1));if(!row.n.trim())throw Error('La referencia de archivo del historial '+(i+1)+' está vacía.')}else if(!Number.isSafeInteger(Number(row.n))||Number(row.n)<1)throw Error('La referencia de archivo de la entrada '+(i+1)+' no es válida.');}
  return cloneJSON(row);
 });
}
function validateLessons(lessons){
 if(!Array.isArray(lessons))throw Error('Las lecciones antiguas no tienen el formato esperado.');
 if(lessons.length>MAX_LESSONS)throw Error('La copia supera el límite de '+MAX_LESSONS+' lecciones.');
 const seen=new Set(),out=[];
 for(const [i,item] of lessons.entries()){
  const row=typeof item==='string'?{t:item,lang:'General'}:item;
  if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.t!=='string'||!row.t.trim())throw Error('La lección '+(i+1)+' no es válida.');
  const t=safeText(row.t,200,'Texto de la lección '+(i+1)).trim(),lang=safeText(typeof row.lang==='string'?row.lang:'General',80,'Lenguaje de la lección '+(i+1)).trim()||'General';
  const key=(lang+'\0'+t).toLocaleLowerCase('es');
  if(!seen.has(key)){seen.add(key);out.push({t,lang})}
 }
 return out;
}
function consistentProjectSequence(project,snapshots,projectId){
 const maxN=snapshots.reduce((m,s)=>Number.isSafeInteger(s?.n)&&s.n>m?s.n:m,0);
 const seq=project.seq===undefined?maxN:project.seq;
 const numbers=new Set();
 const validHistory=snapshots.every(s=>{
  if(!s||s.pid!==projectId||!Number.isSafeInteger(s.n)||s.n<1||s.id!==projectId+':'+s.n||numbers.has(s.n))return false;
  numbers.add(s.n);return true;
 });
 if(!Number.isSafeInteger(seq)||seq<0||maxN!==seq||snapshots.length!==seq||!validHistory)
  throw Error('El contador o el historial de versiones del proyecto está dañado o no coincide. La migración se detuvo sin modificar datos; revisa o recupera el historial primero.');
 return seq;
}
export async function prepareLegacyAssistantImport({projectId,jsonText}={}){
 if(typeof projectId!=='string'||!projectId)throw Error('No hay un proyecto abierto.');
 if(typeof jsonText!=='string'||!jsonText.trim())throw Error('Selecciona una copia JSON válida.');
 if(enc.encode(jsonText).length>MAX_JSON)throw Error('La copia supera el límite de 8 MiB.');
 let data;try{data=JSON.parse(jsonText)}catch{throw Error('El archivo no contiene JSON válido.')}
 if(!data||typeof data!=='object'||Array.isArray(data)||data.app!=='asistente-codigo'||data.v!==1)throw Error('El archivo no es una copia compatible de Asistente de Código v1.');
 if(!Array.isArray(data.files))throw Error('La copia no contiene la lista de archivos esperada.');
 if(data.files.length>LIM.files)throw Error('La copia contiene demasiados archivos.');
 const imported=[],sourceNames=new Set();let total=0;
 for(const [i,item] of data.files.entries()){
  if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.n!=='string'||typeof item.c!=='string')throw Error('El archivo '+(i+1)+' no tiene nombre y contenido de texto válidos.');
  const path=item.n.trim();checkPath(path);
  const key=path.normalize('NFC').toLocaleLowerCase('en-US');
  if(sourceNames.has(key))throw Error('La copia contiene nombres de archivo repetidos: '+path);
  sourceNames.add(key);
  const bytes=enc.encode(item.c);
  if(bytes.length>LIM.one||(total+=bytes.length)>LIM.total)throw Error('Los archivos superan los límites de tamaño de Raptor.');
  imported.push({path,bytes});
 }
 checkCollisions(imported.map(x=>x.path));
 const sourceFingerprint=await V.sha(enc.encode(jsonText));
 const history=validateHistory(data.hist===undefined?[]:data.hist);
 const lessons=validateLessons(data.lessons===undefined?[]:data.lessons);
 const snapshots=(await V.snaps(projectId)).sort((a,b)=>b.n-a.n),latest=snapshots[0]||null;
 const project=(await V.projects()).find(x=>x.id===projectId);
 if(!project)throw Error('El proyecto abierto ya no existe.');
 const baseSeq=consistentProjectSequence(project,snapshots,projectId);
 const base=latest?await V.read(latest.id):nul();
 const merged=nul(),used=new Set(Object.keys(base).map(x=>x.normalize('NFC').toLocaleLowerCase('en-US')));
 for(const [path,bytes] of Object.entries(base))merged[path]=bytes;
 const added=[],identical=[],renamed=[];
 for(const item of imported){
  const existing=Object.keys(merged).find(x=>x.normalize('NFC').toLocaleLowerCase('en-US')===item.path.normalize('NFC').toLocaleLowerCase('en-US'));
  if(existing){
   if(existing===item.path&&await V.sha(merged[existing])===await V.sha(item.bytes)){identical.push(item.path);continue}
   const target=uniquePath(item.path,used);merged[target]=item.bytes;added.push(target);renamed.push({from:item.path,to:target});
  }else{used.add(item.path.normalize('NFC').toLocaleLowerCase('en-US'));merged[item.path]=item.bytes;added.push(item.path)}
 }
 const historyPath=uniquePath('raptor-legacy/asistente-codigo-history-v1.json',used);
 const historyBytes=enc.encode(JSON.stringify({app:'asistente-codigo',v:1,cur:Number.isSafeInteger(data.cur)?data.cur:null,sourceFingerprint,hist:history},null,2));
 if(historyBytes.length>LIM.one)throw Error('El archivo de historial legado supera el tamaño máximo permitido.');
 merged[historyPath]=historyBytes;
 const names=Object.keys(merged);if(!names.length||names.length>LIM.files)throw Error('El proyecto resultante supera el límite de archivos.');
 checkCollisions(names);
 let mergedBytes=0;for(const bytes of Object.values(merged)){if(!(bytes instanceof Uint8Array)||(mergedBytes+=bytes.length)>LIM.total)throw Error('El proyecto resultante supera el límite total de almacenamiento.')}
 const lessonRows=lessons.map(row=>({t:row.t,lang:row.lang}));
 return{
  projectId,sourceFingerprint,baseVersionId:latest?.id||projectId+':0',baseSeq,
  files:merged,lessons:lessonRows,historyPath,added,identical,renamed,
  counts:{sourceFiles:imported.length,addedFiles:added.length,identicalFiles:identical.length,renamedFiles:renamed.length,historyEntries:history.length,lessons:lessonRows.length},
  previewOnly:true
 };
}
export async function importLegacyAssistantData(prepared){
 if(!prepared||prepared.previewOnly!==true||typeof prepared.projectId!=='string'||!prepared.files)throw Error('La vista previa de migración no es válida. Prepárala de nuevo.');
 const {projectId,baseVersionId}=prepared,names=Object.keys(prepared.files);
 const tree=nul(),bl=nul();let total=0;
 if(!names.length||names.length>LIM.files)throw Error('Número de archivos resultante no válido.');
 checkCollisions(names);
 for(const path of names){
  checkPath(path);const bytes=prepared.files[path];
  if(!(bytes instanceof Uint8Array)||bytes.length>LIM.one||(total+=bytes.length)>LIM.total)throw Error('Contenido o tamaño no válido: '+path);
  const hash=await V.sha(bytes);tree[path]=hash;bl[hash]=bytes;
 }
 const treeHash=await V.th(tree),now=Date.now();
 const lessonCandidates=[];
 for(const row of prepared.lessons){
  const title=('Asistente antiguo · '+row.lang+': '+row.t).slice(0,120);
  const fingerprint=await V.sha(enc.encode(row.lang.toLowerCase()+'\\0'+row.t.toLowerCase()));
  lessonCandidates.push({id:crypto.randomUUID(),scope:'project',projectId,status:'experimental',confidence:'low',author:'imported',
   source:{type:'legacy',ref:'asistente-codigo-v1:'+fingerprint,context:'Importada desde copia local Asistente de Código v1. No se aportó evidencia verificable de pruebas.'},
   verifiedBy:null,title,summary:'Lección conservada desde la aplicación antigua; requiere revisión antes de reutilizarla como solución.',
   problem:'Conocimiento legado importado. El problema original no quedó documentado con suficiente estructura.',
   observations:row.t.slice(0,3000),hypotheses:'No se conoce la causa ni el contexto técnico original.',
   solution:'No se asigna una solución verificada. Revisar el contenido y adaptarlo al proyecto antes de aplicarlo.',
   tests:'No hay pruebas verificables adjuntas a esta lección.',
   testRun:{executed:false,result:'not-run',date:'',environment:'',evidence:''},
   limitations:'La aplicación antigua guardaba texto libre por lenguaje. No registraba pruebas, causas ni validación estructurada; por eso se importa como experimental.',
   references:[],tags:['legacy-import',row.lang.toLowerCase().replace(/[^a-z0-9-]+/g,'-').slice(0,50)],
   redactedFields:[],verificationBlocked:false,verificationReason:'',
   createdAt:now,updatedAt:now,revision:1,history:[{from:null,to:'experimental',at:now,note:'Importada desde Asistente de Código v1; pendiente de revisión'}]});
 }
 const result=await db.tx(['blobs','projects','snaps','lessons','meta'],async o=>{
  const importKey='legacy-assistant-import:'+projectId+':'+prepared.sourceFingerprint;
  const prior=await o.meta.get(importKey);
  if(prior){const previousSnapshot=await o.snaps.get(prior.snapshotId);if(!previousSnapshot)throw Error('Existe un registro de migración anterior sin su versión correspondiente. No se repitió la importación.');return{snapshot:previousSnapshot,addedLessons:0,alreadyImported:prepared.lessons.length,duplicateImport:true}}
  const project=await o.projects.get(projectId);if(!project||project.id!==projectId)throw Error('El proyecto ya no existe.');
  const snapshots=await o.snaps.byP(projectId);
  let seq;try{seq=consistentProjectSequence(project,snapshots,projectId)}catch{throw Error('El contador o el historial de versiones cambió o está dañado desde la vista previa. No se importó nada; revisa o recupera el historial antes de volver a intentarlo.')}
  if(seq!==prepared.baseSeq||projectId+':'+seq!==baseVersionId)throw Error('El proyecto cambió desde la vista previa. No se importó nada; actualiza y prepara la migración otra vez.');
  const lessons=await o.lessons.all(),refs=new Set(lessons.filter(x=>x.scope==='project'&&x.projectId===projectId).map(x=>x.source?.ref).filter(Boolean));
  const toAdd=lessonCandidates.filter(x=>!refs.has(x.source.ref));
  if(lessons.length+toAdd.length>500||lessons.filter(x=>x.projectId===projectId&&x.scope==='project').length+toAdd.length>150)throw Error('La memoria de aprendizaje no tiene capacidad suficiente. No se importó nada.');
  for(const hash of Object.keys(bl))if(!await o.blobs.get(hash))await o.blobs.put(bl[hash].slice(),hash);
  for(const hash of Object.keys(bl)){
   const got=await o.blobs.get(hash),src=bl[hash];
   if(!got||got.byteLength!==src.length)throw Error('No se pudo verificar un archivo importado.');
   const actual=new Uint8Array(got);for(let i=0;i<src.length;i++)if(actual[i]!==src[i])throw Error('La verificación de un archivo importado falló.');
  }
  const n=seq+1,snapshot={id:projectId+':'+n,pid:projectId,n,parent:n-1,ts:now,msg:'Migración de Asistente de Código v1 · '+prepared.counts.addedFiles+' archivos · '+toAdd.length+' lecciones',kind:'dev',tree,th:treeHash};
  await o.snaps.add(snapshot);project.seq=n;await o.projects.put(project);
  for(const lesson of toAdd)await o.lessons.add(lesson);
  await o.meta.add({k:importKey,op:'legacy-assistant-import',projectId,snapshotId:snapshot.id,sourceFingerprint:prepared.sourceFingerprint,createdAt:now,filesAdded:prepared.counts.addedFiles,lessonsAdded:toAdd.length});
  return{snapshot,addedLessons:toAdd.length,alreadyImported:lessonCandidates.length-toAdd.length,duplicateImport:false};
 });
 await V.log('info','migración Asistente de Código v1: versión #'+result.snapshot.n+' · archivos '+prepared.counts.addedFiles+' · lecciones '+result.addedLessons);
 return{...result,counts:prepared.counts,historyPath:prepared.historyPath,renamed:prepared.renamed};
}
