import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { shouldCheckLegacyCaches, isOwnedLegacyCache } from '../selftest.js';

const swSource = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const cacheIdentity = swSource.match(/const VER='([^']+)',PFX='([^']+)',C=PFX\+VER\+'(-r\d+)'/);
assert.ok(cacheIdentity, 'no se pudo identificar la caché actual del Service Worker');
const currentCache = `${cacheIdentity[2]}${cacheIdentity[1]}${cacheIdentity[3]}`;
const appSource = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const buildIndexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const patchSource = await readFile(new URL('../patch.js', import.meta.url), 'utf8');
const learningSource = await readFile(new URL('../learning-ui.js', import.meta.url), 'utf8');
const selftestSource = await readFile(new URL('../selftest.js', import.meta.url), 'utf8');

function harness({scope='https://raptor.test/app/',existing={},failPath=null,source=swSource}={}) {
  const store=new Map();
  for(const [name,urls] of Object.entries(existing)) {
    store.set(name,new Map(urls.map(url=>[url,new Response('previous')])));
  }
  const listeners=new Map();
  let claimed=false,skipped=false;
  const caches={
    async has(name){return store.has(name)},
    async open(name){
      if(!store.has(name))store.set(name,new Map());
      const entries=store.get(name);
      return {
        async addAll(requests){
          for(const request of requests){
            const url=new URL(request.url);
            if(url.pathname===failPath)throw new Error('simulated cache installation failure');
            entries.set(request.url,new Response('cached'));
          }
        },
        async keys(){return [...entries.keys()].map(url=>new Request(url))},
        async match(request){return entries.get(typeof request==='string'?request:request.url)||null}
      };
    },
    async delete(name){return store.delete(name)},
    async keys(){return [...store.keys()]}
  };
  const self={
    registration:{scope},
    addEventListener(name,handler){listeners.set(name,handler)},
    skipWaiting(){skipped=true;return Promise.resolve()}
  };
  const clients={claim(){claimed=true;return Promise.resolve()}};
  runInNewContext(source,{self,caches,clients,Request,Response,URL,fetch:async()=>new Response('network')});
  return {listeners,store,get claimed(){return claimed},get skipped(){return skipped}};
}

async function dispatch(h,name,event={}) {
  const handler=h.listeners.get(name);
  assert.equal(typeof handler,'function',`missing ${name} handler`);
  let pending;
  handler({...event,waitUntil(promise){pending=Promise.resolve(promise)}});
  if(pending)await pending;
}

test('una instalación fallida elimina una caché nueva incompleta',async()=>{
  const h=harness({failPath:'/app/manifest.json'});
  await assert.rejects(dispatch(h,'install'),/simulated cache installation failure/);
  assert.equal(h.store.has(currentCache),false);
});

test('una instalación fallida no elimina una caché que ya existía',async()=>{
  const name=currentCache;
  const previous='https://raptor.test/app/previous-index.html';
  const h=harness({existing:{[name]:[previous]},failPath:'/app/manifest.json'});
  await assert.rejects(dispatch(h,'install'),/simulated cache installation failure/);
  assert.equal(h.store.has(name),true);
  assert.equal(h.store.get(name).has(previous),true);
});

test('la activación conserva su caché, limpia cachés antiguas propias y respeta otro ámbito',async()=>{
  const current=currentCache;
  const h=harness({existing:{
    [current]:['https://raptor.test/app/index.html'],
    'oc-dev-0.3.0-r52':['https://raptor.test/app/selftest.js'],
    'oc-dev-0.3.0-r49':['https://raptor.test/app/app.js'],
    'oc-dev-other-app':['https://raptor.test/other/index.html'],
    'unrelated-cache':['https://raptor.test/app/data.json']
  }});
  await dispatch(h,'activate');
  assert.equal(h.store.has(current),true);
  assert.equal(h.store.has('oc-dev-0.3.0-r52'),false);
  assert.equal(h.store.has('oc-dev-0.3.0-r49'),false);
  assert.equal(h.store.has('oc-dev-other-app'),true);
  assert.equal(h.store.has('unrelated-cache'),true);
  assert.equal(h.claimed,true);
});

test('la activación conserva cachés vacías cuyo propietario no puede demostrarse',async()=>{
  const h=harness({existing:{
    'oc-dev-foreign-empty':[],
    'oc-v1':[],
    'oc-dev-0.3.0-r52':['https://raptor.test/app/selftest.js']
  }});
  await dispatch(h,'activate');
  assert.equal(h.store.has('oc-dev-foreign-empty'),true);
  assert.equal(h.store.has('oc-v1'),true);
  assert.equal(h.store.has('oc-dev-0.3.0-r52'),false);
});

test('INFO anuncia la caché actual, incluye security.js y SKIP_WAITING solicita activar la actualización',()=>{
  const h=harness();
  let info;
  h.listeners.get('message')({data:{type:'INFO'},ports:[{postMessage(value){info=value}}]});
  assert.equal(info.cache,currentCache);
  assert.equal(info.ver,'0.3.3');
  assert.equal(info.build,swSource.match(/const BUILD='([^']+)'/)[1]);
  assert.match(info.build,/^r\d+:[0-9a-f]{64}$/);
  assert.ok(info.files.includes('index.html'));
  assert.ok(info.files.includes('selftest.js'));
  assert.ok(info.files.includes('security.js'));
   assert.ok(info.files.includes('raptor-core.js'));
  assert.ok(info.files.includes('welcome.js'));
  assert.ok(info.files.includes('workspace-ui.js'));
  assert.ok(info.files.includes('assistant-editor.js'));
  assert.ok(info.files.includes('repair-workflow.js'));
  assert.ok(info.files.includes('raptor-predator-core.svg'));
  assert.ok(info.files.includes('raptor-maskable.svg'));
  assert.ok(info.files.includes('raptor-predator-core.css'));
  h.listeners.get('message')({data:{type:'SKIP_WAITING'}});
  assert.equal(h.skipped,true);
});

test('la primera toma de control no se confunde con una actualización',()=>{
  assert.match(appSource,/let hasController=Boolean\(navigator\.serviceWorker\.controller\)/);
  assert.match(appSource,/if\(!hasController\)\{hasController=true;return\}/);
  assert.match(appSource,/reg\.addEventListener\('updatefound',watchInstalling\)/);
  assert.match(appSource,/watchInstalling\(\)/);
});

test('la interfaz no crea recursos de red o imagen dinámicos',()=>{
  const dynamic=/\bfetch\s*\(|new\s+Image\s*\(|createElement\s*\(\s*['"](?:img|link)['"]\s*\)/;
  assert.doesNotMatch(appSource,dynamic);
  assert.doesNotMatch(learningSource,dynamic);
});


// Estas pruebas ejecutan las funciones y el bloque de registro reales extraídos de app.js.
// Los objetos de navegador son dobles controlados; no sustituyen una prueba en Chrome.
function reloadHarness({busy=false,controls=[],submit=null,buttons=[],confirmResult=false,mutated=false,mutatedDraft=false,editorDirty=false}={}) {
  const start=appSource.indexOf('function hasUnsavedDraft(){');
  const end=appSource.indexOf('\n\nconst fmt=',start);
  assert.ok(start>=0&&end>start,'no se encontró la lógica real de protección de recarga');
  let logic=appSource.slice(start,end);
  if(mutated)logic=logic.replace('if(busy||learningOperationActive())','if(false)');
  if(mutatedDraft)logic=logic.replace('if(hasUnsavedDraft()&&!confirm(','if(false&&hasUnsavedDraft()&&!confirm(');
  const events={reloads:0,confirms:0,messages:[]};
  const document={
    querySelectorAll(selector){
      if(selector==='input,textarea,select')return controls;
      if(selector==='#learningPanel button')return buttons;
      return [];
    },
    querySelector(selector){
      if(selector==='#learningPanel .learning-form button[type="submit"]')return submit;
      return null;
    }
  };
  const context={
    document,busy,pendingPatch:null,assistantEditor:{hasUnsaved(){return editorDirty}},
    confirm(){events.confirms++;return confirmResult},
    location:{reload(){events.reloads++}},
    out(message){events.messages.push(message)}
  };
  runInNewContext(logic+'\nrequestTabReload();',context);
  return events;
}

function registrationHarness({waiting=null,installing=null,controller=true}={}) {
  const swListeners=new Map(),regListeners=new Map();
  const banner={className:'',textContent:'',children:[],replaceChildren(...nodes){
    this.children=nodes;this.textContent=nodes.map(node=>node?.textContent||'').join('');
  }};
  const reg={waiting,installing,addEventListener(name,fn){regListeners.set(name,fn)},update(){return Promise.resolve()}};
  const sw={controller:controller?{}:null,addEventListener(name,fn){swListeners.set(name,fn)},register(){return Promise.resolve(reg)}};
  const reloads={count:0};
  const context={
    navigator:{serviceWorker:sw},
    location:{reload(){reloads.count++}},
    document:{hidden:false,addEventListener(){},createTextNode(text){return{textContent:text}}},
    addEventListener(){},
    D:(tag,cls,text)=>({textContent:text,onclick:null}),
    $:()=>banner,requestTabReload(){},
    V:{log(){}}
  };
  const start=appSource.indexOf("if('serviceWorker'in navigator){");
  // La recuperación pasó de recover() a recoverDetailed(); usar el comentario
  // de separación estable evita acoplar esta prueba al nombre de la API.
  const end=appSource.indexOf('\n// V.recover().then',start);
  assert.ok(start>=0&&end>start,'no se encontró el bloque real de registro del Service Worker');
  runInNewContext(appSource.slice(start,end),context);
  return {
    swListeners,regListeners,reg,banner,reloads,
    ready:()=>new Promise(resolve=>setImmediate(resolve))
  };
}

test('controllerchange ejecuta el flujo real y muestra aviso sin recargar automáticamente',async()=>{
  const h=registrationHarness();
  await h.ready();
  h.swListeners.get('controllerchange')();
  assert.match(h.banner.textContent,/Raptor se ha actualizado/);
  assert.equal(h.reloads.count,0);
});

test('la función real impide recargar mientras hay una operación ocupada',()=>{
  const result=reloadHarness({busy:true});
  assert.equal(result.reloads,0);
  assert.equal(result.confirms,0);
});

test('la función real protege borradores y respeta la decisión de confirmación',()=>{
  const controls=[{type:'text',tagName:'INPUT',value:'editado',defaultValue:'original'}];
  const cancel=reloadHarness({controls,confirmResult:false});
  assert.equal(cancel.confirms,1);
  assert.equal(cancel.reloads,0);
  const accept=reloadHarness({controls,confirmResult:true});
  assert.equal(accept.confirms,1);
  assert.equal(accept.reloads,1);
});

test('la función real protege también los cambios sin guardar del editor integrado',()=>{
  const cancel=reloadHarness({editorDirty:true,confirmResult:false});
  assert.equal(cancel.confirms,1);
  assert.equal(cancel.reloads,0);
  const accept=reloadHarness({editorDirty:true,confirmResult:true});
  assert.equal(accept.confirms,1);
  assert.equal(accept.reloads,1);
});

test('la prueba de protección detecta una mutación que elimina la guardia busy',()=>{
  const mutated=reloadHarness({busy:true,mutated:true});
  assert.equal(mutated.reloads,1);
  assert.throws(()=>assert.equal(mutated.reloads,0),assert.AssertionError);
});

test('la prueba de protección detecta una mutación que elimina la confirmación de borradores',()=>{
  const controls=[{type:'text',tagName:'INPUT',value:'editado',defaultValue:'original'}];
  const mutated=reloadHarness({controls,confirmResult:false,mutatedDraft:true});
  assert.equal(mutated.reloads,1);
  assert.throws(()=>assert.equal(mutated.reloads,0),assert.AssertionError);
});

test('si falla una instalación nueva, se conserva el aviso del worker que ya esperaba',async()=>{
  const waiting={postMessage(){}};
  const failed={state:'redundant',addEventListener(name,fn){this.stateHandler=fn}};
  const h=registrationHarness({waiting,installing:failed});
  await h.ready();
  h.regListeners.get('updatefound')();
  assert.match(h.banner.textContent,/Hay una actualización lista/);
  assert.doesNotMatch(h.banner.textContent,/falló al instalarse/);
});

test('un worker que llega a redundant después de installed no muestra un falso fallo',async()=>{
  const worker={state:'installed',addEventListener(name,fn){this.stateHandler=fn}};
  const h=registrationHarness({installing:worker});
  await h.ready();
  assert.match(h.banner.textContent,/Hay una actualización lista/);
  worker.state='redundant';worker.stateHandler();
  assert.match(h.banner.textContent,/Hay una actualización lista/);
  assert.doesNotMatch(h.banner.textContent,/falló al instalarse/);
});

test('el autodiagnóstico aplaza la revisión de cachés mientras hay instalación o actualización pendiente',()=>{
  assert.equal(shouldCheckLegacyCaches({waiting:{}}),false);
  assert.equal(shouldCheckLegacyCaches({installing:{}}),false);
  assert.equal(shouldCheckLegacyCaches({waiting:null,installing:null}),true);
  assert.equal(shouldCheckLegacyCaches(null),true);
});

test('la protección del aprendizaje conserva el contrato con el análisis unificado',()=>{
  assert.ok(learningSource.includes("el('form','learning-form')"));
  assert.ok(!learningSource.includes('suggestBtn'));
  assert.ok(learningSource.includes('return {generateProposals}'));
  assert.ok(appSource.includes('#learningPanel .learning-form button[type="submit"]'));
  assert.ok(appSource.includes('generateProposals({report:r,files,latest,signal,isCurrent:'));
  assert.ok(!appSource.includes("button.textContent.trim()==='Analizando…'"));
});


test('el autodiagnóstico explica que la comprobación aplazada debe repetirse manualmente',()=>{
  assert.ok(selftestSource.includes('Hay una instalación o actualización pendiente; esta comprobación no se hizo. Vuelve a ejecutar el autodiagnóstico cuando termine.'));
  assert.ok(!selftestSource.includes('la comprobación de cachés antiguas se repetirá cuando termine'));
});


// Cachés antiguas con distintos contenidos. Ni sw.js ni el autodiagnóstico deben tratar como propia una caché vacía.
const SCOPE='https://raptor.test/app/';
const LEGACY_CASES={
  'oc-dev-0.3.0-r52':['https://raptor.test/app/selftest.js'],
  'oc-dev-empty':[],
  'oc-dev-other-app':['https://raptor.test/other/index.html'],
  'oc-dev-other-origin':['https://elsewhere.test/app/index.html'],
  'oc-dev-mixed':['https://raptor.test/app/a.js','https://raptor.test/other/b.js']
};
const asRequests=urls=>urls.map(url=>new Request(url));

test('autodiagnóstico: una caché vacía no se considera caché propia antigua',()=>{
  assert.equal(isOwnedLegacyCache([],new URL(SCOPE)),false);
});

test('autodiagnóstico: una caché propia no vacía se reconoce',()=>{
  assert.equal(isOwnedLegacyCache(asRequests(LEGACY_CASES['oc-dev-0.3.0-r52']),new URL(SCOPE)),true);
});

test('autodiagnóstico: cachés de otro ámbito, otro origen o mixtas no se consideran propias',()=>{
  const scope=new URL(SCOPE);
  assert.equal(isOwnedLegacyCache(asRequests(LEGACY_CASES['oc-dev-other-app']),scope),false);
  assert.equal(isOwnedLegacyCache(asRequests(LEGACY_CASES['oc-dev-other-origin']),scope),false);
  assert.equal(isOwnedLegacyCache(asRequests(LEGACY_CASES['oc-dev-mixed']),scope),false);
});

test('el autodiagnóstico y el Service Worker clasifican igual cada caché antigua',async()=>{
  const h=harness({scope:SCOPE,existing:LEGACY_CASES});
  await dispatch(h,'activate');
  for(const [name,urls] of Object.entries(LEGACY_CASES)){
    const owned=isOwnedLegacyCache(asRequests(urls),new URL(SCOPE));
    assert.equal(h.store.has(name),!owned,`${name}: el autodiagnóstico dice propia=${owned} pero el SW la ${h.store.has(name)?'conservó':'eliminó'}`);
  }
});

test('selftest.js usa un único criterio de propiedad de cachés antiguas',()=>{
  assert.ok(selftestSource.includes('isOwnedLegacyCache(requests,scope)'));
  assert.equal(selftestSource.split('requests.every(').length-1,1);
});

// Mutaciones: sin la condición length>0 las pruebas anteriores deben fallar.
const helperSource=selftestSource.split('\n').find(l=>l.startsWith('export const isOwnedLegacyCache='));
const buildHelper=src=>runInNewContext('('+src.replace('export const isOwnedLegacyCache=','').replace(/;\s*$/,'')+')',{URL});

test('la prueba del autodiagnóstico detecta una regresión que elimina length>0',()=>{
  assert.ok(helperSource&&helperSource.includes('requests.length>0&&'));
  assert.equal(buildHelper(helperSource)([],new URL(SCOPE)),false);
  const mutated=buildHelper(helperSource.replace('requests.length>0&&',''));
  assert.equal(mutated([],new URL(SCOPE)),true);
  assert.throws(()=>assert.equal(mutated([],new URL(SCOPE)),false),assert.AssertionError);
});

test('la prueba de coherencia detecta una regresión que elimina length>0 en sw.js',async()=>{
  assert.ok(swSource.includes('ks.length>0&&ks.every('));
  const mutatedSw=swSource.replace('ks.length>0&&','');
  assert.notEqual(mutatedSw,swSource);
  const h=harness({scope:SCOPE,existing:{'oc-dev-empty':[]},source:mutatedSw});
  await dispatch(h,'activate');
  assert.equal(h.store.has('oc-dev-empty'),false);
  assert.throws(()=>assert.equal(h.store.has('oc-dev-empty'),true),assert.AssertionError);
});


// Protección de coherencia entre módulos, caché offline y publicación de GitHub Pages.
// Estas comprobaciones son estáticas: no sustituyen la instalación real en Chrome.
const indexSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const deploySource = await readFile(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8');
const cacheFilesMatch = swSource.match(/,F=(\[[^\]]+\])/);
assert.ok(cacheFilesMatch, 'no se pudo leer la lista de recursos del Service Worker');
const cachedFiles = JSON.parse(cacheFilesMatch[1].replace(/'/g, '"'));

function staticImports(source) {
  const found = [];
  const pattern = /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(pattern)) {
    const specifier = match[1];
    if (specifier.startsWith('.') && /\.(?:js|mjs|cjs)$/.test(specifier)) found.push(specifier);
  }
  return found;
}

async function reachableModules() {
  const pending = [];
  const visited = new Set();
  for (const match of indexSource.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/gi)) {
    pending.push(new URL(match[1], new URL('../index.html', import.meta.url)));
  }
  while (pending.length) {
    const url = pending.pop();
    const key = url.pathname;
    if (visited.has(key)) continue;
    visited.add(key);
    const source = await readFile(url, 'utf8');
    for (const specifier of staticImports(source)) pending.push(new URL(specifier, url));
  }
  return [...visited].map(path => path.split('/').pop());
}

test('todos los módulos JavaScript estáticos alcanzables desde index.html están en la caché offline', async () => {
  const reachable = await reachableModules();
  for (const file of reachable) {
    assert.ok(cachedFiles.includes(file), file + ' se importa desde la aplicación pero falta en la caché del Service Worker');
  }
});

test('todos los recursos declarados en la caché del Service Worker existen en el repositorio', async () => {
  for (const file of cachedFiles) {
    if (file === './') continue;
    await assert.doesNotReject(
      readFile(new URL('../' + (file.startsWith('./') ? file.slice(2) : file), import.meta.url)),
      'falta el recurso declarado en la caché: ' + file
    );
  }
});

test('todos los recursos de la caché offline se incluyen en la copia de GitHub Pages', () => {
  const copyLine = deploySource.split('\n').find(line => /^\s*cp\s/.test(line));
  assert.ok(copyLine, 'no se encontró el comando cp que prepara GitHub Pages');
  const copied = new Set(copyLine.trim().split(/\s+/).slice(1, -1));
  for (const file of cachedFiles) {
    if (file === './') continue;
    assert.ok(copied.has(file.replace(/^\.\//, '')), file + ' está en la caché pero no se copia a GitHub Pages');
  }
});

test('los cambios de github-import.js activan el workflow de GitHub Pages', () => {
  assert.ok(deploySource.includes("      - 'github-import.js'"));
});

test('los cambios del editor integrado activan el workflow de GitHub Pages', () => {
  assert.ok(deploySource.includes("      - 'assistant-editor.js'"));
  const copyLine = deploySource.split('\n').find(line => /^\s*cp\s/.test(line));
  assert.ok(copyLine && copyLine.trim().split(/\s+/).includes('assistant-editor.js'));
});

test('la copia de GitHub Pages incluye github-import.js', () => {
  const copyLine = deploySource.split('\n').find(line => /^\s*cp\s/.test(line));
  assert.ok(copyLine && copyLine.trim().split(/\s+/).includes('github-import.js'));
});


test('la interfaz permite eliminar proyectos con confirmación y copiar el informe en Autodiagnóstico',async()=>{
  const vcsSource=await readFile(new URL('../vcs.js',import.meta.url),'utf8');
  assert.ok(appSource.includes("D('button','sm danger','Eliminar proyecto')"));
  assert.ok(appSource.includes("if(!confirm('Vas a eliminar"));
  assert.ok(appSource.includes('V.deleteProject(s.id)'));
  assert.ok(vcsSource.includes('export async function deleteProject(pid)'));
  assert.ok(vcsSource.includes("['projects','snaps','blobs','marks','backups','lessons','proposals','meta']"));
  assert.ok(vcsSource.includes('if(!stillUsed.has(hash))await o.blobs.del(hash)'));
  assert.ok(indexSource.includes('id="selftestOut"'));
  assert.ok(indexSource.includes('id="cp">Copiar informe'));
  assert.ok(appSource.includes("navigator.clipboard.writeText(report)"));
});


test('la huella r26 corresponde a la cadena de recursos revisados',()=>{
  const previous='r25:f1c57a4a9c302f3168d2072141bc35fbc02601c32e2c17341d7fefbcf4ff1d52';
  const expected=createHash('sha256').update(previous+'\0'+appSource+'\0'+buildIndexSource+'\0'+patchSource).digest('hex');
  assert.equal(swSource.match(/const BUILD='([^']+)'/)[1],'r26:'+expected);
});
