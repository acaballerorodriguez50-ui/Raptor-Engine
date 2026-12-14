// Service worker de Raptor Engine v0.3.3.
// Todas las operaciones quedan limitadas al alcance de ESTA instalación.
// No consulta ni elimina cachés pertenecientes a otras aplicaciones del mismo origen.
// Incrementa rN cuando cambie cualquier recurso de F: un mismo nombre de caché nunca debe identificar contenidos distintos.
const VER='0.3.3',PFX='oc-dev-',C=PFX+VER+'-r48',OLD=['oc-v1','oc-v2'];
const BUILD='r48:dbac42aab52dfdaac7e9be4ae9a0c509f6f349ab49493a1b1b49266f0b196b26';
const S=new URL(self.registration.scope),F=['./','index.html','manifest.json','app.js','assistant-editor.js','coding-assistant-adapter.js','coding-assistant-ui.js','legacy-assistant-import.js','db.js','vcs.js','zip.js','selftest.js','analyzer.js','analyzer-plugins.js','plugins/javascript-acorn.js','vendor/acorn-8.15.0.mjs','vendor/ACORN-LICENSE.txt','vendor/ACORN-NOTICE.txt','project-analysis.js','repair-workflow.js','patch.js','forge.js','forge-flow.js','chat-engine.js','chat-ui.js','change-flow.js','learning.js','learning-ui.js','raptor-core.js','github-import.js','workspace-ui.js','security.js','welcome.js','raptor-predator-core.svg','raptor-maskable.svg','raptor-predator-core-192.png','raptor-predator-core-512.png','raptor-predator-core.css','raptor.css','safyr-identity.css','safyr-emblem-192.webp','safyr-avatar-128.webp','safyr-wings.svg'];
const inScope=u=>u.origin===S.origin&&u.pathname.startsWith(S.pathname);
const ours=async n=>{const ks=await(await caches.open(n)).keys();return ks.length>0&&ks.every(r=>inScope(new URL(r.url)))};
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const existed=await caches.has(C);
 try{const c=await caches.open(C);await c.addAll(F.map(p=>new Request(new URL(p,S),{cache:'reload'})))}
 catch(x){if(!existed)await caches.delete(C);throw x}
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k!==C&&(k.startsWith(PFX)||OLD.includes(k))&&await ours(k))await caches.delete(k);
 await clients.claim()
})()));
self.addEventListener('message',e=>{const d=e.data||{};
 if(d.type==='SKIP_WAITING')self.skipWaiting();
 else if(d.type==='INFO'&&e.ports&&e.ports[0])e.ports[0].postMessage({ver:VER,cache:C,files:F,build:BUILD})
});
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);if(r.method!=='GET'||!inScope(u))return;
 e.respondWith((async()=>{
  const c=await caches.open(C),h=await c.match(r);
  if(h)return h;
  try{return await fetch(r)}
  catch{return r.mode==='navigate'?(await c.match(new URL('index.html',S)))||Response.error():Response.error()}
 })())
});
