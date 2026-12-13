// ARP-2: importa un repositorio público completo y fijado a un commit, sin credenciales ni escritura remota.
import {checkPath,checkCollisions,LIM} from './zip.js';
import {importExternalProject,updateExternalProject,projects,snaps,read,inspectSnapshot,beginGitHubImport,updateGitHubImport,heartbeatGitHubImport,finishGitHubImport} from './vcs.js';

const API='https://api.github.com';
const MAX_API_JSON_BYTES=5*1024*1024;

const normalizeProjectName=value=>String(value??'').normalize('NFC').toLowerCase();
const localChangesError=()=>{
 const error=new Error('Este proyecto tiene cambios locales posteriores a su última importación GitHub. Si continúas, se creará una versión nueva desde GitHub y tus cambios locales quedarán conservados en el historial como versión anterior.');
 error.code='LOCAL_CHANGES';return error;
};

/** Permite actualizar el mismo repositorio; bloquea colisiones de identidad. */
export function findGitHubNameConflict(summaries,proposedName,owner,repo){
 const matches=(Array.isArray(summaries)?summaries:[]).filter(s=>normalizeProjectName(s?.name)===normalizeProjectName(proposedName));
 return matches.find(s=>!(s?.source?.type==='github'&&
  normalizeProjectName(s.source.owner)===normalizeProjectName(owner)&&
  normalizeProjectName(s.source.repo)===normalizeProjectName(repo)))||null;
}
export const GITHUB_IMPORT_LIMITS=Object.freeze({
 files:200,totalBytes:25*1024*1024,fileBytes:10*1024*1024,concurrency:3
});
const SHA1=/^[a-f0-9]{40}$/i;
const validOwner=v=>typeof v==='string'&&/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38}[A-Za-z0-9])?$/.test(v);
const validRepo=v=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(v);
const validRef=v=>typeof v==='string'&&v.trim().length>0&&v.length<=255&&!/[\r\n]/.test(v);
const apiBase=(owner,repo)=>API+'/repos/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repo);
const statusError=status=>status===403||status===429
 ?'GitHub limitó las consultas. Espera antes de volver a intentarlo; no se repetirán solicitudes automáticamente.'
 :status===404?'No se encontró el repositorio, la referencia o un archivo. Comprueba que el repositorio sea público y que la referencia exista.'
 :'GitHub respondió con un error HTTP '+status+'.';

async function readLimitedResponseText(response,maxBytes,signal){
 const reader=response?.body?.getReader?.();if(!reader)throw new Error('El navegador no permite limitar la lectura de respuestas de GitHub. No se importó nada.');
 const chunks=[];let total=0;const cancel=()=>{reader.cancel().catch(()=>{})};
 if(signal?.aborted){await cancel();throw new Error('Importación cancelada por el usuario.')}
 signal?.addEventListener('abort',cancel,{once:true});
 try{while(true){const{done,value}=await reader.read();if(done)break;if(!(value instanceof Uint8Array))throw new Error('GitHub devolvió una respuesta no válida.');total+=value.byteLength;if(total>maxBytes){await cancel();throw new Error('GitHub devolvió una respuesta demasiado extensa. No se importó nada.')}chunks.push(value)}if(signal?.aborted)throw new Error('Importación cancelada por el usuario.')}
 catch(error){await cancel();if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');throw error}
 finally{signal?.removeEventListener('abort',cancel)}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw new Error('GitHub devolvió una respuesta JSON ilegible.')}
}
async function jsonRequest(url,fetchImpl,signal){
 let response;
 try{response=await fetchImpl(url,{method:'GET',headers:{Accept:'application/vnd.github+json'},signal})}
 catch(error){if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');throw new Error('No se pudo consultar GitHub (conexión o CORS). '+(error?.message||''))}
 if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
 if(!response?.ok)throw new Error(statusError(response?.status||0));
 let data;
 try{data=JSON.parse(await readLimitedResponseText(response,MAX_API_JSON_BYTES,signal))}
 catch(error){if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');if(/demasiado extensa|no permite limitar/.test(error?.message||''))throw error;throw new Error('GitHub devolvió una respuesta JSON ilegible.')}
 return data;
}
async function rawRequest(url,fetchImpl,maxBytes,signal){
 let response;
 try{response=await fetchImpl(url,{method:'GET',redirect:'error',signal})}
 catch(error){if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');throw new Error('No se pudo descargar un archivo del repositorio (red, CORS o redirección no permitida). '+(error?.message||''))}
 if(signal?.aborted){try{await response?.body?.cancel?.()}catch{}throw new Error('Importación cancelada por el usuario.');}
 if(!response?.ok)throw new Error(statusError(response?.status||0));
 const declared=response.headers?.get?.('content-length');
 if(declared!==null&&declared!==undefined){
  const value=String(declared).trim();
  if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))){
   try{await response.body?.cancel?.()}catch{}
   throw new Error('GitHub informó un Content-Length no válido. No se importó nada.');
  }
  // Fetch puede descomprimir gzip/br automáticamente, mientras Content-Length describe
  // la representación codificada. El límite se aplica a los bytes reales del flujo
  // decodificado y después se comprueban el tamaño esperado por Git y su SHA-1.
 }
 const reader=response.body?.getReader?.();
 if(!reader)throw new Error('El navegador no permite limitar la descarga por bloques. No se importó nada.');
 const cancelOnAbort=()=>{reader.cancel().catch(()=>{})};
 if(signal?.aborted){await cancelOnAbort();throw new Error('Descarga cancelada tras un fallo en otra solicitud.')}
 signal?.addEventListener('abort',cancelOnAbort,{once:true});
 const chunks=[];let total=0;
 try{
  while(true){
   const{done,value}=await reader.read();
   if(done)break;
   if(!(value instanceof Uint8Array))throw new Error('GitHub devolvió un bloque de descarga no válido.');
   total+=value.byteLength;
   if(total>maxBytes){try{await reader.cancel()}catch{}throw new Error('La descarga supera el límite permitido. No se importó nada.')}
   chunks.push(value);
  }
  if(signal?.aborted)throw new Error('Descarga cancelada tras un fallo en otra solicitud.');
 }catch(error){
  try{await reader.cancel()}catch{}
  if(signal?.aborted||error?.message?.includes('supera el límite')||error?.message?.includes('cancelada'))throw signal?.aborted?new Error('Importación cancelada por el usuario.'):error;
  throw new Error('No se pudo leer el contenido de un archivo remoto. '+(error?.message||''));
 }finally{signal?.removeEventListener('abort',cancelOnAbort)}
 const bytes=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 return bytes;
}
const gitBlobSha=async bytes=>{
 if(!globalThis.crypto?.subtle)throw new Error('Este navegador no permite verificar la huella Git de los archivos.');
 const header=new TextEncoder().encode('blob '+bytes.length+'\0'),payload=new Uint8Array(header.length+bytes.length);
 payload.set(header);payload.set(bytes,header.length);
 const digest=await globalThis.crypto.subtle.digest('SHA-1',payload);
 return[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
};
const rawUrl=(owner,repo,commit,path)=>'https://raw.githubusercontent.com/'+encodeURIComponent(owner)+'/'+encodeURIComponent(repo)+'/'+commit+'/'+path.split('/').map(encodeURIComponent).join('/');
const isLfsPointer=bytes=>{
 const head=new TextDecoder().decode(bytes.subarray(0,Math.min(bytes.length,200)));
 return head.startsWith('version https://git-lfs.github.com/spec/v1\n');
};
async function mapLimit(items,limit,fn,externalSignal){
 const results=new Array(items.length);let next=0,failed=null;const controller=new AbortController();
 const abort=()=>{failed=new Error('Importación cancelada por el usuario.');controller.abort()};
 if(externalSignal?.aborted)abort();else externalSignal?.addEventListener('abort',abort,{once:true});
 const worker=async()=>{while(!failed&&!controller.signal.aborted){const i=next++;if(i>=items.length)return;try{results[i]=await fn(items[i],i,controller.signal)}catch(error){if(!failed){failed=error;controller.abort(error)}return}}};
 await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));
 externalSignal?.removeEventListener('abort',abort);
 if(externalSignal?.aborted)throw new Error('Importación cancelada por el usuario.');
 if(failed)throw failed;return results;
}

export async function fetchGitHubProject({owner,repo,ref='main',fetchImpl=globalThis.fetch,limits=GITHUB_IMPORT_LIMITS,signal,onProgress,skipIfCommit,beforeTree}={}){
 if(!validOwner(owner)||!validRepo(repo)||!validRef(ref))throw new Error('Indica un propietario, repositorio y referencia válidos de GitHub.');
 if(typeof fetchImpl!=='function')throw new Error('Este navegador no dispone de conexión web.');
 const cap={...GITHUB_IMPORT_LIMITS,...limits};
 if(!Number.isSafeInteger(cap.files)||cap.files<1||cap.files>LIM.files||
    !Number.isSafeInteger(cap.totalBytes)||cap.totalBytes<1||cap.totalBytes>LIM.total||
    !Number.isSafeInteger(cap.fileBytes)||cap.fileBytes<1||cap.fileBytes>LIM.one||
    !Number.isSafeInteger(cap.concurrency)||cap.concurrency<1||cap.concurrency>5)
  throw new Error('Los límites de importación no son válidos.');

 const base=apiBase(owner,repo);
 if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
 onProgress?.({phase:'resolving'});
 const commit=await jsonRequest(base+'/commits/'+encodeURIComponent(ref),fetchImpl,signal);
 const commitSha=commit?.sha,treeSha=commit?.commit?.tree?.sha;
 if(!SHA1.test(commitSha||'')||!SHA1.test(treeSha||''))throw new Error('GitHub no devolvió un commit y árbol con huellas válidas.');
 if(typeof skipIfCommit==='string'&&skipIfCommit.toLowerCase()===commitSha.toLowerCase())
  return{owner,repo,requestedRef:ref,commitSha,treeSha,unchanged:true,importedAt:new Date().toISOString()};
 beforeTree?.({commitSha,treeSha});
 onProgress?.({phase:'tree'});
 const tree=await jsonRequest(base+'/git/trees/'+treeSha+'?recursive=1',fetchImpl,signal);
 if(tree?.sha&&tree.sha!==treeSha)throw new Error('El árbol recibido no coincide con el commit fijado.');
 if(tree?.truncated===true)throw new Error('GitHub truncó el árbol del repositorio. No se importó nada porque no podemos garantizar que esté completo.');
 if(!Array.isArray(tree?.tree))throw new Error('GitHub no devolvió una estructura de proyecto válida.');

 const entries=tree.tree.filter(entry=>entry?.type!=='tree');
 if(entries.some(entry=>entry?.type==='commit'))throw new Error('El repositorio contiene submódulos Git. Esta primera importación no los incorpora; no se creó ningún proyecto.');
 const files=entries.filter(entry=>entry?.type==='blob');
 if(files.length!==entries.length)throw new Error('El árbol contiene tipos de entrada que todavía no se admiten. No se importó nada.');
 if(!files.length)throw new Error('El repositorio no contiene archivos para importar.');
 if(files.length>cap.files)throw new Error('El repositorio supera el límite inicial de '+cap.files+' archivos. No se importó nada.');

 const names=files.map(entry=>entry.path);
 for(const entry of files){
  checkPath(entry.path);
  if(!['100644','100755'].includes(entry.mode))throw new Error('El archivo «'+entry.path+'» es un enlace simbólico u otro tipo especial no admitido. No se importó nada.');
  if(!SHA1.test(entry.sha||''))throw new Error('El archivo «'+entry.path+'» no tiene una huella Git válida.');
  if(!Number.isSafeInteger(entry.size)||entry.size<0)throw new Error('GitHub no informó un tamaño válido para «'+entry.path+'».');
  if(entry.size>cap.fileBytes)throw new Error('El archivo «'+entry.path+'» supera el límite móvil de '+Math.round(cap.fileBytes/1048576)+' MiB.');
 }
 checkCollisions(names);
 const expectedBytes=files.reduce((sum,entry)=>sum+entry.size,0);
 if(expectedBytes>cap.totalBytes)throw new Error('El repositorio supera el límite móvil de '+Math.round(cap.totalBytes/1048576)+' MiB. No se descargó ningún archivo.');

 const content=Object.create(null);let completed=0;
 onProgress?.({phase:'downloading',completed,total:files.length});
 await mapLimit(files,cap.concurrency,async (entry,index,signal)=>{
  const bytes=await rawRequest(rawUrl(owner,repo,commitSha,entry.path),fetchImpl,entry.size,signal);
  if(bytes.length!==entry.size)throw new Error('El tamaño recibido no coincide con GitHub para «'+entry.path+'». No se importó nada.');
  if(isLfsPointer(bytes))throw new Error('«'+entry.path+'» es un puntero Git LFS. Los objetos LFS todavía no se descargan; no se importó nada.');
  if(await gitBlobSha(bytes)!==entry.sha)throw new Error('La huella Git no coincide para «'+entry.path+'». El contenido no es fiable y no se importó nada.');
  content[entry.path]=bytes;completed++;
  onProgress?.({phase:'downloading',completed,total:files.length,path:entry.path});
 },signal);
 if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
 return{
  owner,repo,requestedRef:ref,commitSha,treeSha,
  files:content,fileCount:files.length,totalBytes:expectedBytes,
  importedAt:new Date().toISOString()
 };
}

export async function importGitHubProject(options={}){
 const signal=options.signal;
 if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
 const operation=await beginGitHubImport({owner:options.owner,repo:options.repo,requestedRef:options.ref||'main'});
 let tracked=operation;
 const heartbeat=setInterval(()=>{heartbeatGitHubImport(tracked).catch(()=>{})},15000);
 try{
  const existing=(await projects()).find(p=>p.id===operation.projectId)||null;
  let localChanges=false;
  if(existing){
   if(existing.source?.type!=='github'||existing.source.owner?.toLowerCase()!==String(options.owner).toLowerCase()||
      existing.source.repo?.toLowerCase()!==String(options.repo).toLowerCase())
    throw new Error('El proyecto reservado no corresponde a este repositorio GitHub. No se modificó.');
   if(existing.archivedAt)throw new Error('Este proyecto está en la papelera. Restáuralo antes de actualizarlo; no se modificó.');
   if(!SHA1.test(existing.source.commitSha||'')||!SHA1.test(existing.source.treeSha||''))
    throw new Error('La procedencia GitHub guardada no es válida. No se intentó actualizar el proyecto.');
   const history=await snaps(operation.projectId),seq=existing.seq;
   const headId=operation.projectId+':'+seq;
   const latest=history.find(snapshot=>snapshot.id===headId);
   const maxN=history.reduce((max,snapshot)=>Number.isSafeInteger(snapshot?.n)&&snapshot.n>max? snapshot.n:max,0);
   if(!Number.isSafeInteger(seq)||seq<1||maxN!==seq||!latest)
    throw new Error('El historial local no tiene una cabeza coherente. No se intentó actualizar el proyecto.');
   const sourceMatches=latest.source?.type==='github'&&
    latest.source.owner?.toLowerCase()===existing.source.owner?.toLowerCase()&&
    latest.source.repo?.toLowerCase()===existing.source.repo?.toLowerCase()&&
    typeof existing.source.commitSha==='string'&&latest.source.commitSha?.toLowerCase()===existing.source.commitSha.toLowerCase()&&
    typeof existing.source.treeSha==='string'&&latest.source.treeSha?.toLowerCase()===existing.source.treeSha.toLowerCase();
    if(latest.source&&!sourceMatches)
    throw new Error('La procedencia de la última versión no coincide con el proyecto. No se intentó actualizar.');
   localChanges=!latest.source&&seq>1;
   const integrity=await inspectSnapshot(latest,operation.projectId);
   if(!integrity.ok)throw new Error('La última versión guardada no supera la comprobación de integridad. No se intentó actualizar.');
   await read(latest.id);
  }
  const remote=await fetchGitHubProject({...options,signal,skipIfCommit:existing?.source?.commitSha,
   beforeTree:()=>{if(localChanges&&!options.allowLocalChanges)throw localChangesError()}});
  if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
  tracked=await updateGitHubImport(operation,{commitSha:remote.commitSha,treeSha:remote.treeSha});
  if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
  if(remote.unchanged){
   // No confirmar un no-op si el historial local no representa la cabeza declarada.
   const history=await snaps(operation.projectId);
   const seq=existing?.seq,headId=operation.projectId+':'+seq;
   const latest=history.find(snapshot=>snapshot.id===headId);
   const maxN=history.reduce((max,snapshot)=>Number.isSafeInteger(snapshot?.n)&&snapshot.n>max?snapshot.n:max,0);
   if(!Number.isSafeInteger(seq)||seq<1||maxN!==seq||!latest||
      existing.source?.type!=='github'||
      existing.source.owner?.toLowerCase()!==remote.owner.toLowerCase()||
      existing.source.repo?.toLowerCase()!==remote.repo.toLowerCase()||
      existing.source.commitSha?.toLowerCase()!==remote.commitSha.toLowerCase()||
      existing.source.treeSha?.toLowerCase()!==remote.treeSha.toLowerCase())
    throw new Error('El historial local no coincide con la versión GitHub registrada. No se confirmó la operación ni se modificó el proyecto.');
   const integrity=await inspectSnapshot(latest,operation.projectId);
   if(!integrity.ok)throw new Error('La última versión guardada no supera la comprobación de integridad. No se confirmó la operación ni se modificó el proyecto.');
   await read(latest.id);
   if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
   options.onPhase?.('finalizing');
   if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
   const completed=await finishGitHubImport(tracked,'done',{completedAt:Date.now(),unchanged:true});
   if(!completed||completed.st!=='done')throw new Error('No se pudo confirmar el estado de la importación sin cambios.');
   return{project:existing,snapshot:latest,remote,operation:completed,unchanged:true,localChanges,trackingWarning:null};
  }
  if(signal?.aborted)throw new Error('Importación cancelada por el usuario.');
  options.onPhase?.('saving');
  const name=(remote.owner+'/'+remote.repo).slice(0,60);
  const source={type:'github',owner:remote.owner,repo:remote.repo,requestedRef:remote.requestedRef,commitSha:remote.commitSha,treeSha:remote.treeSha,idempotencyKey:operation.idempotencyKey,importedAt:remote.importedAt,fileCount:remote.fileCount,totalBytes:remote.totalBytes};
  const result=existing
   ?await updateExternalProject(existing.id,remote.files,source,tracked,{allowLocalChanges:options.allowLocalChanges===true})
   :await importExternalProject(name,remote.files,source,operation.projectId,tracked);
  return{...result,remote,operation:tracked,unchanged:!!result.unchanged,trackingWarning:null};
 }catch(error){
  const cancelled=signal?.aborted||String(error?.message||'').includes('Importación cancelada');
  await finishGitHubImport(tracked,cancelled?'interrupted':'failed',{failedAt:Date.now(),err:cancelled?'Cancelada por el usuario':String(error?.message||error).slice(0,200)}).catch(()=>{});
  if(cancelled)throw new Error('Importación cancelada por el usuario. No se creó ningún proyecto ni versión.');
  throw error;
 }finally{clearInterval(heartbeat)}
}
