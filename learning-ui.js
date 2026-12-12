// Interfaz ligera del aprendizaje supervisado. No ejecuta código ni escribe archivos del proyecto.
import * as V from './vcs.js';
import { saveLesson,listLessons,updateLessonState,listProposals,proposeFromIssue,updateProposalStatus } from './learning.js';

const el=(tag,cls='',value='')=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n};
const field=(parent,labelText,control)=>{const wrap=el('label','learning-field');wrap.append(el('span','',labelText),control);parent.append(wrap);return control};
const select=(items)=>{const s=el('select');for(const [value,label] of items){const o=el('option','',label);o.value=value;s.append(o)}return s};
const button=(label,fn,cls='sm')=>{const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b};
const note=(parent,message,kind='hint')=>parent.append(el('p',kind,message));

export function buildSafeDebuggerPatch(source,line){
 if(typeof source!=='string'||source.length>1024*1024||!Number.isSafeInteger(line)||line<1)return null;
 const lines=source.split(/\r\n|\n|\r/);
 if(line>lines.length)return null;
 const target=lines[line-1];
 if(!/^\s*debugger\s*;?\s*$/.test(target))return null;
 const newline=source.match(/\r\n|\n|\r/)?.[0]||'';
 const find=target+(line<lines.length?newline:'');
 if(!find.trim())return null;
 let occurrences=0;for(let at=source.indexOf(find);at>=0;at=source.indexOf(find,at+1))occurrences++;
 if(occurrences!==1)return null;
 return {find,replace:''};
}
const automaticChangeForProposal=async proposal=>{
 const hint=proposal?.patchHint;
 if(hint?.code!=='Depuración'||typeof hint.path!=='string'||!Number.isSafeInteger(hint.line)||hint.line<1)return null;
 const snaps=await V.snaps(proposal.projectId),base=snaps.reduce((a,b)=>!a||b.n>a.n?b:a,null);
 if(!base||base.id!==proposal.sourceVersionId)return null;
 const files=await V.read(base.id),bytes=files[hint.path];
 if(!(bytes instanceof Uint8Array)||bytes.length>1024*1024||bytes.some(x=>x===0))return null;
 let source;try{source=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return null}
 const operation=buildSafeDebuggerPatch(source,hint.line);
 if(!operation)return null;
 return {baseVersionId:base.id,changes:[{path:hint.path,expectedHash:await V.sha(bytes),operations:[operation]}]};
};
const sourceContextForIssue=(issue,files)=>{
 if(!issue||typeof issue.path!=='string'||!Number.isSafeInteger(issue.line)||issue.line<1)return '';
 const bytes=files?.[issue.path];
 if(!(bytes instanceof Uint8Array)||bytes.length>1024*1024||bytes.subarray(0,Math.min(bytes.length,4096)).some(x=>x===0))return '';
 try{
  const source=new TextDecoder('utf-8',{fatal:true}).decode(bytes),lines=source.split(/\r?\n/);
  if(issue.line>lines.length)return '';
  const start=Math.max(1,issue.line-3),end=Math.min(lines.length,issue.line+3);
  return lines.slice(start-1,end).map((value,index)=>{
   const number=start+index,prefix=number===issue.line?'> ':'  ';
   return prefix+String(number).padStart(5,' ')+' | '+value;
  }).join('\n').slice(0,1800);
 }catch{return ''}
};
// Construye el contexto externo únicamente desde campos de una propuesta ya analizada.
export function buildExternalContextFromProposal(proposal={}){
 const list=value=>Array.isArray(value)?value.filter(x=>typeof x==='string').slice(0,6).join('\n'):typeof value==='string'?value:'';
 const lessonRows=value=>Array.isArray(value)?value.slice(0,5).map(item=>({title:item?.title,status:item?.status,limitations:item?.limitations})):[];
 const allowedIssueCodes=new Set(['JSON inválido','Eval','Depuración','Llaves CSS','Evento HTML','Conexión externa','Pendiente']);
 const issueCode=allowedIssueCodes.has(proposal?.patchHint?.code)?proposal.patchHint.code:'';
 return {
  issueSummary:issueCode?'El análisis local detectó la categoría «'+issueCode+'».':'Se solicita revisar una señal del análisis local.',
  evidence:'La señal procede de un análisis estático; no demuestra por sí sola que exista un defecto. No se incluye código fuente ni ubicación del archivo.',
  hypotheses:list(proposal.hypotheses)||proposal.cause||'',alternatives:list(proposal.alternatives),recommendation:proposal.recommendation||'',risks:proposal.risks||'',tests:proposal.tests||'',relatedLessons:lessonRows(proposal.relatedLessons),historicalLessons:lessonRows(proposal.historicalLessons)
 };
}

const authorName={raptor:'Raptor (registro anterior)', 'raptor-generated':'Generada por Raptor',user:'Usuario', 'user-reported':'Usuario (declaración manual)',imported:'Importada',unknown:'Desconocida'};
const sourceName={manual:'Registro manual','manual-test':'Prueba manual', 'patch-accept':'Cambio aceptado en Raptor',seed:'Lección inicial',import:'Importación',legacy:'Registro anterior',unknown:'Sin clasificar'};
const verifierName={user:'Verificada por el usuario (Raptor no ejecutó las pruebas).','external-tool':'Verificada con evidencia de una herramienta externa (no ejecutada por Raptor).',raptor:'Verificada por Raptor',unknown:'Verificación histórica: no consta quién la realizó.'};
const stateName={experimental:'Experimental',verified:'Verificada',failed:'Fallida',superseded:'Sustituida',proposed:'Propuesta','approved-for-preparation':'Autorizada para preparar',rejected:'Rechazada',prepared:'Cambio preparado',applied:'Cambio guardado',validated:'Validada'};

export async function initLearningPanel({projectId,versionId,onPreparePatch,intelligence}={}){
 const root=document.getElementById('learningPanel');if(!root)return;
 root.replaceChildren();
 const head=el('div','learning-head');head.append(el('h3','','Aprendizaje de Raptor'),el('p','hint','Razonamiento local coordinado por el núcleo de Raptor. La colaboración externa, si está configurada, requiere revisar y autorizar cada envío. Ninguna respuesta externa modifica el proyecto.'));root.append(head);
 const transitions=el('details','learning-transitions');transitions.append(el('summary','','Reglas de estados de propuestas'));
 transitions.append(el('p','','Propuesta → Autorizada para preparar o Rechazada.'));
 transitions.append(el('p','','Autorizada para preparar → Cambio preparado o Rechazada.'));
 transitions.append(el('p','','Cambio preparado → Validada o Fallida.'));
 transitions.append(el('p','','Validada, Rechazada y Fallida son estados finales. Autorizar preparar no aplica cambios al proyecto.'));
 root.append(transitions);
 const actions=el('div','learning-actions');
 const form=el('form','learning-form');form.hidden=true;
 const lessons=el('section','learning-results');lessons.id='learningLessons';
 const proposals=el('section','learning-results');proposals.id='learningProposals';
 const addBtn=button('Registrar experiencia',async()=>{form.hidden=!form.hidden;if(!form.hidden)await refreshSupersedesOptions()},'big');
 const listBtn=button('Consultar lecciones',()=>showLessons(),'big');
 actions.append(addBtn,listBtn);root.append(actions);
 const scope=field(form,'Dónde debe servir este conocimiento',select([['project','Solo este proyecto'],['reusable','Conocimiento técnico reutilizable']]));
 const sourceType=field(form,'Origen de esta experiencia',select([['manual','Registro manual'],['manual-test','Prueba manual en dispositivo'],['import','Importación']]));
 const sourceRef=field(form,'Referencia de origen',el('input'));sourceRef.placeholder='Ej.: selftest_2026-12-07T19:27:48.425Z';
 const sourceContext=field(form,'Contexto de procedencia',el('textarea'));sourceContext.rows=2;
 const supersedes=field(form,'Lección anterior que esta experiencia sustituye (opcional)',select([['','No sustituye ninguna'] ]));
 const title=field(form,'Título',el('input'));title.maxLength=120;title.required=true;title.placeholder='Ej.: Evitar una restauración con datos incompletos';
 const problem=field(form,'Problema o pregunta',el('textarea'));problem.rows=2;
 const observations=field(form,'Qué observamos (hechos)',el('textarea'));observations.rows=3;
 const hypotheses=field(form,'Posibles causas (hipótesis)',el('textarea'));hypotheses.rows=3;
 const solution=field(form,'Solución o aprendizaje',el('textarea'));solution.rows=3;
 const tests=field(form,'Pruebas realizadas y resultados',el('textarea'));tests.rows=3;
 const testResult=field(form,'Resultado de una ejecución real',select([['not-run','No ejecutadas todavía'],['passed','Ejecutadas y superadas'],['failed','Ejecutadas y fallidas']]));
 const testDate=field(form,'Fecha de ejecución (si se ejecutaron)',el('input'));testDate.type='date';
 const testEnvironment=field(form,'Entorno de prueba (dispositivo, navegador, versión)',el('input'));testEnvironment.placeholder='Ej.: Samsung A05 · Chrome · versión...';
 const testEvidence=field(form,'Evidencia del resultado (informe, referencia o descripción verificable)',el('textarea'));testEvidence.rows=2;
 const limitations=field(form,'Límites y dudas pendientes',el('textarea'));limitations.rows=2;
 const status=field(form,'Estado',select([['experimental','Experimental'],['verified','Verificada (requiere pruebas documentadas)'],['failed','Fallida']]));
 note(form,'Si marcas «Verificada», Raptor registra que tú aportaste la verificación. Raptor no ejecuta las pruebas funcionales del proyecto.','hint');
 const confidence=field(form,'Confianza',select([['low','Baja'],['moderate','Moderada'],['high','Alta']]));
 const tags=field(form,'Etiquetas para encontrar esta lección después (separadas por comas)',el('input'));tags.placeholder='Ej.: eval, js, seguridad';
 const references=field(form,'Fuentes o referencias (una por línea)',el('textarea'));references.rows=2;
 const refreshSupersedesOptions=async()=>{const rows=await listLessons(projectId),previous=supersedes.value;supersedes.replaceChildren(new Option('No sustituye ninguna',''));for(const x of rows){if(!['experimental','verified','failed'].includes(x.status))continue;if(x.scope==='reusable'&&scope.value!=='reusable')continue;const o=new Option(x.title+' · '+(stateName[x.status]||x.status),x.id);supersedes.add(o)}if([...supersedes.options].some(o=>o.value===previous))supersedes.value=previous};
 scope.addEventListener('change',()=>refreshSupersedesOptions());
 const save=el('button','big primary','Guardar experiencia');save.type='submit';
 const cancel=button('Cancelar',()=>{form.reset();form.hidden=true},'big');
 form.append(save,cancel);form.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;try{
  const saved=await saveLesson({scope:scope.value,projectId,author:sourceType.value==='manual-test'?'user-reported':'user',source:{type:sourceType.value,ref:sourceRef.value||'registro manual',context:sourceContext.value||'Experiencia registrada manualmente por el usuario'},title:title.value,problem:problem.value,observations:observations.value,hypotheses:hypotheses.value,solution:solution.value,tests:tests.value,limitations:limitations.value,status:status.value,confidence:confidence.value,testRun:{executed:testResult.value!=='not-run',result:testResult.value,date:testDate.value,environment:testEnvironment.value,evidence:testEvidence.value},tags:tags.value.split(',').map(x=>x.trim()).filter(Boolean),references:references.value.split('\n').map(x=>x.trim()).filter(Boolean)});
  let supersedeWarning='';if(supersedes.value){try{await updateLessonState(supersedes.value,'superseded','',saved.id)}catch(x){supersedeWarning=' La experiencia nueva quedó guardada, pero no se pudo sustituir la lección anterior: '+x.message}}
  form.reset();form.hidden=true;await showLessons();note(root,'Experiencia guardada en la memoria local de Raptor.'+supersedeWarning,supersedeWarning?'warn':'learning-success');
 }catch(x){note(form,x.message,'warn')}finally{save.disabled=false}});
 root.append(form,lessons,proposals);
 const collaboration=el('section','learning-collaboration');collaboration.hidden=true;
 collaboration.append(el('h4','','Revisión antes de colaborar con un proveedor externo'));
 collaboration.append(el('p','hint','Raptor prepara una consulta limitada. Revisa el contenido antes de autorizar cualquier envío. Esta vista previa no se guarda en la memoria del proyecto.'));
 const collaborationQuestion=field(collaboration,'Pregunta para el colaborador',el('textarea'));collaborationQuestion.rows=3;collaborationQuestion.maxLength=6000;
 const collaborationTask=field(collaboration,'Tipo de consulta',select([['analysis','Análisis técnico'],['code','Revisión de código'],['general','Consulta general']]));
 const collaborationMode=field(collaboration,'Modo de consulta',select([['simple','Simple · un proveedor, sin respaldo'],['advanced','Avanzado · elegir proveedores de respaldo']]));
 const providerNames={deepseek:'DeepSeek',claude:'Claude',openai:'OpenAI'};
 const primaryProvider=field(collaboration,'Proveedor principal',select([]));
 const fallbackArea=el('div','learning-fallback-options');
 fallbackArea.append(el('strong','','Marca los proveedores de respaldo en el orden en que quieras intentarlos'));
 let fallbackSelectionOrder=[],selectedProposal=null,preparedConsultation=null;
 const availableProviders=()=>{try{return intelligence?.providerRoute?.(collaborationTask.value)||[]}catch{return []}};
 const refreshProviderChoices=()=>{
  const route=availableProviders(),previous=primaryProvider.value;
  primaryProvider.replaceChildren(...route.map(name=>{const option=el('option','',providerNames[name]||name);option.value=name;return option}));
  primaryProvider.value=route.includes(previous)?previous:(route[0]||'');
  fallbackSelectionOrder=[];
  fallbackArea.replaceChildren(el('strong','','Marca los proveedores de respaldo en el orden en que quieras intentarlos'));
  for(const name of route){
   if(name===primaryProvider.value)continue;
   const label=el('label','learning-fallback-option'),check=el('input');
   check.type='checkbox';check.value=name;
   label.append(check,document.createTextNode(' '+(providerNames[name]||name)));
   fallbackArea.append(label);
   check.addEventListener('change',()=>{fallbackSelectionOrder=check.checked?[...fallbackSelectionOrder.filter(value=>value!==name),name]:fallbackSelectionOrder.filter(value=>value!==name);invalidatePreview()});
  }
  fallbackArea.hidden=collaborationMode.value!=='advanced';
 };
 const selectedProviderRoute=()=>{
  const route=availableProviders(),primary=primaryProvider.value;
  if(!route.includes(primary))return [];
  if(collaborationMode.value==='simple')return [primary];
  return [primary,...fallbackSelectionOrder.filter(name=>route.includes(name)&&name!==primary&&[...fallbackArea.querySelectorAll('input:checked')].some(input=>input.value===name))];
 };
 const previewButton=button('Preparar vista previa',()=>preparePreview(selectedProposal),'big primary');
 const previewArea=el('section','learning-collaboration-preview');previewArea.hidden=true;
 const previewSummary=el('div','learning-collaboration-data');previewSummary.setAttribute('aria-label','Contenido exacto de la consulta');
 const previewFieldNames={issueSummary:'Resumen del problema',evidence:'Evidencia',hypotheses:'Hipótesis',alternatives:'Alternativas',recommendation:'Recomendación',risks:'Riesgos y límites',tests:'Pruebas propuestas',relatedLessons:'Lecciones relacionadas',historicalLessons:'Experiencias anteriores relevantes'};
 const renderPreviewValue=value=>{
  if(Array.isArray(value))return value.map(item=>typeof item==='object'&&item?Object.entries(item).map(([key,text])=>key+': '+String(text||'')).join(' · '):String(item)).join('\\n');
  return typeof value==='string'?value:String(value??'');
 };
 const renderConsultationPreview=preview=>{
  previewSummary.replaceChildren();
  previewSummary.append(el('strong','','Esto es lo que Raptor enviaría'));
  const question=el('section','learning-preview-block');
  question.append(el('h5','','Tu pregunta'),el('p','',preview.question||''));
  previewSummary.append(question);
  const destinations=el('section','learning-preview-block');
  destinations.append(el('h5','','Proveedores que podrían recibir la consulta'));
  const providers=Array.isArray(preview.providers)?preview.providers:[];
  destinations.append(el('p','',providers.length?providers.map((name,index)=>(index+1)+'. '+({deepseek:'DeepSeek',claude:'Claude',openai:'OpenAI'}[name]||name)).join(' → '):'Ningún proveedor habilitado para esta tarea.'));
  destinations.append(el('p','hint',providers.length===1?'Modo simple: solo se autoriza este proveedor; no habrá respaldo automático.':'Modo avanzado: la autorización cubre esta lista y este orden de respaldo. Raptor no probará otros proveedores.'));
  previewSummary.append(destinations);
  const context=el('section','learning-preview-block');
  context.append(el('h5','','Información seleccionada'));
  const entries=Object.entries(preview.context||{});
  if(!entries.length)context.append(el('p','hint','No se incluirá contexto adicional del proyecto.'));
  for(const [key,value] of entries){
   const item=el('div','learning-preview-item');
   item.append(el('strong','',previewFieldNames[key]||key),el('p','',renderPreviewValue(value)));
   context.append(item);
  }
  previewSummary.append(context);
 };
 const previewIncluded=el('p','hint');const previewOmitted=el('p','hint');
 const excluded=el('p','hint','No se incluyen archivos completos, código fuente, rutas, identificadores del proyecto, registros internos, credenciales ni la memoria completa.');
 const approvalLabel=el('label','learning-consent');const approval=el('input');approval.type='checkbox';
 approvalLabel.append(approval,document.createTextNode(' He revisado el contenido y autorizo expresamente el envío de esta consulta.'));
 const sendButton=button('Enviar consulta autorizada',()=>sendConsultation(),'big primary');sendButton.disabled=true;
 const cancelTaskButton=button('Cancelar consulta en curso',()=>cancelActiveTask(),'big');cancelTaskButton.id='learningCancelTask';cancelTaskButton.hidden=true;
 const gatewayStatus=el('p','learning-task-status',intelligence?.externalReady?'La pasarela está disponible. El envío requiere tu autorización explícita.':'Envío bloqueado: la pasarela segura todavía no está configurada. No se enviará información.');
 gatewayStatus.setAttribute('aria-live','polite');gatewayStatus.setAttribute('role','status');
 let activeTaskId=null,consultationRunning=false;
 const resultArea=el('pre','learning-collaboration-result');resultArea.hidden=true;
 approval.addEventListener('change',()=>{sendButton.disabled=!approval.checked||!intelligence?.externalReady||!preparedConsultation||!preparedConsultation.providers?.length});
 previewArea.append(previewIncluded,previewOmitted,excluded,previewSummary,approvalLabel,gatewayStatus,sendButton,cancelTaskButton,resultArea);
 collaboration.append(fallbackArea,previewButton,previewArea);
 const invalidatePreview=()=>{preparedConsultation=null;previewArea.hidden=true;approval.checked=false;sendButton.disabled=true;};
 refreshProviderChoices();
 collaborationQuestion.addEventListener('input',invalidatePreview);
 collaborationTask.addEventListener('change',()=>{refreshProviderChoices();invalidatePreview()});
 collaborationMode.addEventListener('change',()=>{fallbackArea.hidden=collaborationMode.value!=='advanced';invalidatePreview()});
 primaryProvider.addEventListener('change',()=>{refreshProviderChoices();invalidatePreview()});
 async function preparePreview(proposal){
  try{
   if(!proposal){note(collaboration,'Selecciona primero una propuesta del análisis.','warn');return}
   const question=collaborationQuestion.value.trim()||'Evalúa independientemente esta propuesta. Distingue hechos de hipótesis, señala riesgos y recomienda pruebas concretas.';
   collaborationQuestion.value=question;
   const providers=selectedProviderRoute();
   if(!providers.length)throw Error('No hay proveedores habilitados para esta tarea.');
   preparedConsultation=intelligence?.prepareExternalConsultation?.({task:collaborationTask.value,question,context:buildExternalContextFromProposal(proposal),providers});
   if(!preparedConsultation)throw Error('El núcleo de inteligencia no está disponible para preparar la consulta.');
   renderConsultationPreview(preparedConsultation.preview);
   previewIncluded.textContent='Información incluida: '+(preparedConsultation.preview.includedFields.map(key=>previewFieldNames[key]||key).join(', ')||'ninguna');
   previewOmitted.textContent=preparedConsultation.preview.omittedFields.length?'Información descartada por seguridad: '+preparedConsultation.preview.omittedFields.map(key=>previewFieldNames[key]||key).join(', '):'No se recibió información adicional que hubiera que descartar.';
   approval.checked=false;approval.disabled=false;sendButton.disabled=true;resultArea.hidden=true;
   gatewayStatus.textContent=!intelligence.externalReady?'Envío bloqueado: la pasarela segura todavía no está configurada. No se enviará información.':preparedConsultation.providers.length?'La pasarela está disponible. El envío requiere tu autorización explícita.':'Envío bloqueado: no hay proveedores habilitados para esta tarea.';
   collaboration.hidden=false;previewArea.hidden=false;collaboration.scrollIntoView({block:'nearest',behavior:'auto'});
  }catch(error){preparedConsultation=null;previewArea.hidden=false;note(previewArea,'No se pudo preparar la vista previa: '+(error?.message||'error'),'warn')}
 }
 function cancelActiveTask(){
  if(!activeTaskId||!consultationRunning)return;
  const requested=intelligence?.cancelTask?.(activeTaskId);
  if(requested){cancelTaskButton.disabled=true;gatewayStatus.textContent='Cancelación solicitada. Esperando confirmación del transporte…'}
  else gatewayStatus.textContent='La tarea ya terminó o no se pudo localizar para cancelarla.';
 }
 async function sendConsultation(){
  if(!preparedConsultation||!approval.checked||!intelligence?.externalReady||consultationRunning)return;
  consultationRunning=true;activeTaskId=null;approval.disabled=true;collaborationQuestion.disabled=true;collaborationTask.disabled=true;collaborationMode.disabled=true;primaryProvider.disabled=true;fallbackArea.querySelectorAll('input').forEach(input=>input.disabled=true);previewButton.disabled=true;sendButton.disabled=true;
  cancelTaskButton.hidden=false;cancelTaskButton.disabled=false;
  gatewayStatus.textContent='Iniciando consulta autorizada…';resultArea.hidden=true;
  try{
   const result=await intelligence.consultExternal({
    prepared:preparedConsultation,
    consent:true,
    onTaskCreated:task=>{
     activeTaskId=task.id;
     gatewayStatus.textContent='Consulta en curso · '+task.type+'. Puedes cancelarla cuando quieras.';
    }
   });
   resultArea.textContent='Proveedor: '+result.provider+'\\n\\n'+result.content+'\\n\\nRaptor no aplicó cambios al proyecto.';resultArea.hidden=false;
   gatewayStatus.textContent='Respuesta recibida. Debe compararse con el razonamiento local antes de aceptar sus recomendaciones.';
  }catch(error){
   const cancelled=/cancelad/i.test(error?.message||'');
   gatewayStatus.textContent=(cancelled?'Consulta cancelada. ':'No se completó la consulta: ')+(error?.message||'error desconocido')+' No se modificó el proyecto.';
  }finally{
   consultationRunning=false;activeTaskId=null;approval.disabled=false;collaborationQuestion.disabled=false;collaborationTask.disabled=false;collaborationMode.disabled=false;primaryProvider.disabled=false;fallbackArea.querySelectorAll('input').forEach(input=>input.disabled=false);previewButton.disabled=false;cancelTaskButton.hidden=true;cancelTaskButton.disabled=false;
   approval.checked=false;approval.disabled=false;preparedConsultation=null;
   sendButton.disabled=true;
   gatewayStatus.textContent+=' Para volver a intentarlo, prepara una vista previa nueva y autoriza de nuevo.';
  }
 }
 root.append(collaboration);

 async function showLessons(){
  lessons.replaceChildren(el('h4','','Lecciones disponibles'));
  try{const rows=await listLessons(projectId);if(!rows.length){note(lessons,'Todavía no hay lecciones guardadas.');return}
   for(const x of rows){const card=el('article','learning-card');card.append(el('strong','',x.title),el('small','',(x.scope==='reusable'?'Reutilizable':'De este proyecto')+' · '+(stateName[x.status]||x.status)+' · confianza '+x.confidence));
    card.append(el('p','', 'Autoría: '+(authorName[x.author]||authorName.unknown)+' · Procedencia: '+(sourceName[x.source?.type]||sourceName.unknown)+(x.source?.ref?' · '+x.source.ref:'')));
    if(x.status==='verified')note(card,verifierName[x.verifiedBy]||verifierName.unknown,'learning-success');
    for(const [label,value] of [['Problema',x.problem],['Observaciones',x.observations],['Hipótesis',x.hypotheses],['Aprendizaje/solución',x.solution],['Pruebas',x.tests],['Ejecución real',x.testRun?(x.testRun.result+' · '+(x.testRun.date||'sin fecha')+' · '+(x.testRun.environment||'sin entorno')+' · '+(x.testRun.evidence||'sin evidencia')):'No registrada'],['Límites',x.limitations],['Etiquetas',(x.tags||[]).join(', ')],['Referencias',(x.references||[]).join(' · ')],['Historial',(x.history||[]).map(h=>(h.from||'inicio')+' → '+h.to).join(' · ')]])if(value)card.append(el('p','',label+': '+value));
    if(x.status==='experimental'&&x.verificationBlocked)note(card,'No se puede verificar todavía: '+(x.verificationReason||'faltan pruebas específicas'));
    if(x.status==='experimental'&&!x.verificationBlocked&&x.tests.trim()&&x.observations.trim()&&x.testRun?.executed===true&&x.testRun?.result==='passed'&&x.testRun?.environment&&x.testRun?.evidence)card.append(button('Marcar como verificada',async()=>{try{await updateLessonState(x.id,'verified');await showLessons()}catch(e){note(card,e.message,'warn')}}));
    else if(x.status==='experimental')note(card,x.verificationBlocked?'No se puede verificar todavía: '+(x.verificationReason||'faltan pruebas específicas'):'Para verificar hacen falta observaciones, pruebas ejecutadas y evidencia de un resultado satisfactorio.');
    if(x.status==='experimental'&&(x.observations.trim()||x.tests.trim()))card.append(button('Marcar como fallida',async()=>{try{await updateLessonState(x.id,'failed');await showLessons()}catch(e){note(card,e.message,'warn')}}));
    if(x.scope==='project')card.append(button('Proponer copia reutilizable',async()=>{if(!confirm('Se creará una copia para que otros proyectos puedan consultarla. La lección original no cambiará y la copia quedará experimental para volver a comprobarla en otro contexto. ¿Continuar?'))return;try{await saveLesson({scope:'reusable',author:'user',source:{type:'import',ref:x.id,context:'Copia reutilizable creada manualmente desde una lección de otro proyecto'},title:x.title,summary:x.summary,problem:x.problem,observations:x.observations,hypotheses:x.hypotheses,solution:x.solution,tests:x.tests,testRun:{executed:false,result:'not-run',date:'',environment:'',evidence:'Las pruebas del proyecto de origen no verifican el nuevo contexto.'},limitations:(x.limitations?x.limitations+' ':'')+'Las pruebas pertenecen al proyecto de origen; comparar el nuevo contexto antes de reutilizar.',references:[...(x.references||[]),'Lección original: '+x.id],tags:x.tags||[],status:x.status==='failed'?'failed':'experimental',confidence:'low'});await showLessons();note(lessons,'Se creó una copia reutilizable. La lección original permanece intacta.','learning-success')}catch(e){note(card,e.message,'warn')}}));
    lessons.append(card)
   }
  }catch(e){note(lessons,'No se pudieron leer las lecciones: '+e.message,'warn')}
 }
 let lastAnalysis=null;
 async function generateProposals(analysis=lastAnalysis){
  if(!analysis?.report||!analysis?.files||!analysis?.latest){note(proposals,'Primero ejecuta el análisis del proyecto.');return false}
  invalidatePreview();selectedProposal=null;
  lastAnalysis=analysis;selectedProposal=null;invalidatePreview();
  const {report,files,latest,signal}=analysis;
  proposals.replaceChildren(el('h4','','Propuestas de revisión'));
  try{const issues=report.issues.slice(0,20);
   if(!issues.length){note(proposals,'El analizador no encontró señales que pueda convertir en propuestas. Esto no demuestra que el proyecto esté libre de errores.');return false}
   for(const issue of issues){if(signal?.aborted)throw Error('Tarea cancelada');const enrichedIssue={...issue,sourceContext:sourceContextForIssue(issue,files)};const reasoner=typeof intelligence?.reasonAboutIssue==='function'?(...args)=>intelligence.reasonAboutIssue(...args,...(signal?[{signal}]:[])):undefined;const proposal=await proposeFromIssue(projectId,latest.id,enrichedIssue,{reasoner,isCurrent:analysis.isCurrent});if(signal?.aborted)throw Error('Tarea cancelada');const card=el('article','learning-card');
    card.append(el('strong','',proposal.title),el('small','',proposal.status+' · confianza '+proposal.confidence+' · versión #'+latest.n),
     el('p','',proposal.problem),el('p','hint','Evidencia revisada: '+proposal.evidence),el('p','','Causa posible: '+proposal.cause),el('p','','Sugerencia: '+proposal.recommendation),el('p','','Pruebas sugeridas: '+proposal.tests),el('p','hint',proposal.risks));
    if(proposal.observedFacts?.length||proposal.hypotheses?.length||proposal.alternatives||proposal.reasoning?.length){
     const detail=el('details','learning-related');detail.append(el('summary','','Razonamiento local de Raptor · confianza '+proposal.confidence));
     for(const [label,items] of [['Hechos observados',proposal.observedFacts],['Hipótesis',proposal.hypotheses],['Alternativas',proposal.alternatives?[proposal.alternatives]:[]],['Pasos de razonamiento',proposal.reasoning]])if(Array.isArray(items)&&items.length){detail.append(el('strong','',label));for(const item of items.slice(0,6))detail.append(el('p','',item))}
     if(proposal.risks)detail.append(el('p','hint','Límites y riesgos: '+proposal.risks));
     card.append(detail)
    }
    if(proposal.relatedLessons?.length){const rel=el('div','learning-related');rel.append(el('strong','','Lecciones relacionadas para comparar'));for(const item of proposal.relatedLessons){rel.append(el('p','',item.title+' · '+item.scope+' · '+(stateName[item.status]||item.status)+' · autoría '+(authorName[item.author]||authorName.unknown)+' · fuente '+(sourceName[item.source?.type]||sourceName.unknown)+(item.status==='verified'?' · '+(verifierName[item.verifiedBy]||verifierName.unknown):'')+' · confianza '+item.confidence));if(item.status==='failed')rel.append(el('small','warn','Esta experiencia falló: no reutilices su solución sin investigar por qué.'));if(item.limitations)rel.append(el('small','', 'Límite: '+item.limitations))}card.append(rel)}
    if(proposal.historicalLessons?.length){const hist=el('div','learning-history');hist.append(el('strong','','Experiencias fallidas o sustituidas (solo advertencia)'));for(const item of proposal.historicalLessons){hist.append(el('p','warn',item.title+' · '+(stateName[item.status]||item.status)+' · autoría '+(authorName[item.author]||authorName.unknown)+' · fuente '+(sourceName[item.source?.type]||sourceName.unknown)+'. No se propone reutilizarla como solución activa.'));if(item.limitations)hist.append(el('small','', 'Límite: '+item.limitations))}card.append(hist)}
    if(proposal.redactedFields?.length)note(card,'Se ocultaron posibles secretos en: '+proposal.redactedFields.join(', '),'learning-success')
    card.append(button('Preparar consulta externa para revisar',()=>{selectedProposal=proposal;collaborationQuestion.value='Evalúa independientemente esta propuesta técnica. No des por cierta la causa: busca explicaciones alternativas, riesgos y pruebas concretas.';preparePreview(proposal)}));
    if(proposal.status==='proposed'){
     card.append(button('Autorizar preparación',async()=>{await updateProposalStatus(proposal.id,'approved-for-preparation','El usuario autorizó preparar un cambio; todavía no autoriza aplicarlo.');await generateProposals()}));
     card.append(button('Rechazar',async()=>{await updateProposalStatus(proposal.id,'rejected','Propuesta rechazada por el usuario.');await generateProposals()}));
    }else if(proposal.status==='approved-for-preparation'){
     const canAuto=proposal.patchHint?.code==='Depuración';
     if(canAuto)card.append(button('Preparar eliminación segura de debugger',async()=>{
      try{
       const patch=await automaticChangeForProposal(proposal);
       if(!patch){note(card,'No se pudo generar un cambio automático seguro: el archivo, la versión o la línea ya no coincide con el hallazgo. No se modificó nada.','warn');return}
       if(typeof onPreparePatch!=='function'){note(card,'La preparación de cambios no está disponible en esta vista.','warn');return}
       const ready=await onPreparePatch({proposal,...patch});
       if(ready){await updateProposalStatus(proposal.id,'prepared','Parche exacto preparado para revisión. Todavía no se guardó en el proyecto.');await generateProposals()}
      }catch(error){note(card,'No se pudo preparar el cambio: '+(error?.message||'error'),'warn')}
     }));
     else note(card,'RE todavía no dispone de una transformación automática suficientemente segura para este tipo de hallazgo. La propuesta sigue autorizada, pero no se inventará un cambio de código.','hint');
     card.append(button('Retirar autorización',async()=>{await updateProposalStatus(proposal.id,'rejected','El usuario retiró la autorización de preparación.');await generateProposals()}));
    }else if(proposal.status==='prepared'){
     note(card,'El cambio está preparado, pero aún requiere revisión y aceptación explícita en el panel de cambios.','learning-success');
     card.append(button('Reintentar preparación',async()=>{await updateProposalStatus(proposal.id,'approved-for-preparation','El usuario solicitó volver a preparar el cambio.');await generateProposals()}));
    }else if(proposal.status==='applied'){
     note(card,'El cambio ya se guardó en una nueva versión y se comprobó su integridad. Aún faltan pruebas funcionales para considerarlo validado.','learning-success');
     card.append(button('Registrar pruebas superadas',async()=>{const evidence=prompt('Describe las pruebas funcionales que realizaste y su resultado:');if(!evidence?.trim())return note(card,'Para validar, hace falta registrar evidencia de pruebas.','warn');await updateProposalStatus(proposal.id,'validated',evidence);await generateProposals()}));
     card.append(button('Registrar fallo',async()=>{const evidence=prompt('Describe el fallo observado y cómo se reprodujo:');if(!evidence?.trim())return note(card,'Para registrar un fallo, hace falta describir la evidencia.','warn');await updateProposalStatus(proposal.id,'failed',evidence);await generateProposals()}));
    }else card.append(el('small','', 'Estado: '+(stateName[proposal.status]||proposal.status)+'.'));
    proposals.append(card)
   }
   note(proposals,'Se generaron '+issues.length+' propuestas heurísticas a partir de señales del analizador. No son diagnósticos confirmados ni correcciones automáticas.');
   return true;
  }catch(e){if(signal?.aborted)throw e;note(proposals,'No se pudieron preparar propuestas: '+e.message,'warn');return false}
 }
 try{const saved=await listProposals(projectId);if(saved.length){proposals.append(el('h4','','Propuestas anteriores'));for(const p of saved.slice(0,12)){const c=el('article','learning-card');c.append(el('strong','',p.title),el('small','',(stateName[p.status]||p.status)+' · '+(p.sourceVersionId||'sin versión de origen')),el('p','',p.problem),el('p','',p.recommendation));proposals.append(c)}}}catch(e){note(proposals,'No se pudieron recuperar propuestas: '+e.message,'warn')}
 return {generateProposals};
}
