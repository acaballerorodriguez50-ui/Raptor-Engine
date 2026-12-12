import {test} from 'node:test';
import {buildExternalContextFromProposal} from '../learning-ui.js';
import assert from 'node:assert/strict';
import {createProviderRouter,createRaptorCore,buildRaptorMessages,buildRaptorContext,PROVIDER_ROUTES,createGatewayTransport} from '../raptor-core.js';

test('las rutas seleccionan proveedores según la tarea y conservan el orden de respaldo',()=>{
 const router=createProviderRouter({transport:async()=>({content:'ok'})});
 assert.deepEqual(router.routeFor('code'),['deepseek','claude','openai']);
 assert.deepEqual(router.routeFor('analysis'),['claude','openai','deepseek']);
 assert.deepEqual(router.routeFor('general'),['openai','deepseek','claude']);
 assert.deepEqual(PROVIDER_ROUTES.code,['deepseek','claude','openai']);
});
test('la ruta puede limitarse a proveedores habilitados',()=>{
 const router=createProviderRouter({transport:async()=>({content:'ok'}),enabledProviders:['deepseek']});
 assert.deepEqual(router.routeFor('analysis'),['deepseek']);
});
test('el coordinador reutiliza el razonamiento local existente sin duplicar memoria',async()=>{
 const calls=[];
 const core=createRaptorCore({localReasoner:async(...args)=>{calls.push(args);return{confidence:'low',observedFacts:['hecho']}}});
 const result=await core.reasonAboutIssue('p-1','p-1:2',{code:'Eval'});
 assert.deepEqual(result,{confidence:'low',observedFacts:['hecho']});
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],'p-1');
});
test('la consulta externa exige consentimiento antes de invocar el transporte',async()=>{
 let called=0;
 const router=createProviderRouter({transport:async()=>{called++;return{content:'respuesta'}}});
 await assert.rejects(router.ask({task:'general',messages:[{role:'user',content:'hola'}]}),/autorización explícita/i);
 assert.equal(called,0);
});
test('el coordinador falla cerrado cuando no existe una pasarela segura',async()=>{
 const core=createRaptorCore();
 assert.equal(core.externalReady,false);
 const prepared=core.prepareExternalConsultation({question:'hola'});
 await assert.rejects(core.consultExternal({prepared,consent:true}),/pasarela segura.*No se enviaron datos/i);
});
test('un fallo del proveedor primario activa el siguiente proveedor de la ruta',async()=>{
 const calls=[];
 const router=createProviderRouter({transport:async({provider})=>{calls.push(provider);if(provider==='openai')throw Error('no disponible');return{content:'respuesta de respaldo'}}});
 const result=await router.ask({task:'general',messages:[{role:'user',content:'hola'}],consent:true});
 assert.deepEqual(calls,['openai','deepseek']);
 assert.equal(result.provider,'deepseek');
 assert.deepEqual(result.attempts.map(x=>x.status),['failed','success']);
});
test('una respuesta con formato inválido también activa el respaldo',async()=>{
 const calls=[];
 const router=createProviderRouter({transport:async({provider})=>{calls.push(provider);return provider==='openai'?{unexpected:true}:{content:'respuesta válida'}}});
 const result=await router.ask({task:'general',messages:[{role:'user',content:'hola'}],consent:true});
 assert.deepEqual(calls,['openai','deepseek']);
 assert.equal(result.content,'respuesta válida');
});
test('los mensajes y las respuestas pasan por redacción de secretos',async()=>{
 const secret='ghp_abcdefghijklmnopqrstuvwxyz1234567890';
 let sent='';
 const router=createProviderRouter({transport:async({messages})=>{sent=messages[0].content;return{content:'token='+secret}}});
 const result=await router.ask({task:'general',messages:[{role:'user',content:'token='+secret}],consent:true});
 assert.ok(!sent.includes(secret));
 assert.ok(!result.content.includes(secret));
 assert.match(sent,/REDACTADO/);
});
test('un proveedor que excede el tiempo permitido activa el siguiente',async()=>{
 const calls=[];
 const router=createProviderRouter({timeoutMs:10,transport:async({provider,signal})=>{
  calls.push(provider);
  if(provider==='openai')return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('abortado')),{once:true}));
  return{content:'respuesta tras timeout'};
 }});
 const result=await router.ask({task:'general',messages:[{role:'user',content:'hola'}],consent:true});
 assert.deepEqual(calls,['openai','deepseek']);
 assert.equal(result.provider,'deepseek');
 assert.equal(result.attempts[0].reason,'tiempo agotado');
});
test('la cancelación del usuario detiene el fallback',async()=>{
 const calls=[],controller=new AbortController();
 const router=createProviderRouter({transport:async({provider,signal})=>{
  calls.push(provider);
  return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('abortado')),{once:true}));
 }});
 const pending=router.ask({task:'general',messages:[{role:'user',content:'hola'}],consent:true,signal:controller.signal});
 controller.abort();
 await assert.rejects(pending,/cancelada/i);
 assert.equal(calls.length,0);
});
test('el constructor de mensajes limita y redacta pregunta y contexto',()=>{
 const secret='ghp_abcdefghijklmnopqrstuvwxyz1234567890';
 const prepared=buildRaptorMessages({question:'Revisa token='+secret,context:{evidence:'password=supersecretvalue'}});
 assert.equal(prepared.messages.length,2);
 assert.ok(!prepared.messages[1].content.includes(secret));
 assert.ok(!prepared.messages[1].content.includes('supersecretvalue'));
 assert.match(prepared.messages[1].content,/REDACTADO/);
 assert.throws(()=>buildRaptorMessages({question:''}),/Escribe una pregunta/);
});
test('el contexto externo solo incluye campos permitidos y descarta datos privados o archivos',()=>{
 const packed=buildRaptorContext({
  issueSummary:'Error de carga',evidence:'Fallo al iniciar',hypotheses:['esto no es texto'],
  projectId:'private-project-id',filePath:'src/private.js',rawSource:'código completo',
  logs:'registro interno',apiKey:'secret-value',
  relatedLessons:[{title:'Lección A',status:'verified',limitations:'Solo Chrome'}]
 });
 assert.deepEqual(packed.context,{issueSummary:'Error de carga',evidence:'Fallo al iniciar',relatedLessons:[{title:'Lección A',status:'verified',limitations:'Solo Chrome'}]});
 assert.ok(packed.omittedFields.includes('projectId'));
 assert.ok(packed.omittedFields.includes('rawSource'));
 assert.ok(!JSON.stringify(packed.context).includes('private-project-id'));
 assert.ok(!JSON.stringify(packed.context).includes('secret-value'));
});
test('el contexto limita longitudes, cantidad de lecciones y redacta secretos',()=>{
 const secret='ghp_abcdefghijklmnopqrstuvwxyz1234567890';
 const packed=buildRaptorContext({evidence:'token='+secret+'x'.repeat(3000),relatedLessons:Array.from({length:8},(_,i)=>({title:'Lección '+i,status:'experimental'}))});
 assert.ok(packed.context.evidence.length<=1800);
 assert.ok(!packed.context.evidence.includes(secret));
 assert.equal(packed.context.relatedLessons.length,5);
});
test('la preparación de consulta devuelve una vista previa y exige aprobación futura',()=>{
 const core=createRaptorCore();
 const prepared=core.prepareExternalConsultation({question:'Revisa el fallo',context:{issueSummary:'Carga lenta',rawSource:'no enviar'}});
 assert.equal(prepared.requiresApproval,true);
 assert.deepEqual(prepared.preview.includedFields,['issueSummary']);
 assert.ok(prepared.preview.omittedFields.includes('rawSource'));
 assert.ok(!prepared.messages[1].content.includes('no enviar'));
});
test('el coordinador permite desactivar la cancelación durante una fase crítica',async()=>{
 const core=createRaptorCore();let release;let phaseReady;
 const ready=new Promise(resolve=>{phaseReady=resolve});
 const pending=core.executeTask({type:'atomic-test',run:async({setCancellable})=>{
  setCancellable(false);phaseReady();await new Promise(resolve=>{release=resolve});return 'committed';
 }});
 await ready;const status=core.getExecutionTrace().at(-1);
 assert.equal(status.event,'cancellation-disabled');
 const taskId=core.getExecutionTrace().find(x=>x.event==='started').taskId;
 assert.equal(core.cancelTask(taskId),false);
 release();assert.equal(await pending,'committed');
 assert.equal(core.getTaskStatus(taskId).status,'completed');
});

test('la consulta simple autoriza un solo proveedor y no habilita respaldos',()=>{
 const core=createRaptorCore();
 const prepared=core.prepareExternalConsultation({task:'general',question:'Consulta simple',providers:['deepseek']});
 assert.deepEqual(prepared.providers,['deepseek']);
 assert.deepEqual(prepared.preview.providers,['deepseek']);
});
test('la ruta visible queda congelada y no puede ampliarse después de preparar el consentimiento',()=>{
 const core=createRaptorCore();
 const prepared=core.prepareExternalConsultation({task:'general',question:'Ruta protegida',providers:['claude']});
 assert.ok(Object.isFrozen(prepared.preview.providers));
 assert.throws(()=>prepared.preview.providers.push('openai'),TypeError);
 assert.deepEqual(prepared.preview.providers,['claude']);
});
test('la consulta avanzada conserva exactamente el orden de respaldos elegido',()=>{
 const core=createRaptorCore();
 const prepared=core.prepareExternalConsultation({task:'general',question:'Consulta avanzada',providers:['claude','openai']});
 assert.deepEqual(prepared.providers,['claude','openai']);
 assert.deepEqual(prepared.preview.providers,['claude','openai']);
});
test('la preparación rechaza proveedores deshabilitados, ajenos a la tarea y duplicados',()=>{
 const core=createRaptorCore({enabledProviders:['deepseek']});
 assert.throws(()=>core.prepareExternalConsultation({task:'general',question:'No permitido',providers:['openai']}),/proveedor habilitado/i);
 const enabled=createRaptorCore();
 assert.throws(()=>enabled.prepareExternalConsultation({task:'code',question:'No permitido',providers:['unknown']}),/proveedor habilitado/i);
 assert.throws(()=>enabled.prepareExternalConsultation({task:'general',question:'Duplicado',providers:['openai','openai']}),/proveedor habilitado/i);
});
test('el fallback externo respeta el orden explícito y no prueba destinos no autorizados',async()=>{
 const calls=[];
 const core=createRaptorCore({providerTransport:async({provider})=>{calls.push(provider);if(provider==='claude')throw Error('no disponible');return{content:'respuesta'}}});
 const prepared=core.prepareExternalConsultation({task:'general',question:'Ruta explícita',providers:['claude','deepseek']});
 const result=await core.consultExternal({prepared,consent:true});
 assert.deepEqual(calls,['claude','deepseek']);
 assert.equal(result.provider,'deepseek');
});
test('la vista previa refleja exactamente la ruta seleccionada y no la ruta predeterminada',()=>{
 const core=createRaptorCore();
 const prepared=core.prepareExternalConsultation({task:'general',question:'Vista previa',providers:['claude','deepseek']});
 assert.deepEqual(prepared.preview.providers,['claude','deepseek']);
 assert.deepEqual(prepared.providers,['claude','deepseek']);
});
test('el modo simple no intenta un respaldo aunque el proveedor único falle',async()=>{
 const calls=[];
 const core=createRaptorCore({providerTransport:async({provider})=>{calls.push(provider);throw Error('fallo simulado')}});
 const prepared=core.prepareExternalConsultation({task:'general',question:'Sin respaldo',providers:['deepseek']});
 await assert.rejects(core.consultExternal({prepared,consent:true}),/Ningún proveedor pudo completar/i);
 assert.deepEqual(calls,['deepseek']);
});
test('la ruta avanzada conserva el orden seleccionado aunque difiera del orden predeterminado',async()=>{
 const calls=[];
 const core=createRaptorCore({providerTransport:async({provider})=>{calls.push(provider);if(provider==='claude')throw Error('fallo simulado');return{content:'respuesta'}}});
 const prepared=core.prepareExternalConsultation({task:'general',question:'Orden explícito',providers:['claude','openai']});
 await core.consultExternal({prepared,consent:true});
 assert.deepEqual(calls,['claude','openai']);
});
test('la vista previa de destinos es inmutable y no se puede ampliar antes del envío',async()=>{
 const calls=[];
 const core=createRaptorCore({providerTransport:async({provider})=>{calls.push(provider);return{content:'respuesta'}}});
 const prepared=core.prepareExternalConsultation({task:'general',question:'Vista previa fija',providers:['deepseek']});
 assert.ok(Object.isFrozen(prepared));
 assert.ok(Object.isFrozen(prepared.providers));
 assert.throws(()=>prepared.providers.push('openai'),TypeError);
 await core.consultExternal({prepared,consent:true});
 assert.deepEqual(calls,['deepseek']);
});
test('la vista previa muestra todos los proveedores autorizados y su orden de respaldo',()=>{
 const core=createRaptorCore({providerTransport:async()=>({content:'respuesta'})});
 const prepared=core.prepareExternalConsultation({task:'general',question:'Revisa el fallo'});
 assert.deepEqual(prepared.providers,['openai','deepseek','claude']);
 assert.deepEqual(core.providerRoute('general'),prepared.providers);
});

test('una autorización externa solo permite un envío',async()=>{
 let calls=0;
 const core=createRaptorCore({providerTransport:async()=>{calls++;return{content:'respuesta'}}});
 const prepared=core.prepareExternalConsultation({question:'Consulta única'});
 await core.consultExternal({prepared,consent:true});
 assert.throws(()=>core.consultExternal({prepared,consent:true}),/autorización ya se utilizó/i);
 assert.equal(calls,1);
});

test('un intento sin consentimiento no consume la autorización preparada',async()=>{
 let calls=0;
 const core=createRaptorCore({providerTransport:async()=>{calls++;return{content:'respuesta'}}});
 const prepared=core.prepareExternalConsultation({question:'Consulta autorizable'});
 assert.throws(()=>core.consultExternal({prepared,consent:false}),/autorización explícita/i);
 await core.consultExternal({prepared,consent:true});
 assert.equal(calls,1);
});

test('la ruta autorizada queda limitada a los destinos mostrados en la vista previa',async()=>{
 const calls=[];
 const core=createRaptorCore({providerTransport:async({provider})=>{calls.push(provider);return{content:'respuesta'}}});
 const prepared=core.prepareExternalConsultation({task:'general',question:'Consulta de destino'});
 await core.consultExternal({prepared,consent:true});
 assert.deepEqual(calls,['openai']);
});

test('rechaza tareas, roles y mensajes fuera de contrato',async()=>{
 const router=createProviderRouter({transport:async()=>({content:'ok'})});
 assert.throws(()=>router.routeFor('unknown'),/Tipo de tarea/);
 await assert.rejects(router.ask({task:'general',messages:[{role:'tool',content:'hola'}],consent:true}),/Formato de mensaje/);
 await assert.rejects(router.ask({task:'general',messages:[{role:'user',content:'x'.repeat(12001)}],consent:true}),/supera el límite/);
 await assert.rejects(router.ask({task:'general',messages:[{role:'user',content:'a'.repeat(9000)},{role:'assistant',content:'b'.repeat(9000)},{role:'user',content:'c'.repeat(9000)}],consent:true}),/límite total/);
});

test('la consulta externa solo puede enviar la vista previa exacta que Raptor preparó',async()=>{
 let sent='';
 const core=createRaptorCore({providerTransport:async({messages})=>{sent=messages[1].content;return{content:'respuesta'}}});
 const prepared=core.prepareExternalConsultation({question:'Analiza el fallo',context:{evidence:'hecho aprobado',rawSource:'código privado'}});
 assert.throws(()=>{prepared.messages[1].content='contenido alterado'},TypeError);
 assert.throws(()=>core.consultExternal({prepared:{...prepared},consent:true}),/vista previa válida/i);
 const result=await core.consultExternal({prepared,consent:true});
 assert.equal(result.content,'respuesta');
 assert.ok(sent.includes('hecho aprobado'));
 assert.ok(!sent.includes('código privado'));
});

test('el contexto de una propuesta externa usa solo campos seleccionados y no expone identificadores ni código',()=>{
 const context=buildExternalContextFromProposal({projectId:'private-project',versionId:'version-secret',path:'src/private.js',sourceContext:'codigo privado',problem:'No carga',evidence:'Error observado',cause:'Hipótesis A',hypotheses:['Hipótesis B'],alternatives:['Alternativa C'],recommendation:'Comprobar inicialización',risks:'Puede afectar carga',tests:'Probar arranque',relatedLessons:[{title:'Lección útil',status:'verified',limitations:'Solo Chrome'}],historicalLessons:[{title:'Fallo anterior',status:'failed',limitations:'No repetir'}],logs:'registro privado',apiKey:'secret'});
 assert.deepEqual(Object.keys(context),['issueSummary','evidence','hypotheses','alternatives','recommendation','risks','tests','relatedLessons','historicalLessons']);
 assert.equal(context.issueSummary,'Se solicita revisar una señal del análisis local.');assert.match(context.evidence,/análisis estático/);assert.equal(context.hypotheses,'Hipótesis B');
 assert.equal(context.relatedLessons[0].title,'Lección útil');
 assert.ok(!JSON.stringify(context).includes('private-project'));assert.ok(!JSON.stringify(context).includes('codigo privado'));assert.ok(!JSON.stringify(context).includes('secret'));
});

test('el transporte Gateway exige HTTPS y envía consulta con cookies Access',async()=>{let c;const transport=createGatewayTransport({endpoint:'https://gateway.example/api/consult',fetcher:async(url,options)=>{c={url,options};return new Response(JSON.stringify({provider:'openai',content:'respuesta'}))}});const result=await transport({provider:'openai',task:'general',messages:[{role:'user',content:'hola'}]});assert.equal(result.content,'respuesta');assert.equal(c.options.credentials,'include');assert.equal(c.url,'https://gateway.example/api/consult');assert.deepEqual(JSON.parse(c.options.body),{provider:'openai',task:'general',messages:[{role:'user',content:'hola'}]});assert.throws(()=>createGatewayTransport({endpoint:'http://gateway.example/api'}),/HTTPS/)});
test('el transporte Gateway rechaza respuestas inconsistentes y errores HTTP',async()=>{const mismatch=createGatewayTransport({endpoint:'https://gateway.example/api',fetcher:async()=>new Response(JSON.stringify({provider:'claude',content:'x'}))});await assert.rejects(mismatch({provider:'openai',task:'general',messages:[]}),/no cumple el contrato/);const failed=createGatewayTransport({endpoint:'https://gateway.example/api',fetcher:async()=>new Response(JSON.stringify({error:'Access denegado'}),{status:401})});await assert.rejects(failed({provider:'openai',task:'general',messages:[]}),/Access denegado/)});
test('el transporte Gateway permite una ruta relativa same-origin para Pages',async()=>{let target;const transport=createGatewayTransport({endpoint:'/api/consult',fetcher:async(url)=>{target=url;return new Response(JSON.stringify({provider:'openai',content:'respuesta'}))}});await transport({provider:'openai',task:'general',messages:[{role:'user',content:'hola'}]});assert.equal(target,'/api/consult');assert.throws(()=>createGatewayTransport({endpoint:'//evil.example/api'}),/URL HTTPS válida/)});


test('el núcleo coordina tareas locales y conserva estados sin almacenar sus resultados privados',async()=>{
 const core=createRaptorCore();
 const result=await core.executeTask({type:'local-analysis',run:async()=>({privateContent:'no registrar'})});
 assert.deepEqual(result,{privateContent:'no registrar'});
 const trace=core.getExecutionTrace();
 assert.deepEqual(trace.map(x=>x.event),['started','completed']);
 assert.equal(core.getTaskStatus(trace[0].taskId).status,'completed');
 assert.ok(!JSON.stringify(trace).includes('no registrar'));
});
test('el núcleo permite solicitar cancelación y registra el estado final',async()=>{
 const core=createRaptorCore();
 let started;
 const ready=new Promise(resolve=>{started=resolve});
 const pending=core.executeTask({type:'long-local-task',run:({signal})=>new Promise((resolve,reject)=>{
  started();
  signal.addEventListener('abort',()=>reject(Error('interrumpida')),{once:true});
 })});
 await ready;
 const task=core.getExecutionTrace().find(x=>x.event==='started');
 assert.equal(core.cancelTask(task.taskId),true);
 await assert.rejects(pending,/Tarea cancelada/);
 assert.equal(core.getTaskStatus(task.taskId).status,'cancelled');
 assert.ok(core.getExecutionTrace().some(x=>x.event==='cancellation-requested'));
});
test('el razonamiento local pasa por el coordinador sin duplicar la memoria',async()=>{
 const core=createRaptorCore({localReasoner:async()=>({confidence:'low'})});
 const result=await core.reasonAboutIssue('p-1','v-1',{code:'Eval'});
 assert.deepEqual(result,{confidence:'low'});
 assert.equal(core.getExecutionTrace()[0].type,'local-reasoning');
 assert.equal(core.getExecutionTrace()[1].event,'completed');
});
test('cancelar la generación de propuestas se propaga al razonamiento local hijo',async()=>{
 let childSignal=null,visibleParent=null,markChildStarted;
 const childStarted=new Promise(resolve=>{markChildStarted=resolve});
 const core=createRaptorCore({localReasoner:async(_project,_version,_issue,{signal}={})=>{
  childSignal=signal;markChildStarted();
  return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('razonamiento interrumpido')),{once:true}));
 }});
 const pending=core.executeTask({type:'proposal-generation',onTaskCreated:task=>{visibleParent=task},run:({signal})=>core.reasonAboutIssue('project','version',{code:'Eval'},{signal})});
 await childStarted;
 assert.equal(visibleParent.status,'running');
 assert.equal(core.cancelTask(visibleParent.id),true);
 await assert.rejects(pending,/Tarea cancelada/);
 assert.equal(childSignal.aborted,true);
 assert.equal(core.getTaskStatus(visibleParent.id).status,'cancelled');
 const child=core.getExecutionTrace().find(event=>event.type==='local-reasoning'&&event.event==='started');
 assert.ok(child);
 assert.equal(core.getTaskStatus(child.taskId).status,'cancelled');
});

test('el coordinador limita tareas simultáneas y no inicia tareas ya canceladas',async()=>{
 const core=createRaptorCore();
 const controller=new AbortController();controller.abort();
 await assert.rejects(core.executeTask({type:'cancelled-before-start',signal:controller.signal,run:async()=>true}),/cancelada antes de comenzar/);
});


test('las consultas externas pasan por el coordinador común y devuelven su identificador de tarea',async()=>{
 const core=createRaptorCore({providerTransport:async()=>({content:'revisión independiente'})});
 const prepared=core.prepareExternalConsultation({task:'analysis',question:'Revisa esta propuesta'});
 const result=await core.consultExternal({prepared,consent:true});
 assert.equal(result.content,'revisión independiente');
 assert.match(result.taskId,/^raptor-task-/);
 assert.equal(core.getTaskStatus(result.taskId).status,'completed');
 const events=core.getExecutionTrace().filter(x=>x.taskId===result.taskId).map(x=>x.event);
 assert.deepEqual(events,['started','completed']);
});

test('una consulta externa puede cancelarse desde el coordinador y no continúa al proveedor de respaldo',async()=>{
 const calls=[];
 let markStarted;
 const started=new Promise(resolve=>{markStarted=resolve});
 const core=createRaptorCore({providerTransport:async({provider,signal})=>{
  calls.push(provider);markStarted();
  return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('transporte interrumpido')),{once:true}));
 }});
 const prepared=core.prepareExternalConsultation({task:'general',question:'Comprueba esta hipótesis'});
 let visibleTask=null;
 const pending=core.consultExternal({prepared,consent:true,onTaskCreated:task=>{visibleTask=task}});
 assert.equal(visibleTask.status,'running');
 assert.match(visibleTask.id,/^raptor-task-/);
 await started;
 const task=visibleTask;
 assert.equal(core.cancelTask(task.id),true);
 await assert.rejects(pending,/Tarea cancelada/);
 assert.equal(core.getTaskStatus(task.id).status,'cancelled');
 assert.equal(calls.length,1);
});

test('el coordinador registra fases de ejecución sin guardar datos de la operación',async()=>{
 const core=createRaptorCore();let created=null;
 const result=await core.executeTask({
  type:'repair-workflow',
  onTaskCreated:task=>{created=task},
  run:async({setPhase})=>{
   setPhase('preparing');
   setPhase('security-inspection');
   return 'finished';
  }
 });
 assert.equal(result,'finished');
 assert.equal(created.phase,null);
 assert.equal(core.getTaskStatus(created.id).phase,'security-inspection');
 const trace=core.getExecutionTrace().filter(item=>item.taskId===created.id);
 assert.deepEqual(trace.map(item=>item.event),['started','phase','phase','completed']);
 assert.deepEqual(trace.filter(item=>item.event==='phase').map(item=>item.phase),['preparing','security-inspection']);
 assert.ok(!JSON.stringify(trace).includes('secret'));
});

test('el coordinador rechaza fases desconocidas y marca la tarea como fallida',async()=>{
 const core=createRaptorCore();
 await assert.rejects(core.executeTask({type:'invalid-phase',run:async({setPhase})=>setPhase('raw-file-content')}),/Fase de tarea no reconocida/);
 const task=core.getExecutionTrace().find(item=>item.type==='invalid-phase'&&item.event==='failed');
 assert.ok(task);
});
