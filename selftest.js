// Los registros de copia se validan por proyecto y por eventos nuevos de esta ejecución.
// Autodiagnóstico v0.3.1. Usa una base temporal (prefijo oc-selftest-). La elimina al terminar una ejecución normal; si no puede verificar su contenido o encuentra datos previos, la conserva y avisa.
// Cada fila es [nombre, estado, detalle]. Estados: ok (superada) · fail (fallida) · warn (aviso: no es un fallo del código) · skip (NO comprobada).
import*as db from './db.js';import*as V from './vcs.js';import{zip,unzip,crc,checkPath,LIM}from './zip.js';import{analyzeSnapshot,classifyFile}from'./analyzer.js';import{listAnalyzerPlugins,loadAnalyzerPlugin}from'./analyzer-plugins.js';import{preparePatch}from'./patch.js';import{saveLesson,listLessons,updateLessonState,createProposal,updateProposalStatus,proposeFromIssue,listProposals,findRelevantLessons,findHistoricalLessons,ensureInitialLessons}from'./learning.js';
const e=new TextEncoder(),D=new TextDecoder(),F=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,e.encode(v)]));
const BOOT=crypto.randomUUID(); // identifica esta carga de la app: una marca de persistencia solo vale si es de OTRA carga
export const shouldCheckLegacyCaches=registration=>!registration?.waiting&&!registration?.installing;
// Misma regla que ours() en sw.js: una caché vacía no demuestra propietario, así que no se considera propia.
export const isOwnedLegacyCache=(requests,scope)=>requests.length>0&&requests.every(request=>{const u=new URL(request.url);return u.origin===scope.origin&&u.pathname.startsWith(scope.pathname)});
export const NOT_CHECKED=['Escrituras simultáneas desde DOS pestañas (solo se probó dentro de una)','Almacenamiento lleno real (se simula un fallo de escritura)','Apagado del teléfono en mitad de una escritura (se prueba la lógica de recuperación)','Que el archivo ZIP descargado quedó realmente guardado: solo lo confirma "Verificar copia guardada"','Que los archivos en caché coincidan con los publicados en GitHub Pages (el autodiagnóstico solo comprueba que la caché está completa y es de esta versión)','Funcionamiento sin conexión real (activa el modo avión y reabre la app)','Sincronización remota y Git: no implementados'];
// Las pruebas Node pueden comprobar los diagnósticos sin ejecutar una simulación de fallo sobre proyectos reales.
export function must(checks,data){const bad=Object.keys(checks).filter(k=>!checks[k]);if(bad.length)throw Error('Falló: '+bad.join(', ')+' · datos: '+JSON.stringify(data))}

export async function run(opts={}){const r=[],add=(n,s,d='')=>r.push([n,s,d]);
 // T: la función devuelve false/lanza → fallida; string → superada con detalle; {skip:motivo} → no comprobada.
 const T=async(n,f)=>{try{const v=await f();if(v&&v.skip)add(n,'skip',v.skip);else add(n,v===false?'fail':'ok',typeof v==='string'?v:'')}catch(x){add(n,'fail',x.message)}};
 const X=async(n,f,rx)=>{try{await f();add(n,'fail','debía fallar y no falló')}catch(x){const ok=!rx||(typeof rx==='function'?rx(x):rx.test(x.message));add(n,ok?'ok':'fail',x.message)}};
 const deleteLesson=async id=>{const d=await db.open();await new Promise((resolve,reject)=>{const tx=d.transaction(['lessons'],'readwrite');tx.objectStore('lessons').delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})};
 const nav=globalThis.navigator,sleep=ms=>new Promise(r=>setTimeout(r,ms));
 await T('Complemento local Acorn disponible',async()=>{const p=listAnalyzerPlugins().find(x=>x.id==='javascript-acorn');if(!p||p.version!=='8.15.0')return false;const plugin=await loadAnalyzerPlugin(p.id),result=plugin.analyze('const = ;',{path:'selftest.js'});return result.issues.length===1&&result.issues[0].code==='JavaScript inválido'?'Acorn '+p.version+' · análisis local disponible':false});
 // No borrar automáticamente otras bases temporales: podrían pertenecer a otra pestaña o prueba activa.
 // Seleccionar primero una base temporal y comprobar el aislamiento ANTES de cualquier escritura.
 const nm=db.TEMP+crypto.randomUUID().replaceAll('-','');db.use(nm);
 if(typeof V.dbName!=='function'||typeof V.dbInstance!=='function'||V.dbInstance()!==db.instanceId()||V.dbName()!==db.dbName()){
  // La guardia puede fallar precisamente porque hay dos instancias del módulo.
  // Restaurar aquí la instancia usada por la interfaz antes de salir.
  db.use('oc-assistant');
  add('Aislamiento del autodiagnóstico: módulos y base temporal coinciden','fail','La prueba se detuvo antes de escribir: vcs.js y selftest.js no comparten la misma instancia y base de datos. Actualiza la aplicación y vuelve a intentarlo.');
  return{rows:r,marker:'No se ejecutaron pruebas de escritura ni se modificaron proyectos: falló la comprobación de aislamiento.',notChecked:NOT_CHECKED};
 }
 // La base temporal debe estar vacía antes de ejecutar pruebas.
 const stores=['projects','snaps','blobs','log','marks','backups','meta','lessons','proposals'];
 let occupied=[];
 try{
  const counts=await Promise.all(stores.map(async s=>(await db.all(s)).length));
  occupied=stores.filter((s,i)=>counts[i]!==0);
 }catch(x){
  // No borrar una base cuyo contenido no pudimos inspeccionar: podría contener datos útiles.
  try{await db.close()}catch{}
  db.use('oc-assistant');
  add('Base temporal vacía antes de las pruebas','fail','No se pudo comprobar la base temporal: '+x.message+'. No se ejecutaron pruebas de escritura.');
  add('Base temporal conservada tras error de lectura','warn','No se eliminó porque no fue posible verificar su contenido.');
  return{rows:r,marker:'No se pudo verificar la base temporal; no se ejecutaron pruebas y la base se conservó.',notChecked:NOT_CHECKED};
 }
 if(occupied.length){
  // Conservar la base ocupada: no podemos asumir que sus datos sean desechables.
  try{await db.close()}catch{}
  db.use('oc-assistant');
  add('Base temporal vacía antes de las pruebas','fail','Se encontraron datos previos en: '+occupied.join(', ')+'. No se ejecutaron pruebas de escritura.');
  add('Base temporal ocupada conservada','warn','No se borró ningún dato. La base queda disponible para inspección.');
  return{rows:r,marker:'Base temporal no vacía; no se ejecutaron pruebas y la base se conservó.',notChecked:NOT_CHECKED};
 }
 add('Aislamiento del autodiagnóstico: módulos y base temporal coinciden','ok','Todas las pruebas de escritura se ejecutarán en una base temporal aislada');
 add('Base temporal vacía antes de las pruebas','ok','Las nueve áreas de almacenamiento están vacías');

 await T('IndexedDB y SHA-256 disponibles',()=>!!globalThis.indexedDB&&!!crypto.subtle);
 await T('Algoritmos: CRC32 y SHA-256 con vectores conocidos',async()=>crc(e.encode('123456789'))===0xCBF43926&&await V.sha(e.encode('abc'))==='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 try{const p=await nav.storage.persisted();add('Almacenamiento persistente concedido',p?'ok':'warn',p?'':'NO concedido: el navegador podría borrar los datos si falta espacio. Abre «Herramientas» y pulsa «Proteger mis datos», o instala la app')}catch{add('Almacenamiento persistente concedido','skip','API no disponible')}
 // Persistencia real: solo cuenta si la marca la creó OTRA carga de la app (BOOT distinto).
 let marker='';try{db.use('oc-assistant');const m=await db.get('meta','selftest-marker');
  if(!m){await db.tx(['meta'],o=>o.meta.put({k:'selftest-marker',t:Date.now(),boot:BOOT}));marker='Marca de persistencia creada: cierra la app por completo, ábrela y repite el autodiagnóstico para comprobarla';add('Persistencia tras cerrar y reabrir la app','skip','NO comprobada todavía: marca creada ahora')}
  else if(m.boot===BOOT)add('Persistencia tras cerrar y reabrir la app','skip','NO comprobada: la marca se creó en esta misma sesión. Cierra la app por completo, ábrela y repite')
  else{await db.tx(['meta'],o=>o.meta.put({k:'selftest-marker-ok',t:Date.now(),boot:BOOT}));add('Persistencia tras cerrar y reabrir la app','ok','marca de una sesión anterior, guardada el '+new Date(m.t).toLocaleString())}}
 catch(x){add('Persistencia tras cerrar y reabrir la app','fail',x.message)}
 finally{db.use(nm)}
 // Service worker
 const ctl=nav.serviceWorker&&nav.serviceWorker.controller;
 if(!ctl)add('Service worker: activo, de esta versión y con la caché completa','skip','sin service worker que controle la página (primera visita, conexión no segura o navegador sin soporte)');
 else await T('Service worker: activo, de esta versión y con la caché completa',async()=>{
  const info=await new Promise((res,rej)=>{const ch=new MessageChannel(),to=setTimeout(()=>rej(Error('El service worker no respondió')),3000);ch.port1.onmessage=m=>{clearTimeout(to);res(m.data)};ctl.postMessage({type:'INFO'},[ch.port2])});
  if(opts.ver&&info.ver!==opts.ver)throw Error(`El service worker activo es v${info.ver} y la app v${opts.ver}: pulsa "Actualizar ahora" o reabre la app`);
  const c=await caches.open(info.cache),miss=[];for(const f of info.files)if(!await c.match(f))miss.push(f);
  if(miss.length)throw Error('Faltan en la caché: '+miss.join(', '));return `caché ${info.cache}: ${info.files.length} archivos`});
 if(ctl)await T('Service worker: no conserva cachés Raptor antiguas del mismo ámbito',async()=>{
  const info=await new Promise((res,rej)=>{const ch=new MessageChannel(),to=setTimeout(()=>rej(Error('El service worker no respondió')),3000);ch.port1.onmessage=m=>{clearTimeout(to);res(m.data)};ctl.postMessage({type:'INFO'},[ch.port2])});
  if(typeof nav.serviceWorker.getRegistration!=='function')return{skip:'El navegador no permite consultar el ámbito del registro'};
  const registration=await nav.serviceWorker.getRegistration();if(!registration)return{skip:'No se encontró el registro del service worker'};
  if(!shouldCheckLegacyCaches(registration))return{skip:'Hay una instalación o actualización pendiente; esta comprobación no se hizo. Vuelve a ejecutar el autodiagnóstico cuando termine.'};
  const scope=new URL(registration.scope),old=[];
  for(const name of await caches.keys()){
   if(name===info.cache||!(name.startsWith('oc-dev-')||name==='oc-v1'||name==='oc-v2'))continue;
   const cache=await caches.open(name),requests=await cache.keys();
   if(isOwnedLegacyCache(requests,scope))old.push(name)
  }
  return old.length?false:`sin cachés Raptor antiguas del ámbito; activa ${info.cache}`
 });
 try{const P=(await V.newProject('t')).id,Q=(await V.newProject('u')).id;
  const a=await V.commit(P,F({'a.txt':'uno\ndos','src/b.js':'x','doc/c.md':'#'}),'v1');
  await T('Commit verificado con carpetas',()=>a.n===1&&Object.keys(a.tree).length===3);
  const b=await V.commit(P,F({'a.txt':'uno\ntres','n.txt':'y'}),'v2');
  await T('Comparación y diff de líneas',()=>{const d=V.diff(a,b);return d.modified+''=='a.txt'&&d.added+''=='n.txt'&&d.removed.length==2&&V.lineDiff('uno\ndos','uno\ntres').join('|')=='- dos|+ tres'});
  await T('Escrituras simultáneas: numeración única',async()=>{const l=await Promise.all([1,2,3,4,5,6].map(i=>V.commit(P,F({['k'+i]:'v'+i}),'c'+i)));const ns=l.map(s=>s.n).sort((x,y)=>x-y);return ns.every((n,i)=>n===3+i)&&new Set(ns).size===6?`#${ns[0]}…#${ns[5]}`:false});
  await T('Versión estable inmutable y sin API para degradarla',async()=>{const before=JSON.stringify(await db.get('snaps',a.id));await V.markStable(a.id);await V.markStable(a.id);
   return JSON.stringify(await db.get('snaps',a.id))===before&&await V.kindOf(a)==='stable'&&!('setKind'in V)});
  await X('Sobrescribir una instantánea existente se rechaza',()=>db.tx(['snaps'],o=>o.snaps.add({...a})));
  // --- Nombres especiales, duplicados y colisiones (hallazgos A) ---
  await X('Ruta "__proto__" rechazada al guardar',()=>{const f=Object.create(null);f['__proto__']=e.encode('x');return V.commit(P,f,'p')},/Ruta/);
  await T('Nombres "constructor", "prototype" y "toString" se guardan y recuperan intactos',async()=>{const s=await V.commit(P,F({'constructor':'c','prototype':'p','toString':'t','dir/__proto__x':'q'}),'esp'),f=await V.read(s.id);
   return Object.keys(f).length===4&&D.decode(f['constructor'])==='c'&&D.decode(f['toString'])==='t'&&Object.getPrototypeOf(f)===null});
  await T('Esos nombres sobreviven a copia ZIP, verificación e importación',async()=>{const l=await V.snaps(P),{blob}=await V.makeBackup(l[l.length-1].id),s=await V.importZip(P,new Uint8Array(await blob.arrayBuffer())),f=await V.read(s.id);return Object.keys(f).length===4&&D.decode(f['prototype'])==='p'});
  await X('Guardar «A.txt» y «a.txt» a la vez se rechaza',()=>V.commit(P,F({'A.txt':'1','a.txt':'2'}),'c'),/mayúsculas/);
  await X('Guardar «é» compuesta y descompuesta a la vez se rechaza (Unicode)',()=>V.commit(P,F({['\u00e9.txt']:'1',['e\u0301.txt']:'2'}),'c'),/mayúsculas|Unicode/);
  await T('Añadir archivos rechaza una versión base antigua si hubo un guardado paralelo',async()=>{const C=(await V.newProject('Añadir concurrente')).id,base=await V.commit(C,F({'a.txt':'base'}),'base'),files=await V.read(base.id),m=await V.mergeFiles(files,[['b.txt',e.encode('añadido')]]),latest=await V.commit(C,F({'c.txt':'guardado paralelo'}),'paralelo');let rejected=false;
   try{await V.commit(C,m.files,'añadir','dev',base.id)}catch(x){rejected=/cambió mientras se preparaba/.test(x.message)}
   const l=await V.snaps(C),head=l[l.length-1],saved=await V.read(head.id);
   return rejected&&l.length===2&&head.id===latest.id&&D.decode(saved['c.txt'])==='guardado paralelo'&&!saved['b.txt']});
  await T('Añadir archivos: informa de añadidos, reemplazos y sin cambios; rechaza repetidos y colisiones',async()=>{const bs=Object.assign(Object.create(null),F({'a.txt':'uno','src/b.js':'x'})),
   m=await V.mergeFiles(bs,[['a.txt',e.encode('uno')],['n.txt',e.encode('nuevo')],['src/b.js',e.encode('y')]]);let c1=false,c2=false,c3=false;
   try{await V.mergeFiles(bs,[['A.txt',e.encode('1')]])}catch(x){c1=/mayúsculas/.test(x.message)}
   try{await V.mergeFiles(bs,[['z',e.encode('1')],['Z',e.encode('2')]])}catch(x){c2=/repetido/.test(x.message)}
   try{await V.mergeFiles(bs,[['__proto__',e.encode('1')]])}catch(x){c3=/Ruta/.test(x.message)}
   return m.added+''==='n.txt'&&m.replaced+''==='src/b.js'&&m.unchanged+''==='a.txt'&&c1&&c2&&c3&&Object.keys(bs).length===2});
  await X('Más de '+LIM.files+' archivos rechazado',()=>{const f={},u=new Uint8Array(1);for(let i=0;i<=LIM.files;i++)f['f'+i]=u;return V.commit(P,f,'x')},/Demasiados/);
  // --- Restauración ---
  await T('Restauración comprobada',async()=>{const n0=(await V.snaps(P)).length,s=await V.restore(P,a.id),f=await V.read(s.id);return D.decode(f['a.txt'])=='uno\ndos'&&!f['n.txt']&&(await V.snaps(P)).length===n0+2});
  const q1=await V.commit(Q,F({'q.txt':'solo del proyecto Q'}),'q1');
  await X('Restaurar una versión de OTRO proyecto se rechaza',()=>V.restore(P,q1.id),/otro proyecto/);
  await X('Restaurar una versión inexistente se rechaza',()=>V.restore(P,P+':9999'),/inexistente/);
  await T('Restauración rechazada no escribe nada (ni versión ni diario)',async()=>{const n0=(await V.snaps(P)).length,m0=(await db.all('meta')).length;try{await V.restore(P,q1.id)}catch{}try{await V.restore(P,P+':9999')}catch{}return(await V.snaps(P)).length===n0&&(await db.all('meta')).length===m0});
  await T('Fallo de almacenamiento: sin versión a medias',async()=>{const n0=(await V.snaps(P)).length;db.inject(1);let th=false;try{await V.commit(P,F({z:'z'}),'x')}catch{th=true}db.inject(0);
   const s=await V.commit(P,F({z:'z'}),'x');return th&&(await V.snaps(P)).length===n0+1&&s.n===n0+1});
  await T('Fallo a mitad de la transacción de versión: no queda ni versión ni contador a medias',async()=>{const pr0=(await V.projects()).find(x=>x.id===P),n0=(await V.snaps(P)).length;db.inject(2);let th=false;try{await V.commit(P,F({z:'z'}),'x2')}catch{th=true}db.inject(0);
   const pr1=(await V.projects()).find(x=>x.id===P);return th&&(await V.snaps(P)).length===n0&&pr1.seq===pr0.seq});
  await T('Restauración fallida a medias: queda como "fallida" (no "interrumpida"), sin versiones nuevas',async()=>{const n0=(await V.snaps(P)).length;db.inject(2);let th=false;try{await V.restore(P,a.id)}catch{th=true}db.inject(0);
   const fl=(await db.all('meta')).filter(x=>x.op==='restore'&&x.st==='failed');return th&&(await V.snaps(P)).length===n0&&fl.length>=1&&(await V.recover())===0});
  await T('Si falla la segunda fase de restauración, conserva y señala el punto de protección',async()=>{const before=(await V.snaps(P)).slice(-1)[0],n0=(await V.snaps(P)).length;db.inject(5);let msg='';try{await V.restore(P,a.id)}catch(x){msg=x.message}db.inject(0);
   const l=await V.snaps(P),last=l[l.length-1],j=(await db.all('meta')).find(x=>x.op==='restore'&&x.st==='failed'&&x.checkpointId===last.id),saved=await V.read(last.id);
   return l.length===n0+1&&last.kind==='restore'&&j?.checkpointId===last.id&&j?.checkpointN===last.n&&msg.includes('estado anterior quedó protegido en la versión #'+last.n)&&await V.th(last.tree)===await V.th(before.tree)&&Object.keys(saved).sort().join('|')===Object.keys(before.tree).sort().join('|')});
  await T('Recuperación: expone informe detallado y conserva API numérica',async()=>typeof V.recoverDetailed==='function'&&typeof V.recover==='function');
  await T('Recuperación: informe distingue operación interrumpida de reparación',async()=>{await db.tx(['meta'],o=>o.meta.put({k:'jx',op:'restore',pid:P,sid:a.id,st:'start',t:Date.now()-31000,boot:'otra-carga'}));const report=await V.recoverDetailed(),row=report.results.find(x=>x.key==='jx');return report.checked===1&&report.interrupted===1&&report.confirmed===0&&row?.state==='interrupted'&&row.detail.includes('no se reconstruyeron')&&(await db.get('meta','jx')).st==='interrupted'});
  await T('Recuperación: un segundo examen no duplica ni vuelve a modificar el resultado',async()=>{const before=await db.get('meta','jx'),report=await V.recoverDetailed(),after=await db.get('meta','jx');return report.checked===0&&report.interrupted===0&&before.recoveredAt===after.recoveredAt});
  await T('Recuperación: la API anterior conserva su número de interrupciones',async()=>{await db.tx(['meta'],o=>o.meta.put({k:'jx-legacy',op:'restore',pid:P,sid:a.id,st:'start',t:Date.now()-31000,boot:'otra-carga'}));return(await V.recover())===1&&(await V.recover())===0});
  await T('Recuperación: no marca como interrumpida una operación reciente de otra pestaña',async()=>{await db.tx(['meta'],o=>o.meta.put({k:'jy',op:'restore',pid:P,sid:a.id,st:'start',t:Date.now(),boot:'otra-pestana'}));const n=await V.recover(),j=await db.get('meta','jy');await db.tx(['meta'],o=>o.meta.put({...j,st:'done'}));return n===0&&j.st==='start'});
  // Atomicidad real: si una petición falla mientras la transacción sigue activa, ninguna escritura debe persistir.
  const atomicKey='tx-atomic-'+crypto.randomUUID();
  await X('Atomicidad IndexedDB: una escritura duplicada aborta la transacción',()=>db.tx(['meta'],async o=>{await o.meta.put({k:atomicKey,v:1});await o.meta.add({k:atomicKey,v:2})}),x=>x?.name==='ConstraintError');
  await T('Atomicidad IndexedDB: rollback completo tras ConstraintError',async()=>!(await db.get('meta',atomicKey)));

  // Cierre prematuro: la primera escritura puede confirmarse antes de que el callback termine.
  // El contrato es informar del cierre; no prometer rollback de una transacción ya confirmada.
  const earlyKey='tx-early-'+crypto.randomUUID(),lateKey='tx-late-'+crypto.randomUUID();let lateAttempted=false,earlyError=null;
  try{await db.tx(['meta'],async o=>{await o.meta.put({k:earlyKey,v:1});await sleep(30);lateAttempted=true;await o.meta.put({k:lateKey,v:1})})}catch(x){earlyError=x}
  await sleep(40); // permite que el callback intente la segunda escritura y su rechazo sea gestionado
  const earlyValue=await db.get('meta',earlyKey),lateValue=await db.get('meta',lateKey);
  await T('Cierre prematuro IndexedDB: error visible y resultado parcial documentado',()=>lateAttempted&&earlyError instanceof Error&&/transacción se cerró antes de terminar|TransactionInactiveError/i.test(earlyError.message)&&earlyValue?.v===1&&!lateValue);
  await T('Borrado de bases protegido: solo se eliminan bases temporales',async()=>{const keep=db.dbName();let th=false;try{await db.dropTemp('oc-assistant')}catch(x){th=/rechazado/.test(x.message)}return th&&db.dbName()===keep});
  await T('Migración v1→v3 conserva proyectos, versiones y contenido',async()=>{const mn=db.TEMP+'mig-'+Date.now(),h=await V.sha(e.encode('viejo'));
   await new Promise((res,rej)=>{const q=indexedDB.open(mn,1);q.onupgradeneeded=()=>{const d=q.result;d.createObjectStore('projects',{keyPath:'id'});d.createObjectStore('snaps',{keyPath:'id'}).createIndex('p','pid');d.createObjectStore('blobs');d.createObjectStore('log',{autoIncrement:true})};
    q.onsuccess=()=>{const d=q.result,t=d.transaction(['projects','snaps','blobs'],'readwrite');t.objectStore('projects').put({id:'m1',name:'viejo',created:1});t.objectStore('snaps').put({id:'m1:1',pid:'m1',n:1,parent:0,ts:1,msg:'v1',kind:'dev',tree:{'a.txt':h}});t.objectStore('blobs').put(e.encode('viejo'),h);t.oncomplete=()=>{d.close();res()};t.onerror=t.onabort=()=>rej(t.error)};q.onerror=()=>rej(q.error)});
   db.use(mn);try{const ps=await V.projects(),l=await V.snaps('m1'),f=await V.read('m1:1'),s2=await V.commit('m1',F({'b.txt':'nuevo'}),'tras migrar');
    const ok=ps.length===1&&ps[0].name==='viejo'&&l.length===1&&D.decode(f['a.txt'])==='viejo'&&s2.n===2;await db.drop();db.use(nm);return ok}catch(x){try{await db.drop()}catch{}db.use(nm);throw x}});
  await T('Migración v2→v3 añade memoria sin perder proyectos ni versiones',async()=>{
   const mn=db.TEMP+'mig2-'+Date.now();
   await new Promise((res,rej)=>{const q=indexedDB.open(mn,2);q.onupgradeneeded=()=>{const d=q.result;d.createObjectStore('projects',{keyPath:'id'});d.createObjectStore('snaps',{keyPath:'id'}).createIndex('p','pid');d.createObjectStore('blobs');d.createObjectStore('log',{autoIncrement:true});d.createObjectStore('marks',{keyPath:'id'});d.createObjectStore('backups',{keyPath:'id'});d.createObjectStore('meta',{keyPath:'k'})};
    q.onsuccess=()=>{const d=q.result,t=d.transaction(['projects'],'readwrite');t.objectStore('projects').put({id:'m2',name:'existente',created:2,seq:0});t.oncomplete=()=>{d.close();res()};t.onerror=t.onabort=()=>rej(t.error)};q.onerror=()=>rej(q.error)});
   db.use(mn);try{const ps=await V.projects(),ls=await db.all('lessons'),pr=await db.all('proposals');await saveLesson({scope:'reusable',title:'Migración disponible'});const ok=ps.length===1&&ps[0].name==='existente'&&ls.length===0&&pr.length===0&&(await db.all('lessons')).length===1;await db.drop();db.use(nm);return ok}catch(x){try{await db.drop()}catch{}db.use(nm);throw x}
  });
  await T('Integridad: contenido dañado detectado',async()=>{const h=a.tree['a.txt'],ok=await db.tx(['blobs'],o=>o.blobs.get(h),'readonly');await db.tx(['blobs'],o=>o.blobs.put(new Uint8Array([1,2]),h));let th=false;try{await V.read(a.id)}catch(x){th=/dañado/.test(x.message)}await db.tx(['blobs'],o=>o.blobs.put(ok,h));await V.read(a.id);return th});
  await T('Integridad: árbol de versión con huella inválida rechazado',async()=>{const s=await db.get('snaps',a.id);await db.tx(['snaps'],o=>o.snaps.put({...s,tree:{...s.tree,'a.txt':'no-es-una-huella'}}));let rejected=false;try{await V.read(a.id)}catch(x){rejected=/Huella no válida/.test(x.message)}await db.tx(['snaps'],o=>o.snaps.put(s));return rejected});
  await T('Integridad: ruta peligrosa en árbol de versión rechazada',async()=>{const s=await db.get('snaps',a.id);await db.tx(['snaps'],o=>o.snaps.put({...s,tree:{...s.tree,'../fuera.txt':s.tree['a.txt']}}));let rejected=false;try{await V.read(a.id)}catch(x){rejected=/Ruta no permitida/.test(x.message)}await db.tx(['snaps'],o=>o.snaps.put(s));return rejected});
  await T('Integridad: instantánea manipulada detectada',async()=>{const s=await db.get('snaps',a.id);await db.tx(['snaps'],o=>o.snaps.put({...s,tree:{...s.tree,'a.txt':s.tree['src/b.js']}}));let th=false;try{await V.read(a.id)}catch(x){th=/manipulada/.test(x.message)}await db.tx(['snaps'],o=>o.snaps.put(s));return th});
  // --- ZIP ---
  const{blob,rec}=await V.makeBackup(a.id),u=new Uint8Array(await blob.arrayBuffer()),dv0=new DataView(u.buffer),cd=dv0.getUint32(u.length-6,true),eo=u.length-22,cp=f=>{const c=u.slice();f(c);return c};
  await T('Copia ZIP generada y autoverificada (estado: generada, no confirmada)',async()=>{const s=await V.backupStatus(P);return rec.state==='generated'&&s.verN===0&&V.needsBackup(s)});
  await T('El ZIP generado lleva fecha DOS válida y manifiesto con proyecto y versión',async()=>{const{man}=await V.verifyZip(u);return dv0.getUint16(12,true)!==0&&man.pid===P&&man.sid===a.id&&man.n===a.n});
  await T('ZIP válido se verifica y se importa',async()=>{const s=await V.importZip(P,u);return(await V.read(s.id))['src/b.js'].length===1});
  await T('Importar ZIP rechaza una versión base antigua si el proyecto ya cambió',async()=>{const C=(await V.newProject('Importación concurrente')).id,base=await V.commit(C,F({'base.txt':'base'}),'base'),staleBackup=await V.makeBackup(base.id),staleZip=new Uint8Array(await staleBackup.blob.arrayBuffer()),latest=await V.commit(C,F({'nuevo.txt':'otra pestaña'}),'guardado paralelo'),n0=(await V.snaps(C)).length;let rejected=false;
   try{await V.importZip(C,staleZip,base.id)}catch(x){rejected=/cambió mientras se preparaba/.test(x.message)}
   const l=await V.snaps(C),head=l[l.length-1],files=await V.read(head.id);
   return rejected&&l.length===n0&&head.id===latest.id&&D.decode(files['nuevo.txt'])==='otra pestaña'&&!files['base.txt']});
  for(const[n,f]of[['truncado',c=>c.slice(0,c.length-9)],['bit alterado en archivo',c=>{c[41]^=1;return c}],['bit alterado en manifiesto',c=>{c[cd-20]^=1;return c}],['directorio central alterado',c=>{c[cd]^=1;return c}],['entrada comprimida simulada',c=>{c[cd+10]=8;return c}],
    ['con descriptor de datos (indicador 0x08)',c=>{c[cd+8]|=8;return c}],['con indicador no admitido en la cabecera local',c=>{c[7]|=0x40;return c}],['con CRC local distinto del central',c=>{c[14]^=1;return c}],['con nombre local distinto del central',c=>{c[30]^=1;return c}],
    ['con marcas ZIP64',c=>{c[eo+8]=c[eo+9]=c[eo+10]=c[eo+11]=0xff;return c}],['con comentario final incoherente',c=>{c[eo+20]=7;return c}],['con nombre fuera del directorio central',c=>{c[cd+30]=0xff;c[cd+31]=0xea;return c}],['cifrado (indicador 0x01)',c=>{c[cd+8]|=1;return c}]])
   await X('ZIP '+n+' rechazado',()=>V.importZip(P,f(u.slice())));
  await X('ZIP con entradas superpuestas (una dentro del campo extra de otra) rechazado',async()=>{
   const nb=e.encode('b'),db_=e.encode('BBBB'),lb=30+1+db_.length,H=(len)=>new DataView(new ArrayBuffer(len));
   const lh=(dv,name,cr,sz,ex)=>{dv.setUint32(0,0x04034b50,true);dv.setUint16(4,20,true);dv.setUint16(12,0x21,true);dv.setUint32(14,cr,true);dv.setUint32(18,sz,true);dv.setUint32(22,sz,true);dv.setUint16(26,1,true);dv.setUint16(28,ex,true)};
   const A=H(30),B=H(30);lh(A,'a',0,0,lb);lh(B,'b',crc(db_),db_.length,0);
   const parts=[new Uint8Array(A.buffer),e.encode('a'),new Uint8Array(B.buffer),nb,db_],off=30+1+lb;
   const cdh=(lo,cr,sz)=>{const d=H(46);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(14,0x21,true);d.setUint32(16,cr,true);d.setUint32(20,sz,true);d.setUint32(24,sz,true);d.setUint16(28,1,true);d.setUint32(42,lo,true);return new Uint8Array(d.buffer)};
   const c1=[cdh(0,0,0),e.encode('a'),cdh(31,crc(db_),db_.length),nb],csz=c1.reduce((s,x)=>s+x.length,0),E=H(22);E.setUint32(0,0x06054b50,true);E.setUint16(8,2,true);E.setUint16(10,2,true);E.setUint32(12,csz,true);E.setUint32(16,off,true);
   const all=new Uint8Array(await new Blob([...parts,...c1,new Uint8Array(E.buffer)]).arrayBuffer());return unzip(all)},/superpuestas/);
  const{man}=await V.verifyZip(u);
  const B=async(files,m)=>new Uint8Array(await zip({...files,'MANIFEST.json':e.encode(JSON.stringify(m))}).arrayBuffer()),fa={'files/a.txt':e.encode('uno\ndos'),'files/src/b.js':e.encode('x'),'files/doc/c.md':e.encode('#')};
  await X('Archivo cambiado con CRC válido: SHA-256 lo detecta',async()=>V.verifyZip(await B({...fa,'files/a.txt':e.encode('HACK')},man)),/SHA-256/);
  await X('Archivo inesperado rechazado',async()=>V.verifyZip(await B({...fa,'files/extra.js':e.encode('1')},man)),/inesperado/);
  await X('Archivo faltante rechazado',async()=>{const g={...fa};delete g['files/doc/c.md'];return V.verifyZip(await B(g,man))},/Falta/);
  await X('Manifiesto con versión desconocida rechazado',async()=>V.verifyZip(await B(fa,{...man,v:99})),/Formato/);
  await X('Manifiesto sin árbol rechazado',async()=>V.verifyZip(await B(fa,{app:'oc-assistant',v:2})),/árbol/);
  await X('Manifiesto con hash de árbol falso rechazado',async()=>V.verifyZip(await B(fa,{...man,th:'0'.repeat(64)})),/hash del árbol/);
  await X('Manifiesto con número de versión no válido rechazado',async()=>V.verifyZip(await B(fa,{...man,n:'x'})),/número/);
  await X('Nombres duplicados (mayúsculas/minúsculas) rechazados',async()=>V.verifyZip(await B({...fa,'files/A.txt':e.encode('1'),'files/a.TXT':e.encode('2')},man)),/duplicado/);
  await X('Manifiesto con nombres que solo difieren en mayúsculas rechazado',async()=>{const h=await V.sha(e.encode('1'));return V.verifyZip(await B({'files/A':e.encode('1'),'files/a':e.encode('1')},{app:'oc-assistant',v:1,tree:{A:h,a:h}}))},/mayúsculas|duplicado/);
  await T('Rutas peligrosas rechazadas',()=>['/etc/x','../a','a/../b','a\\b','C:/x','a//b','','./a','a/','__proto__','x/__proto__','a\u0000b','\ud800x'].every(p=>{try{checkPath(p);return false}catch{return true}}));
  await X('Ruta peligrosa dentro del manifiesto rechazada',async()=>V.verifyZip(await B({'files/../x':e.encode('1')},{app:'oc-assistant',v:2,tree:{'../x':'0'.repeat(64)}})),/Ruta/);
  await X('ZIP con ruta "__proto__" en el manifiesto rechazado',async()=>{const h=await V.sha(e.encode('x')),tree=JSON.parse('{"__proto__":"'+h+'"}');return V.verifyZip(await B({'files/__proto__':e.encode('x')},{app:'oc-assistant',v:1,tree}))},/Ruta/);
  await T('Compatibilidad con ZIP de v0.1.1 (manifiesto v1)',async()=>{const h=await V.sha(e.encode('hola')),z=await B({'files/h.txt':e.encode('hola')},{app:'oc-assistant',v:1,n:1,ts:1,msg:'m',kind:'dev',tree:{'h.txt':h}});const s=await V.importZip(P,z);return D.decode((await V.read(s.id))['h.txt'])==='hola'});
  await T('Flujo de copia y registro: generada → descarga iniciada → verificada',async()=>{const before=await V.logs(1000);await V.markDownloaded(rec.id);await V.markDownloaded(rec.id);let s=await V.backupStatus(P);must({'verN inicial = 0':s.verN===0},{verN:s.verN});const v=await V.confirmBackup(P,u);s=await V.backupStatus(P);const exp=(await V.snaps(P)).filter(x=>x.th===a.th).pop().n,events=await V.logs(1000),generated=events.filter(x=>x.m==='copia de versión generada #'+rec.n+' · '+P),recent=events.slice(before.length),downloaded=recent.filter(x=>x.m==='descarga de copia iniciada #'+rec.n+' · pendiente de verificación'),verified=recent.filter(x=>x.m==='copia verificada #'+rec.n);must({'estado verificada':v.state==='verified','versión vinculada':v.sid===a.id,'verN final':s.verN===exp,'registros de generación = 1':generated.length===1,'registros de descarga = 1':downloaded.length===1,'registros de verificación = 1':verified.length===1},{state:v.state,sidOk:v.sid===a.id,verN:s.verN,exp,gen:generated.length,dl:downloaded.length,ver:verified.length,antes:before.length,total:events.length});return true});
  await X('Verificar copia manipulada falla',()=>V.confirmBackup(P,cp(c=>{c[41]^=1})),/CRC|SHA/);
  await X('Una copia de OTRO proyecto no se puede verificar contra este',async()=>{const bk=await V.makeBackup(q1.id);return V.confirmBackup(P,new Uint8Array(await bk.blob.arrayBuffer()))},/otro proyecto/);
  await T('Copia de proyecto gemelo con contenido idéntico se rechaza sin registrar copia',async()=>{const A=(await V.newProject('Copia A')).id,Bp=(await V.newProject('Copia B')).id,ff=F({'igual.txt':'mismo'});const sa=await V.commit(A,ff,'a'),sb=await V.commit(Bp,ff,'b'),bk=await V.makeBackup(sa.id),uu=new Uint8Array(await bk.blob.arrayBuffer());let rechazo=false;try{await V.confirmBackup(Bp,uu)}catch(x){rechazo=/otro proyecto/.test(x.message)}const stB=await V.backupStatus(Bp),stA0=await V.backupStatus(A);if(!rechazo||stB.verN!==0||!V.needsBackup(stB))return false;const ok=await V.confirmBackup(A,uu),stA=await V.backupStatus(A);return ok.pid===A&&stA.verN===1&&stA0.verN===0&&sb.pid===Bp});
  await T('Copia con contenido repetido se vincula a la versión correcta y no deja avisos falsos',async()=>{const R2=(await V.newProject('r')).id,v1=await V.commit(R2,F({'a':'1'}),'v1');await V.commit(R2,F({'a':'2'}),'v2');const v4=await V.restore(R2,v1.id);
   const bk=await V.makeBackup(v4.id),uu=new Uint8Array(await bk.blob.arrayBuffer()),r=await V.confirmBackup(R2,uu),st=await V.backupStatus(R2);return r.n===v4.n&&st.head===4&&st.verN===4&&!V.needsBackup(st)});
  await T('Registro de copia verificada: se rechazan referencias y números incoherentes',async()=>{const C=(await V.newProject('Registro de copia')).id,s=await V.commit(C,F({'a.txt':'copia'}),'base'),bk=await V.makeBackup(s.id),u8=new Uint8Array(await bk.blob.arrayBuffer()),r=await V.confirmBackup(C,u8),good=await V.backupStatus(C);await db.tx(['backups'],o=>o.backups.put({...r,n:r.n+1}));const wrong=await V.backupStatus(C);await db.tx(['backups'],o=>o.backups.put(r));const digest=r.id.slice(r.id.lastIndexOf('|')+1),orphan={...r,id:C+':999|'+digest,pid:'proyecto-inexistente',sid:C+':999',n:999};await db.tx(['backups'],o=>o.backups.put(orphan));const missing=await V.backupStatus(C);return good.verN===1&&good.invalid===0&&wrong.verN===0&&wrong.invalid===1&&V.needsBackup(wrong)&&missing.verN===1&&missing.invalid===1});
  await T('Mis proyectos: detecta instantáneas cuyo ID pertenece al proyecto pero cuyo pid apunta a otro',async()=>{const C=(await V.newProject('Versión huérfana')).id;await V.commit(C,F({'ok.txt':'bien'}),'válida');await db.tx(['snaps'],o=>o.snaps.add({id:C+':2',pid:'proyecto-inexistente',n:2,tree:{'orphan.txt':'a'.repeat(64)}}));const s=(await V.summaries()).find(x=>x.id===C);return s.versions===1&&s.invalidVersions===1});
  await T('Mis proyectos: un identificador de proyecto inválido se marca y no se ofrece para abrir',async()=>{await db.tx(['projects'],o=>o.projects.put({id:17,name:'ID inválido',created:1,seq:0}));const s=(await V.summaries()).find(x=>x.id===17);return !!s&&s.invalidProject===true&&s.name==='ID inválido'});
  await T('Mis proyectos: una instantánea dañada no se cuenta como versión válida',async()=>{const C=(await V.newProject('Historial dañado')).id;await V.commit(C,F({'ok.txt':'bien'}),'válida');await db.tx(['snaps'],o=>o.snaps.add({id:C+':2',pid:C,n:2,tree:{'mal.txt':'huella-inválida'}}));const s=(await V.summaries()).find(x=>x.id===C);return s.versions===1&&s.invalidVersions===1&&s.files===1});
  await T('Copia en formato v0.2.0 (sin pid/sid) se verifica y se vincula por contenido',async()=>{const m2={...man};delete m2.pid;delete m2.sid;const z=await B(fa,m2),r=await V.confirmBackup(P,z);return r.th===man.th&&r.pid===P});
  await T('Nombres con acentos y emoji sobreviven a la copia ZIP',async()=>{const R3=(await V.newProject('ñ')).id,nmx='Óxido y Ceniza/diseño 🔥.md',s=await V.commit(R3,F({[nmx]:'#'}),'u'),bk=await V.makeBackup(s.id),z=await V.verifyZip(new Uint8Array(await bk.blob.arrayBuffer()));return Object.keys(z.files)[0]===nmx});
  // --- Centro de proyectos (v0.3.0) ---
  await T('Mis proyectos: resumen con nº de versiones, archivos y última actividad, sin mezclar proyectos',async()=>{
   const A=(await V.newProject('Juego A')).id,Bp=(await V.newProject('Juego B')).id,E=(await V.newProject('Juego vacío')).id;
   await V.commit(A,F({'a1.txt':'1'}),'a1');const a2=await V.commit(A,F({'a1.txt':'1','a2.txt':'2'}),'a2');const b1=await V.commit(Bp,F({'b.txt':'solo B'}),'b1');
   const ss=await V.summaries(),g=id=>ss.find(x=>x.id===id);
   return g(A).versions===2&&g(A).files===2&&g(A).last===a2.ts&&g(Bp).versions===1&&g(Bp).files===1&&g(Bp).last===b1.ts&&g(E).versions===0&&g(E).files===0&&g(E).last===null&&g(E).name==='Juego vacío'
    &&g(A).name==='Juego A'&&ss.length===ss.map(x=>x.id).filter((x,i,a)=>a.indexOf(x)===i).length});
  await T('Mis proyectos: orden por actividad reciente y proyecto vacío al final por fecha de creación',async()=>{const ss=await V.summaries(),k=x=>x.last||x.created||0;return ss.every((x,i)=>!i||k(ss[i-1])>=k(x))});
  await T('Mis proyectos: tolera proyectos y versiones antiguos incompletos (sin nombre, fecha ni árbol)',async()=>{
   await db.tx(['projects','snaps'],async o=>{await o.projects.put({id:'viejo1'});await o.projects.put({id:'viejo2',name:'  ',created:'x'});await o.snaps.add({id:'viejo1:1',pid:'viejo1',n:1});await o.snaps.add({id:'zz',n:1})});
   const ss=await V.summaries(),v1=ss.find(x=>x.id==='viejo1'),v2=ss.find(x=>x.id==='viejo2');
   return v1.name==='Sin nombre'&&v1.versions===1&&v1.files===0&&v1.last===null&&v1.created===null&&v2.versions===0&&v2.name==='Sin nombre'});
  await T('Aislamiento: dos proyectos con el MISMO contenido no comparten versiones ni estado de copia',async()=>{
   const X=(await V.newProject('Gemelo X')).id,Y=(await V.newProject('Gemelo Y')).id,fx=F({'igual.txt':'mismo contenido'});
   const sx=await V.commit(X,fx,'x'),sy=await V.commit(Y,fx,'y');
   const bk=await V.makeBackup(sx.id),uu=new Uint8Array(await bk.blob.arrayBuffer());await V.confirmBackup(X,uu);
   const bX=await V.backupStatus(X),bY=await V.backupStatus(Y),lx=await V.snaps(X),ly=await V.snaps(Y);
   return bX.verN===1&&bY.verN===0&&V.needsBackup(bY)&&lx.length===1&&ly.length===1&&lx[0].id!==ly[0].id&&lx[0].pid===X&&ly[0].pid===Y});
  await T('Aislamiento: guardar o restaurar en un proyecto no cambia a los demás',async()=>{
   const X=(await V.newProject('Aislado X')).id,Y=(await V.newProject('Aislado Y')).id;const y1=await V.commit(Y,F({'y.txt':'y'}),'y1');
   const x1=await V.commit(X,F({'x.txt':'1'}),'x1');await V.commit(X,F({'x.txt':'2'}),'x2');await V.restore(X,x1.id);
   const ly=await V.snaps(Y),fy=await V.read(y1.id),ss=await V.summaries();
   return ly.length===1&&Object.keys(fy).join()==='y.txt'&&ss.find(s=>s.id===Y).versions===1&&ss.find(s=>s.id===X).versions===4});
  await T('Preparación segura de cambios: crea una propuesta sin modificar el original',async()=>{
   const original=e.encode('const value = "old";'),snapshot={id:'selftest:1',n:1},hash=await V.sha(original);
   const prepared=await preparePatch(snapshot,{'src/test.js':original},{baseVersionId:snapshot.id,changes:[{path:'src/test.js',expectedHash:hash,operations:[{find:'old',replace:'new'}]}]});
   return D.decode(original)==='const value = "old";'&&D.decode(prepared.files['src/test.js'])==='const value = "new";'&&prepared.requiresApproval===true&&prepared.changedFiles===1});
  await T('Preparación segura de cambios: rechaza coincidencias solapadas',async()=>{
   const original=e.encode('aaa'),snapshot={id:'selftest:overlap',n:1};
   let rejected=false;try{await preparePatch(snapshot,{'a.txt':original},{baseVersionId:snapshot.id,changes:[{path:'a.txt',expectedHash:await V.sha(original),operations:[{find:'aa',replace:'b'}]}]})}catch(x){rejected=/más de una vez/.test(x.message)}
   return rejected});
  await T('Preparación segura de cambios: rechaza una huella desactualizada',async()=>{
   const original=e.encode('original'),snapshot={id:'selftest:2',n:2};
   let rejected=false;try{await preparePatch(snapshot,{'a.txt':e.encode('modificado')},{baseVersionId:snapshot.id,changes:[{path:'a.txt',expectedHash:await V.sha(original),operations:[{find:'original',replace:'nuevo'}]}]})}catch(x){rejected=/cambió/.test(x.message)}
   return rejected});
  await T('Reparación automática: reconstruye un contador numérico atrasado desde el historial íntegro',async()=>{const C=(await V.newProject('Contador atrasado')).id,base=await V.commit(C,F({'a.txt':'base'}),'base'),pr=await db.get('projects',C);await db.tx(['projects'],o=>o.projects.put({...pr,seq:0}));const saved=await V.commit(C,F({'a.txt':'siguiente'}),'siguiente','dev',base.id),after=await db.get('projects',C),history=await V.snaps(C),repairs=(await db.all('meta')).filter(x=>x.op==='repair-project-seq'&&x.projectId===C);return saved.n===2&&saved.sequenceRepair?.previousSeq===0&&saved.sequenceRepair?.repairedSeq===1&&after.seq===2&&history.length===2&&repairs.length===1&&repairs[0].st==='committed'&&repairs[0].committedVersionId===saved.id&&repairs[0].headId===base.id});
  await T('Reparación automática: revierte el contador si falla el guardado posterior',async()=>{const C=(await V.newProject('Reversión contador')).id,base=await V.commit(C,F({'a.txt':'base'}),'base'),pr=await db.get('projects',C);await db.tx(['projects'],o=>o.projects.put({...pr,seq:0}));db.inject(3);let failed=false;try{await V.commit(C,F({'a.txt':'nuevo'}),'fallo','dev',base.id)}catch{failed=true}db.inject(0);const after=await db.get('projects',C),history=await V.snaps(C),repairs=(await db.all('meta')).filter(x=>x.op==='repair-project-seq'&&x.projectId===C);return failed&&after.seq===0&&history.length===1&&repairs.length===1&&repairs[0].st==='reverted'});
  await T('Contador de versiones dañado: el guardado se detiene sin alterar el historial',async()=>{const C=(await V.newProject('Contador dañado')).id,base=await V.commit(C,F({'a.txt':'base'}),'base'),pr=await db.get('projects',C);await db.tx(['projects'],o=>o.projects.put({...pr,seq:'2'}));let rejected=false;try{await V.commit(C,F({'a.txt':'no sobrescribir'}),'no')}catch(x){rejected=/contador de versiones/.test(x.message)}const snaps=await V.snaps(C),after=await db.get('projects',C);await db.tx(['projects'],o=>o.projects.put(pr));return rejected&&snaps.length===1&&snaps[0].id===base.id&&after.seq==='2'});
  await T('Dos guardados concurrentes con la misma versión base: solo uno puede confirmar',async()=>{
   const C=(await V.newProject('CAS')).id,base=await V.commit(C,F({'a.txt':'base'}),'base');
   const results=await Promise.allSettled([
    V.commit(C,F({'a.txt':'cambio A'}),'A','dev',base.id),
    V.commit(C,F({'a.txt':'cambio B'}),'B','dev',base.id)
   ]);
   const ok=results.filter(x=>x.status==='fulfilled'),bad=results.filter(x=>x.status==='rejected');
   const versions=await V.snaps(C),head=versions.reduce((a,b)=>a.n>b.n?a:b);
   return ok.length===1&&bad.length===1&&versions.length===2&&head.id===ok[0].value.id&&/cambió/.test(bad[0].reason.message)});
  await T('Analizador reconoce formatos de código, configuración y 3D',()=>classifyFile('src/main.js').type==='JavaScript'&&classifyFile('assets/scene.glb').type==='Modelo 3D'&&classifyFile('project.godot').type==='Proyecto Godot'&&!classifyFile('x.unknown').known);
  await T('Analizador detecta JSON inválido y señales revisables sin ejecutar código',async()=>{const r=await analyzeSnapshot({n:1,msg:'prueba'},F({'config.json':'{mal}','src/main.js':'debugger;\nconst x = eval("1");\n// TODO: revisar'}));return r.issues.some(x=>x.code==='JSON inválido')&&r.issues.some(x=>x.code==='Depuración')&&r.issues.some(x=>x.code==='Eval')&&r.issues.some(x=>x.code==='Pendiente')});
  // --- Aprendizaje supervisado de Raptor ---
  await T('Aprendizaje: separa lecciones del proyecto y conocimiento reutilizable',async()=>{
   const LP=(await V.newProject('Proyecto de aprendizaje')).id;
   const local=await saveLesson({scope:'project',projectId:LP,title:'Lección local',observations:'Observación comprobada',status:'experimental'});
   const shared=await saveLesson({scope:'reusable',title:'Lección técnica compartida',observations:'Observación general',status:'experimental'});
   const here=await listLessons(LP),elsewhere=await listLessons('otro-proyecto');
   return local.projectId===LP&&shared.projectId===null&&here.some(x=>x.id===local.id)&&here.some(x=>x.id===shared.id)&&!elsewhere.some(x=>x.id===local.id)&&elsewhere.some(x=>x.id===shared.id)
  });
  await T('Aprendizaje: registra la primera observación offline una sola vez',async()=>{
   const before=await listLessons('proyecto-cualquiera'),beforeKeys=before.filter(x=>['RAPTOR-LEARN-001','RAPTOR-LEARN-004'].includes(x.sourceKey)).map(x=>x.sourceKey);
   const first=await ensureInitialLessons(),second=await ensureInitialLessons(),rows=await listLessons('proyecto-cualquiera');
   const seed=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-001'),ci=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-004');
   const counts=k=>rows.filter(x=>x.sourceKey===k).length;
   return first===(beforeKeys.length<2)&&second===false&&counts('RAPTOR-LEARN-001')===1&&counts('RAPTOR-LEARN-004')===1&&!!seed&&seed.status==='experimental'&&seed.tags.includes('offline')&&seed.solution.includes('apertura en frío')&&seed.limitations.includes('No demuestra que Chrome pueda abrir la app desde cero sin internet')&&!!ci&&ci.status==='verified'&&ci.testRun?.result==='passed'
  });
  await T('Aprendizaje: completa semillas parcialmente presentes sin duplicarlas',async()=>{const rows=await listLessons('proyecto-cualquiera'),seed=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-001');if(!seed)return false;await deleteLesson(seed.id);const added=await ensureInitialLessons(),after=await listLessons('proyecto-cualquiera');return added&&['RAPTOR-LEARN-001','RAPTOR-LEARN-004'].every(k=>after.filter(x=>x.sourceKey===k).length===1)});
  await T('Aprendizaje: dos inicializaciones concurrentes no duplican semillas',async()=>{const rows=await listLessons('proyecto-cualquiera');for(const x of rows.filter(x=>['RAPTOR-LEARN-001','RAPTOR-LEARN-004'].includes(x.sourceKey)))await deleteLesson(x.id);const results=await Promise.allSettled([ensureInitialLessons(),ensureInitialLessons()]),after=await listLessons('proyecto-cualquiera');return results.every(x=>x.status==='fulfilled')&&['RAPTOR-LEARN-001','RAPTOR-LEARN-004'].every(k=>after.filter(x=>x.sourceKey===k).length===1)});
  await T('Aprendizaje: compara contexto y no comparte lecciones privadas de otros proyectos',async()=>{
   const A=(await V.newProject('Contexto A')).id,B=(await V.newProject('Contexto B')).id;
   const shared=await saveLesson({scope:'reusable',title:'Eval JavaScript',tags:['eval','js'],status:'verified',observations:'Se reprodujo el caso de uso.',tests:'Prueba documentada',testRun:{executed:true,result:'passed',date:'2026-12-07',environment:'Chrome Android de prueba',evidence:'Informe de ejecución registrado en autodiagnóstico'}});
   const local=await saveLesson({scope:'project',projectId:A,title:'Eval local',tags:['eval','js']});
   await saveLesson({scope:'project',projectId:B,title:'Privada B',tags:['eval','js']});
   const found=await findRelevantLessons(A,{code:'Eval',path:'src/app.js'});
   return found.some(x=>x.id===shared.id)&&found.some(x=>x.id===local.id)&&!found.some(x=>x.title==='Privada B')
  });
  await X('Aprendizaje: bloquea la verificación de una observación con comprobación pendiente',async()=>{const rows=await listLessons('cualquier-proyecto'),seed=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-001');if(!seed)throw Error('No se encontró la lección inicial');await updateLessonState(seed.id,'verified')},/comprobación pendiente/);
  await X('Aprendizaje: no permite verificar una lección sin pruebas',()=>saveLesson({scope:'reusable',title:'Sin pruebas',status:'verified'}),/pruebas/i);
  await T('Aprendizaje: una lección experimental solo se verifica con pruebas registradas',async()=>{
   const LP=(await V.newProject('Verificación de lección')).id,one=await saveLesson({scope:'project',projectId:LP,title:'Prueba registrada',observations:'Se repitió el caso de prueba y se observó el resultado esperado.',tests:'Autodiagnóstico: 5/5 pruebas relevantes superadas',testRun:{executed:true,result:'passed',date:'2026-12-07',environment:'Chrome Android de prueba',evidence:'Informe de ejecución registrado en autodiagnóstico'}});
   const done=await updateLessonState(one.id,'verified');
   return done.status==='verified'&&done.revision===2&&done.tests.includes('5/5')
  });
  await T('Aprendizaje: las lecciones fallidas y sustituidas solo aparecen como advertencias históricas',async()=>{
   const LP=(await V.newProject('Estados históricos')).id;
   const active=await saveLesson({scope:'reusable',title:'Eval activa',tags:['selftest-history','rpt'],observations:'Caso observado',tests:'Prueba de confirmación',testRun:{executed:true,result:'passed',date:'2026-12-07',environment:'Chrome Android de prueba',evidence:'Informe de ejecución registrado en autodiagnóstico'},status:'verified'});
   const failed=await saveLesson({scope:'reusable',title:'Eval fallida',tags:['selftest-history','rpt'],observations:'La solución no funcionó',status:'failed'});
   const superseded=await saveLesson({scope:'reusable',title:'Eval sustituida',tags:['selftest-history','rpt'],observations:'Lección antigua',tests:'Prueba antigua',testRun:{executed:true,result:'passed',date:'2026-12-07',environment:'Chrome Android de prueba',evidence:'Informe de ejecución registrado en autodiagnóstico'},status:'verified'});
   let noLink=false;try{await updateLessonState(failed.id,'superseded')}catch(e){noLink=/lección sustituta/i.test(e.message)}
   await updateLessonState(superseded.id,'superseded','',active.id);
   const current=await findRelevantLessons(LP,{code:'selftest-history',path:'src/app.rpt'}),history=await findHistoricalLessons(LP,{code:'selftest-history',path:'src/app.rpt'});
   return noLink&&current.length===1&&current[0].id===active.id&&history.some(x=>x.id===failed.id)&&history.some(x=>x.id===superseded.id)
  });
  await T('Aprendizaje: detecta y redacta secretos comunes antes de guardar',async()=>{
   const secret='ghp_abcdefghijklmnopqrstuvwxyz1234567890',LP=(await V.newProject('Redacción')).id;
   const one=await saveLesson({scope:'project',projectId:LP,title:'Redacción de credenciales',observations:'Token de prueba: '+secret+' y api_key=AbCdEfGh1234567890',status:'experimental'});
   return !one.observations.includes(secret)&&!one.observations.includes('AbCdEfGh1234567890')&&one.observations.includes('REDACTADO')&&one.redactedFields.includes('observations')
  });
  await T('Propuestas: autorizar preparación no aplica cambios y conserva la transición',async()=>{
   const LP=(await V.newProject('Propuesta')).id,one=await createProposal({projectId:LP,title:'Revisar JSON',problem:'config.json inválido',evidence:'El analizador marcó JSON inválido.',recommendation:'Revisar sintaxis',tests:'Volver a analizar'});
   const approved=await updateProposalStatus(one.id,'approved-for-preparation','Solo autorización para preparar');
   let blocked=false;try{await updateProposalStatus(one.id,'validated')}catch(e){blocked=/Transición no permitida/.test(e.message)}
   const list=await listProposals(LP);
   return approved.status==='approved-for-preparation'&&blocked&&list.length===1&&list[0].status===approved.status
  });
  await T('Aprendizaje: conserva el historial y no permite reescribir una lección fallida como verificada',async()=>{
   const LP=(await V.newProject('Historial aprendizaje')).id,one=await saveLesson({scope:'project',projectId:LP,title:'Lección con fallo',observations:'El caso no produjo el resultado esperado.',tests:'Prueba inicial fallida'});
   const failed=await updateLessonState(one.id,'failed'),history=failed.history.length;let blocked=false;
   try{await updateLessonState(one.id,'verified','Nueva prueba')}catch(e){blocked=/Cambio de estado no permitido/.test(e.message)}
   return failed.status==='failed'&&history===2&&blocked&&(await listLessons(LP)).find(x=>x.id===one.id).status==='failed'
  });
  await T('Propuestas: el analizador genera sugerencias prudentes y evita duplicarlas',async()=>{
   const LP=(await V.newProject('Propuesta heurística')).id,issue={code:'Eval',path:'src/app.js',line:4,detail:'Se encontró eval()'};
   const first=await proposeFromIssue(LP,LP+':1',issue),again=await proposeFromIssue(LP,LP+':1',issue),rows=await listProposals(LP);
   return first.id===again.id&&rows.length===1&&first.confidence==='moderate'&&first.recommendation.includes('eval()')
  });
  await T('Datos siguen tras cerrar y reabrir la base (misma sesión)',async()=>{const n0=(await V.snaps(P)).length;await db.close();const l=await V.snaps(P);if(l.length!==n0||n0<10)return false;await V.read(l[l.length-1].id);return `${n0} versiones leídas y verificadas`});
 }catch(x){add('Error inesperado en la batería','fail',x.message)}
 finally{let derr='';try{await db.drop()}catch(x){derr=x.message}db.use('oc-assistant');
   add('Base principal restaurada tras el autodiagnóstico',db.dbName()==='oc-assistant'&&V.dbName()==='oc-assistant'?'ok':'fail','base db.js: '+db.dbName()+' · base vcs.js: '+V.dbName());
  if(indexedDB.databases){try{const left=(await indexedDB.databases()).filter(d=>d.name&&d.name.startsWith(db.TEMP)).map(d=>d.name),other=left.filter(n=>n!==nm);if(derr||left.includes(nm))add('Base temporal de esta ejecución eliminada','fail',derr||'la base temporal propia sigue existiendo');else add('Base temporal de esta ejecución eliminada','ok');if(other.length)add('Otras bases temporales','warn','No se borraron automáticamente para no interrumpir otras pestañas o pruebas: '+other.join(', '))}catch(x){add('Comprobación de bases temporales','skip',x.message)}}
  else add('Bases temporales eliminadas al terminar',derr?'fail':'skip',derr||'el navegador no permite listar bases de datos: no se pudo comprobar')}
 return{rows:r,marker,notChecked:NOT_CHECKED}}