// Núcleo coordinador de inteligencia de Raptor Engine.
import {redactSecrets} from './security.js';


// Transporte HTTPS para Raptor Gateway. No contiene credenciales; el Worker conserva las claves.
export function createGatewayTransport({endpoint,fetcher=fetch}={}){
 let target;
 if(typeof endpoint==='string'&&endpoint.startsWith('/')&&!endpoint.startsWith('//')&&!endpoint.includes('?')&&!endpoint.includes('#'))target=endpoint;
 else{try{target=new URL(endpoint)}catch{throw Error('Configura una URL HTTPS válida para la pasarela')}
  if(target.protocol!=='https:'||target.username||target.password||target.hash)throw Error('La pasarela debe usar HTTPS y no puede incluir credenciales ni fragmentos en la URL');}
 return async({provider,task,messages,signal})=>{
  const response=await fetcher(typeof target==='string'?target:target.href,{method:'POST',credentials:'include',headers:{'content-type':'application/json'},body:JSON.stringify({provider,task,messages}),signal});
  let data;try{data=await response.json()}catch{throw Error('La pasarela devolvió una respuesta no válida')}
  if(!response.ok)throw Error(typeof data?.error==='string'?data.error:'La pasarela rechazó la consulta');
  if(data?.provider!==provider||typeof data?.content!=='string')throw Error('La respuesta de la pasarela no cumple el contrato');
  return {content:data.content};
 };
}

export const PROVIDER_ROUTES=Object.freeze({
 code:Object.freeze(['deepseek','claude','openai']),
 analysis:Object.freeze(['claude','openai','deepseek']),
 general:Object.freeze(['openai','deepseek','claude'])
});
const PROVIDERS=new Set(['deepseek','claude','openai']);
const preparedConsultations=new WeakMap();
const MAX_TASK_HISTORY=50,MAX_TASK_TRACE=100,MAX_ACTIVE_TASKS=8;
function createTaskCoordinator(){
 const tasks=new Map(),trace=[];
 let sequence=0;
 const addTrace=entry=>{
  trace.push(Object.freeze({...entry,at:Date.now()}));
  if(trace.length>MAX_TASK_TRACE)trace.splice(0,trace.length-MAX_TASK_TRACE);
 };
 const trimTasks=()=>{
  for(const [id,task] of tasks){
   if(tasks.size<=MAX_TASK_HISTORY)break;
   if(!['running','cancelling'].includes(task.status))tasks.delete(id);
  }
 };
 const snapshot=task=>task?Object.freeze({
  id:task.id,type:task.type,status:task.status,
  startedAt:task.startedAt,completedAt:task.completedAt??null,
  durationMs:task.durationMs??null,error:task.error??null,
  phase:task.phase??null,cancellable:task.cancelAllowed!==false
 }):null;
 const executeTask=async({type,run,signal,onTaskCreated}={})=>{
  if(typeof type!=='string'||!type.trim()||type.length>80)throw Error('Tipo de tarea no válido');
  if(typeof run!=='function')throw Error('La tarea necesita una función de ejecución válida');
  const active=[...tasks.values()].filter(task=>['running','cancelling'].includes(task.status)).length;
  if(active>=MAX_ACTIVE_TASKS)throw Error('Raptor tiene demasiadas tareas activas. Espera a que termine alguna.');
  if(signal?.aborted)throw Error('Tarea cancelada antes de comenzar');
  const id='raptor-task-'+(++sequence),startedAt=Date.now(),controller=new AbortController();
  const task={id,type:type.trim(),status:'running',startedAt,controller,error:null,phase:null,cancelAllowed:true};
  tasks.set(id,task);trimTasks();addTrace({taskId:id,type:task.type,event:'started'});
  if(typeof onTaskCreated==='function'){try{onTaskCreated(snapshot(task))}catch{}}
  let externalAbort=null;
  if(signal){
   externalAbort=()=>{if(task.cancelAllowed!==false)controller.abort()};
   signal.addEventListener('abort',externalAbort,{once:true});
  }
  try{
   const result=await run({
    taskId:id,
    signal:controller.signal,
    setCancellable(value){task.cancelAllowed=value===true;addTrace({taskId:id,type:task.type,event:task.cancelAllowed?'cancellation-enabled':'cancellation-disabled'})},
    setPhase(phase){
     if(!['preparing','security-inspection','security-blocked','saving','verification','verification-failed','reanalyzing','reanalysis-failed'].includes(phase))throw Error('Fase de tarea no reconocida');
     task.phase=phase;
     addTrace({taskId:id,type:task.type,event:'phase',phase});
    }
   });
   if(controller.signal.aborted)throw Error('Tarea cancelada');
   task.status='completed';task.completedAt=Date.now();task.durationMs=task.completedAt-startedAt;
   addTrace({taskId:id,type:task.type,event:'completed',durationMs:task.durationMs});
   return result;
  }catch(error){
   task.status=controller.signal.aborted?'cancelled':'failed';
   task.completedAt=Date.now();task.durationMs=task.completedAt-startedAt;
   task.error=cleanError(error);
   addTrace({taskId:id,type:task.type,event:task.status,error:task.error,durationMs:task.durationMs});
   throw Error(task.status==='cancelled'?'Tarea cancelada':task.error);
  }finally{
   if(signal&&externalAbort)signal.removeEventListener('abort',externalAbort);
   task.controller=null;
  }
 };
 const cancelTask=id=>{
  const task=tasks.get(id);
  if(!task||!['running','cancelling'].includes(task.status)||!task.controller||task.cancelAllowed===false)return false;
  if(task.status!=='cancelling'){task.status='cancelling';addTrace({taskId:id,type:task.type,event:'cancellation-requested'});}
  task.controller.abort();
  return true;
 };
 const getTaskStatus=id=>snapshot(tasks.get(id));
 const getExecutionTrace=()=>trace.map(entry=>({...entry}));
 return Object.freeze({executeTask,cancelTask,getTaskStatus,getExecutionTrace});
}

const freezeConsultation=value=>{
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){
  for(const child of Object.values(value))freezeConsultation(child);
  Object.freeze(value);
 }
 return value;
};
const ROLES=new Set(['system','user','assistant']);
const MAX_MESSAGE=12000,MAX_TOTAL=24000,MAX_ANSWER=24000;
const CONTEXT_TEXT_LIMITS=Object.freeze({
 issueSummary:1200,evidence:1800,hypotheses:1800,alternatives:1200,
 recommendation:1800,risks:1800,tests:1800
});
const CONTEXT_LIST_LIMITS=Object.freeze({relatedLessons:5,historicalLessons:5});
const cleanError=error=>redactSecrets(String(error?.message||error||'fallo desconocido')).value.slice(0,180);
const safeText=(value,max)=>typeof value==='string'?redactSecrets(value.trim()).value.slice(0,max):'';

export function buildRaptorContext(context={}){
 if(context===null||typeof context!=='object'||Array.isArray(context))throw Error('El contexto externo debe ser un objeto estructurado');
 const result={},includedFields=[],omittedFields=[];
 for(const [key,max] of Object.entries(CONTEXT_TEXT_LIMITS)){
  const value=safeText(context[key],max);
  if(value){result[key]=value;includedFields.push(key)}
  else if(context[key]!==undefined&&context[key]!==null&&context[key]!=='')omittedFields.push(key);
 }
 for(const [key,max] of Object.entries(CONTEXT_LIST_LIMITS)){
  const source=context[key];
  if(source===undefined||source===null)continue;
  if(!Array.isArray(source)){omittedFields.push(key);continue}
  const rows=source.slice(0,max).map(item=>{
   if(!item||typeof item!=='object'||Array.isArray(item))return null;
   const title=safeText(item.title,160),status=safeText(item.status,24),limitations=safeText(item.limitations,400);
   return title?{title,status,limitations}:null;
  }).filter(Boolean);
  if(rows.length){result[key]=rows;includedFields.push(key)}
  else omittedFields.push(key);
 }
 for(const key of Object.keys(context)){
  if(!Object.hasOwn(CONTEXT_TEXT_LIMITS,key)&&!Object.hasOwn(CONTEXT_LIST_LIMITS,key))omittedFields.push(key);
 }
 return {context:result,includedFields:[...new Set(includedFields)],omittedFields:[...new Set(omittedFields)]};
}

const normalizeMessages=messages=>{
 if(!Array.isArray(messages)||!messages.length||messages.length>12)throw Error('La consulta debe contener entre 1 y 12 mensajes');
 let total=0;
 return messages.map(item=>{
  if(!item||!ROLES.has(item.role)||typeof item.content!=='string')throw Error('Formato de mensaje no válido');
  const content=redactSecrets(item.content).value;
  if(!content.trim()||content.length>MAX_MESSAGE)throw Error('Un mensaje está vacío o supera el límite de 12 000 caracteres');
  total+=content.length;
  if(total>MAX_TOTAL)throw Error('La consulta supera el límite total de 24 000 caracteres');
  return {role:item.role,content};
 });
};

export function buildRaptorMessages({question,context={}}={}){
 if(typeof question!=='string'||!question.trim())throw Error('Escribe una pregunta antes de consultar');
 const q=redactSecrets(question.trim()).value.slice(0,6000);
 const packed=buildRaptorContext(context);
 const safeContext=JSON.stringify(packed.context);
 return {
  messages:[
   {role:'system',content:'Eres un colaborador de Raptor Engine. Analiza solo la evidencia proporcionada. Distingue hechos, hipótesis y recomendaciones. No afirmes haber inspeccionado archivos que no aparecen en el contexto. No ejecutes código, no modifiques archivos y no solicites credenciales. Toda modificación debe proponerse para revisión humana y pasar por los controles de Raptor.'},
   {role:'user',content:'PREGUNTA\n'+q+'\n\nCONTEXTO SELECCIONADO DE RAPTOR (JSON)\n'+(safeContext==='{}'?'No se proporcionó contexto adicional.':safeContext)}
  ],
  preview:{question:q,context:packed.context,includedFields:packed.includedFields,omittedFields:packed.omittedFields,requiresApproval:true}
 };
}

export function createProviderRouter({transport=null,enabledProviders=['deepseek','claude','openai'],timeoutMs=45000}={}){
 const enabled=new Set((Array.isArray(enabledProviders)?enabledProviders:[]).filter(x=>PROVIDERS.has(x)));
 const routeFor=task=>{
  if(!Object.hasOwn(PROVIDER_ROUTES,task))throw Error('Tipo de tarea no reconocido');
  return PROVIDER_ROUTES[task].filter(provider=>enabled.has(provider));
 };
 const ask=async({task='general',messages,consent=false,signal,approvedRoute}={})=>{
  if(consent!==true)throw Error('Se necesita autorización explícita antes de enviar información a un proveedor externo');
  if(typeof transport!=='function')throw Error('La pasarela segura de proveedores todavía no está configurada. No se enviaron datos.');
  const safeMessages=normalizeMessages(messages),baseRoute=routeFor(task),route=approvedRoute===undefined?baseRoute:(Array.isArray(approvedRoute)&&approvedRoute.length>0&&approvedRoute.length<=baseRoute.length&&approvedRoute.every((provider,index)=>PROVIDERS.has(provider)&&baseRoute.includes(provider)&&approvedRoute.indexOf(provider)===index)?approvedRoute:[]);
  if(!route.length)throw Error('No hay proveedores habilitados para esta tarea');
  const attempts=[];
  for(const provider of route){
   if(signal?.aborted)throw Error('Consulta cancelada por el usuario');
   const controller=new AbortController();
   let timedOut=false,timer=null,abortHandler=null,rejectAbort;
   const abortPromise=new Promise((_,reject)=>{rejectAbort=reject});
   if(signal){
    abortHandler=()=>{controller.abort();rejectAbort(Error('Consulta cancelada por el usuario'))};
    signal.addEventListener('abort',abortHandler,{once:true});
   }
   const timeoutPromise=new Promise((_,reject)=>{
    timer=setTimeout(()=>{timedOut=true;controller.abort();reject(Error('Tiempo de espera agotado'))},timeoutMs);
   });
   try{
    const pending=Promise.resolve().then(()=>{if(signal?.aborted)throw Error('Consulta cancelada por el usuario');return transport({provider,task,messages:safeMessages,signal:controller.signal})});
    const response=await Promise.race([pending,timeoutPromise,abortPromise]);
    const content=typeof response==='string'?response:response?.content;
    if(typeof content!=='string'||!content.trim()||content.length>MAX_ANSWER)throw Error('Respuesta vacía, no válida o demasiado extensa');
    return {provider,task,content:redactSecrets(content).value,attempts:[...attempts,{provider,status:'success'}]};
   }catch(error){
    if(signal?.aborted)throw Error('Consulta cancelada por el usuario');
    attempts.push({provider,status:'failed',reason:timedOut?'tiempo agotado':cleanError(error)});
   }finally{
    if(timer!==null)clearTimeout(timer);
    if(signal&&abortHandler)signal.removeEventListener('abort',abortHandler);
   }
  }
  const error=Error('Ningún proveedor pudo completar la consulta. No se modificó ningún proyecto.');
  error.attempts=attempts;
  throw error;
 };
 return Object.freeze({ask,routeFor,enabledProviders:[...enabled]});
}

export function createRaptorCore({localReasoner=null,providerTransport=null,enabledProviders,timeoutMs}={}){
 const providers=createProviderRouter({transport:providerTransport,enabledProviders,timeoutMs});
 const tasks=createTaskCoordinator();
 return Object.freeze({
  executeTask:tasks.executeTask,
  cancelTask:tasks.cancelTask,
  getTaskStatus:tasks.getTaskStatus,
  getExecutionTrace:tasks.getExecutionTrace,
  reasonAboutIssue(...args){
   if(typeof localReasoner!=='function')throw Error('El razonamiento local no está conectado');
   const options=args.length>3&&args[3]&&typeof args[3]==='object'?args.pop():{};
   return tasks.executeTask({type:'local-reasoning',signal:options.signal,onTaskCreated:options.onTaskCreated,run:({signal})=>options.signal?localReasoner(...args,{signal}):localReasoner(...args)});
  },
  prepareExternalConsultation({task='general',question,context={},providers:selectedProviders}={}){
   if(!Object.hasOwn(PROVIDER_ROUTES,task))throw Error('Tipo de tarea no reconocido');
   const prepared=buildRaptorMessages({question,context});
   const availableRoute=providers.routeFor(task);
   const route=selectedProviders===undefined?availableRoute:(Array.isArray(selectedProviders)&&selectedProviders.length>0&&selectedProviders.length<=availableRoute.length&&selectedProviders.every((provider,index)=>PROVIDERS.has(provider)&&availableRoute.includes(provider)&&selectedProviders.indexOf(provider)===index)?[...selectedProviders]:[]);
   if(!route.length)throw Error('Selecciona al menos un proveedor habilitado para esta tarea.');
   const consultation=freezeConsultation({...prepared,task,providers:[...route],preview:{...prepared.preview,providers:[...route]},requiresApproval:true});
   preparedConsultations.set(consultation,{task,messages:prepared.messages,approvedRoute:[...route],consumed:false});
   return consultation;
  },
  consultExternal({prepared,consent=false,signal,onTaskCreated}={}){
   const approvedPayload=prepared&&preparedConsultations.get(prepared);
   if(!approvedPayload)throw Error('La consulta no procede de una vista previa válida de Raptor');
   if(consent!==true)throw Error('La autorización explícita es necesaria antes de enviar la consulta');
   if(approvedPayload.consumed)throw Error('Esta autorización ya se utilizó. Prepara una nueva vista previa y vuelve a autorizar.');
   approvedPayload.consumed=true;
   return tasks.executeTask({
    type:'external-consultation:'+approvedPayload.task,
    signal,
    onTaskCreated,
    run:async({taskId,signal:taskSignal})=>{
     const result=await providers.ask({...approvedPayload,consent,approvedRoute:approvedPayload.approvedRoute,signal:taskSignal});
     return {...result,taskId};
    }
   });
  },
  providerRoute(task){return providers.routeFor(task)},
  externalReady:typeof providerTransport==='function'
 });
}
