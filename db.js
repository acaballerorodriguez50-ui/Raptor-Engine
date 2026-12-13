// IndexedDB v4. Las migraciones v1→v4 conservan los datos y marcan la procedencia histórica como desconocida. Sin API de borrado de datos del usuario:
// drop()/dropTemp() solo funcionan sobre bases temporales del autodiagnóstico (prefijo TEMP).
export const TEMP='oc-selftest-',VERSION=4;
let name='oc-assistant',_db=null,failAt=0;
const instanceToken=Symbol('oc-db-instance');
export const instanceId=()=>instanceToken;
export const dbName=()=>name;
export const close=()=>{const p=_db;_db=null;return p?p.then(d=>d.close()).catch(()=>{}):Promise.resolve()};
export const use=n=>{close();name=n};
const del=n=>new Promise((res,rej)=>{if(!String(n).startsWith(TEMP))return rej(Error('Borrado rechazado: solo se pueden eliminar bases temporales ('+TEMP+'*)'));
 let to;const q=indexedDB.deleteDatabase(n);q.onsuccess=()=>{clearTimeout(to);res()};q.onerror=()=>{clearTimeout(to);rej(q.error||Error('Error al eliminar la base temporal'))};
 q.onblocked=()=>{clearTimeout(to);to=setTimeout(()=>rej(Error('No se pudo eliminar la base temporal: sigue abierta')),4000)}});
export const drop=async()=>{await close();await del(name)};
export const dropTemp=del;
export const inject=n=>{failAt=n}; // solo pruebas: hace fallar la escritura n-ésima
export const open=()=>{if(_db)return _db;
 const p=new Promise((res,rej)=>{let settled=false,timer;const fail=e=>{if(settled)return;settled=true;clearTimeout(timer);rej(e)};let r;
  try{r=indexedDB.open(name,VERSION)}catch(e){return fail(e)}
  r.onupgradeneeded=e=>{const d=r.result,o=e.oldVersion;
   if(o<1){d.createObjectStore('projects',{keyPath:'id'});d.createObjectStore('snaps',{keyPath:'id'}).createIndex('p','pid');d.createObjectStore('blobs');d.createObjectStore('log',{autoIncrement:true})}
   if(o<2){d.createObjectStore('marks',{keyPath:'id'});d.createObjectStore('backups',{keyPath:'id'});d.createObjectStore('meta',{keyPath:'k'})}
   if(o<3){d.createObjectStore('lessons',{keyPath:'id'});d.createObjectStore('proposals',{keyPath:'id'})}
   if(o<4){const lessons=r.transaction.objectStore('lessons'),cursor=lessons.openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(!c)return;const row=c.value;if(!row.author){row.author='unknown';row.source={type:'legacy',ref:'',context:'Registro anterior a la migración de procedencia v4'};if(row.status==='verified')row.verifiedBy='unknown';c.update(row)}c.continue()}}};
  r.onsuccess=()=>{const c=r.result;
   if(settled){c.close();return} // la apertura ya se dio por fallida (p. ej. estuvo bloqueada): no dejar una conexión abierta
   c.onversionchange=()=>{c.close();if(_db===p)_db=null;if(typeof window!=='undefined'&&typeof CustomEvent!=='undefined')window.dispatchEvent(new CustomEvent('raptor-db-versionchange'))};c.onclose=()=>{if(_db===p)_db=null};settled=true;clearTimeout(timer);res(c)};
  r.onerror=()=>fail(r.error||Error('No se pudo abrir la base de datos'));
  r.onblocked=()=>{clearTimeout(timer);timer=setTimeout(()=>fail(Error('Base de datos bloqueada por otra pestaña o ventana de la app: ciérrala e inténtalo de nuevo')),5000)}});
 _db=p;p.catch(()=>{if(_db===p)_db=null});return p};
const R=q=>new Promise((res,rej)=>{q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});
const chk=t=>{if(failAt&&--failAt===0){const e=Error('Fallo de almacenamiento simulado');try{t.abort()}catch{}throw e}};
const W=(s,t)=>({get:k=>R(s.get(k)),all:()=>R(s.getAll()),tail:limit=>new Promise((res,rej)=>{if(!Number.isSafeInteger(limit)||limit<=0)return res([]);const rows=[],q=s.openCursor(null,'prev');q.onsuccess=()=>{const c=q.result;if(!c)return res(rows);rows.push(c.value);if(rows.length>=limit)return res(rows);c.continue()};q.onerror=()=>rej(q.error||Error('No se pudo leer el historial reciente'))}),add:(v,k)=>{chk(t);return R(s.add(v,k))},put:(v,k)=>{chk(t);return R(s.put(v,k))},byP:p=>R(s.index('p').getAll(p)),cnt:p=>R(s.index('p').count(p)),del:k=>{chk(t);return R(s.delete(k))}});
// Una transacción atómica: o se confirman todas las escrituras de fn, o ninguna.
// Dentro de fn solo se pueden esperar operaciones de IndexedDB (nunca crypto, red ni temporizadores):
// si la transacción se cierra antes de que fn termine, tx() lo comunica con un error en lugar de devolver un resultado vacío.
export const tx=(stores,fn,mode='readwrite',again=true)=>open().then(d=>new Promise((res,rej)=>{let t;
 try{t=d.transaction(stores,mode)}catch(e){_db=null;return rej(e)}
 const o={};for(const s of stores)o[s]=W(t.objectStore(s),t);let out,fin=false,err=null;
 t.oncomplete=()=>fin?res(out):rej(err||Error('La transacción se cerró antes de terminar: dentro de tx solo se puede esperar operaciones de IndexedDB'));
 t.onabort=()=>rej(err||t.error||Error('Transacción abortada'));
 Promise.resolve().then(()=>fn(o)).then(v=>{out=v;fin=true},e=>{err=e;try{t.abort()}catch{}})
})).catch(e=>{if(again&&e&&e.name==='InvalidStateError'){_db=null;return tx(stores,fn,mode,false)}throw e});
export const get=(s,k)=>tx([s],o=>o[s].get(k),'readonly');
export const all=s=>tx([s],o=>o[s].all(),'readonly');
