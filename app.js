import*as V from './vcs.js';import*as db from './db.js';import{importGitHubProject,findGitHubNameConflict}from'./github-import.js';import{run}from './selftest.js';import{analyzeSnapshot,formatBytes,classifyFile,analysisStatusLabel,assessAnalysisDelivery,assertAnalysisDeliverable}from'./analyzer.js';import{preparePatch}from'./patch.js';import{createForgeFlow}from'./forge-flow.js';import{createChangeFlow}from'./change-flow.js';import{createChatEngine}from'./chat-engine.js';import{initChat}from'./chat-ui.js';import{initLearningPanel}from'./learning-ui.js';import{ensureInitialLessons,saveLesson,listLessons,findRelevantLessons,findHistoricalLessons,updateProposalStatus,reasonAboutIssue}from'./learning.js';import{redactSecrets}from'./security.js';import{initAssistantEditor}from'./assistant-editor.js';import{createRaptorCore}from'./raptor-core.js';import{initCodingAssistantPanel}from'./coding-assistant-ui.js';import{createProjectAnalysis}from'./project-analysis.js';import{commitApprovedPatch}from'./repair-workflow.js';
const VER='0.3.3',$=i=>document.getElementById(i),errorDetails=error=>{if(error instanceof Error){const stack=typeof error.stack==='string'?error.stack.split('\n').slice(0,3).join(' | '):'';return[error.name||'Error',error.message||'Sin mensaje',stack].filter(Boolean).join(' · ')}return String(error??'Error desconocido')},out=m=>{const safe=redactSecrets(m||'').value;$('out').textContent=safe;$('msgs').hidden=!safe;if(safe)$('msgs').scrollIntoView({block:'nearest'})},sequenceRepairNote=s=>s?.sequenceRepair?'\nRaptor corrigió automáticamente el contador de versiones ('+s.sequenceRepair.previousSeq+' → '+s.sequenceRepair.repairedSeq+') usando el historial existente.':'',acknowledgeSequenceRepair=async s=>{if(!s?.sequenceRepair?.key)return;try{await V.markSequenceRepairReported(s.sequenceRepair.key)}catch(e){V.log('warn','no se pudo registrar que se mostró el aviso de reparación: '+(e?.message||'error'))}};let pid=null,busy=false,seq=0,pendingPatch=null,chatProjectId=null,chatController=null,importTaskId=null,backupTargetSid=null,learningPanelController=null,codingAssistantController=null;
let analysisExportState=null;
const dl=(blob,name)=>{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');a.hidden=true;document.body.append(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(a.href)},6e4)};
const guard=f=>async(...a)=>{if(busy)return out('Espera un momento: hay otra operación en curso.');busy=true;if($('patchReject'))$('patchReject').disabled=true;try{await f(...a)}catch(e){const m=e?.message||'error inesperado';out(/El proyecto cambió mientras se preparaba la operación/.test(m)?'Otra pestaña guardó cambios mientras preparabas esta operación. No se sobrescribió nada. Revisa la versión más reciente y repite la operación.':'No se pudo completar: '+m);V.log('error',errorDetails(e))}finally{busy=false;if($('patchReject'))$('patchReject').disabled=false}};
addEventListener('raptor-db-versionchange',()=>{const box=$('up');box.className='warn';box.replaceChildren(D('strong','','Raptor se ha actualizado en otra pestaña. Recarga esta pestaña para continuar.'),document.createTextNode(' '));const b=D('button','sm','Recargar ahora');b.onclick=requestTabReload;box.append(b)});
addEventListener('error',e=>{const where=e.filename?`${e.filename}:${e.lineno||0}:${e.colno||0}`:'ubicación no disponible';void V.log('error',`Error de ejecución en ${where}: ${errorDetails(e.error||e.message)}`)});addEventListener('unhandledrejection',e=>{void V.log('error','Promesa rechazada: '+errorDetails(e.reason))});
const net=()=>$('net').textContent='Versión '+VER+' · '+(navigator.onLine?'Con conexión':'Sin conexión')+' · Modo sin conexión en verificación';
addEventListener('online',net);addEventListener('offline',net);net();
async function status(){let t='';try{const e=await navigator.storage.estimate();t=`Espacio usado: ${(e.usage/1048576).toFixed(1)} MB · `+((await navigator.storage.persisted())?'protección de almacenamiento concedida ✔':'protección de almacenamiento no concedida')}catch{t='No se pudo consultar el espacio guardado'}if($('st'))$('st').textContent=t;if($('settingsNet'))$('settingsNet').textContent='Service Worker: '+(navigator.serviceWorker?.controller?'activo':'sin controlador activo')+' · '+(navigator.onLine?'con conexión':'sin conexión')}
async function requestProtection(){try{if(!navigator.storage?.persist)return{state:'unsupported'};return{state:await navigator.storage.persist()?'yes':'no'}}catch(e){return{state:'error',message:e?.message||'Error desconocido'}}}
const safe=fn=>async(...args)=>{try{return await fn(...args)}catch(e){out('No se pudo completar: '+(e?.message||'error inesperado'));V.log('error',errorDetails(e))}};
// ---- Fechas y textos sencillos ----
const D=(t,c='',x='')=>Object.assign(document.createElement(t),{className:c,textContent:x});
const assistantEditor=initAssistantEditor();
const raptorAI=createRaptorCore({localReasoner:reasonAboutIssue});
const projectAnalysis=createProjectAnalysis({getProjectId:()=>pid,getHead:async id=>(await V.snaps(id)).reduce((a,b)=>!a||b.n>a.n?b:a,null),readFiles:id=>V.read(id),analyze:analyzeSnapshot,core:raptorAI,onStateChange:state=>{const button=$('analysisCancel');if(button){button.hidden=!state.active;button.disabled=!state.active}if(!state.cached){analysisExportState=null;const exportButton=$('analysisExport');if(exportButton)exportButton.disabled=true}}});
const forgeFlow=createForgeFlow({vcs:V,getProjectId:()=>pid,commit:commitApprovedPatch,analysis:projectAnalysis,sequenceNote:sequenceRepairNote});
const changeFlow=createChangeFlow({vcs:V,getProjectId:()=>pid,prepare:preparePatch,commit:commitApprovedPatch,analysis:projectAnalysis,sequenceNote:sequenceRepairNote});
document.addEventListener('raptor-editor-saved',event=>{if(event.detail?.projectId===pid)projectAnalysis.clear({projectId:pid})});

function hasUnsavedDraft(){
 if(pendingPatch||forgeFlow.hasPending()||assistantEditor.hasUnsaved())return true;
 return [...document.querySelectorAll('input,textarea,select')].some(control=>{
  if(control.id==='assistantCode')return false;
  if(control.id==='chatInput')return Boolean(control.value.trim());
  const type=(control.type||'').toLowerCase();
  if(control.name==='backupVersionTarget')return false;
  if(['button','submit','reset'].includes(type))return false;
  if(type==='file')return Boolean(control.files?.length);
  if(type==='checkbox'||type==='radio')return control.checked!==control.defaultChecked;
  if(control.tagName==='SELECT'){
   const current=[...control.selectedOptions].map(option=>option.value);
   const defaults=[...control.options].filter(option=>option.defaultSelected).map(option=>option.value);
   const initial=defaults.length?defaults:(control.options.length?[control.options[0].value]:[]);
   return current.join('\\0')!==initial.join('\\0');
  }
  return control.value!==control.defaultValue;
 });
}
function learningOperationActive(){
 const save=document.querySelector('#learningPanel .learning-form button[type="submit"]');
 return Boolean(save?.disabled);
}
function requestTabReload(){
 if(busy||learningOperationActive())return out('Espera un momento: hay una operación en curso. No se recargó esta pestaña.');
 if(hasUnsavedDraft()&&!confirm('Esta pestaña contiene cambios, una propuesta pendiente o un borrador sin guardar. Si continúas, se perderán. ¿Recargar de todos modos?'))return;
 location.reload();
}


const HEALTH_KEY='raptor-health-auto-diagnostic-v1',HEALTH_INTERVAL=24*60*60*1000;let autoDiagnosticRunning=false;
async function readHealthState(){try{return await db.get('meta',HEALTH_KEY)}catch{return null}}
async function writeHealthState(state){await db.tx(['meta'],o=>o.meta.put({k:HEALTH_KEY,...state}))}
function renderHealthState(state){const box=$('healthStatus');if(!box)return;box.hidden=false;box.classList.toggle('health-alert',Boolean(state?.failures));if(!state?.completedAt){$('healthSummary').textContent='Todavía no hay una comprobación automática registrada.';$('healthDetail').textContent='Raptor realizará la primera revisión cuando esté disponible y no haya operaciones en curso.';return}const c=state.counts||{};$('healthSummary').textContent=state.failures?'⚠ Se detectaron '+state.failures+' fallos. Raptor necesita tu atención.':'✔ Última revisión: sin fallos detectados.';$('healthDetail').textContent=new Date(state.completedAt).toLocaleString('es')+' · '+(c.ok||0)+' superadas · '+(c.fail||0)+' fallidas · '+(c.warn||0)+' avisos · '+(c.skip||0)+' no comprobadas.'+(state.learningNote?' Aprendizaje: '+state.learningNote:'')}
async function saveDiagnosticLearning(rows,completedAt){const failed=rows.filter(x=>x[1]==='fail');if(!failed.length)return 'sin fallos nuevos que estudiar';const existing=await listLessons(null);let added=0;for(const [name,,detail] of failed){const ref='auto-diagnostic:'+name.slice(0,180);if(existing.some(x=>x.source?.ref===ref))continue;const issue={code:'autodiagnostico',path:'raptor/selftest.js',detail:name+' '+(detail||'')},related=await findRelevantLessons(null,issue),historical=await findHistoricalLessons(null,issue),relatedNote=related.length?' Conocimientos relacionados: '+related.map(x=>x.title+' ('+x.status+')').join('; '):' No se encontró conocimiento previo suficientemente relacionado.',historyNote=historical.length?' Antecedentes fallidos o sustituidos: '+historical.map(x=>x.title+' ('+x.status+')').join('; '):'';await saveLesson({scope:'reusable',author:'raptor-generated',source:{type:'manual',ref,context:'Autodiagnóstico automático de Raptor Engine · '+new Date(completedAt).toISOString()},status:'experimental',confidence:'low',title:'Autodiagnóstico: '+name.slice(0,95),summary:'Observación automática pendiente de investigación.',problem:'Una comprobación interna de Raptor Engine terminó con estado fallido.',observations:'Prueba: '+name+'. Resultado: fallido. Detalle: '+(detail||'Sin detalle')+'. Fecha: '+new Date(completedAt).toISOString()+'.'+relatedNote+historyNote,hypotheses:'La causa todavía no está confirmada. Hay que reproducir el fallo y examinar evidencias antes de atribuirle una causa.'+relatedNote+historyNote,solution:'No se aplicó ninguna reparación. Investigar el componente afectado y preparar una propuesta revisable.',tests:'El autodiagnóstico detectó el fallo. Hace falta una comprobación posterior que confirme la causa y cualquier solución.',limitations:'Esta observación no demuestra la causa ni constituye una solución verificada. Raptor no puede marcarla como conocimiento verificado por sí solo.',tags:['raptor-health','autodiagnostico','fallo-recurrente']});added++}return added?added+' observación(es) experimental(es) añadida(s) a la memoria':'los fallos ya estaban registrados; no se duplicaron'}
function collectDiagnosticResults(result){
 const uiChecks=[
  ['Interfaz: navegación lateral con Chat, proyectos, trabajo, actividad, herramientas y configuración',()=>{const drawer=$('chatDrawer'),toggle=$('chatDrawerOpen');return Boolean(drawer&&toggle&&$('chatDrawerClose')&&drawer.querySelectorAll('[data-chat-nav]').length===7&&toggle.getAttribute('aria-controls')==='chatDrawer')}],
  ['Interfaz: identificadores HTML únicos',()=>{const ids=[...document.querySelectorAll('[id]')].map(x=>x.id);return ids.length===new Set(ids).size}],
  ['Interfaz: Configuración y Registro de actividad accesibles desde el panel lateral',()=>Boolean($('settingsOpen')&&$('logsOpen')&&$('settingsScreen')&&$('chatDrawer')?.querySelector('[data-chat-nav="settings"]')&&$('chatDrawer')?.querySelector('[data-chat-nav="logs"]'))],
  ['Interfaz: galería horizontal con ajuste de desplazamiento',()=>{const el=$('cards');if(!el)return false;const css=getComputedStyle(el);return css.overflowX==='auto'&&css.scrollSnapType.includes('x')&&Boolean($('projectDots'))}],
  ['Interfaz: menú contextual horizontal al final del espacio de trabajo',()=>{const nav=$('workspaceNav'),last=$('workspaceChanges');if(!nav||!last)return false;const css=getComputedStyle(nav);return Boolean(last.compareDocumentPosition(nav)&Node.DOCUMENT_POSITION_FOLLOWING)&&css.overflowX==='auto'}],
  ['Interfaz: sin desbordamiento horizontal de página',()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1]
 ];
 for(const [name,check] of uiChecks){try{result.rows.push([name,check()?'ok':'fail',''])}catch(error){result.rows.push([name,'fail',error.message||'No se pudo comprobar'])}}
 const manualNote='Diseño visual, gestos táctiles y tamaños reales en Android: requieren prueba manual en el dispositivo';
 if(!result.notChecked.includes(manualNote))result.notChecked.unshift(manualNote);
 return result;
}
function formatDiagnosticReport(result){
 const count=key=>result.rows.filter(row=>row[1]===key).length;
 const icons={ok:'✔',fail:'✘',warn:'⚠',skip:'○'};
 return 'Raptor Engine v'+VER+' · '+new Date().toISOString()+'\n'+navigator.userAgent+'\nSW: '+(navigator.serviceWorker?.controller?'activo':'no activo')+' · Instalada: '+(matchMedia('(display-mode: standalone)').matches?'sí':'no')+'\n'+
  result.rows.map(row=>icons[row[1]]+' '+row[0]+(row[2]?' — '+row[2]:'')).join('\n')+
  '\nResumen: '+count('ok')+' superadas · '+count('fail')+' FALLIDAS · '+count('warn')+' avisos · '+count('skip')+' NO comprobadas (de '+result.rows.length+')\n(✔ superada · ✘ fallida · ⚠ aviso · ○ no comprobada)\n'+
  (result.marker?'\n'+result.marker+'\n':'')+'\nNO comprobado por este autodiagnóstico:\n- '+result.notChecked.join('\n- ');
}
async function runDiagnostic(force=false,{showReport=false}={}){
 if(autoDiagnosticRunning||busy||document.hidden||currentView==='work'||hasUnsavedDraft()||learningOperationActive())return false;
 const previous=await readHealthState(),now=Date.now();
 if(!force&&previous?.completedAt&&now-previous.completedAt<HEALTH_INTERVAL){renderHealthState(previous);return false}
 autoDiagnosticRunning=true;busy=true;
 const box=$('healthStatus');
 if(box){box.hidden=false;box.classList.remove('health-alert');$('healthSummary').textContent='Autodiagnóstico en ejecución…';$('healthDetail').textContent='No inicies otra operación hasta que termine.'}
 if(showReport)out('Ejecutando autodiagnóstico…');
 try{
  const result=collectDiagnosticResults(await run({ver:VER})),completedAt=Date.now(),counts={ok:0,fail:0,warn:0,skip:0};
  for(const row of result.rows)counts[row[1]]=(counts[row[1]]||0)+1;
  let learningNote='no ejecutado';
  try{learningNote=await saveDiagnosticLearning(result.rows,completedAt)}catch(error){learningNote='no se pudo guardar: '+(error.message||'error')}
  const state={completedAt,counts,failures:counts.fail,learningNote,failedTests:result.rows.filter(row=>row[1]==='fail').map(row=>({name:row[0],detail:row[2]})),source:force?'manual':'automatic'};
  await writeHealthState(state);renderHealthState(state);
  await V.log(counts.fail?'error':'info','autodiagnóstico: '+counts.ok+' superadas · '+counts.fail+' fallidas · '+counts.warn+' avisos · '+counts.skip+' no comprobadas');
  if(showReport){
   $('selftestOut').textContent=formatDiagnosticReport(result);$('selftestResult').hidden=false;
   out('Autodiagnóstico terminado. El informe completo está disponible aquí.');await refresh();
  }
  return true;
 }catch(error){
  const state={completedAt:Date.now(),counts:{ok:0,fail:1,warn:0,skip:0},failures:1,learningNote:'no se pudo completar el diagnóstico',failedTests:[{name:'Ejecución del autodiagnóstico',detail:error.message||'Error desconocido'}],source:force?'manual':'automatic'};
  try{await writeHealthState(state)}catch{}
  renderHealthState(state);await V.log('error','falló el autodiagnóstico: '+(error.message||'error'));
  if(showReport)out('No se pudo completar el autodiagnóstico: '+(error.message||'error desconocido'));
  return false;
 }finally{busy=false;autoDiagnosticRunning=false}
}
async function scheduleAutomaticDiagnostic(){renderHealthState(await readHealthState());setTimeout(()=>void runDiagnostic(false),30000);setInterval(()=>void runDiagnostic(false),15*60*1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)void runDiagnostic(false)});addEventListener('online',()=>void runDiagnostic(false))}

const fmt=t=>new Date(t).toLocaleString('es',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const when=t=>{const d=Date.now()-t;if(!(d>=0))return fmt(t);const m=Math.round(d/6e4);if(m<1)return`hace un momento (${fmt(t)})`;if(m<60)return`hace ${m} min (${fmt(t)})`;const h=Math.round(m/60);if(h<24)return`hace ${h} h (${fmt(t)})`;const n=Math.round(h/24);return n===1?`ayer (${fmt(t)})`:n<30?`hace ${n} días (${fmt(t)})`:fmt(t)};
const nver=n=>`${n} ${n===1?'versión':'versiones'}`,narch=n=>`${n} ${n===1?'archivo':'archivos'}`;
const KIND={dev:'normal',stable:'estable',restore:'punto de restauración'};
const same=n=>n.normalize('NFC').toLowerCase();
function updateBackupTargetHint(history=[]){
 const selected=history.find(x=>x.id===backupTargetSid);
 $('backupTargetHint').textContent=selected?'Destino de la copia: solo la versión #'+selected.n+'.':'Destino de la copia: todo el proyecto, con su historial y memoria.';
}
// ---- Navegación: «Mis proyectos» ⇄ «Trabajo del proyecto». pid = proyecto abierto (null en «Mis proyectos») ----
let currentView='chat',settingsReturn='chat';
const show=v=>{if(v!=='settings')currentView=v;$('home').hidden=v!=='home';$('toolsScreen').hidden=v!=='tools';$('settingsScreen').hidden=v!=='settings';$('work').hidden=v!=='work';$('chatScreen').hidden=v!=='chat';if(v==='work'&&pid)chatProjectId=pid;const label=$('sectionLabel');if(label)label.textContent=v==='chat'?'Chat':v==='home'?'Mis proyectos':v==='tools'?'Inicio':v==='settings'?'Configuración':$('wname').textContent||'Proyecto';for(const b of document.querySelectorAll('#chatDrawer [data-chat-nav]')){const target=v==='home'?'projects':v==='work'?'work':v;const active=b.dataset.chatNav===target;b.setAttribute('aria-current',active?'page':'false')}if(v==='chat')void chatController?.refreshProject();else chatController?.closeDrawer();scrollTo(0,0)};
const refresh=()=>pid?renderWork():renderHome();
async function renderHome(newId){
 const my=++seq,ss=(await V.summaries()).sort((a,b)=>(b.last||b.created||0)-(a.last||a.created||0)),items=[];
 if(my!==seq)return;
 if(!ss.length){const d=D('div','card project-card');d.append(D('h2','','Todavía no tienes ningún proyecto'),D('p','dato mut','Pulsa «Crear proyecto» para empezar. Después podrás añadir sus archivos y guardar versiones.'));items.push(d)}
 for(const s of ss){
  const bs=s.versions?s.backup:null;if(my!==seq)return;
  const c=D('article','card project-card'+(items.length===0?' latest-project':'')+(s.id===newId?' nuevo':'')),b=D('button','big primary','Abrir');
  b.disabled=!!s.invalidProject;b.setAttribute('aria-label',s.invalidProject?'Proyecto con identificador inválido':'Abrir proyecto '+s.name);
  c.append(D('h2','',s.invalidProject?'Proyecto con identificador dañado':s.name),D('p','dato',s.versions? `${nver(s.versions)} · ${narch(s.files)} en la última`:'Aún no tiene versiones'),
   D('p','dato',s.last?'Última actividad: '+when(s.last):s.created?'Creado: '+fmt(s.created)+' · sin actividad todavía':'Sin actividad todavía'));
  if(s.source?.type==='github')c.append(D('p','dato','Origen: GitHub '+s.source.owner+'/'+s.source.repo+' · commit '+s.source.commitSha.slice(0,12)));
  if(s.invalidProject)c.append(D('p','dato warn','⚠ No se puede abrir este proyecto porque su identificador está dañado. No se ha modificado ni eliminado.'));
  if(s.invalidVersions)c.append(D('p','dato warn','⚠ '+s.invalidVersions+' registro(s) de versión dañados o incoherentes; no se cuentan como versiones válidas.'));
  if(bs){let label;if(!bs.verN)label='⚠ Sin copia de seguridad comprobada';else if(V.needsBackup(bs))label='⚠ Copia comprobada hasta la versión #'+bs.verN+'; la actual es la #'+bs.head+'. Falta una copia al día.';else if(bs.head===bs.verN)label='✔ Copia comprobada hasta la versión más reciente (#'+bs.verN+')';else label='Copia comprobada hasta la versión #'+bs.verN+'; hay cambios posteriores hasta la #'+bs.head+'.';c.append(D('p','dato mut',label));if(bs.invalid)c.append(D('p','dato warn','⚠ '+bs.invalid+' registro(s) de copia dañados o incoherentes fueron ignorados.'))}
  const del=D('button','sm danger','Eliminar proyecto');del.disabled=!!s.invalidProject;del.onclick=e=>{e.stopPropagation();void guard(async()=>{if(learningOperationActive())return out('Espera a que termine el guardado de aprendizaje antes de eliminar un proyecto.');if(!confirm('Vas a eliminar «'+s.name+'» y sus '+nver(s.versions||0)+'. También se borrarán su historial, sus registros de copia y su memoria exclusiva. Esta acción no se puede deshacer. Si quieres conservarlo, descarga antes una copia ZIP. ¿Continuar?'))return;const removed=await V.deleteProject(s.id);await renderHome();await status();out('Proyecto «'+removed.name+'» eliminado. Los archivos ZIP que hayas descargado fuera de Raptor no se han tocado.')})()};
  c.append(b,del);if(!s.invalidProject)c.onclick=safe(()=>openProject(s.id));items.push(c)
 }
 const cards=$('cards'),dots=$('projectDots');cards.replaceChildren(...items);
 if(dots){
  dots.hidden=items.length<2;
  dots.replaceChildren(...items.map((item,i)=>{const dot=D('button','project-dot'+(i===0?' active':''),'');dot.type='button';dot.setAttribute('aria-label','Mostrar proyecto '+(i+1));dot.setAttribute('aria-current',i===0?'true':'false');dot.onclick=()=>cards.scrollTo({left:Math.max(0,item.offsetLeft-cards.offsetLeft-(cards.clientWidth-item.offsetWidth)/2),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});return dot}));
  const syncDots=()=>{if(!dots.children.length)return;const center=cards.scrollLeft+cards.clientWidth/2;let best=0,distance=Infinity;items.forEach((item,i)=>{const x=item.offsetLeft-cards.offsetLeft+item.offsetWidth/2,d=Math.abs(x-center);if(d<distance){distance=d;best=i}});[...dots.children].forEach((dot,i)=>{dot.classList.toggle('active',i===best);dot.setAttribute('aria-current',i===best?'true':'false')})};
  cards.onscroll=syncDots;syncDots()
 }
 if(newId){const n=$('cards').querySelector('.nuevo');if(n)n.scrollIntoView({block:'center',inline:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
}
async function openProject(id,fromPop){if(busy)return out('Espera un momento: hay otra operación en curso.');if(pid!==id&&assistantEditor.hasUnsaved()&&!confirm('Hay cambios sin guardar en el editor. Si abres otro proyecto, se descartarán. ¿Continuar?'))return;
 busy=true;try{if(pid!==id){backupTargetSid=null;projectAnalysis.clear()}pid=id;++seq;out('');clearPatchReview();$('fileBrowser').hidden=true;$('fileList').replaceChildren();$('fileContent').textContent='Selecciona un archivo para consultarlo.';$('analysis').hidden=true;$('analysisOut').textContent='';$('patchFind').value='';$('patchReplace').value='';for(const e of['wname','wsum','wsum2','bk','ls'])$(e).replaceChildren(); // nada del proyecto anterior queda a la vista
  if(!fromPop)history.pushState({v:'work',id},'');window.RaptorWorkspace?.reset();show('work');await renderWork()
 }finally{busy=false}}
async function goHome(){if(busy)return out('Espera un momento: hay otra operación en curso.');if(assistantEditor.hasUnsaved()&&!confirm('Hay cambios sin guardar en el editor. Si vuelves a Mis proyectos, se descartarán. ¿Continuar?'))return;projectAnalysis.clear();pid=null;++seq;out('');history.replaceState(null,'');show('home');await renderHome();await status()}

const closeGlobalMenu=()=>{const m=$('globalMenu'),b=$('menuToggle');if(m)m.hidden=true;if(b)b.setAttribute('aria-expanded','false')};

$('settingsOpen').onclick=()=>{settingsReturn=currentView;closeGlobalMenu();history.pushState({v:'settings',returnView:settingsReturn},'');show('settings');void status()};

$('settingsBack').onclick=()=>{if(history.state?.v==='settings')history.back();else show(settingsReturn)};
async function showActivityLog({detailed=false}={}){
 const limit=detailed?40:10,rows=await V.logs(limit);
 const heading=detailed?'Registro detallado · últimos 40 eventos':'Actividad reciente · últimos 10 eventos';
 out(heading+'\n'+(rows.map(x=>new Date(x.t).toLocaleTimeString()+' '+x.lv+' '+x.m).join('\n')||'El registro está vacío.'));
}
$('logsOpen').onclick=()=>{closeGlobalMenu();history.pushState({v:'tools'},'');show('tools');void guard(()=>showActivityLog())()};

document.addEventListener('visibilitychange',()=>{if(!document.hidden)status().catch(e=>V.log('warn','No se pudo actualizar el estado de almacenamiento: '+e.message))});
$('back').onclick=safe(()=>{if(history.state&&history.state.v==='work')history.back();else return goHome()});
addEventListener('popstate',e=>safe(async()=>{const s=e.state;if(busy){history.pushState({v:'work',id:pid},'');return out('Espera un momento: hay otra operación en curso.')}
 if(s&&s.v==='chat'){show('chat');return}
 if(s&&s.v==='tools'){show('tools');return}
 if(s&&s.v==='settings'){settingsReturn=s.returnView||'home';show('settings');return}
 if(s&&s.v==='work'&&s.id)await openProject(s.id,true);else await goHome()})());
history.replaceState({v:'chat'},'');
async function renderWork(){const my=++seq,id=pid;learningPanelController=null;codingAssistantController?.destroy();codingAssistantController=null;$('fileBrowser').hidden=true;$('fileList').replaceChildren();$('fileContent').textContent='Selecciona un archivo para consultarlo.';$('analysis').hidden=true;$('analysisOut').textContent='';const ss=(await V.summaries()).find(x=>x.id===id);if(my!==seq||pid!==id)return;
 if(!ss){out('Ese proyecto ya no está disponible.');pid=null;++seq;show('home');await renderHome();await status();return}
 await assistantEditor.open(id);if(my!==seq||pid!==id)return;
 codingAssistantController=initCodingAssistantPanel({projectId:id,core:raptorAI,analysis:projectAnalysis,getLearningPanel:()=>learningPanelController,onOpenFile:path=>{window.RaptorWorkspace?.activate('files',{scroll:true});$('assistantEditor').open=true;assistantEditor.selectFile(path).catch(error=>out(error.message||'No se pudo abrir el archivo.'))}});
 if(!await refreshPatchFiles(id,my)||my!==seq||pid!==id)return;clearPatchReview();clearForgeReview();
 $('wname').textContent=ss.name;if($('sectionLabel'))$('sectionLabel').textContent=ss.name;$('wsum').textContent=ss.versions?`${nver(ss.versions)} · ${narch(ss.files)} en la última`:'Aún no tiene versiones';
 const origin=ss.source?.type==='github'?'Origen: GitHub '+ss.source.owner+'/'+ss.source.repo+' · commit '+ss.source.commitSha.slice(0,12):'';
 $('wsum2').textContent=[ss.last?'Última actividad: '+when(ss.last):'Todavía no hay nada guardado: toca «Añadir archivos» para guardar la primera versión.',origin].filter(Boolean).join('\n');
 const b=$('bk'),l=$('ls'),bs=ss.backup,pbs=await V.projectBackupStatus(id),snaps=(await V.snaps(id)).reverse(),kinds=await Promise.all(snaps.map(V.kindOf));if(my!==seq||pid!==id)return;
 const w=(c,t)=>{b.append(D('div',c,t))};b.replaceChildren();l.replaceChildren();
 if(ss.invalidVersions)w('warn',ss.invalidVersions+' registro(s) de versión dañados o incoherentes no se cuentan como versiones válidas.');
 if(bs.invalidSnapshots)w('warn',bs.invalidSnapshots+' instantánea(s) no superaron la validación y no se usan para comprobar copias.');
 if(bs.invalid)w('warn',bs.invalid+' registro(s) de copia dañados o incoherentes fueron ignorados.');
 if(V.needsBackup(bs))w('warn',bs.verN?`⚠ Tu última copia comprobada llega a la versión #${bs.verN}; la actual es la #${bs.head}. Usa «Guardar copia» para guardar el estado que quieras conservar.`:'⚠ Este proyecto todavía no tiene una copia de versión comprobada. Usa «Guardar copia» para guardar una versión o el proyecto completo.');
 else if(bs.head)w('info',`✔ Última copia de seguridad comprobada: versión #${bs.verN}.`);
 if(bs.pending)w('info',`${bs.pending} copia(s) de versión descargada(s) pendientes de cargar. Al usar «Cargar copia», Raptor comprueba su integridad automáticamente.`);
 if(pbs.verified){const current=pbs.verified.projectSeq===ss.versions&&!ss.invalidVersions;w(current?'info':'warn',`Última copia completa comprobada: ${fmt(pbs.verified.tsVer)} · contiene ${nver(pbs.verified.projectSeq)}.`+(current?' Coincide con el historial válido actual.':' Hay cambios posteriores o versiones dañadas; conviene crear otra copia.'))}
 if(pbs.latest&&pbs.latest.state!=='verified')w('info',pbs.latest.state==='generated'?'Hay una copia completa generada; falta iniciar la descarga y cargar el ZIP guardado.':'La descarga de la copia completa se inició; falta cargar el ZIP guardado para completar la comprobación.');
 if(!snaps.some(x=>x.id===backupTargetSid))backupTargetSid=null;updateBackupTargetHint(snaps);
 if(!snaps.length){l.append(D('p','','Aquí aparecerán tus versiones.'));learningPanelController=await initLearningPanel({projectId:id,versionId:null,onPreparePatch:guard(prepareLearningPatch),intelligence:raptorAI});return}
 l.append(D('p','hint','«Estable» marca una versión que sabes que funciona bien. Para descargar una copia, selecciona el proyecto o una versión y utiliza «Guardar copia».'));
 const projectChoice=Object.assign(document.createElement('input'),{type:'radio',name:'backupVersionTarget',value:'',id:'backupProjectTarget',checked:!backupTargetSid});
 projectChoice.onchange=()=>{backupTargetSid=null;updateBackupTargetHint(snaps)};
 const projectLabel=D('label','');projectLabel.htmlFor=projectChoice.id;projectLabel.append(projectChoice,'Usar el proyecto completo para «Guardar copia»');l.append(projectLabel);
 snaps.forEach((s,i)=>{const rawKind=kinds[i],kd=['dev','restore','stable'].includes(rawKind)?rawKind:'unknown',no=Number.isSafeInteger(s?.n)?s.n:'?',tree=s?.tree&&typeof s.tree==='object'&&!Array.isArray(s.tree)?s.tree:null,count=tree?Object.keys(tree).length:0,stamp=Number.isFinite(s?.ts)?fmt(s.ts):'fecha desconocida',msg=typeof s?.msg==='string'&&s.msg?s.msg:'(descripción no disponible)',r=D('div','v'),cab=D('div','cab'),c=Object.assign(document.createElement('input'),{type:'checkbox',value:s.id,id:'c'+i});
  cab.append(`Versión #${no}`,D('span','k '+kd,KIND[kd]||kd));r.append(cab,D('div','',msg),D('small','',`${stamp} · ${narch(count)}${tree?'':' · contenido no disponible'}`));
  const lb=D('label','');lb.htmlFor=c.id;lb.append(c,'Elegir para comparar');r.append(lb);
  const saveChoice=Object.assign(document.createElement('input'),{type:'radio',name:'backupVersionTarget',value:s.id,id:'b'+i,checked:backupTargetSid===s.id});
  saveChoice.onchange=()=>{backupTargetSid=s.id;updateBackupTargetHint(snaps)};
  const saveLabel=D('label','');saveLabel.htmlFor=saveChoice.id;saveLabel.append(saveChoice,'Usar esta versión para «Guardar copia»');r.append(saveLabel);
  const B=(t,f)=>{const x=D('button','sm',t);x.onclick=guard(f);r.append(x)};
  if(kd!=='stable')B('Marcar como estable',async()=>{await V.markStable(s.id);out('La versión #'+s.n+' quedó marcada como estable. Para descargar una copia, utiliza «Guardar copia».');await renderWork()});
  B('Volver a esta versión',async()=>{if(!confirm(`Vas a volver a la versión #${s.n}.\n\nAntes se guarda automáticamente lo que tienes ahora como «punto de restauración», así que no pierdes nada.\n\n¿Continuar?`))return;const restored=await V.restore(id,s.id);out('Listo: se volvió a esa versión y se comprobó que quedó bien.'+sequenceRepairNote(restored));await acknowledgeSequenceRepair(restored);await renderWork()});
  l.append(r)});learningPanelController=await initLearningPanel({projectId:id,versionId:snaps[0]?.id||null,onPreparePatch:guard(prepareLearningPatch),intelligence:raptorAI})}
// ---- Crear proyecto ----
const closeForm=()=>{$('newForm').hidden=true;$('newBtn').hidden=false};
$('newBtn').onclick=()=>{out('');$('newForm').hidden=false;$('newBtn').hidden=true;$('newName').value='';$('newName').focus()};
$('newNo').onclick=closeForm;$('newName').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('newOk').click()}};
$('newOk').onclick=guard(async()=>{const name=$('newName').value.trim();if(!name)return out('Escribe un nombre para el proyecto.');
 if((await V.summaries()).some(s=>same(s.name)===same(name)))return out(`Ya tienes un proyecto llamado «${name}». Elige otro nombre para no confundirlos.`);
 const p=await V.newProject(name);closeForm();await renderHome(p.id);await status();out(`✔ proyecto «${p.name}» creado. Toca «Abrir proyecto» en su tarjeta para añadir sus archivos.`)});

function showImportProgress(title,detail,cancellable=true){
 const panel=$('ghImportProgress');panel.hidden=false;
 $('ghImportTitle').textContent=title;$('ghImportDetail').textContent=detail;
 $('ghCancelTop').hidden=false;$('ghCancelTop').disabled=!cancellable;
}
function hideImportProgress(){$('ghImportProgress').hidden=true;$('ghCancelTop').hidden=true;$('ghCancelTop').disabled=false}
$('ghOpen').onclick=guard(async()=>{
 const owner=$('ghOwner').value.trim(),repo=$('ghRepo').value.trim(),ref=$('ghRef').value.trim();
 if(!owner||!repo||!ref)return out('Completa el propietario, el repositorio y la referencia.');
 const proposedName=(owner+'/'+repo).slice(0,60);$('ghOpen').disabled=true;
 showImportProgress('Preparando importación','Comprobando tus proyectos y preparando la conexión con GitHub.',false);
 $('ghImportProgress').scrollIntoView({block:'start'});
 try{
  const summaries=await V.summaries();
  const nameConflict=findGitHubNameConflict(summaries,proposedName,owner,repo);
  if(nameConflict){
   out('Ya existe otro proyecto con el nombre «'+proposedName+'». No se importó nada para evitar confusiones. El proyecto existente permanece intacto.');
   return;
  }
  showImportProgress('Conectando con GitHub','Resolviendo la referencia y fijando el commit que se va a importar.',false);
  out('Consultando GitHub. El progreso y el botón para cancelar permanecen visibles arriba.');
  const importOptions={owner,repo,ref,
   onProgress:info=>{
    if(info.phase==='resolving')showImportProgress('Consultando GitHub','Resolviendo la rama, etiqueta o commit solicitado.',true);
    else if(info.phase==='tree')showImportProgress('Revisando el repositorio','Leyendo el inventario y comprobando los límites antes de descargar.',true);
    else if(info.phase==='downloading')showImportProgress('Descargando y verificando archivos',info.total?('Archivos verificados: '+info.completed+' de '+info.total+'. La cancelación está disponible mientras se descargan.'): 'Preparando la descarga.',true);
   },
   onPhase:phase=>{if(phase==='saving')showImportProgress('Guardando copia segura','Todos los archivos ya fueron verificados. Se está guardando el proyecto en una operación atómica; no se puede cancelar durante esta fase.',false);else if(phase==='finalizing')showImportProgress('Comprobación final','La copia local ya coincide con GitHub. Raptor está cerrando el registro de la consulta; espera un momento.',false)}
  };
  const runImport=options=>raptorAI.executeTask({type:'github-import',onTaskCreated:task=>{importTaskId=task.id;$('ghCancelTop').disabled=false},run:({signal})=>importGitHubProject({...options,signal})});
  let result;
  try{result=await runImport(importOptions)}
  catch(error){
   if(error?.code!=='LOCAL_CHANGES')throw error;
   if(!confirm(error.message+'\n\nLa versión local anterior quedará conservada en el historial. ¿Continuar con la actualización desde GitHub?')){
    out('Actualización cancelada. No se modificó ningún proyecto ni versión.');
    return;
   }
   result=await runImport({...importOptions,allowLocalChanges:true});
  }
  try{
   $('ghImportPanel').open=false;await renderHome(result.project.id);await status();
   if(result.unchanged){
    out('✔ Este proyecto ya estaba actualizado: '+result.project.name+
     '\nCommit confirmado: '+result.remote.commitSha+
     '\nNo se descargaron archivos ni se creó otra versión.'+
     (result.localChanges?'\nTus cambios locales siguen conservados y no se modificaron.':'\nLa copia local coincide con la última importación.'));
   }else{
    const version=result.snapshot?.n||result.project.seq||1;
    out('✔ Proyecto importado o actualizado: '+result.project.name+
     '\nArchivos: '+result.remote.fileCount+' · '+formatBytes(result.remote.totalBytes)+
     '\nCommit fijado: '+result.remote.commitSha+
     '\n'+(version===1?'Primera versión creada: #1':'Nueva versión creada: #'+version)+
     '\nTodos los archivos fueron verificados antes de guardarse.'+
     '\nEl repositorio original no se modificó y Raptor no ejecutó su código.'+
     (result.localChangesReplaced?'\nTus cambios locales anteriores se conservaron en la versión #'+(version-1)+'.':'')+
     (result.trackingWarning?'\nAviso: el registro final se conciliará al volver a abrir Raptor.':''));
   }
  }catch(uiError){
   V.log('error','importación confirmada; falló la actualización de interfaz: '+(uiError?.message||uiError));
   out('✔ Importación confirmada en el almacenamiento local. Identificador: '+result.project.id+
    '\nLa vista no pudo actualizarse: '+(uiError?.message||'error de interfaz')+
    '. Vuelve a «Mis proyectos» o recarga la aplicación; no repitas la importación.');
  }
 }catch(error){
  if(raptorAI.getTaskStatus(importTaskId)?.status==='cancelled'||String(error?.message||'').includes('Importación cancelada')||error?.message==='Tarea cancelada'){
   out('Importación cancelada. No se creó ningún proyecto ni versión. Tus proyectos anteriores permanecen intactos.');
   await renderHome();
  }else throw error;
 }finally{importTaskId=null;hideImportProgress();$('ghOpen').disabled=false}
});
$('ghCancelTop').onclick=()=>{
 if(!importTaskId||$('ghCancelTop').disabled)return;
 if(!raptorAI.cancelTask(importTaskId))return;
 $('ghCancelTop').disabled=true;
 $('ghImportTitle').textContent='Cancelación solicitada';
 $('ghImportDetail').textContent='Esperando a que se detengan las descargas. No cierres la aplicación todavía.';
 out('Cancelación solicitada. Esperando a que se detengan las descargas…')
};
$('msgX').onclick=()=>out('');
$('pe').onclick=guard(async()=>{const r=await requestProtection();await V.log(r.state==='yes'?'info':'warn','protección de almacenamiento: '+r.state);out(r.state==='yes'?'Listo: Chrome concedió la protección del almacenamiento.':r.state==='no'?'Chrome no concedió la protección. Instala la app desde el menú ⋮ y vuelve a intentarlo.':r.state==='unsupported'?'Este navegador no ofrece la protección de almacenamiento.':'No se pudo solicitar la protección: '+r.message);await status()});
const need=x=>()=>pid?$(x).click():out('Abre primero un proyecto.');$('im').onclick=need('fi');
$('fi').onchange=guard(async e=>{const fs=[...e.target.files],id=pid;e.target.value='';if(!fs.length||!id)return;
 const l=await V.snaps(id),base=l.length?await V.read(l[l.length-1].id):Object.create(null),inc=[];
 for(const f of fs)inc.push([f.name,new Uint8Array(await f.arrayBuffer())]);
 const m=await V.mergeFiles(base,inc);
 if(!m.added.length&&!m.replaced.length)return out('Sin cambios: '+(m.unchanged.length>1?'esos archivos ya están idénticos':'ese archivo ya está idéntico')+' en la última versión. No se guardó una versión nueva.');
 const lst=(t,x)=>x.length?t+' ('+x.length+'): '+x.slice(0,8).join(', ')+(x.length>8?'…':'')+'\n':'';
 if(m.replaced.length&&!confirm(lst('Se REEMPLAZARÁN',m.replaced)+lst('Se añadirán',m.added)+lst('Sin cambios',m.unchanged)+'\nLa versión anterior se conserva en el historial. ¿Continuar?'))return out('Cancelado: no se guardó nada.');
 const msg=prompt('¿Qué cambiaste? Escribe una nota corta para esta versión','Cambios');if(msg===null)return out('Cancelado: no se guardó nada.');
 const saved=await V.commit(id,m.files,msg,'dev',l.length?l[l.length-1].id:id+':0');out('Versión #'+saved.n+' guardada y comprobada.'+sequenceRepairNote(saved)+'\n'+lst('Añadidos',m.added)+lst('Reemplazados',m.replaced)+lst('Sin cambios',m.unchanged));await acknowledgeSequenceRepair(saved);await renderWork()});
let backupTaskId=null;
const backupPhaseText={
 preparing:'Preparando los datos del proyecto.',
 validating:'Comprobando historial y contenido.',
 packing:'Construyendo el archivo ZIP.',
 verifying:'Verificando la copia generada.',
 reading:'Leyendo la copia seleccionada.',
 'reading-archive':'Leyendo el archivo ZIP.',
 'identifying-format':'Identificando el tipo de copia.',
 'validating-version':'Verificando la versión.',
 'checking-history':'Comprobando el historial.',
 'checking-files':'Comprobando archivos e integridad.',
 'preparing-restore':'Preparando la recuperación.',
 'ready-to-restore':'La copia está verificada. Preparando la escritura segura.',
 'ready-to-import-version':'La versión está verificada. Preparando su guardado.',
 'atomic-write':'Guardando los datos en una transacción protegida. No se puede cancelar en esta fase.',
 recording:'Registrando la copia generada.',
 completed:'Operación completada.'
};
function showBackupProgress(phase,detail=''){
 const panel=$('backupProgress');panel.hidden=false;
 $('backupProgressTitle').textContent=phase==='atomic-write'?'Guardando de forma segura':'Operación de copias';
 $('backupProgressDetail').textContent=detail||backupPhaseText[phase]||'Raptor está procesando la copia.';
}
function setBackupCancellable(value){
 $('backupCancel').disabled=!value;
 $('backupCancel').textContent=value?'Cancelar operación':'Protegiendo escritura final…';
}
$('backupCancel').onclick=()=>{
 if(!backupTaskId)return;
 if(!raptorAI.cancelTask(backupTaskId)){
  showBackupProgress('atomic-write','La escritura final ya comenzó. Raptor la terminará para proteger tus datos.');
 }
};
$('backupSave').onclick=guard(async()=>{
 const id=pid;if(!id)return out('Abre primero un proyecto.');
 const history=await V.snaps(id),selected=history.find(x=>x.id===backupTargetSid);
 if(backupTargetSid&&!selected){backupTargetSid=null;updateBackupTargetHint(history)}
 showBackupProgress('preparing');
 try{
  await raptorAI.executeTask({
   type:'backup-create',
   onTaskCreated:task=>{backupTaskId=task.id;setBackupCancellable(true)},
   run:async({signal,setCancellable})=>{
    if(selected){
     setCancellable(false);showBackupProgress('verifying','Generando la copia de la versión seleccionada.');
     const result=await V.makeBackup(selected.id);
     showBackupProgress('atomic-write','La copia está preparada. Iniciando la descarga.');
     dl(result.blob,$('wname').textContent+'_v'+selected.n+'.zip');
     await V.markDownloaded(result.rec.id);
     await V.log('info','copia de versión #'+selected.n+' generada y verificada; descarga iniciada, guardado externo pendiente de confirmar');
     out('Copia de la versión #'+selected.n+' generada y verificada. La descarga se inició; Chrome no confirma por sí solo que el archivo quedó guardado.');
    }else{
     const project=(await V.summaries()).find(x=>x.id===id);if(!project)throw Error('El proyecto ya no está disponible.');
     const result=await V.makeProjectBackup(id,{signal,setCancellable,onPhase:phase=>{showBackupProgress(phase)}});
     setCancellable(false);showBackupProgress('atomic-write','La copia está verificada. Iniciando la descarga y cerrando el registro.');
     dl(result.blob,project.name+'_copia_completa.zip');
     let note='La descarga se inició; Chrome no confirma por sí solo que el archivo quedó guardado.';
     try{await V.markProjectBackupDownloaded(result.recordId)}catch{note='La descarga se inició, pero no se pudo actualizar el registro local.'}
     await V.log('info','copia completa generada y verificada: '+result.stats.versions+' versiones; descarga iniciada, guardado externo pendiente de confirmar');
     out('Copia completa generada y verificada: '+result.stats.versions+' versiones · '+result.stats.uniqueBlobs+' archivos únicos · '+(result.size/1048576).toFixed(2)+' MiB.\nSHA-256 del respaldo: '+result.sha256+'\n'+note);
    }
    await renderWork();
   }
  });
 }catch(error){
  if(/cancelad/i.test(error?.message||''))out('Operación cancelada antes de la escritura final. No se modificó el proyecto.');
  else throw error;
 }finally{backupTaskId=null;$('backupProgress').hidden=true}
});
$('backupLoad').onclick=()=>{if(!pid)return out('Abre primero un proyecto.');$('backupInput').click()};
$('backupInput').onchange=guard(async e=>{
 const file=e.target.files[0],id=pid;e.target.value='';if(!file)return;if(!id)return out('Abre primero un proyecto.');
 showBackupProgress('reading-archive');
 try{
  const result=await raptorAI.executeTask({
   type:'backup-load',
   onTaskCreated:task=>{backupTaskId=task.id;setBackupCancellable(true)},
   run:async({signal,setCancellable})=>{
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(signal.aborted)throw Error('Carga cancelada antes de comprobar el archivo.');
    const options={signal,setCancellable,onPhase:phase=>showBackupProgress(phase)};
    try{return await V.loadAnyBackup(id,bytes,options)}
    catch(error){
     if(error?.code!=='RESTORE_CONFIRMATION_REQUIRED')throw error;
     setCancellable(true);
     if(!confirm(error.message+'\\n\\n¿Quieres incorporar esos datos al proyecto existente?'))return{cancelledByUser:true};
     return V.loadAnyBackup(id,bytes,{...options,allowUpdate:true});
    }
   }
  });
  if(result.cancelledByUser){out('Carga cancelada. No se modificó el proyecto ni se creó otra copia.');return}
  if(result.type==='version'){
   await renderWork();
   out((result.alreadyPresent?
    'Esta versión ya existe en el proyecto. Raptor comprobó la copia y no creó una versión duplicada.':
    'Copia de versión comprobada y cargada como nueva versión #'+result.snapshot.n+'.')+sequenceRepairNote(result.snapshot));await acknowledgeSequenceRepair(result.snapshot);
  }else{
   pid=result.project.id;history.replaceState({v:'work',id:pid},'');
   await renderWork();await renderHome();
   const action=result.alreadyPresent?'El proyecto ya contenía esta copia; no se crearon duplicados.':
    result.addedVersions?'Se incorporaron '+result.addedVersions+' versión(es) que faltaban.':'Se recuperaron los datos que faltaban sin duplicar versiones.';
   out('Copia completa comprobada y recuperada.\\n'+result.project.name+' · '+result.project.seq+' versiones.\\n'+action+
    (result.renamed?'\\nEl nombre se ajustó a «'+result.project.name+'» para evitar confundirlo con otro proyecto.':''));
  }
 }catch(error){
  if(/cancelad/i.test(error?.message||''))out('Carga cancelada antes de la escritura final. El proyecto permanece intacto.');
  else throw error;
 }finally{backupTaskId=null;$('backupProgress').hidden=true}
});
// Prepara cambios procedentes del análisis local, pero nunca los guarda.
async function prepareLearningPatch({proposal,baseVersionId,changes}={}){
 if(!pid||proposal?.projectId!==pid)return out('El proyecto cambió. Abre el proyecto de origen y vuelve a analizarlo.'),false;
 const snaps=await V.snaps(pid),base=snaps.reduce((a,b)=>!a||b.n>a.n?b:a,null);
 if(!base||base.id!==baseVersionId||proposal.sourceVersionId!==base.id)return out('La versión del proyecto cambió desde el análisis. No se preparó ningún cambio; vuelve a analizar.'),false;
 const files=await V.read(base.id),prepared=await preparePatch(base,files,{baseVersionId,changes});
 if(prepared.changedFiles!==1)throw Error('Esta preparación automática esperaba exactamente un archivo.');
 showPreparedPatch({id:pid,base,files,prepared,proposal});
 return true;
}
function showPreparedPatch({id,base,files,prepared,proposal=null}={}){
 if(prepared?.changedFiles!==1)throw Error('La revisión segura espera exactamente un archivo por cambio.');
 const path=prepared.summary[0].path,oldBytes=files[path],newBytes=prepared.files[path];
 if(!(oldBytes instanceof Uint8Array)||!(newBytes instanceof Uint8Array))throw Error('El archivo del cambio ya no está disponible.');
 const oldText=new TextDecoder('utf-8',{fatal:true}).decode(oldBytes),newText=new TextDecoder('utf-8',{fatal:true}).decode(newBytes),lines=V.lineDiff(oldText,newText);
 pendingPatch={pid:id,baseVersionId:base.id,prepared,path,...(proposal?.id?{proposalId:proposal.id}:{})};
 $('patchDiff').textContent=lines?lines.slice(0,240).join(String.fromCharCode(10)):'El cambio está preparado, pero el diff supera el límite de comparación.';
 $('patchMeta').textContent=(proposal?'Propuesta: '+proposal.title+' · ':'')+'Proyecto: '+$('wname').textContent+' · Archivo: '+path+' · Versión base: #'+base.n+' · '+prepared.summary[0].oldBytes+' → '+prepared.summary[0].newBytes+' bytes. Aún no se ha guardado.';
 $('patchReview').hidden=false;$('patchReview').scrollIntoView({block:'nearest'});
}
// ---- Cambios de texto con revisión y autorización explícita ----
function clearPatchReview(){pendingPatch=null;$('patchReview').hidden=true;$('patchDiff').textContent='';$('patchMeta').textContent=''}
$('patchReject').onclick=guard(async()=>{const pending=pendingPatch;clearPatchReview();if(pending?.proposalId){await updateProposalStatus(pending.proposalId,'approved-for-preparation','El usuario descartó el diff preparado; no se guardó ningún cambio. Puede prepararse de nuevo.')}out('Propuesta descartada. No se guardó ningún cambio.')});
$('patchPrepare').onclick=guard(async()=>{
 const id=pid,path=$('patchFile').value,find=$('patchFind').value,replace=$('patchReplace').value;
 clearPatchReview();
 if(!id)return out('Abre primero un proyecto.');
 if(!path)return out('Selecciona un archivo de texto.');
 if(!find)return out('Escribe el fragmento exacto que quieres cambiar.');
 const snaps=await V.snaps(id);if(!snaps.length)return out('Este proyecto todavía no tiene una versión.');
 const base=snaps.reduce((a,b)=>a.n>b.n?a:b),files=await V.read(base.id),original=files[path];
 if(!(original instanceof Uint8Array))return out('El archivo ya no está disponible en la última versión. Actualiza la lista.');
 const expectedHash=await V.sha(original);
 const prepared=await preparePatch(base,files,{baseVersionId:base.id,changes:[{path,expectedHash,operations:[{find,replace}]}]});
 showPreparedPatch({id,base,files,prepared});
});
$('patchAccept').onclick=guard(async()=>{
 const p=pendingPatch;if(!p)return out('No hay ninguna propuesta pendiente.');
 if(p.pid!==pid)return out('El proyecto cambió. Prepara de nuevo la propuesta.');
 const snaps=await V.snaps(pid),head=snaps.reduce((a,b)=>a.n>b.n?a:b);
 if(!head||head.id!==p.baseVersionId){clearPatchReview();return out('La versión del proyecto cambió desde la revisión. No se guardó nada; prepara de nuevo el cambio.')}
 const msg=prompt('Describe brevemente este cambio para el historial:','Cambio revisado con Raptor');if(msg===null)return;
 let repairResult;
 try{
  repairResult=await commitApprovedPatch({approved:true,projectId:pid,baseVersionId:p.baseVersionId,files:p.prepared.files,message:msg,vcs:V,analysis:projectAnalysis});
 }catch(e){clearPatchReview();out('No se guardó ningún cambio: la operación de guardado falló. No se creó una versión nueva. Detalle: '+(e?.message||'error'));return}
 const saved=repairResult.saved;
 if(!repairResult.verified){
  const e=repairResult.verificationError;clearPatchReview();V.log('warn','Versión #'+saved.n+' guardada, pero falló la verificación posterior: '+e.message);out('La versión #'+saved.n+' SÍ quedó guardada, pero Raptor no pudo completar la verificación posterior. No repitas el cambio. Revisa el historial y comprueba esta versión. Detalle: '+e.message);try{await renderWork()}catch(refreshError){V.log('warn','No se pudo refrescar la vista tras guardar la versión #'+saved.n+': '+refreshError.message)}return
 }
 const verified=repairResult.files;
 let proposalStatusWarning='';
 if(p.proposalId){try{await updateProposalStatus(p.proposalId,'applied','El usuario aceptó el diff; la nueva versión se guardó y su integridad fue comprobada. No se han ejecutado pruebas funcionales.')}catch(error){proposalStatusWarning=' No se pudo actualizar el estado de la propuesta: '+(error?.message||'error');V.log('warn','Versión guardada, pero no se actualizó el estado de la propuesta: '+(error?.message||'error'))}}
 let reanalysisMessage='Reanálisis local no completado.',postRepairReport=repairResult.report;
 if(postRepairReport)reanalysisMessage='Reanálisis estático compartido completado: '+postRepairReport.issues.length+' resultados para revisar.';
 else if(repairResult.reanalysisError)V.log('warn','No se pudo completar el reanálisis estático de la versión #'+saved.n+': '+repairResult.reanalysisError.message);
 let lessonSaved=true,lessonWarning='';
 try{const ext=p.path.split('.').pop().toLowerCase(),patchFingerprint=await V.sha(new TextEncoder().encode(JSON.stringify({baseVersionId:p.baseVersionId,files:p.prepared.summary.map(x=>({path:x.path,oldHash:x.oldHash,newHash:x.newHash,operations:x.operations}))}))),provenanceContext='baseVersionId='+p.baseVersionId+'; baseVersionNumber='+p.prepared.baseVersionNumber+'; resultVersionId='+saved.id+'; file='+p.path+'; patchFingerprint='+patchFingerprint;await saveLesson({scope:'project',projectId:pid,author:'raptor-generated',source:{type:'patch-accept',ref:saved.id,context:provenanceContext},title:'Cambio aprobado: '+p.path.slice(0,75),problem:'Se revisó y aceptó un cambio de texto en '+p.path+'.',observations:'El usuario autorizó el cambio. La versión nueva se guardó y su contenido fue leído y comparado con las huellas esperadas. '+reanalysisMessage,hypotheses:'El cambio puede resolver el problema que motivó la edición; el resultado funcional todavía debe comprobarse.',solution:'Se aplicó una sustitución exacta sobre una versión base identificada y se conservó el historial anterior.',tests:'Verificación de almacenamiento e integridad superada para la versión '+saved.id+'. '+reanalysisMessage+' No se ejecutaron pruebas funcionales del proyecto.',limitations:'La integridad de los archivos no demuestra que la aplicación o el juego funcione correctamente. Requiere pruebas funcionales.',references:['Versión base '+p.baseVersionId,'Versión resultante '+saved.id,'Archivo '+p.path,'Huella del parche '+patchFingerprint],tags:[ext,'patch','cambio-revisado'],status:'experimental',confidence:'moderate',testRun:{executed:false,result:'not-run',date:'',environment:'',evidence:'No se ejecutaron pruebas funcionales'},verificationBlocked:true,verificationReason:'Faltan pruebas funcionales del proyecto'})}catch(e){lessonSaved=false;lessonWarning=e?.message||'error desconocido';V.log('warn','Versión guardada, pero no se pudo registrar la lección: '+lessonWarning)}
 clearPatchReview();$('patchFind').value='';$('patchReplace').value='';
 const successMessage='Cambio aceptado. Versión #'+saved.n+' guardada y verificada; la versión anterior permanece intacta.'+sequenceRepairNote(saved)+'\n'+reanalysisMessage+proposalStatusWarning+(lessonSaved?'':'\nAviso: la lección experimental no se registró. Motivo: '+lessonWarning);
 out(successMessage);
 await acknowledgeSequenceRepair(saved);
 try{
  await renderWork();
 if(postRepairReport){const rows=['RAPTOR ENGINE · REANÁLISIS ESTÁTICO POSTERIOR AL CAMBIO','Versión guardada: #'+postRepairReport.version+' · '+postRepairReport.issues.length+' resultados.','','RESULTADOS ACTUALES'];for(const issue of postRepairReport.issues.slice(0,50))rows.push('['+issue.level.toUpperCase()+'] '+issue.path+(issue.line?':'+issue.line:'')+' — '+issue.code+': '+issue.detail);if(postRepairReport.issues.length>50)rows.push('… y '+(postRepairReport.issues.length-50)+' resultados más.');rows.push('','Este reanálisis comprueba señales estáticas. No ejecuta el proyecto ni demuestra que funcione correctamente.');$('analysisOut').textContent=rows.join('\\n');$('analysis').hidden=false;window.RaptorWorkspace?.activate('analysis')}
 }catch(refreshError){
  V.log('warn','La versión #'+saved.n+' se guardó y verificó, pero la vista no pudo actualizarse: '+(refreshError?.message||'error'));
  out(successMessage+'\nLa versión quedó guardada y verificada, pero no se pudo actualizar la vista. Reabre el proyecto para consultar su estado.');
 }
});
// ---- Forja: panel del Asistente sobre el flujo compartido (forge-flow.js), el mismo que usa el chat ----
function clearForgeReview(){forgeFlow.clear();$('forgeReview').hidden=true;$('forgeSource').textContent='';$('forgeMeta').textContent=''}
$('forgePrepare').onclick=guard(async()=>{
 clearForgeReview();
 if(!pid)return out('Abre primero un proyecto.');
 const proposal=await forgeFlow.prepare($('forgeInput').value);
 if(!proposal)return;
 $('forgeSource').textContent=proposal.text.length>6000?proposal.text.slice(0,6000)+'\n… (se muestran los primeros 6000 de '+proposal.text.length+' caracteres)':proposal.text;
 $('forgeMeta').textContent='Plantilla: '+proposal.templateName+' · Archivo nuevo: '+proposal.path+' · '+proposal.bytes+' bytes · '+(proposal.baseVersionNumber?'Versión base: #'+proposal.baseVersionNumber:'Proyecto sin versiones')+'. Aún no se ha guardado y el programa no se ha ejecutado.';
 $('forgeReview').hidden=false;$('forgeReview').scrollIntoView({block:'nearest'});
});
$('forgeReject').onclick=()=>{clearForgeReview();out('Propuesta de la Forja descartada. No se guardó ningún cambio.')};
$('forgeAccept').onclick=guard(async()=>{
 const result=await forgeFlow.accept({getMessage:d=>prompt('Describe brevemente esta creación para el historial:',d)});
 if(result.status==='cancelled')return out(result.message);
 if(result.status==='saved'||result.status==='saved-unverified'){
  clearForgeReview();
  if(result.status==='saved')$('forgeInput').value='';
  else V.log('warn','Versión #'+result.saved.n+' guardada desde la Forja, pero falló la verificación posterior: '+result.verificationError?.message);
  out(result.message);
  try{await acknowledgeSequenceRepair(result.saved);await renderWork()}catch(refreshError){V.log('warn','La versión #'+result.saved.n+' se guardó, pero la vista no pudo actualizarse: '+(refreshError?.message||'error'))}
  return;
 }
 if(result.status!=='other-project')clearForgeReview();
 out(result.message);
});
// ---- Chat de Raptor: herramientas reales conectadas al motor determinista (sin sistemas paralelos) ----
const nz=t=>String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''),newestSnap=l=>l.length?l.reduce((a,b)=>a.n>b.n?a:b):null;
const chatText=b=>{if(!(b instanceof Uint8Array)||b.length>1048576||b.subarray(0,Math.min(b.length,4096)).some(x=>x===0))return null;try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return null}};
const chatBusy=async fn=>{if(busy)throw Error('Espera un momento: hay otra operación en curso.');busy=true;try{return await fn()}finally{busy=false}};
function chatSwitch(id){if(pid!==id){backupTargetSid=null;projectAnalysis.clear();forgeFlow.clear();changeFlow.clear();clearPatchReview();clearForgeReview();pid=id;++seq}chatProjectId=id}
async function chatActivate(){const found=chatProjectId?(await V.summaries()).find(x=>x.id===chatProjectId):null;if(!found){chatProjectId=null;return null}chatSwitch(found.id);return{id:found.id,name:found.name}}
async function chatHead(){const p=await chatActivate();if(!p)throw Error('Primero abre un proyecto.');const head=newestSnap(await V.snaps(p.id));if(!head)throw Error('Este proyecto todavía no tiene una versión. Añade archivos en Proyectos y vuelve a intentarlo.');return{p,head}}
const chatTools={
 externalReady:raptorAI.externalReady===true,
 async activeProject(){const found=chatProjectId?(await V.summaries()).find(x=>x.id===chatProjectId):null;return found?{id:found.id,name:found.name}:null},
 async listProjects(){return(await V.summaries()).map(x=>({id:x.id,name:x.name,versions:x.versions,files:x.files}))},
 async openProject(query){
  if(busy)throw Error('Espera un momento: hay otra operación en curso.');
  const all=await V.summaries(),q=nz(query).trim();
  let hits=all.filter(x=>x.id===query);if(!hits.length)hits=all.filter(x=>nz(x.name).trim()===q);if(!hits.length)hits=all.filter(x=>nz(x.name).includes(q));
  if(!hits.length)throw Error('No encuentro ningún proyecto parecido a «'+query+'». Dime «mis proyectos» para ver la lista.');
  if(hits.length>1)throw Error('Hay varios proyectos parecidos: '+hits.map(x=>x.name).join(', ')+'. Sé más específico.');
  chatSwitch(hits[0].id);return{id:hits[0].id,name:hits[0].name};
 },
 analyze:()=>chatBusy(async()=>{
  const{p,head}=await chatHead();
  const{latest,report}=await projectAnalysis.request({projectId:p.id,expectedVersionId:head.id});
  const delivery=assessAnalysisDelivery(report);
  return{projectName:redactSecrets(p.name).value,versionNumber:latest.n,fileCount:report.fileCount,totalBytes:report.totalBytes,issueTotal:report.issues.length,delivery,satisfactory:delivery.status==='ready',
   issues:report.issues.slice(0,200).map(i=>({level:i.level,path:i.path,line:i.line,code:i.code,detail:i.detail,evidence:i.evidence})),limitations:report.limitations}
 }),
 // Lectura bajo demanda: la lista sale del árbol de la versión (rutas), sin cargar el contenido de ningún archivo.
 async listFilePaths(){const{p,head}=await chatHead();return{projectName:p.name,versionNumber:head.n,paths:(await V.readPaths(head.id)).sort((a,b)=>a.localeCompare(b,'es'))}},
 async readFile(path){
  const{head}=await chatHead(),names=await V.readPaths(head.id);
  if(typeof path!=='string'||!names.includes(path))throw Error('No encuentro el archivo «'+String(path).slice(0,100)+'» en la última versión. Dime «muestra los archivos» para ver la lista.');
  const bytes=await V.readOne(head.id,path),text=chatText(bytes);if(text===null)throw Error('«'+path+'» no es un texto UTF-8 o supera 1 MiB; no se puede mostrar.');
  return{path,size:bytes.length,text:text.slice(0,20000),truncated:text.length>20000};
 },
 async listVersions(){const{p}=await chatHead(),snaps=(await V.snaps(p.id)).reverse(),kinds=await Promise.all(snaps.map(V.kindOf));return{projectName:p.name,versions:snaps.slice(0,50).map((s,i)=>({id:s.id,n:s.n,msg:s.msg||'Sin descripción',ts:s.ts,kind:kinds[i]==='stable'?'estable':kinds[i]==='restore'?'restauración':'',isCurrent:i===0}))}},
 async prepareRestore(n){
  const{p,head}=await chatHead(),snaps=await V.snaps(p.id),target=snaps.find(x=>x.n===n);
  if(!target)throw Error('No existe la versión #'+n+'. Las versiones van de la #1 a la #'+head.n+'.');
  if(target.id===head.id)throw Error('La versión #'+n+' ya es la actual; no hay nada que restaurar.');
  return{id:target.id,projectId:p.id,n:target.n,msg:target.msg||'Sin descripción',ts:target.ts,headN:head.n,headId:head.id};
 },
 confirmRestore:target=>chatBusy(async()=>{
  const p=await chatActivate();if(!p||p.id!==target.projectId)throw Error('El proyecto cambió. Pide de nuevo la restauración.');
  const head=newestSnap(await V.snaps(p.id));if(!head||head.id!==target.headId)throw Error('La versión del proyecto cambió desde que pediste la restauración. No se cambió nada; vuelve a pedirla.');
  const restored=await V.restore(p.id,target.id);
  try{await acknowledgeSequenceRepair(restored)}catch(e){V.log('warn','No se pudo registrar el aviso de reparación: '+(e?.message||'error'))}
  return{message:'Listo: se volvió a la versión #'+target.n+' y se comprobó que quedó bien. El estado anterior quedó guardado como punto de restauración.'+sequenceRepairNote(restored)};
 }),
 prepareCreation:text=>chatBusy(async()=>{const p=await chatActivate();if(!p)throw Error('Primero abre un proyecto.');return forgeFlow.prepare(text)}),
 acceptCreation:()=>chatBusy(async()=>{await chatActivate();const r=await forgeFlow.accept({getMessage:d=>d});if(r.saved){try{await acknowledgeSequenceRepair(r.saved)}catch(e){V.log('warn','No se pudo registrar el aviso de reparación: '+(e?.message||'error'))}}return r}),
 rejectCreation:()=>forgeFlow.reject(),
 prepareChange:args=>chatBusy(async()=>{const p=await chatActivate();if(!p)throw Error('Primero abre un proyecto.');return changeFlow.prepareChange(args)}),
 acceptChange:()=>chatBusy(async()=>{await chatActivate();const r=await changeFlow.accept({getMessage:d=>d});if(r.saved){try{await acknowledgeSequenceRepair(r.saved)}catch(e){V.log('warn','No se pudo registrar el aviso de reparación: '+(e?.message||'error'))}}return r}),
 rejectChange:()=>changeFlow.reject(),
 async openClassic(section){if(section!=='projects')throw Error('Destino de navegación no reconocido.');await goHome()}
};
chatController=initChat({engine:createChatEngine(chatTools),getActiveProject:chatTools.activeProject,onNavigate:t=>{if(t==='chat'){if(currentView!=='chat')history.pushState({v:'chat'},'');show('chat')}else if(t==='projects')void goHome();else if(t==='work'){if(pid){if(currentView!=='work')history.pushState({v:'work',id:pid},'');show('work');window.RaptorWorkspace?.activate('files')}else{void goHome().then(()=>out('Abre un proyecto para entrar en su espacio de trabajo.'))}}else if(t==='history'){if(pid){if(currentView!=='work')history.pushState({v:'work',id:pid},'');show('work');window.RaptorWorkspace?.activate('history')}else{void goHome().then(()=>out('El historial de versiones está dentro de cada proyecto. Abre uno para consultarlo.'))}}else if(t==='settings')$('settingsOpen').click();else if(t==='logs')$('logsOpen').click();else if(t==='tools'){if(currentView!=='tools')history.pushState({v:'tools'},'');show('tools')}}});
document.addEventListener('raptor-legacy-imported',event=>{if(event.detail?.projectId===pid&&currentView==='work')void renderWork().then(()=>out(event.detail.duplicateImport?'Esta copia ya estaba migrada. No se añadieron duplicados.':'Migración completada: '+event.detail.filesAdded+' archivo(s) y '+event.detail.lessonsAdded+' lección(es) experimental(es).'))});
async function refreshPatchFiles(id=pid,generation=seq){
 const sel=$('patchFile');
 if(!id){if(pid!==id||seq!==generation)return false;sel.replaceChildren(new Option('Abre un proyecto primero',''));return true}
 const snaps=await V.snaps(id);if(pid!==id||seq!==generation)return false;
 if(!snaps.length){sel.replaceChildren(new Option('Añade archivos primero',''));return true}
 const latest=snaps.reduce((a,b)=>a.n>b.n?a:b),files=await V.read(latest.id);if(pid!==id||seq!==generation)return false;
 const options=[new Option('Selecciona un archivo de texto','')];
 for(const path of Object.keys(files).sort()){
  const bytes=files[path];if(bytes.length>524288||bytes.subarray(0,Math.min(bytes.length,4096)).some(x=>x===0))continue;
  try{new TextDecoder('utf-8',{fatal:true}).decode(bytes);options.push(new Option(path,path))}catch{}
 }
 if(pid!==id||seq!==generation)return false;sel.replaceChildren(...options);return true
}
$('browse').onclick=guard(async()=>{const id=pid;if(!id)return out('Abre primero un proyecto.');const snaps=await V.snaps(id);if(!snaps.length)return out('Este proyecto todavía no tiene una versión.');const latest=snaps.reduce((a,b)=>a.n>b.n?a:b),files=await V.read(latest.id),list=$('fileList');list.replaceChildren();$('fileContent').textContent='Selecciona un archivo para consultarlo.';for(const path of Object.keys(files).sort()){const bytes=files[path],info=classifyFile(path),b=D('button','sm',path+' · '+info.type+' · '+formatBytes(bytes.length));b.onclick=()=>{const binary=bytes.subarray(0,Math.min(bytes.length,4096)).some(x=>x===0);if(binary){$('fileContent').textContent='Archivo binario: '+path+'\nTipo: '+info.type+'\nTamaño: '+formatBytes(bytes.length)+'\nLa vista previa de este tipo de archivo todavía no está implementada.';return}if(bytes.length>524288){$('fileContent').textContent='Archivo de texto demasiado grande para mostrarlo aquí ('+formatBytes(bytes.length)+'). El archivo original permanece intacto.';return}const text=new TextDecoder('utf-8',{fatal:false}).decode(bytes);$('fileContent').textContent='ARCHIVO: '+path+'\nTIPO: '+info.type+' · '+formatBytes(bytes.length)+'\n\n'+text};list.append(b)}$('fileBrowser').hidden=false;$('fileBrowser').scrollIntoView({block:'nearest'});});
$('analysisCancel').onclick=()=>{projectAnalysis.cancel()};
$('analyze').onclick=guard(async()=>{
 const id=pid,generation=seq;if(!id)return out('Abre primero un proyecto.');
 const snaps=await V.snaps(id);if(!snaps.length)return out('Este proyecto todavía no tiene una versión. Añade archivos y vuelve a intentarlo.');
 const latest=snaps.reduce((a,b)=>a.n>b.n?a:b),panel=$('analysis'),output=$('analysisOut');
 if(pid!==id||seq!==generation)return;
 const heading=panel.querySelector('h3'),cancel=D('button','sm','Cancelar propuestas');let taskType='local-analysis',proposalTaskId=null;
  cancel.hidden=true;cancel.disabled=true;
  cancel.onclick=()=>{
   if(taskType==='proposal-generation'&&proposalTaskId&&raptorAI.cancelTask(proposalTaskId)){cancel.disabled=true;cancel.textContent='Cancelando…';output.textContent='Se solicitó cancelar la generación de propuestas. Los archivos del proyecto permanecen intactos.'}
  };
  heading.after(cancel);panel.hidden=false;output.textContent='Raptor está comprobando si ya existe un análisis vigente para la versión #'+latest.n+'…';panel.scrollIntoView({block:'nearest'});
 try{
  const result=await projectAnalysis.request({projectId:id,expectedVersionId:latest.id}),r=result.report;
  if(pid!==id||seq!==generation)return;
  if(!(await projectAnalysis.isCurrent(id,latest.id))){output.textContent='El proyecto cambió mientras se mostraba el análisis. El resultado se descartó. Ejecuta el análisis de nuevo.';return}
  await V.log('info','análisis estático compartido: proyecto '+id+' · versión '+latest.id+' · #'+latest.n+' · '+r.issues.length+' resultados');
  const delivery=assessAnalysisDelivery(r);
  analysisExportState={projectId:id,versionId:latest.id,versionNumber:latest.n,projectName:result.projectName||$('wname')?.textContent||'Proyecto',report:r,delivery};
  $('analysisDeliveryStatus').textContent='Estado operativo: '+delivery.label+'. '+delivery.reason;
  $('analysisExport').disabled=delivery.status!=='ready';
  $('analysisExport').textContent=delivery.status==='ready'?'Descargar informe JSON':'Exportación satisfactoria bloqueada';
  const rows=['RAPTOR ENGINE · ANÁLISIS LOCAL','Versión analizada: #'+r.version+(r.message?' · '+r.message:''),'Archivos: '+r.fileCount+' · '+formatBytes(r.totalBytes),'','COBERTURA DEL ANÁLISIS','Texto analizado: '+r.textCount,'Binarios omitidos: '+r.binaryCount,'Textos mayores de 1 MiB omitidos: '+r.skippedLargeCount,'Codificación UTF-8 inválida: '+r.invalidEncodingCount,'Formatos no reconocidos: '+r.unknownCount+' (sin reglas específicas del formato).'];
  const omitted=r.items.filter(f=>f.analysisStatus!=='analyzed');
  if(omitted.length){rows.push('','ARCHIVOS NO INSPECCIONADOS');for(const f of omitted.slice(0,30))rows.push('• '+f.path+' — '+analysisStatusLabel(f.analysisStatus));if(omitted.length>30)rows.push('… y '+(omitted.length-30)+' archivos omitidos más')}
  rows.push('','TIPOS DE ARCHIVO');for(const [k,v] of Object.entries(r.byType).sort((a,b)=>b[1]-a[1]))rows.push('• '+k+': '+v);
  rows.push('','ARCHIVOS MÁS GRANDES');for(const f of r.largest)rows.push('• '+f.path+' — '+formatBytes(f.size));
  rows.push('','PUNTOS PARA REVISAR: '+r.issues.length);for(const x of r.issues.slice(0,60))rows.push('['+x.level.toUpperCase()+'] '+x.path+(x.line?':'+x.line:'')+' — '+x.code+': '+x.detail);if(r.issues.length>60)rows.push('… y '+(r.issues.length-60)+' resultados más (no mostrados)');
  rows.push('','LÍMITES');for(const x of r.limitations)rows.push('• '+x);
  output.textContent=rows.join('\n');
  if($('analysisProposals')?.checked){
   if(!learningPanelController?.generateProposals){out('El análisis terminó, pero el módulo de propuestas no está disponible. No se repitió el análisis.');return}
   cancel.disabled=true;output.textContent+='\n\nPreparando los archivos de la versión analizada para generar propuestas…';
   const files=await projectAnalysis.readFiles(id,latest.id);
   if(pid!==id||seq!==generation||!(await projectAnalysis.isCurrent(id,latest.id)))throw Error('El proyecto cambió antes de preparar las propuestas. No se utilizaron archivos obsoletos.');
   taskType='proposal-generation';cancel.hidden=false;cancel.textContent='Cancelar propuestas';cancel.disabled=false;
   await raptorAI.executeTask({type:'proposal-generation',onTaskCreated:task=>{proposalTaskId=task.id},run:({signal})=>learningPanelController.generateProposals({report:r,files,latest,signal,isCurrent:()=>projectAnalysis.isCurrent(id,latest.id)})});
  }
 }catch(error){
  const cancelled=error?.message==='Tarea cancelada'||/análisis cancelado|invalidó|invalidado/i.test(error?.message||'');
  if(cancelled){output.textContent=taskType==='proposal-generation'?'Generación de propuestas cancelada. Las propuestas ya terminadas se conservan; no se modificó ningún archivo del proyecto.':'Análisis cancelado o invalidado. No se guardó ni modificó ningún archivo.';return}
  if(/proyecto cambió|versión del proyecto cambió|obsoleto/i.test(error?.message||'')){output.textContent=error.message;return}
  throw error;
 }finally{cancel.remove()}
});
$('analysisExport').onclick=guard(async()=>{
 const current=analysisExportState;
 if(!current)throw Error('No hay un informe vigente para exportar.');
 const delivery=assertAnalysisDeliverable(current.report);
 if(pid!==current.projectId||!(await projectAnalysis.isCurrent(current.projectId,current.versionId)))throw Error('La versión del proyecto cambió. El informe quedó invalidado y no se exportó.');
 const payload={
  schema:'kriven-codecheck-report/v1',
  generatedAt:new Date().toISOString(),
  projectName:redactSecrets(current.projectName).value,
  versionNumber:current.versionNumber,
  delivery,
  report:current.report
 };
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
 dl(blob,'kriven-codecheck-informe-v'+current.versionNumber+'.json');
 out('Informe JSON exportado. Estado: '+delivery.label+'.');
});
$('cmp').onclick=guard(async()=>{const ids=[...document.querySelectorAll('#ls input:checked')].map(x=>x.value);if(ids.length!==2)return out('Marca exactamente 2 versiones en la lista (casilla «Elegir para comparar»).');
 const l=await V.snaps(pid),[a,b]=ids.map(i=>l.find(s=>s.id===i)).sort((x,y)=>x.n-y.n),d=V.diff(a,b);await V.log('info',`comparación de versiones: proyecto ${pid} · #${a.n} → #${b.n}`);let t=`#${a.n} → #${b.n}\nAñadidos: ${d.added}\nEliminados: ${d.removed}\nModificados: ${d.modified}\n`;
 const fa=await V.read(a.id),fb=await V.read(b.id),D=new TextDecoder();for(const p of d.modified){let x;try{x=V.lineDiff(D.decode(fa[p]),D.decode(fb[p]))}catch{}t+=`\n== ${p} ==\n`+(x?x.slice(0,200).join('\n'):'(binario o muy grande: sin diff de líneas)')}out(t)});
$('healthRunNow').onclick=()=>void runDiagnostic(true);
$('tt').onclick=()=>void runDiagnostic(true,{showReport:true});
$('cp').onclick=guard(async()=>{const report=$('selftestOut').textContent;if(!report)return out('Primero ejecuta el autodiagnóstico.');await navigator.clipboard.writeText(report);out('✔ Informe de autodiagnóstico copiado. Ya puedes pegarlo en el chat.')});
$('lg').onclick=guard(()=>showActivityLog({detailed:true}));
if('serviceWorker'in navigator){
 let hasController=Boolean(navigator.serviceWorker.controller);
 const showWaiting=worker=>{
  const box=$('up');box.className='info';
  const b=D('button','sm','Actualizar ahora');b.onclick=()=>worker.postMessage({type:'SKIP_WAITING'});
  box.replaceChildren(document.createTextNode('Hay una actualización lista. '),b)
 };
 const showReloadReady=()=>{
  const box=$('up');box.className='info';
  const b=D('button','sm','Recargar ahora');b.onclick=requestTabReload;
  box.replaceChildren(document.createTextNode('Raptor se ha actualizado. Recarga esta pestaña cuando termines. '),b)
 };
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
  if(!hasController){hasController=true;return}
  showReloadReady()
 });
 navigator.serviceWorker.register('sw.js').then(reg=>{
  if(navigator.serviceWorker.controller)hasController=true;
  if(reg.waiting&&hasController)showWaiting(reg.waiting);
  let watchedWorker=null;
  const watchInstalling=()=>{
   const w=reg.installing;if(!w||w===watchedWorker)return;
   watchedWorker=w;
   let reachedInstalled=false;
   const updateState=()=>{
    if(w.state==='installed'){
     reachedInstalled=true;
     if(navigator.serviceWorker.controller)showWaiting(w)
    }
    if(w.state==='redundant'&&!reachedInstalled){
     if(reg.waiting&&hasController){showWaiting(reg.waiting);return}
     const box=$('up');box.className='warn';
     box.textContent=hasController
      ?'La actualización falló al instalarse; sigue activa la versión anterior.'
      :'No se pudo preparar el funcionamiento sin conexión (falló la primera instalación). La app funciona, pero sin modo offline; se reintentará al reabrir.'
    }
   };
   w.addEventListener('statechange',updateState);
   updateState()
  };
  reg.addEventListener('updatefound',watchInstalling);
  watchInstalling();
  const chk=()=>reg.update().catch(()=>{});
  addEventListener('online',chk);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)chk()});
  chk()
 }).catch(e=>V.log('error','SW: '+e.message))
}
// V.recover().then: ancla histórica usada por las pruebas del ciclo de vida del Service Worker.
V.recoverDetailed().then(async report=>{if(report.confirmed||report.interrupted){const parts=[];if(report.confirmed)parts.push(report.confirmed+' importación(es) de GitHub confirmada(s) como completada(s)');if(report.interrupted)parts.push(report.interrupted+' operación(es) marcada(s) como interrumpida(s), sin modificar archivos');out('Revisión de operaciones al iniciar: '+parts.join(' · ')+'. Consulta el «Registro de actividad» para ver los detalles.')}const pending=await V.pendingSequenceRepairs();if(pending.length){const notes=pending.map(r=>{const base='Raptor corrigió el contador de versiones de '+r.previousSeq+' a '+r.repairedSeq+' usando el historial existente.';return r.st==='reverted'?base+' El guardado posterior falló y el contador anterior fue restaurado.':r.st==='applied'?base+' La operación que originó la reparación no llegó a confirmarse; el contador quedó corregido. Revisa el historial antes de continuar.':base+' La corrección quedó guardada en la versión '+(r.committedVersionId||'confirmada')+'.'});out('Resultado de reparaciones pendientes:\n'+notes.join('\n'));await Promise.all(pending.map(r=>V.markSequenceRepairReported(r.k).catch(e=>V.log('warn','no se pudo registrar el aviso de reparación pendiente: '+(e?.message||'error')))))}}).catch(e=>{out('No se pudo comprobar el registro de operaciones. No se ha realizado ninguna reparación automática. Detalle: '+(e?.message||'error desconocido'));V.log('error','revisión de operaciones: '+(e?.message||'error'))}).then(()=>ensureInitialLessons().catch(e=>V.log('warn','Lección inicial no guardada: '+e.message))).then(()=>renderHome()).then(status).then(scheduleAutomaticDiagnostic).catch(e=>out('No se pudo abrir la base de datos: '+e.message));
