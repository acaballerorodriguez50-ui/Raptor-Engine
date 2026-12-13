// Versiones. Las instantáneas son inmutables (solo se añaden); "estable" es una marca aparte que no se puede quitar.
import*as db from './db.js';import{redactSecrets}from'./security.js';import{zip,unzip,checkPath,checkCollisions,keyOf,nul,LIM}from './zip.js';
const enc=new TextEncoder(),dec=new TextDecoder(),FMT=2,own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k),BOOT=crypto.randomUUID(),isHash=h=>typeof h==='string'&&/^[0-9a-f]{64}$/.test(h);
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
export const sha=async b=>hex(await crypto.subtle.digest('SHA-256',b));
export const th=t=>sha(enc.encode(JSON.stringify(Object.keys(t).sort().map(k=>[k,t[k]]))));
export const log=(lv,m)=>{const safe=redactSecrets(m).value;return db.tx(['log'],o=>o.log.add({t:Date.now(),lv,m:safe.slice(0,300)})).catch(()=>{})};
export const logs=async n=>{const limit=Number.isSafeInteger(n)&&n>0?Math.min(n,1000):0;if(!limit)return[];return(await db.tx(['log'],o=>o.log.tail(limit),'readonly')).reverse()};
export const projects=()=>db.all('projects');
// Permite al autodiagnóstico verificar que usa exactamente la misma base seleccionada.
export const dbName=()=>db.dbName();
export const dbInstance=()=>db.instanceId();
export async function newProject(name){name=String(name||'').trim().slice(0,60);if(!name)throw Error('Nombre vacío');const p={id:crypto.randomUUID(),name,created:Date.now(),seq:0};await db.tx(['projects'],o=>o.projects.put(p));await log('info','proyecto: '+name);return p}
export const snaps=async pid=>(await db.tx(['snaps'],o=>o.snaps.byP(pid),'readonly')).sort((a,b)=>(Number.isSafeInteger(a?.n)?a.n:Number.MAX_SAFE_INTEGER)-(Number.isSafeInteger(b?.n)?b.n:Number.MAX_SAFE_INTEGER));
export async function workspaceHead(pid){
 const project=await db.get('projects',pid);
 if(!project||project.id!==pid)throw Error('El proyecto ya no existe en Raptor.');
 let snapshot=Number.isSafeInteger(project.seq)&&project.seq>0?await db.get('snaps',pid+':'+project.seq):null;
 if(!snapshot&&(!Number.isSafeInteger(project.seq)||project.seq===0)){
  const history=await db.tx(['snaps'],o=>o.snaps.byP(pid),'readonly');
  history.sort((a,b)=>(Number.isSafeInteger(a?.n)?a.n:0)-(Number.isSafeInteger(b?.n)?b.n:0));
  snapshot=history[history.length-1]||null;
 }
 if(!snapshot)throw Error('El proyecto todavía no tiene una versión guardada o su contador no coincide con el historial.');
 const check=await inspectSnapshot(snapshot,pid,false);
 if(!check.ok)throw Error('La última versión del proyecto no supera la verificación de integridad.');
 return{project:{id:project.id,name:project.name,created:project.created,seq:project.seq},snapshot};
}
// Inventario ligero: verifica cada blob de uno en uno y conserva solo metadatos, no el contenido completo del proyecto.
export async function inspectFiles(sid,{maxTextBytes=1024*1024}={}){
 if(!Number.isSafeInteger(maxTextBytes)||maxTextBytes<0||maxTextBytes>LIM.one)throw Error('Límite de inventario no válido.');
 const{tree,names}=await checkedTree(sid),out=[],decoder=new TextDecoder('utf-8',{fatal:true});
 for(const path of names){
  const raw=await db.get('blobs',tree[path]);
  if(!raw)throw Error('Falta contenido: '+path);
  const bytes=raw instanceof Uint8Array?raw:new Uint8Array(raw);
  if(bytes.length<=maxTextBytes&&await sha(bytes)!==tree[path])throw Error('Archivo dañado: '+path);
  const binary=bytes.subarray(0,Math.min(bytes.length,4096)).some(value=>value===0);
  let validUtf8=null;if(!binary&&bytes.length<=maxTextBytes){validUtf8=false;try{decoder.decode(bytes);validUtf8=true}catch{}}
  out.push({path,size:bytes.length,binary,validUtf8,integrity:bytes.length<=maxTextBytes?'verified':'not-verified-large'});
 }
 return out;
}
// Lee archivos seleccionados validando el árbol una sola vez y limitando la memoria temporal.
export async function readMany(sid,paths,{maxBytesPerFile=LIM.one,maxTotalBytes=LIM.total}={}){
 if(!Array.isArray(paths)||!paths.length)throw Error('Selecciona al menos un archivo.');
 if(!Number.isSafeInteger(maxBytesPerFile)||maxBytesPerFile<0||maxBytesPerFile>LIM.one||!Number.isSafeInteger(maxTotalBytes)||maxTotalBytes<0||maxTotalBytes>LIM.total)throw Error('Límites de lectura no válidos.');
 const{tree}=await checkedTree(sid),unique=[...new Set(paths)],hashes=new Set(),hashCounts=new Map();
 for(const path of unique){if(typeof path!=='string'||!own(tree,path))throw Error('El archivo no existe en esa versión: '+String(path).slice(0,100));const hash=tree[path];hashes.add(hash);hashCounts.set(hash,(hashCounts.get(hash)||0)+1)}
 const blobs=await db.tx(['blobs'],async o=>{const out=nul();for(const hash of hashes)out[hash]=await o.blobs.get(hash);return out},'readonly'),verified=nul();let total=0;
 for(const hash of hashes){const raw=blobs[hash];if(!raw)throw Error('Falta contenido de uno de los archivos seleccionados.');const size=raw.byteLength??raw.length??0,weightedSize=size*(hashCounts.get(hash)||1);if(size>maxBytesPerFile||(total+=weightedSize)>maxTotalBytes)throw Error('Los archivos seleccionados superan el límite de lectura permitido.');const bytes=raw instanceof Uint8Array?raw:new Uint8Array(raw);if(await sha(bytes)!==hash)throw Error('Archivo dañado en el contexto seleccionado.');verified[hash]=bytes}
 const files=nul();for(const path of unique)files[path]=verified[tree[path]].slice();return files;
}
export async function inspectSnapshot(s,pid,allowLegacy=false){
 if(!s||typeof s!=='object'||s.pid!==pid||typeof pid!=='string'||!pid||!Number.isSafeInteger(s.n)||s.n<1||s.id!==pid+':'+s.n)return{ok:false,files:0,th:null};
 if(!own(s,'tree'))return allowLegacy?{ok:true,files:0,th:null,legacy:true}:{ok:false,files:0,th:null};
 const tree=s.tree;
 if(!tree||typeof tree!=='object'||Array.isArray(tree)||Object.getPrototypeOf(tree)!==Object.prototype&&Object.getPrototypeOf(tree)!==null)return{ok:false,files:0,th:null};
 const names=Object.keys(tree);if(!names.length||names.length>LIM.files)return{ok:false,files:0,th:null};
 try{for(const p of names){checkPath(p);if(!isHash(tree[p]))return{ok:false,files:0,th:null}}checkCollisions(names)}catch{return{ok:false,files:0,th:null}}
 const hash=await th(tree);if(s.th!==undefined&&(!isHash(s.th)||s.th!==hash))return{ok:false,files:0,th:null};
 return{ok:true,files:names.length,th:hash};
}
// Repara únicamente un contador numérico atrasado cuando el historial permite reconstruirlo sin ambigüedad.
async function repairProjectSequence(pid){
 return db.tx(['projects','snaps','meta'],async o=>{
  const project=await o.projects.get(pid);
  if(!project||project.id!==pid)throw Error('Proyecto inexistente o con identificador no válido');
  const history=await o.snaps.byP(pid);
  // Si hay metadatos de versión ambiguos, no se infiere nada automáticamente.
  if(history.some(s=>s?.pid!==pid||!Number.isSafeInteger(s.n)||s.n<1||s.id!==pid+':'+s.n))
   return{status:'blocked'};
  const maxN=history.reduce((m,s)=>Math.max(m,s.n),0);
  // La reparación solo es inequívoca si existe exactamente una versión por número
  // desde #1 hasta la última. Un hueco o duplicado requiere revisión, no inferencia.
  if(history.length!==maxN)return{status:'blocked'};
  if(project.seq===undefined||!Number.isSafeInteger(project.seq)||project.seq<0||maxN<=project.seq)
   return{status:'unchanged'};
  const previousSeq=project.seq,head=history.reduce((a,b)=>!a||b.n>a.n?b:a,null);
  const key='repair-project-seq:'+pid+':'+crypto.randomUUID();
  const record={k:key,op:'repair-project-seq',st:'applied',projectId:pid,previousSeq,repairedSeq:maxN,
   headId:head?.id||null,headN:maxN,historyCount:history.length,t:Date.now(),boot:BOOT};
  await o.meta.add(record);
  await o.projects.put({...project,seq:maxN});
  const verified=await o.projects.get(pid);
  if(!verified||verified.seq!==maxN)throw Error('No se pudo verificar la reparación del contador; la transacción se revirtió.');
  return{status:'repaired',key,previousSeq,repairedSeq:maxN,headId:record.headId};
 });
}
// Si el guardado posterior falla, revierte solo si nadie creó una versión después del punto examinado.
async function rollbackProjectSequenceRepair(repair){
 if(!repair?.key)return false;
 return db.tx(['projects','snaps','meta'],async o=>{
  const record=await o.meta.get(repair.key),project=await o.projects.get(repair.projectId);
  if(!record||record.st!=='applied'||!project||project.seq!==record.repairedSeq)return false;
  const history=await o.snaps.byP(repair.projectId),maxN=history.reduce((m,s)=>Number.isSafeInteger(s?.n)&&s.n>m?s.n:m,0);
  const head=history.reduce((a,b)=>!a||Number.isSafeInteger(b?.n)&&b.n>a.n?b:a,null);
  if(maxN!==record.headN||history.length!==record.historyCount||head?.id!==record.headId)return false;
  await o.projects.put({...project,seq:record.previousSeq});
  await o.meta.put({...record,st:'reverted',revertedAt:Date.now()});
  const verified=await o.projects.get(repair.projectId);
  if(!verified||verified.seq!==record.previousSeq)throw Error('No se pudo verificar la reversión del contador.');
  return true;
 });
}
// Avisos persistentes: una reparación no notificada antes de cerrar la PWA se muestra al volver a abrirla.
export async function pendingSequenceRepairs(){
 return(await db.all('meta')).filter(x=>x?.op==='repair-project-seq'&&!x.reportedAt&&['applied','committed','reverted'].includes(x.st))
  .sort((a,b)=>(a.t||0)-(b.t||0));
}
export async function markSequenceRepairReported(key){
 if(typeof key!=='string'||!key)return false;
 return db.tx(['meta'],async o=>{
  const row=await o.meta.get(key);
  if(!row||row.op!=='repair-project-seq'||row.reportedAt)return false;
  await o.meta.put({...row,reportedAt:Date.now()});return true;
 });
}
export async function commit(pid,files,msg,kind='dev',expectedHeadId=null){
 const ks=Object.keys(files),tree=nul(),bl=nul();let tot=0;if(!ks.length)throw Error('Sin archivos');if(ks.length>LIM.files)throw Error('Demasiados archivos');
 if(!['dev','restore'].includes(kind))throw Error('Tipo de versión no válido');
 for(const p of ks)checkPath(p);checkCollisions(ks);
 for(const p of ks){const b=files[p];if(!(b instanceof Uint8Array))throw Error('Contenido no válido: '+p);if(b.length>LIM.one||(tot+=b.length)>LIM.total)throw Error('Proyecto demasiado grande');const h=await sha(b);tree[p]=h;bl[h]=b}
 const t=await th(tree);
 const repair=await repairProjectSequence(pid);
 // Contenido, instantánea y contador se confirman en UNA transacción.
 // Si cualquier escritura falla, IndexedDB revierte también los blobs nuevos: no deja contenido huérfano.
 try{const s=await db.tx(['blobs','projects','snaps'],async o=>{
  for(const h in bl)if(!await o.blobs.get(h))await o.blobs.put(bl[h].slice(),h);
  // Verificación byte a byte dentro de la misma transacción; no se espera crypto/red mientras está abierta.
  for(const h in bl){const got=await o.blobs.get(h),src=bl[h];if(!got||got.byteLength!==src.length)throw Error('Escritura no verificada');const dst=new Uint8Array(got);for(let i=0;i<src.length;i++)if(dst[i]!==src[i])throw Error('Escritura no verificada')}
  const pr=await o.projects.get(pid);if(!pr||pr.id!==pid)throw Error('Proyecto inexistente o con identificador no válido');
  const existing=await o.snaps.byP(pid),maxN=existing.reduce((m,x)=>Number.isSafeInteger(x?.n)&&x.n>m?x.n:m,0);
  const currentSeq=pr.seq===undefined?maxN:pr.seq;
  if(!Number.isSafeInteger(currentSeq)||currentSeq<0||maxN>currentSeq)throw Error('El contador de versiones del proyecto está dañado o no coincide con su historial. No se guardó nada para proteger los datos.');
  if(expectedHeadId!==null&&expectedHeadId!==pid+':'+currentSeq)throw Error('El proyecto cambió mientras se preparaba la operación. No se guardó nada; vuelve a revisar la versión más reciente.');
  const n=currentSeq+1,s={id:pid+':'+n,pid,n,parent:n-1,ts:Date.now(),msg:redactSecrets(String(msg)).value.slice(0,200),kind,tree,th:t};
  await o.snaps.add(s);pr.seq=n;await o.projects.put(pr);return s});
  if(repair.status==='repaired'){
   await db.tx(['meta'],async o=>{const record=await o.meta.get(repair.key);if(record?.st==='applied')await o.meta.put({...record,st:'committed',committedVersionId:s.id,committedAt:Date.now()})})
    .catch(e=>log('error','no se pudo cerrar el registro de reparación del contador: '+e.message));
   await log('warn',`reparación automática: contador de ${pid} ajustado de ${repair.previousSeq} a ${repair.repairedSeq} a partir de ${repair.headId}`);
  }
  await log('info',`#${s.n} [${kind}] ${s.msg}`);
  return repair.status==='repaired'?{...s,sequenceRepair:repair}:s}
 catch(e){
  if(repair.status==='repaired'){
   try{const reverted=await rollbackProjectSequenceRepair({...repair,projectId:pid});
    await log(reverted?'warn':'error',reverted?'reparación del contador revertida porque el guardado no se completó':'no se pudo revertir el contador: el historial cambió después de la reparación');
   }catch(rollbackError){await log('error','falló la reversión de la reparación del contador: '+rollbackError.message)}
  }
  await log('error','commit falló: '+e.message);throw e}}
// Valida la instantánea y devuelve su árbol (ruta -> huella) SIN leer ningún blob. read(), readPaths() y readOne() comparten esta validación.
async function checkedTree(sid){const s=await db.get('snaps',sid);if(!s)throw Error('Versión inexistente');
 // Validar la estructura antes de consultar blobs: una instantánea dañada nunca debe guiar una restauración.
 if(!s||typeof s!=='object'||typeof s.pid!=='string'||!s.pid||!Number.isInteger(s.n)||s.n<1||s.id!==s.pid+':'+s.n)throw Error('Metadatos de versión no válidos');
 const tree=s.tree;if(!tree||typeof tree!=='object'||Array.isArray(tree)||Object.getPrototypeOf(tree)!==Object.prototype&&Object.getPrototypeOf(tree)!==null)throw Error('Árbol de archivos no válido');
 const names=Object.keys(tree);if(!names.length||names.length>LIM.files)throw Error('Número de archivos de la versión no válido');
 for(const p of names){checkPath(p);if(!isHash(tree[p]))throw Error('Huella no válida en el árbol: '+p)}checkCollisions(names);
 if(s.th!==undefined&&(!isHash(s.th)||await th(tree)!==s.th))throw Error('Instantánea manipulada');
 return{s,tree,names}}
export async function read(sid){const{tree}=await checkedTree(sid);
 const bl=await db.tx(['blobs'],async o=>{const r=nul();for(const h of new Set(Object.values(tree)))r[h]=await o.blobs.get(h);return r},'readonly'),f=nul();
 for(const[p,h]of Object.entries(tree)){if(!bl[h])throw Error('Falta contenido: '+p);const b=new Uint8Array(bl[h]);if(await sha(b)!==h)throw Error('Archivo dañado: '+p);f[p]=b}return f}
// Lista las rutas de una versión sin cargar el contenido de ningún archivo (la lista sale del árbol validado).
export async function readPaths(sid){const{names}=await checkedTree(sid);return names.slice()}
// Lee y verifica UN solo archivo de una versión: solo se carga el blob pedido, no el proyecto completo.
export async function readOne(sid,path){const{tree}=await checkedTree(sid);if(typeof path!=='string'||!own(tree,path))throw Error('El archivo no existe en esa versión: '+String(path).slice(0,100));
 const h=tree[path],raw=await db.tx(['blobs'],o=>o.blobs.get(h),'readonly');if(!raw)throw Error('Falta contenido: '+path);
 const b=raw instanceof Uint8Array?raw:new Uint8Array(raw);if(await sha(b)!==h)throw Error('Archivo dañado: '+path);return b}
export const kindOf=async s=>(await db.get('marks',s.id))?.kind||s.kind;
export async function markStable(sid){await read(sid);await db.tx(['marks'],async o=>{if(!await o.marks.get(sid))await o.marks.add({id:sid,kind:'stable',ts:Date.now()})});await log('info','estable '+sid)}
export function diff(a,b){const A=a.tree,B=b.tree;return{added:Object.keys(B).filter(p=>!own(A,p)),removed:Object.keys(A).filter(p=>!own(B,p)),modified:Object.keys(B).filter(p=>own(A,p)&&A[p]!==B[p])}}
export function lineDiff(a,b){const x=a.split('\n'),y=b.split('\n'),m=x.length,n=y.length;if(m*n>4e6)return null;
 const L=Array.from({length:m+1},()=>new Uint16Array(n+1));for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--)L[i][j]=x[i]===y[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
 const o=[];let i=0,j=0;while(i<m&&j<n){if(x[i]===y[j]){i++;j++}else if(L[i+1][j]>=L[i][j+1])o.push('- '+x[i++]);else o.push('+ '+y[j++])}
 while(i<m)o.push('- '+x[i++]);while(j<n)o.push('+ '+y[j++]);return o}
const meta=v=>db.tx(['meta'],o=>o.meta.put(v));
const GITHUB_IMPORT_LEASE_MS=300000;
const githubImportKey=({owner,repo,requestedRef})=>'github-import:'+encodeURIComponent(String(owner).toLowerCase()+'/'+String(repo).toLowerCase()+'@'+String(requestedRef));
export async function beginGitHubImport({owner,repo,requestedRef}){
 const now=Date.now(),k=githubImportKey({owner,repo,requestedRef}),idempotencyKey=k.slice('github-import:'.length);
 return db.tx(['meta','projects'],async o=>{
  const current=await o.meta.get(k);
  if(current?.st==='start'&&now-(current.heartbeatAt||current.t||0)<GITHUB_IMPORT_LEASE_MS)
   throw Error('Ya existe una importación de este repositorio y referencia en curso. Espera a que termine antes de reintentar.');
  const projectId=current?.projectId||crypto.randomUUID(),attemptId=crypto.randomUUID();
  const existing=await o.projects.get(projectId);
  if(existing&&existing.source?.type!=='github')throw Error('El identificador reservado pertenece a un proyecto que no procede de GitHub.');
  if(existing&&(existing.source.owner?.toLowerCase()!==String(owner).toLowerCase()||existing.source.repo?.toLowerCase()!==String(repo).toLowerCase()))
   throw Error('El proyecto reservado pertenece a otro repositorio. No se modificó.');
  const baseHeadId=existing?projectId+':'+(Number.isSafeInteger(existing.seq)?existing.seq:0):null;
  const record={...(current||{}),k,op:'github-import',st:'start',t:now,heartbeatAt:now,boot:BOOT,idempotencyKey,projectId,attemptId,owner,repo,requestedRef,baseHeadId};
  await o.meta.put(record);return record;
 });
}
// Una sola ruta transaccional mantiene la concesión; el heartbeat no modifica datos de progreso.
async function touchGitHubImport(record,patch={},strict=false){
 return db.tx(['meta'],async o=>{
  const current=await o.meta.get(record.k);
  if(!current||current.idempotencyKey!==record.idempotencyKey||current.attemptId!==record.attemptId){
   if(strict)throw Error('La operación de importación fue reemplazada por un intento más reciente.');
   return null;
  }
  if(current.st!=='start')return current;
  const now=Date.now(),next={...current,...patch,t:now,heartbeatAt:now};
  await o.meta.put(next);return next;
 });
}
export const updateGitHubImport=(record,patch={})=>touchGitHubImport(record,patch,true);
export const heartbeatGitHubImport=record=>touchGitHubImport(record);
export async function finishGitHubImport(record,state,extra={}){
 if(!['done','failed','interrupted'].includes(state))throw Error('Estado de importación no válido.');
 return db.tx(['meta'],async o=>{
  const current=await o.meta.get(record.k);
  if(!current||current.idempotencyKey!==record.idempotencyKey||current.attemptId!==record.attemptId)return null;
  if(current.st==='done'&&state!=='done')return current;
  if(state==='failed'&&current.st!=='start')return current;
  const next={...current,...extra,st:state,updatedAt:Date.now(),heartbeatAt:Date.now()};
  await o.meta.put(next);return next;
 });
}
export async function restore(pid,sid){
 const tg=await db.get('snaps',sid);if(!tg)throw Error('Versión inexistente');if(tg.pid!==pid)throw Error('Esa versión pertenece a otro proyecto: restauración rechazada');
 const l=await snaps(pid),head=l[l.length-1];if(!head)throw Error('El proyecto no tiene versiones');
 const target=await read(sid),cur=await read(head.id); // todo se lee y verifica ANTES de escribir nada
 const j={k:'j'+Date.now()+'-'+crypto.randomUUID().slice(0,8),op:'restore',pid,sid,st:'start',t:Date.now(),boot:BOOT},n=tg.n;let checkpoint=null;
 await meta(j);
 try{const before=await commit(pid,cur,'Punto de restauración previo a restaurar #'+n,'restore',head.id);checkpoint=before;
  const s=await commit(pid,target,'Restaurado desde #'+n,'dev',before.id);await read(s.id);
  if(s.th!==await th(tg.tree))throw Error('La restauración no coincide con el original');
  await meta({...j,st:'done'});return before.sequenceRepair?{...s,sequenceRepair:before.sequenceRepair}:s}
 catch(e){const detail=String(e.message).slice(0,200);
  await meta({...j,st:'failed',checkpointId:checkpoint?.id||null,checkpointN:checkpoint?.n||null,err:detail}).catch(()=>{});
  await log('error','restauración falló: '+detail);
  if(checkpoint)throw Error('La restauración no se completó. El estado anterior quedó protegido en la versión #'+checkpoint.n+'. No se perdió; puedes seguir trabajando desde esa versión. Detalle: '+detail);
  throw e}}
// Recupera solo operaciones vencidas. GitHub usa una concesión renovada por heartbeat;
// cada transición vuelve a leer el registro dentro de una transacción para no pisar un "done" concurrente.
export async function recoverDetailed(){
 const now=Date.now(),all=await db.all('meta');
 const candidates=all.filter(x=>x.op&&x.st==='start'&&x.boot!==BOOT&&
  now-(x.op==='github-import'?(x.heartbeatAt||x.t||0):(x.t||0))>=(x.op==='github-import'?GITHUB_IMPORT_LEASE_MS:30000));
 const report={checked:candidates.length,confirmed:0,interrupted:0,results:[]};
 for(const x of candidates){
  let state=null,detail='';
  if(x.op==='github-import'&&typeof x.projectId==='string'){
   const project=await db.get('projects',x.projectId),versions=project?await snaps(x.projectId):[];
   const legacyKey=typeof x.idempotencyKey==='string'&&/^[0-9a-f-]{36}$/i.test(x.idempotencyKey);
   const operationMatches=project?.source?.idempotencyKey===x.idempotencyKey||(!project?.source?.idempotencyKey&&legacyKey);
   const imported=project?.source?.type==='github'&&project.source.owner===x.owner&&project.source.repo===x.repo&&
    operationMatches&&(!x.commitSha||project.source.commitSha===x.commitSha)&&(!x.treeSha||project.source.treeSha===x.treeSha)&&
    versions.some(s=>s.pid===x.projectId&&(s.source?.commitSha===project.source.commitSha||(s.n===1&&!s.source)));
   state=await db.tx(['meta'],async o=>{
    const current=await o.meta.get(x.k);
    if(!current||current.st!=='start'||current.boot===BOOT||current.attemptId!==x.attemptId||
       now-(current.heartbeatAt||current.t||0)<GITHUB_IMPORT_LEASE_MS)return null;
    await o.meta.put({...current,st:imported?'done':'interrupted',recoveredAt:now});return imported?'confirmed':'interrupted';
   });
   detail=state==='confirmed'?'El proyecto y su versión coinciden con la importación registrada.':'No se pudo confirmar que la importación terminara; se conservó el proyecto y se marcó la operación como interrumpida.';
  }else{
   state=await db.tx(['meta'],async o=>{
    const current=await o.meta.get(x.k);
    if(!current||current.st!=='start'||current.boot===BOOT||now-(current.t||0)<30000)return null;
    await o.meta.put({...current,st:'interrupted',recoveredAt:now});return 'interrupted';
   });
   detail='Se detectó una operación vencida. Se registró como interrumpida; no se reconstruyeron ni modificaron archivos.';
  }
  if(state==='confirmed'){report.confirmed++;await log('info','importación GitHub confirmada al recuperar '+x.projectId)}
  else if(state==='interrupted'){report.interrupted++;await log('warn','operación interrumpida: '+x.op+' '+(x.sid||x.projectId||''))}
  if(state)report.results.push({key:x.k,operation:x.op,state,projectId:x.projectId||x.pid||null,detail});
 }
 return report;
}
// Compatibilidad: consumidores anteriores siguen recibiendo el número de operaciones interrumpidas.
export async function recover(){return(await recoverDetailed()).interrupted;}
export async function verifyZip(u8,parsedEntries=null){const z=parsedEntries||unzip(u8),m=z['MANIFEST.json'];if(!m)throw Error('Falta MANIFEST.json');if(m.length>LIM.man)throw Error('Manifiesto demasiado grande');
 let man;try{man=JSON.parse(dec.decode(m))}catch{throw Error('Manifiesto ilegible')}
 if(!man||typeof man!=='object'||man.app!=='oc-assistant'||![1,FMT].includes(man.v))throw Error('Formato no compatible (v'+(man&&man.v)+')');
 if(!man.tree||typeof man.tree!=='object'||Array.isArray(man.tree))throw Error('Manifiesto sin árbol');
 const names=Object.keys(man.tree),f=nul();if(!names.length||names.length>LIM.files)throw Error('Número de archivos no válido');
 for(const p of names)checkPath(p);checkCollisions(names);
 for(const p of names){if(!isHash(man.tree[p]))throw Error('Hash inválido: '+p);const b=z['files/'+p];if(!b)throw Error('Falta archivo: '+p);if(await sha(b)!==man.tree[p])throw Error('SHA-256 no coincide: '+p);f[p]=b}
 for(const k in z)if(k!=='MANIFEST.json'&&!(k.startsWith('files/')&&own(man.tree,k.slice(6))))throw Error('Archivo inesperado: '+k);
 const calc=await th(man.tree);
 if(man.v>=2){if(man.th!==calc)throw Error('El hash del árbol del manifiesto no coincide con su contenido');if(!Number.isInteger(man.n)||man.n<1)throw Error('Manifiesto con número de versión no válido')} // v1 (v0.1.1) no se exige: se recalcula
 man.th=calc;return{man,files:f}}
export async function importZip(pid,u8,expectedHeadId=null,parsedEntries=null){
 // Fijar la versión base ANTES de verificar el ZIP: esa verificación es asíncrona y otra pestaña podría guardar mientras tanto.
 const base=await snaps(pid),head=base[base.length-1],expected=expectedHeadId??(head?.id||pid+':0');
 const{man,files}=await verifyZip(u8,parsedEntries);
 if(man.pid!==undefined&&man.pid!==pid)
  throw Error('Esta copia de versión pertenece a otro proyecto. Abre el proyecto correcto o carga una copia completa; no se mezclaron archivos.');
 return commit(pid,files,'Importado de copia ZIP (#'+man.n+')','dev',expected)}
// Copia en 3 estados: generated (ZIP creado y autoverificado) → downloaded (descarga lanzada; el navegador no confirma el guardado) → verified (el usuario eligió el archivo guardado y coincide).
export async function makeBackup(sid){const s=await db.get('snaps',sid);if(!s)throw Error('Versión inexistente');const f=await read(sid),z={},pr=await db.get('projects',s.pid);if(!pr||pr.id!==s.pid)throw Error('El proyecto de esta versión no existe o tiene metadatos dañados. No se generó la copia.');let bytes=0;
 try{checkCollisions(Object.keys(f))}catch(e){throw Error('Esta versión no se puede exportar: '+e.message)}
 for(const p in f){z['files/'+p]=f[p];bytes+=f[p].length}
 const man={app:'oc-assistant',v:FMT,project:pr.name,pid:s.pid,sid:s.id,n:s.n,ts:s.ts,created:Date.now(),msg:s.msg,kind:await kindOf(s),count:Object.keys(f).length,bytes,th:await th(s.tree),tree:s.tree};
 z['MANIFEST.json']=enc.encode(JSON.stringify(man,null,1));const blob=zip(z),u8=new Uint8Array(await blob.arrayBuffer());await verifyZip(u8);
 const rec={id:sid+'|'+await sha(u8),pid:s.pid,sid,n:s.n,th:man.th,state:'generated',tsGen:Date.now(),size:u8.length};await db.tx(['backups'],o=>o.backups.put(rec));await log('info',`copia de versión generada #${s.n} · ${s.pid}`);return{blob,rec}}
export async function markDownloaded(id){const result=await db.tx(['backups'],async o=>{const row=await o.backups.get(id);if(row&&row.state==='generated'){row.state='downloaded';row.tsDl=Date.now();await o.backups.put(row);return{row,changed:true}}return{row:row||null,changed:false}});if(result.changed)await log('info',`descarga de copia iniciada #${result.row.n} · pendiente de verificación`);return result.row}
// Vincula la copia a UNA versión de ESTE proyecto: por identificador exacto (sid), si no por número (n) y, si no, la más reciente con ese contenido.
export async function confirmBackup(pid,u8,parsedEntries=null){const{man}=await verifyZip(u8,parsedEntries);
 const pr=await db.get('projects',pid);if(!pr||pr.id!==pid)throw Error('El proyecto no existe o tiene metadatos dañados; no se registró la copia');
 if(man.pid!==undefined&&man.pid!==pid)throw Error('Esta copia pertenece a otro proyecto y no se puede verificar en este');
 const l=await snaps(pid),c=[];
 for(const x of l){const check=await inspectSnapshot(x,pid,false);if(check.ok&&check.th===man.th)c.push({s:x,check})}
 if(!c.length)throw Error('Esta copia no corresponde a ninguna versión íntegra de este proyecto (puedes importarla)');
 const match=(typeof man.sid==='string'&&c.find(x=>x.s.id===man.sid))||c.find(x=>x.s.n===man.n)||c[c.length-1],s=match.s,zs=await sha(u8);
 const rec={id:s.id+'|'+zs,pid,sid:s.id,n:s.n,th:match.check.th,state:'verified',tsVer:Date.now(),size:u8.length};
 await db.tx(['backups'],o=>o.backups.put(rec));await log('info','copia verificada #'+s.n);return rec}
function backupStatusFrom(pid,b,checked){
 const valid=checked.filter(x=>x.check.ok&&!x.check.legacy),byId=new Map(valid.map(x=>[x.s.id,x])),vr=[],pending=[];
 for(const r of b){
  const split=typeof r?.id==='string'&&typeof r.sid==='string'?r.sid+'|':null,digest=split&&r.id.startsWith(split)?r.id.slice(split.length):'';
  const base=!!(r&&r.pid===pid&&typeof r.sid==='string'&&Number.isSafeInteger(r.n)&&r.n>0&&isHash(r.th)&&isHash(digest)&&r.id===r.sid+'|'+digest&&Number.isSafeInteger(r.size)&&r.size>0);
  if(!base)continue;
  if(r.state==='generated'&&Number.isFinite(r.tsGen)&&r.tsGen>0){pending.push(r);continue}
  if(r.state==='downloaded'&&Number.isFinite(r.tsGen)&&r.tsGen>0&&Number.isFinite(r.tsDl)&&r.tsDl>0){pending.push(r);continue}
  if(r.state==='verified'&&Number.isFinite(r.tsVer)&&r.tsVer>0){const found=byId.get(r.sid);if(found&&found.s.n===r.n&&found.check.th===r.th)vr.push(r)}
 }
 const invalid=b.length-vr.length-pending.length,vth=new Set(vr.map(x=>x.th));let cov=null;
 for(let i=valid.length-1;i>=0;i--)if(vth.has(valid[i].check.th)){cov=valid[i];break}
 const ts=cov?vr.filter(x=>x.th===cov.check.th).reduce((m,x)=>Math.max(m,x.tsVer),0):0;
 return{head:valid.length?valid[valid.length-1].s.n:0,verN:cov?cov.s.n:0,verTs:ts,pending:pending.length,invalid,invalidSnapshots:checked.length-valid.length}
}
export async function backupStatus(pid){
 const b=(await db.all('backups')).filter(x=>x?.pid===pid||(typeof x?.sid==='string'&&x.sid.startsWith(pid+':'))||(typeof x?.id==='string'&&x.id.startsWith(pid+':'))),l=await snaps(pid),checked=[];
 for(const s of l)checked.push({s,check:await inspectSnapshot(s,pid,false)});
 return backupStatusFrom(pid,b,checked)
}
export const needsBackup=s=>s.head>0&&(!s.verN||s.head-s.verN>=5||(s.head>s.verN&&Date.now()-s.verTs>7*864e5));

// Copia completa de un proyecto. Reutiliza snapshots y blobs existentes; no crea otra base ni duplica blobs compartidos.
export const PROJECT_BACKUP_LIMIT=40*1024*1024;
const PROJECT_BACKUP_FORMAT='raptor-project-backup',PROJECT_BACKUP_VERSION=1;
const backupCheckpoint=async(signal,onPhase,phase)=>{if(typeof onPhase==='function')onPhase(phase);await new Promise(resolve=>setTimeout(resolve,0));if(signal?.aborted)throw Error('Operación cancelada antes de la escritura final. No se modificó el proyecto.');};
const jsonCopy=(value,label)=>{
 let text;try{text=JSON.stringify(value)}catch{throw Error(label+' contiene datos que no se pueden exportar de forma segura')}
 if(typeof text!=='string')throw Error(label+' no se puede serializar');
 try{return JSON.parse(text)}catch{throw Error(label+' no se puede leer como JSON')}
};
const validProjectRecord=p=>!!(p&&typeof p==='object'&&typeof p.id==='string'&&p.id&&typeof p.name==='string'&&p.name.trim()&&p.name.length<=60&&Number.isFinite(p.created)&&Number.isSafeInteger(p.seq)&&p.seq>=0);
const BACKUP_LESSON_STATES=new Set(['experimental','verified','failed','superseded']);
const BACKUP_PROPOSAL_STATES=new Set(['proposed','approved-for-preparation','rejected','prepared','applied','validated','failed']);
const boundedText=(v,max,required=false)=>typeof v==='string'&&v.length<=max&&(!required||Boolean(v.trim()));
const boundedList=(v,count,max)=>v===undefined||Array.isArray(v)&&v.length<=count&&v.every(x=>boundedText(x,max));
const validHistory=(v,states)=>v===undefined||Array.isArray(v)&&v.length<=10&&v.every(x=>x&&typeof x==='object'&&!Array.isArray(x)&&Number.isFinite(x.at)&&(x.from===null||states.has(x.from))&&states.has(x.to)&&boundedText(x.note,1000));
const validProjectLesson=(x,pid)=>!!(x&&typeof x==='object'&&!Array.isArray(x)&&typeof x.id==='string'&&x.id.length>0&&x.id.length<=100&&x.scope==='project'&&x.projectId===pid&&BACKUP_LESSON_STATES.has(x.status)&&boundedText(x.title,120,true)&&(!x.confidence||['low','moderate','high'].includes(x.confidence))&&(!x.author||['raptor','raptor-generated','user','user-reported','imported','unknown'].includes(x.author))&&(!x.verifiedBy||['user','external-tool','raptor','unknown'].includes(x.verifiedBy))&&['summary:600','problem:2000','observations:3000','hypotheses:3000','solution:3000','tests:3000','limitations:2000','verificationReason:500'].every(rule=>{const[k,n]=rule.split(':');return x[k]===undefined||boundedText(x[k],Number(n))})&&(!x.source||typeof x.source==='object'&&boundedText(x.source.type,40)&&boundedText(x.source.ref,300)&&boundedText(x.source.context,500))&&boundedList(x.references,20,300)&&boundedList(x.tags,20,50)&&(!x.redactedFields||boundedList(x.redactedFields,20,100))&&(!x.testRun||typeof x.testRun==='object'&&!Array.isArray(x.testRun)&&typeof x.testRun.executed==='boolean'&&['passed','failed','not-run'].includes(x.testRun.result)&&boundedText(x.testRun.date,40)&&boundedText(x.testRun.environment,300)&&boundedText(x.testRun.evidence,500))&&validHistory(x.history,BACKUP_LESSON_STATES));
const validProjectProposal=x=>!!(x&&typeof x==='object'&&!Array.isArray(x)&&typeof x.id==='string'&&x.id.length>0&&x.id.length<=100&&typeof x.projectId==='string'&&BACKUP_PROPOSAL_STATES.has(x.status)&&boundedText(x.title,160,true)&&boundedText(x.problem,2000,true)&&boundedText(x.evidence,3000,true)&&boundedText(x.recommendation,3000,true)&&['sourceVersionId:120','cause:2000','alternatives:2000','risks:2000','tests:2000','approvalNote:1000'].every(rule=>{const[k,n]=rule.split(':');return x[k]===undefined||boundedText(x[k],Number(n))})&&boundedList(x.affectedFiles,30,300)&&boundedList(x.observedFacts,8,1000)&&boundedList(x.hypotheses,8,1000)&&boundedList(x.reasoning,8,1000)&&(!x.confidence||['low','moderate','high'].includes(x.confidence))&&(!x.patchHint||typeof x.patchHint==='object'&&!Array.isArray(x.patchHint)&&boundedText(x.patchHint.code,80)&&boundedText(x.patchHint.path,300)&&(x.patchHint.line===null||Number.isSafeInteger(x.patchHint.line)&&x.patchHint.line>0))&&(!x.relatedLessons||Array.isArray(x.relatedLessons)&&x.relatedLessons.length<=5&&x.relatedLessons.every(v=>v&&boundedText(v.id,100,true)&&boundedText(v.title,120,true)))&&(!x.historicalLessons||Array.isArray(x.historicalLessons)&&x.historicalLessons.length<=5&&x.historicalLessons.every(v=>v&&boundedText(v.id,100,true)&&boundedText(v.title,120,true)))&&validHistory(x.history,BACKUP_PROPOSAL_STATES));

const projectBackupSnapshotSet=async(pid,{signal,onPhase}={})=>{
 await backupCheckpoint(signal,onPhase,'reading-project-data');
 const raw=await db.tx(['projects','snaps','blobs','marks','lessons','proposals','meta'],async o=>{
  const project=await o.projects.get(pid),allSnaps=await o.snaps.all();
  const snapshots=allSnaps.filter(s=>s?.pid===pid||(typeof s?.id==='string'&&s.id.startsWith(pid+':')));
  const marks=(await o.marks.all()).filter(x=>snapshots.some(s=>s?.id===x?.id));
  const lessons=(await o.lessons.all()).filter(x=>x?.scope==='project'&&x.projectId===pid);
  const proposals=(await o.proposals.all()).filter(x=>x?.projectId===pid);
  const activeOperations=(await o.meta.all()).filter(x=>x?.st==='start'&&(x.pid===pid||x.projectId===pid));
  const hashes=new Set();
  for(const s of snapshots)if(s?.tree&&typeof s.tree==='object'&&!Array.isArray(s.tree))for(const h of Object.values(s.tree))if(typeof h==='string')hashes.add(h);
  const blobs=nul();for(const h of hashes)blobs[h]=await o.blobs.get(h);
  return{project,snapshots,marks,lessons,proposals,activeOperations,blobs};
 },'readonly');
 await backupCheckpoint(signal,onPhase,'checking-project-data');
 if(raw.activeOperations.length)throw Error('Hay una operación del proyecto en curso. Espera a que termine y vuelve a crear la copia completa.');
 if(!validProjectRecord(raw.project)||raw.project.id!==pid)throw Error('El proyecto no existe o sus metadatos no son coherentes. No se generó la copia.');
 const snapshots=raw.snapshots.sort((a,b)=>(a?.n||0)-(b?.n||0));
 if(snapshots.length!==raw.project.seq)throw Error('El contador y el historial de versiones no coinciden. No se generó una copia incompleta.');
 if(snapshots.length>LIM.man/80)throw Error('El historial contiene demasiadas versiones para el límite seguro del manifiesto.');
 const blobData=nul(),used=new Set();let total=0;
 for(let i=0;i<snapshots.length;i++){
  await backupCheckpoint(signal,onPhase,'checking-history');
  const s=snapshots[i],check=await inspectSnapshot(s,pid,false);
  if(!check.ok||s.n!==i+1||s.parent!==i||!isHash(s.th)||s.th!==check.th||!['dev','restore'].includes(s.kind))
   throw Error('La versión #'+(i+1)+' no superó la validación. No se exportó un historial incompleto.');
  for(const hash of Object.values(s.tree))used.add(hash);
 }
 if(used.size>LIM.files)throw Error('El proyecto contiene demasiados archivos únicos para una copia completa.');
 for(const hash of used){
  await backupCheckpoint(signal,onPhase,'checking-files');
  const value=raw.blobs[hash];if(!value)throw Error('Falta un archivo compartido del proyecto ('+hash.slice(0,12)+'). No se generó la copia.');
  const bytes=value instanceof Uint8Array?value:new Uint8Array(value);
  if(bytes.length>LIM.one||(total+=bytes.length)>PROJECT_BACKUP_LIMIT)throw Error('La copia completa supera el límite inicial de '+Math.round(PROJECT_BACKUP_LIMIT/1048576)+' MiB. No se modificó el proyecto.');
  if(await sha(bytes)!==hash)throw Error('Un archivo del proyecto no coincide con su huella SHA-256. No se generó la copia.');
  blobData[hash]=bytes;
 }
 const snapshotIds=new Set(snapshots.map(s=>s.id)),markIds=new Set();
 for(const mark of raw.marks){
  if(!mark||!snapshotIds.has(mark.id)||mark.kind!=='stable'||!Number.isFinite(mark.ts)||markIds.has(mark.id))
   throw Error('Hay una marca de versión estable incoherente. No se generó la copia.');
  markIds.add(mark.id);
 }
 const lessonIds=new Set();
 for(const lesson of raw.lessons){
  if(!lesson||typeof lesson.id!=='string'||!lesson.id||lesson.scope!=='project'||lesson.projectId!==pid||lessonIds.has(lesson.id))
   throw Error('La memoria exclusiva del proyecto contiene un registro incoherente. No se generó la copia.');
  lessonIds.add(lesson.id);
 }
 const proposalIds=new Set();
 for(const proposal of raw.proposals){
  if(!proposal||typeof proposal.id!=='string'||!proposal.id||proposal.projectId!==pid||proposalIds.has(proposal.id))
   throw Error('Las propuestas del proyecto contienen un registro incoherente. No se generó la copia.');
  proposalIds.add(proposal.id);
 }
 return{
  project:jsonCopy(raw.project,'Ficha del proyecto'),
  snapshots:jsonCopy(snapshots,'Historial'),
  marks:jsonCopy(raw.marks,'Marcas de estabilidad'),
  lessons:jsonCopy(raw.lessons,'Memoria del proyecto'),
  proposals:jsonCopy(raw.proposals,'Propuestas del proyecto'),
  blobs:blobData,totalBytes:total
 };
};
export async function makeProjectBackup(pid,{signal,onPhase,setCancellable}={}){
 await backupCheckpoint(signal,onPhase,'preparing');
 if(typeof pid!=='string'||!pid)throw Error('Identificador de proyecto no válido.');
 const data=await projectBackupSnapshotSet(pid,{signal,onPhase}),descriptors=Object.keys(data.blobs).sort().map(hash=>({hash,size:data.blobs[hash].length}));
 await backupCheckpoint(signal,onPhase,'validating');
 const manifest={
  app:'raptor-engine',format:PROJECT_BACKUP_FORMAT,version:PROJECT_BACKUP_VERSION,createdAt:Date.now(),
  project:data.project,snapshots:data.snapshots,marks:data.marks,lessons:data.lessons,proposals:data.proposals,
  blobs:descriptors,stats:{versions:data.snapshots.length,stableVersions:data.marks.length,projectLessons:data.lessons.length,proposals:data.proposals.length,uniqueBlobs:descriptors.length,totalBytes:data.totalBytes}
 };
 const unsigned=enc.encode(JSON.stringify(manifest));
 if(unsigned.length>LIM.man)throw Error('Los metadatos del proyecto superan el límite seguro de '+Math.round(LIM.man/1024)+' KiB.');
 manifest.manifestHash=await sha(unsigned);
 const entries=nul();entries['PROJECT.json']=enc.encode(JSON.stringify(manifest));
 for(const hash of Object.keys(data.blobs))entries['blobs/'+hash]=data.blobs[hash];
 await backupCheckpoint(signal,onPhase,'packing');
 if(typeof setCancellable==='function')setCancellable(false);
 const blob=zip(entries),maxArchive=PROJECT_BACKUP_LIMIT+LIM.man+1024*1024;
 if(blob.size>maxArchive)throw Error('El ZIP supera el límite de memoria previsto. No se descargó ni se modificó el proyecto.');
 if(typeof setCancellable==='function')setCancellable(true);
 const bytes=new Uint8Array(await blob.arrayBuffer());
 await backupCheckpoint(signal,onPhase,'verifying');
 const verified=await verifyProjectBackup(bytes,null,{signal,onPhase,setCancellable});
 if(verified.manifest.manifestHash!==manifest.manifestHash)throw Error('La verificación final no coincide con el manifiesto preparado.');
 await backupCheckpoint(signal,onPhase,'recording');
 const archiveHash=await sha(bytes),recordId='project-backup:'+pid+':'+archiveHash;
 await backupCheckpoint(signal,onPhase,'recording');
 if(typeof setCancellable==='function')setCancellable(false);
 await db.tx(['meta'],o=>o.meta.put({k:recordId,op:'project-backup',projectId:pid,archiveHash,state:'generated',tsGen:Date.now(),projectSeq:data.project.seq,size:blob.size,stats:manifest.stats}));
 await log('info',`copia completa generada y autoverificada · ${data.project.name} · ${manifest.stats.versions} versiones`);
 return{blob,manifest,sha256:archiveHash,size:blob.size,stats:manifest.stats,recordId};
}
export async function markProjectBackupDownloaded(recordId){
 const result=await db.tx(['meta'],async o=>{const row=await o.meta.get(recordId);if(row?.op==='project-backup'&&row.state==='generated'){row.state='downloaded';row.tsDl=Date.now();await o.meta.put(row);return{row,changed:true}}return{row:row||null,changed:false}});
 if(result.changed)await log('info',`descarga de copia completa iniciada · ${result.row.projectId} · pendiente de verificación`);
 return result.row;
}
export async function projectBackupStatus(pid){
 const rows=(await db.all('meta')).filter(x=>x?.op==='project-backup'&&x.projectId===pid&&isHash(x.archiveHash)&&['generated','downloaded','verified'].includes(x.state));
 rows.sort((a,b)=>(b.tsVer||b.tsDl||b.tsGen||0)-(a.tsVer||a.tsDl||a.tsGen||0));
 const verified=rows.filter(x=>x.state==='verified').sort((a,b)=>(b.tsVer||0)-(a.tsVer||0));
 return{latest:rows[0]||null,verified:verified[0]||null};
}
export async function verifyProjectBackup(input,parsedEntries=null,{signal,onPhase,setCancellable}={}){
 await backupCheckpoint(signal,onPhase,'reading');
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 if(bytes.length>PROJECT_BACKUP_LIMIT+LIM.man+1024*1024)throw Error('La copia supera el límite de tamaño admitido.');
 if(!parsedEntries&&typeof setCancellable==='function')setCancellable(false);
 const entries=parsedEntries||unzip(bytes);
 if(!parsedEntries&&typeof setCancellable==='function')setCancellable(true);
 const manifestBytes=entries['PROJECT.json'];
 if(!manifestBytes)throw Error('No es una copia completa de Raptor: falta PROJECT.json.');
 if(manifestBytes.length>LIM.man)throw Error('El manifiesto de la copia completa es demasiado grande.');
 let manifest;try{manifest=JSON.parse(dec.decode(manifestBytes))}catch{throw Error('El manifiesto de la copia completa no se puede leer.')}
 if(!manifest||manifest.app!=='raptor-engine'||manifest.format!==PROJECT_BACKUP_FORMAT||manifest.version!==PROJECT_BACKUP_VERSION||!Number.isFinite(manifest.createdAt))
  throw Error('Formato de copia completa no compatible.');
 const {manifestHash,...unsigned}=manifest;
 if(!isHash(manifestHash)||await sha(enc.encode(JSON.stringify(unsigned)))!==manifestHash)
  throw Error('La huella del manifiesto no coincide. La copia fue alterada o está dañada.');
 const project=manifest.project;
 if(!validProjectRecord(project))throw Error('La ficha del proyecto no es válida.');
 if(!Array.isArray(manifest.snapshots)||manifest.snapshots.length!==project.seq||!Array.isArray(manifest.marks)||!Array.isArray(manifest.lessons)||!Array.isArray(manifest.proposals)||!Array.isArray(manifest.blobs))
  throw Error('La copia no contiene todos los registros esperados.');
 if(manifest.lessons.length>150||manifest.proposals.length>150)throw Error('La copia supera el límite de memoria de aprendizaje por proyecto (150 registros).');
 if(manifest.blobs.length>LIM.files)throw Error('La copia contiene demasiados archivos únicos.');
 const descriptors=new Map();let total=0;
 for(const item of manifest.blobs){
  if(!item||!isHash(item.hash)||!Number.isSafeInteger(item.size)||item.size<0||item.size>LIM.one||descriptors.has(item.hash))
   throw Error('El inventario de archivos de la copia no es válido.');
  descriptors.set(item.hash,item.size);total+=item.size;
  if(total>PROJECT_BACKUP_LIMIT)throw Error('El contenido supera el límite inicial de la copia completa.');
 }
 const snapshots=manifest.snapshots,snapshotIds=new Set(),used=new Set();
 for(let i=0;i<snapshots.length;i++){
  await backupCheckpoint(signal,onPhase,'checking-history');
  const s=snapshots[i],check=await inspectSnapshot(s,project.id,false);
  if(!check.ok||s.n!==i+1||s.parent!==i||!isHash(s.th)||s.th!==check.th||!['dev','restore'].includes(s.kind)||snapshotIds.has(s.id))
   throw Error('El historial de la copia contiene una versión inválida o repetida.');
  snapshotIds.add(s.id);for(const hash of Object.values(s.tree))used.add(hash);
 }
 if(used.size!==descriptors.size)throw Error('El inventario de archivos no coincide con las versiones del historial.');
 const blobs=nul();
 for(const [hash,size] of descriptors){
  await backupCheckpoint(signal,onPhase,'checking-files');
  const path='blobs/'+hash,value=entries[path];
  if(!value||value.length!==size)throw Error('Falta un archivo o su tamaño no coincide: '+hash.slice(0,12));
  if(await sha(value)!==hash)throw Error('SHA-256 incorrecto en un archivo de la copia: '+hash.slice(0,12));
  blobs[hash]=value;
 }
 for(const path of Object.keys(entries))if(path!=='PROJECT.json'&&!/^blobs\/[0-9a-f]{64}$/.test(path))
  throw Error('La copia contiene una entrada inesperada: '+path);
 if(Object.keys(entries).length!==descriptors.size+1)throw Error('La copia contiene archivos no declarados.');
 for(const hash of used)if(!descriptors.has(hash))throw Error('Una versión referencia un archivo que no está incluido en la copia.');
 const marks=new Set();
 for(const mark of manifest.marks){
  if(!mark||!snapshotIds.has(mark.id)||mark.kind!=='stable'||!Number.isFinite(mark.ts)||marks.has(mark.id))
   throw Error('La copia contiene una marca de estabilidad inválida.');
  marks.add(mark.id);
 }
 const lessonIds=new Set();
 for(const lesson of manifest.lessons){
  if(!validProjectLesson(lesson,project.id)||lessonIds.has(lesson.id))
   throw Error('La copia contiene memoria ajena o registros de aprendizaje inválidos.');
  lessonIds.add(lesson.id);
 }
 const proposalIds=new Set();
 for(const proposal of manifest.proposals){
  if(!validProjectProposal(proposal)||proposal.projectId!==project.id||proposalIds.has(proposal.id))
   throw Error('La copia contiene propuestas ajenas o registros inválidos.');
  proposalIds.add(proposal.id);
 }
 const stats=manifest.stats;
 if(!stats||stats.versions!==snapshots.length||stats.stableVersions!==marks.size||stats.projectLessons!==lessonIds.size||stats.proposals!==proposalIds.size||stats.uniqueBlobs!==descriptors.size||stats.totalBytes!==total)
  throw Error('El resumen de la copia no coincide con su contenido.');
 return{manifest,blobs,stats:{...stats},archiveBytes:bytes.length};
}
export async function confirmProjectBackup(pid,input,parsedEntries=null){
 const result=await verifyProjectBackup(input,parsedEntries);
 if(result.manifest.project.id!==pid)throw Error('Esta copia pertenece a otro proyecto. No se registró como copia de este proyecto.');
 const project=await db.get('projects',pid);if(!project||project.id!==pid)throw Error('El proyecto abierto ya no existe. No se registró la comprobación.');
 const archiveHash=await sha(input instanceof Uint8Array?input:new Uint8Array(input)),recordId='project-backup:'+pid+':'+archiveHash;
 const record={k:recordId,op:'project-backup',projectId:pid,archiveHash,state:'verified',tsVer:Date.now(),projectSeq:result.manifest.project.seq,size:result.archiveBytes,stats:result.stats};
 await db.tx(['meta'],o=>o.meta.put(record));
 return{...result,record};
}


const stableRecordJSON=value=>{
 if(Array.isArray(value))return '['+value.map(stableRecordJSON).join(',')+']';
 if(value&&typeof value==='object'){
  const keys=Object.keys(value).filter(k=>value[k]!==undefined).sort();
  return '{'+keys.map(k=>JSON.stringify(k)+':'+stableRecordJSON(value[k])).join(',')+'}';
 }
 return JSON.stringify(value);
};
const sameRecord=(a,b)=>stableRecordJSON(a)===stableRecordJSON(b);
const recoveredName=(base,projects)=>{
 const used=new Set(projects.map(p=>String(p?.name||'').normalize('NFC').toLowerCase()));
 const make=suffix=>String(base).slice(0,Math.max(1,60-suffix.length)).trimEnd()+suffix;
 let candidate=make(' (recuperado)'),n=2;
 while(used.has(candidate.normalize('NFC').toLowerCase()))candidate=make(' (recuperado '+n++ +')');
 return candidate;
};

/**
 * Recupera una copia completa sin reemplazar silenciosamente el proyecto.
 * Si la identidad existe, exige que el historial coincida como prefijo y solo
 * añade versiones/metadata que falten. Si no existe, restaura la identidad
 * original; ante un nombre ocupado, usa un nombre explícito de recuperación.
 */
export async function restoreProjectBackup(input,parsedEntries=null,{allowUpdate=false,signal,onPhase,setCancellable}={}){
 await backupCheckpoint(signal,onPhase,'preparing-restore');
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 const verified=await verifyProjectBackup(bytes,parsedEntries,{signal,onPhase});
 const manifest=verified.manifest,original=manifest.project,archiveHash=await sha(bytes);
 const restoreKey='project-restore:'+original.id+':'+archiveHash;
 await backupCheckpoint(signal,onPhase,'ready-to-restore');
 if(typeof setCancellable==='function')setCancellable(false);
 if(typeof onPhase==='function')onPhase('atomic-write');
 const result=await db.tx(['projects','snaps','blobs','marks','lessons','proposals','meta'],async o=>{
  const allProjects=await o.projects.all(),existing=await o.projects.get(original.id);
  const allSnapshots=await o.snaps.all();
  const local=allSnapshots.filter(s=>s?.pid===original.id||
   (typeof s?.id==='string'&&s.id.startsWith(original.id+':')))
   .sort((a,b)=>(a?.n||0)-(b?.n||0));
  const active=(await o.meta.all()).filter(x=>x?.st==='start'&&(x.pid===original.id||x.projectId===original.id));
  if(active.length)throw Error('El proyecto tiene una operación en curso. No se inició la recuperación; espera y vuelve a intentarlo.');
  let project,created=false,renamed=false,addedVersions=0,addedBlobs=0;
  if(existing){
   if(!validProjectRecord(existing)||existing.id!==original.id||existing.created!==original.created)
    throw Error('Ya existe un proyecto con esta identidad, pero sus datos de origen no coinciden. No se modificó nada.');
   if(local.length!==existing.seq)
    throw Error('El historial local no coincide con el contador del proyecto. La recuperación se detuvo para evitar mezclar versiones.');
   for(let i=0;i<local.length;i++){
    const s=local[i];
    if(!s||s.n!==i+1||s.id!==original.id+':'+(i+1))
     throw Error('El historial local no es secuencial en la versión #'+(i+1)+'. No se modificó nada.');
   }
   for(let i=0;i<Math.min(local.length,manifest.snapshots.length);i++){
    if(!sameRecord(local[i],manifest.snapshots[i]))
     throw Error('El historial local y la copia divergen en la versión #'+(i+1)+'. No se sobrescribió ni se creó otro proyecto.');
   }
   project={...existing};
   addedVersions=Math.max(0,manifest.snapshots.length-local.length);
  }else{
   if(local.length)throw Error('Hay versiones huérfanas con el identificador de esta copia. No se creó ni modificó ningún proyecto.');
   const nameConflict=allProjects.some(p=>String(p?.name||'').normalize('NFC').toLowerCase()===String(original.name).normalize('NFC').toLowerCase());
   project={...original};
   if(nameConflict){project.name=recoveredName(original.name,allProjects);renamed=true}
   created=true;addedVersions=manifest.snapshots.length;
  }
  const marks=await o.marks.all(),lessons=await o.lessons.all(),proposals=await o.proposals.all();
  const markAdds=[],lessonAdds=[],proposalAdds=[],blobWrites=[];
  for(const row of manifest.marks){
   const old=marks.find(x=>x?.id===row.id);
   if(old&&!sameRecord(old,row))throw Error('Una marca de estabilidad existente no coincide con la copia. No se modificó nada.');
   if(!old)markAdds.push(row);
  }
  for(const row of manifest.lessons){
   const old=lessons.find(x=>x?.id===row.id);
   if(old&&!sameRecord(old,row))throw Error('Una lección existente no coincide con la copia. No se modificó nada.');
   if(!old)lessonAdds.push(row);
  }
  for(const row of manifest.proposals){
   const old=proposals.find(x=>x?.id===row.id);
   if(old&&!sameRecord(old,row))throw Error('Una propuesta existente no coincide con la copia. No se modificó nada.');
   if(!old)proposalAdds.push(row);
  }
  const projectLessonCount=lessons.filter(x=>x?.scope==='project'&&x.projectId===original.id).length;
  const projectProposalCount=proposals.filter(x=>x?.projectId===original.id).length;
  if(lessons.length+lessonAdds.length>500||projectLessonCount+lessonAdds.length>150)throw Error('La recuperación superaría el límite global de memoria o el límite por proyecto. No se modificó nada.');
  if(proposals.length+proposalAdds.length>500||projectProposalCount+proposalAdds.length>150)throw Error('La recuperación superaría el límite global de propuestas o el límite por proyecto. No se modificó nada.');
  for(const [hash,content] of Object.entries(verified.blobs)){
   const old=await o.blobs.get(hash);
   if(old){
    const current=old instanceof Uint8Array?old:new Uint8Array(old);
    if(current.length!==content.length)throw Error('Un archivo local con la misma huella tiene un tamaño distinto. No se modificó nada.');
    for(let i=0;i<content.length;i++)if(current[i]!==content[i])
     throw Error('Un archivo local no coincide con su huella. No se modificó nada.');
   }else blobWrites.push([hash,content]);
  }
  if(existing&&!allowUpdate&&(addedVersions||markAdds.length||lessonAdds.length||proposalAdds.length||blobWrites.length)){
   const detail=[];
   if(addedVersions)detail.push(addedVersions+' versión(es) nuevas');
   if(blobWrites.length)detail.push(blobWrites.length+' archivo(s) que faltan');
   if(markAdds.length)detail.push(markAdds.length+' marca(s) de estabilidad');
   if(lessonAdds.length)detail.push(lessonAdds.length+' lección(es)');
   if(proposalAdds.length)detail.push(proposalAdds.length+' propuesta(s)');
   const error=Error('La copia pertenece a un proyecto existente y contiene datos que faltan ('+detail.join(', ')+'). No se modificó nada. Confirma si quieres incorporarlos sin sobrescribir el historial actual.');
   error.code='RESTORE_CONFIRMATION_REQUIRED';throw error;
  }
  for(const [hash,content] of blobWrites)await o.blobs.put(content.slice(),hash);
  addedBlobs=blobWrites.length;
  for(let i=local.length;i<manifest.snapshots.length;i++)await o.snaps.add(manifest.snapshots[i]);
  for(const row of markAdds)await o.marks.add(row);
  for(const row of lessonAdds)await o.lessons.add(row);
  for(const row of proposalAdds)await o.proposals.add(row);
  if(created){project.seq=manifest.snapshots.length;await o.projects.add(project)}
  else if(addedVersions){project.seq=manifest.snapshots.length;await o.projects.put(project)}
  const prior=await o.meta.get(restoreKey);
  if(!prior)await o.meta.put({k:restoreKey,op:'project-restore',projectId:original.id,archiveHash,
   state:'restored',tsRestore:Date.now(),projectSeq:manifest.snapshots.length});
  const backupKey='project-backup:'+original.id+':'+archiveHash,backup=await o.meta.get(backupKey);
  if(backup?.state!=='verified')await o.meta.put({k:backupKey,op:'project-backup',projectId:original.id,
   archiveHash,state:'verified',tsVer:Date.now(),projectSeq:manifest.snapshots.length,
   size:bytes.length,stats:verified.stats});
  return{project,created,renamed,addedVersions,addedBlobs,addedLessons:lessonAdds.length,
   addedProposals:proposalAdds.length,addedMarks:markAdds.length,
   alreadyPresent:!created&&!addedVersions&&!addedBlobs&&!lessonAdds.length&&!proposalAdds.length&&!markAdds.length};
 });
 if(typeof onPhase==='function')onPhase('completed');
 await log('info',result.alreadyPresent?'copia completa ya estaba recuperada: '+result.project.name:
  'copia completa recuperada: '+result.project.name+' · versiones añadidas '+result.addedVersions);
 return{...result,archiveHash,stats:verified.stats};
}

/** Carga una copia ZIP y deriva al procedimiento correcto tras identificar su manifiesto. */
export async function loadAnyBackup(pid,input,options={}){
 if(typeof pid!=='string'||!pid)throw Error('Abre un proyecto antes de cargar una copia.');
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 await backupCheckpoint(options.signal,options.onPhase,'reading-archive');
 if(typeof options.setCancellable==='function')options.setCancellable(false);
 const entries=unzip(bytes);
 if(typeof options.setCancellable==='function')options.setCancellable(true);
 await backupCheckpoint(options.signal,options.onPhase,'identifying-format');
 const hasVersion=own(entries,'MANIFEST.json'),hasProject=own(entries,'PROJECT.json');
 if(hasVersion===hasProject)throw Error(hasVersion?
  'La copia contiene dos manifiestos y no se puede identificar con seguridad.':
  'Formato de copia desconocido: no se encontró MANIFEST.json ni PROJECT.json.');
 if(hasProject)return{type:'project',...(await restoreProjectBackup(bytes,entries,options))};
 if(typeof options.setCancellable==='function')options.setCancellable(false);
 const {man,files}=await verifyZip(bytes,entries);
 if(typeof options.setCancellable==='function')options.setCancellable(true);
 await backupCheckpoint(options.signal,options.onPhase,'validating-version');
 if(man.pid!==undefined&&man.pid!==pid)
  throw Error('Esta copia de versión pertenece a otro proyecto. Abre el proyecto correcto o carga una copia completa; no se mezclaron archivos.');
 const history=await snaps(pid);
 let existing=null;
 for(const candidate of history){
  const check=await inspectSnapshot(candidate,pid,false);
  if(check.ok&&check.th===man.th){existing=candidate;break}
 }
 if(existing){
  if(man.pid===undefined||man.pid===pid)await confirmBackup(pid,bytes,entries);
  return{type:'version',snapshot:existing,manifest:man,alreadyPresent:true};
 }
 const head=history[history.length-1];
 await backupCheckpoint(options.signal,options.onPhase,'ready-to-import-version');
 if(typeof options.setCancellable==='function')options.setCancellable(false);
 if(typeof options.onPhase==='function')options.onPhase('atomic-write');
 const snapshot=await importZip(pid,bytes,head?.id||pid+':0',entries);
 if(man.pid===undefined||man.pid===pid)await confirmBackup(pid,bytes,entries);
 return{type:'version',snapshot,manifest:man,alreadyPresent:false};
}

/**
 * Comprobador único: identifica el formato del ZIP y reutiliza el verificador
 * especializado existente. No cambia formatos ni almacenes.
 */
export async function confirmAnyBackup(pid,input){
 const bytes=input instanceof Uint8Array?input:new Uint8Array(input);
 const entries=unzip(bytes);
 const hasVersion=own(entries,'MANIFEST.json'),hasProject=own(entries,'PROJECT.json');
 if(hasVersion===hasProject)throw Error(hasVersion?'La copia contiene dos manifiestos y no se puede identificar con seguridad.':'Formato de copia desconocido: no se encontró MANIFEST.json ni PROJECT.json.');
 if(hasProject){
  const result=await confirmProjectBackup(pid,bytes,entries);
  return{type:'project',...result};
 }
 const record=await confirmBackup(pid,bytes,entries);
 return{type:'version',record};
}

// Combina archivos nuevos con los de la última versión sin sobrescrituras silenciosas: rechaza repetidos y colisiones de mayúsculas/minúsculas;
// informa de qué se añade, qué se reemplaza y qué no cambia. inc = [[nombre, Uint8Array], …]
const sameBytes=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&a.length===b.length&&a.every((value,index)=>value===b[index]);
export async function mergeFiles(base,inc){const files=nul(),idx=new Map(),seen=new Map(),added=[],replaced=[],unchanged=[];
 for(const p in base){files[p]=base[p];idx.set(keyOf(p),p)}
 for(const[name,b]of inc){checkPath(name);if(!(b instanceof Uint8Array))throw Error('Contenido no válido: '+name);const k=keyOf(name);
  if(seen.has(k))throw Error(`Nombre repetido en la selección: «${seen.get(k)}» y «${name}»`);seen.set(k,name);
  const ex=idx.get(k);if(ex!==undefined&&ex!==name)throw Error(`«${name}» solo se diferencia en mayúsculas/minúsculas de «${ex}», que ya está en el proyecto. Renombra uno de los dos.`);
  if(ex===undefined)added.push(name);else if(sameBytes(files[ex],b)){unchanged.push(name);continue}else replaced.push(name);
  files[name]=b}
 return{files,added,replaced,unchanged}}
// Importación externa: proyecto, blobs y primera versión se confirman en UNA transacción.
export async function importExternalProject(name,files,source,projectId=null,operationGuard=null){
 name=String(name||'').trim().slice(0,60);if(!name)throw Error('Nombre de proyecto vacío');
 if(!source||source.type!=='github'||typeof source.owner!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38}[A-Za-z0-9])?$/.test(source.owner)||
    typeof source.repo!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(source.repo)||
    typeof source.requestedRef!=='string'||!source.requestedRef.trim()||source.requestedRef.length>255||
    !/^[a-f0-9]{40}$/i.test(source.commitSha||'')||!/^[a-f0-9]{40}$/i.test(source.treeSha||''))
  throw Error('La procedencia GitHub no es válida o no está fijada a un commit.');
 const ks=Object.keys(files||{});if(!ks.length)throw Error('El proyecto externo no contiene archivos.');
 if(ks.length>LIM.files)throw Error('Demasiados archivos para importar.');
 for(const path of ks)checkPath(path);checkCollisions(ks);
 const tree=nul(),bl=nul();let total=0;
 for(const path of ks){
  const bytes=files[path];if(!(bytes instanceof Uint8Array))throw Error('Contenido no válido: '+path);
  if(bytes.length>LIM.one||(total+=bytes.length)>LIM.total)throw Error('El proyecto supera los límites de almacenamiento.');
  const hash=await sha(bytes);tree[path]=hash;bl[hash]=bytes;
 }
 if(Number.isSafeInteger(source.fileCount)&&source.fileCount!==ks.length)throw Error('El número de archivos no coincide con el inventario remoto.');
 if(Number.isSafeInteger(source.totalBytes)&&source.totalBytes!==total)throw Error('El tamaño total no coincide con el inventario remoto.');
 const treeHash=await th(tree),id=projectId||crypto.randomUUID(),now=Date.now();
 const provenance={type:'github',owner:source.owner,repo:source.repo,requestedRef:source.requestedRef,
  commitSha:source.commitSha.toLowerCase(),treeSha:source.treeSha.toLowerCase(),
  importedAt:typeof source.importedAt==='string'?source.importedAt:new Date(now).toISOString(),
  ...(typeof source.idempotencyKey==='string'?{idempotencyKey:source.idempotencyKey}:{}),
  fileCount:ks.length,totalBytes:total};
 const project={id,name,created:now,seq:1,source:provenance};
 const snapshot={id:id+':1',pid:id,n:1,parent:0,ts:now,
  msg:'Importado desde GitHub '+source.owner+'/'+source.repo+' @ '+source.commitSha.slice(0,12),
  kind:'dev',tree,th:treeHash,source:provenance};
 const stores=['blobs','projects','snaps'];if(operationGuard)stores.push('meta');
 await db.tx(stores,async o=>{
  let operationRecord=null;
  if(operationGuard){
   operationRecord=await o.meta.get(operationGuard.k);
   if(!operationRecord||operationRecord.op!=='github-import'||operationRecord.st!=='start'||
      operationRecord.idempotencyKey!==operationGuard.idempotencyKey||operationRecord.attemptId!==operationGuard.attemptId)
    throw Error('La importación perdió su turno antes de guardar el proyecto. No se guardó nada.');
  }
  for(const hash of Object.keys(bl))if(!await o.blobs.get(hash))await o.blobs.put(bl[hash].slice(),hash);
  for(const hash of Object.keys(bl)){
   const got=await o.blobs.get(hash),expected=bl[hash];
   if(!got||got.byteLength!==expected.length)throw Error('Escritura no verificada durante la importación.');
   const actual=new Uint8Array(got);for(let i=0;i<expected.length;i++)if(actual[i]!==expected[i])throw Error('Escritura no verificada durante la importación.');
  }
  await o.projects.add(project);
  await o.snaps.add(snapshot);
  if(operationGuard)await o.meta.put({...operationRecord,st:'done',completedAt:now,updatedAt:now,heartbeatAt:now});
 });
 await log('info','proyecto externo importado: '+source.owner+'/'+source.repo+' @ '+source.commitSha.slice(0,12));
 return{project,snapshot};
}
export async function updateExternalProject(projectId,files,source,operationGuard,{allowLocalChanges=false}={}){
 if(typeof projectId!=='string'||!projectId||!operationGuard)throw Error('Falta la identidad del proyecto o la protección del intento.');
 if(!source||source.type!=='github'||typeof source.owner!=='string'||!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38}[A-Za-z0-9])?$/.test(source.owner)||
    typeof source.repo!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(source.repo)||
    typeof source.requestedRef!=='string'||!source.requestedRef.trim()||source.requestedRef.length>255||
    !/^[a-f0-9]{40}$/i.test(source.commitSha||'')||!/^[a-f0-9]{40}$/i.test(source.treeSha||''))
  throw Error('La procedencia GitHub no es válida o no está fijada a un commit.');
 const names=Object.keys(files||{});if(!names.length)throw Error('El proyecto externo no contiene archivos.');
 if(names.length>LIM.files)throw Error('Demasiados archivos para actualizar.');
 for(const path of names)checkPath(path);checkCollisions(names);
 const tree=nul(),bl=nul();let total=0;
 for(const path of names){
  const bytes=files[path];if(!(bytes instanceof Uint8Array))throw Error('Contenido no válido: '+path);
  if(bytes.length>LIM.one||(total+=bytes.length)>LIM.total)throw Error('El proyecto supera los límites de almacenamiento.');
  const hash=await sha(bytes);tree[path]=hash;bl[hash]=bytes;
 }
 if(Number.isSafeInteger(source.fileCount)&&source.fileCount!==names.length)throw Error('El número de archivos no coincide con el inventario remoto.');
 if(Number.isSafeInteger(source.totalBytes)&&source.totalBytes!==total)throw Error('El tamaño total no coincide con el inventario remoto.');
 const treeHash=await th(tree),now=Date.now();
 const provenance={type:'github',owner:source.owner,repo:source.repo,requestedRef:source.requestedRef,
  commitSha:source.commitSha.toLowerCase(),treeSha:source.treeSha.toLowerCase(),
  importedAt:typeof source.importedAt==='string'?source.importedAt:new Date(now).toISOString(),
  ...(typeof source.idempotencyKey==='string'?{idempotencyKey:source.idempotencyKey}:{}),
  fileCount:names.length,totalBytes:total};
 let saved;
 await db.tx(['blobs','projects','snaps','meta'],async o=>{
  const operation=await o.meta.get(operationGuard.k);
  if(!operation||operation.op!=='github-import'||operation.st!=='start'||
     operation.idempotencyKey!==operationGuard.idempotencyKey||operation.attemptId!==operationGuard.attemptId)
   throw Error('La actualización perdió su turno antes de guardar. No se modificó el proyecto.');
  if(operation.projectId!==projectId||operation.owner?.toLowerCase()!==source.owner.toLowerCase()||
     operation.repo?.toLowerCase()!==source.repo.toLowerCase())
   throw Error('La operación no corresponde al proyecto GitHub solicitado.');
  const project=await o.projects.get(projectId);
  if(!project||project.id!==projectId||project.source?.type!=='github'||
     project.source.owner?.toLowerCase()!==source.owner.toLowerCase()||
     project.source.repo?.toLowerCase()!==source.repo.toLowerCase())
   throw Error('El proyecto existente no coincide con el repositorio de origen. No se modificó.');
  if(!/^[a-f0-9]{40}$/i.test(project.source.commitSha||'')||! /^[a-f0-9]{40}$/i.test(project.source.treeSha||''))
   throw Error('La procedencia GitHub guardada no es válida. No se modificó el proyecto.');
  if(project.archivedAt)throw Error('El proyecto está en la papelera. Restáuralo antes de actualizarlo; no se restauró automáticamente.');
  const snapshots=await o.snaps.byP(projectId);
  const maxN=snapshots.reduce((m,s)=>Number.isSafeInteger(s?.n)&&s.n>m?s.n:m,0);
  const seq=project.seq===undefined?maxN:project.seq;
  if(!Number.isSafeInteger(seq)||seq<1||maxN!==seq)
   throw Error('El historial o el contador de versiones no es coherente. No se guardó la actualización.');
  const expected=projectId+':'+seq;
  if(operation.baseHeadId!==expected)
   throw Error('El proyecto cambió desde que comenzó la actualización. No se guardó nada; vuelve a intentarlo.');
  const latest=snapshots.find(s=>s.id===expected);
  if(!latest)throw Error('No se encontró la versión actual del proyecto. No se guardó la actualización.');
  const sourceMatches=latest.source?.type==='github'&&
   latest.source.owner?.toLowerCase()===project.source.owner?.toLowerCase()&&
   latest.source.repo?.toLowerCase()===project.source.repo?.toLowerCase()&&
   typeof project.source.commitSha==='string'&&latest.source.commitSha?.toLowerCase()===project.source.commitSha.toLowerCase()&&
   typeof project.source.treeSha==='string'&&latest.source.treeSha?.toLowerCase()===project.source.treeSha.toLowerCase();
  if(latest.source&&!sourceMatches)
   throw Error('La procedencia de la última versión no coincide con el proyecto. No se modificó la copia.');
  const localChanges=!latest.source&&seq>1;
  if(localChanges&&!allowLocalChanges)
   throw Error('El proyecto contiene cambios locales posteriores a su última importación GitHub. No se sustituyó la versión actual.');
  if(project.source.commitSha===provenance.commitSha){
   const latest=snapshots.find(s=>s.id===expected);
   saved={unchanged:true,project,snapshot:latest,localChanges};
   operation.st='done';operation.completedAt=now;operation.updatedAt=now;operation.heartbeatAt=now;
   await o.meta.put(operation);return;
  }
  for(const hash of Object.keys(bl))if(!await o.blobs.get(hash))await o.blobs.put(bl[hash].slice(),hash);
  for(const hash of Object.keys(bl)){
   const got=await o.blobs.get(hash),expectedBytes=bl[hash];
   if(!got||got.byteLength!==expectedBytes.length)throw Error('Escritura no verificada durante la actualización.');
   const actual=new Uint8Array(got);for(let i=0;i<expectedBytes.length;i++)if(actual[i]!==expectedBytes[i])throw Error('Escritura no verificada durante la actualización.');
  }
  const n=seq+1,snapshot={id:projectId+':'+n,pid:projectId,n,parent:seq,ts:now,
   msg:'Actualizado desde GitHub '+source.owner+'/'+source.repo+' @ '+source.commitSha.slice(0,12),
   kind:'dev',tree,th:treeHash,source:provenance};
  await o.snaps.add(snapshot);
  project.seq=n;project.source=provenance;await o.projects.put(project);
  operation.st='done';operation.completedAt=now;operation.updatedAt=now;operation.heartbeatAt=now;
  await o.meta.put(operation);
  saved={unchanged:false,project,snapshot,localChangesReplaced:localChanges};
 });
 await log('info',saved.unchanged?'GitHub sin cambios: '+source.owner+'/'+source.repo:
  'proyecto GitHub actualizado a #'+saved.snapshot.n+' desde '+source.commitSha.slice(0,12));
 return saved;
}

// Resumen de cada proyecto para «Mis proyectos». Solo lectura: no cambia el esquema ni escribe nada.
// versions = nº de versiones; last = fecha de la última versión (null si no hay ninguna: no se inventa);
// files = archivos de la última versión. Tolera datos antiguos sin nombre, sin fecha o sin árbol.
// Elimina un proyecto y sus datos propios en una sola transacción. Conserva los blobs que aún usan otros proyectos.
export async function deleteProject(pid){
 if(typeof pid!=='string'||!pid.trim())throw Error('Identificador de proyecto no válido');
 const removed=await db.tx(['projects','snaps','blobs','marks','backups','lessons','proposals','meta'],async o=>{
  const project=await o.projects.get(pid);
  if(!project||project.id!==pid)throw Error('El proyecto no existe o su identificador no coincide. No se eliminó nada.');
  const snapshots=await o.snaps.all(),owned=snapshots.filter(s=>s?.pid===pid||(typeof s?.id==='string'&&s.id.startsWith(pid+':')));
  const ownedIds=new Set(owned.filter(s=>typeof s?.id==='string').map(s=>s.id));
  const remaining=snapshots.filter(s=>!owned.includes(s)),stillUsed=new Set(),candidates=new Set();
  for(const s of remaining)for(const hash of Object.values(s?.tree||{}))if(typeof hash==='string')stillUsed.add(hash);
  for(const s of owned){
   for(const hash of Object.values(s?.tree||{}))if(typeof hash==='string')candidates.add(hash);
   if(typeof s?.id==='string')await o.snaps.del(s.id);
  }
  for(const mark of await o.marks.all())if(ownedIds.has(mark?.id))await o.marks.del(mark.id);
  for(const backup of await o.backups.all())if(backup?.pid===pid||(typeof backup?.sid==='string'&&backup.sid.startsWith(pid+':'))||(typeof backup?.id==='string'&&(backup.id.startsWith(pid+':')||backup.id.includes('|')&&backup.id.split('|',1)[0].startsWith(pid+':'))))await o.backups.del(backup.id);
  for(const lesson of await o.lessons.all())if(lesson?.scope==='project'&&lesson.projectId===pid)await o.lessons.del(lesson.id);
  for(const proposal of await o.proposals.all())if(proposal?.projectId===pid)await o.proposals.del(proposal.id);
  for(const record of await o.meta.all())if(record?.projectId===pid)await o.meta.del(record.k);
  for(const hash of candidates)if(!stillUsed.has(hash))await o.blobs.del(hash);
  await o.projects.del(pid);
  return{name:typeof project.name==='string'?project.name:'Sin nombre',versions:owned.length};
 });
 await log('warn','proyecto eliminado: '+removed.name+' · '+removed.versions+' versiones');
 return removed;
}
export async function summaries(){const ps=await projects(),all=await db.all('snaps'),backups=await db.all('backups'),by=new Map(),projectIds=new Set(ps.filter(p=>typeof p?.id==='string'&&p.id).map(p=>p.id));
 for(const s of all){const owners=new Set();
  if(typeof s?.pid==='string'&&projectIds.has(s.pid))owners.add(s.pid);
  if(typeof s?.id==='string'){const cut=s.id.lastIndexOf(':'),fromId=cut>0?s.id.slice(0,cut):'';if(projectIds.has(fromId))owners.add(fromId)}
  for(const owner of owners){let a=by.get(owner);if(!a)by.set(owner,a=[]);a.push(s)}
 }
 const out=[];
 for(const p of ps){const l=(by.get(p.id)||[]).sort((a,b)=>(Number.isSafeInteger(a?.n)?a.n:Number.MAX_SAFE_INTEGER)-(Number.isSafeInteger(b?.n)?b.n:Number.MAX_SAFE_INTEGER)),checked=[];
  for(const s of l)checked.push({s,check:await inspectSnapshot(s,p.id,true)});
  const good=checked.filter(x=>x.check.ok),h=good[good.length-1];
  const b=backups.filter(x=>x?.pid===p.id||(typeof x?.sid==='string'&&x.sid.startsWith(p.id+':'))||(typeof x?.id==='string'&&x.id.startsWith(p.id+':'))),backup=backupStatusFrom(p.id,b,checked);out.push({id:p.id,source:p.source&&p.source.type==='github'?{...p.source}:null,invalidProject:typeof p.id!=='string'||!p.id.trim(),name:typeof p.name==='string'&&p.name.trim()?p.name:'Sin nombre',created:Number.isFinite(p.created)?p.created:null,versions:good.length,invalidVersions:checked.length-good.length,files:h?h.check.files:0,last:h&&Number.isFinite(h.s.ts)?h.s.ts:null,backup})}
 return out.sort((a,b)=>(b.last||b.created||0)-(a.last||a.created||0))}
