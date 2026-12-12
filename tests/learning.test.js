import 'fake-indexeddb/auto';
import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../db.js';
import {
 saveLesson,listLessons,updateLessonState,createProposal,listProposals,
 updateProposalStatus,proposeFromIssue,reasonAboutIssue,findRelevantLessons,findHistoricalLessons,
 ensureInitialLessons
} from '../learning.js';
import { buildSafeDebuggerPatch,buildExternalContextFromProposal } from '../learning-ui.js';

let activeDb;
beforeEach(async()=>{await db.close();activeDb=db.TEMP+crypto.randomUUID().replaceAll('-','');db.use(activeDb)});
afterEach(async()=>{await db.close();await db.dropTemp(activeDb);db.use('oc-assistant')});

const executed={executed:true,result:'passed',date:'2026-12-07',environment:'Node / fake-indexeddb',evidence:'Prueba automatizada aislada superada'};
const projectLesson=(projectId,title,extra={})=>saveLesson({scope:'project',projectId,title,observations:'Observación documentada',tests:'Prueba descrita',...extra});
const deleteLesson=async id=>{const d=await db.open();await new Promise((resolve,reject)=>{const tx=d.transaction(['lessons'],'readwrite');tx.objectStore('lessons').delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})};

test('el contexto externo de propuestas excluye rutas y fragmentos de código',()=>{
 const packed=buildExternalContextFromProposal({
  title:'Revisar: Depuración',problem:'src/privado/secreto.js · línea 42 · debugger',
  evidence:'Código privado: const apiKey="valor-secreto";',
  patchHint:{code:'Depuración',path:'src/privado/secreto.js',line:42},
  hypotheses:['Quedó una instrucción de depuración.'],recommendation:'Inspeccionar antes de cambiar.',
  tests:'Volver a ejecutar las pruebas.'
 });
 const serialized=JSON.stringify(packed);
 assert.match(packed.issueSummary,/Depuración/);
 assert.match(packed.evidence,/análisis estático/);
 assert.ok(!serialized.includes('src/privado/secreto.js'));
 assert.ok(!serialized.includes('valor-secreto'));
 assert.ok(!serialized.includes('debugger'));
 assert.ok(!serialized.includes('línea 42'));
});

test('las categorías desconocidas no se copian al contexto externo',()=>{
 const packed=buildExternalContextFromProposal({patchHint:{code:'dato privado',path:'secreto.js'},problem:'secreto.js',evidence:'fragmento'});
 assert.equal(packed.issueSummary,'Se solicita revisar una señal del análisis local.');
 assert.ok(!JSON.stringify(packed).includes('dato privado'));
 assert.ok(!JSON.stringify(packed).includes('secreto.js'));
 assert.ok(!JSON.stringify(packed).includes('fragmento'));
});

test('separa lecciones privadas y reutilizables entre proyectos',async()=>{
 const local=await projectLesson('project-A','Privada A');
 const shared=await saveLesson({scope:'reusable',title:'Compartida'});
 const a=await listLessons('project-A'),b=await listLessons('project-B');
 assert.ok(a.some(x=>x.id===local.id));assert.ok(a.some(x=>x.id===shared.id));
 assert.ok(!b.some(x=>x.id===local.id));assert.ok(b.some(x=>x.id===shared.id));
});

test('exige ejecución real, fecha, entorno y evidencia para crear una lección verificada',async()=>{
 await assert.rejects(saveLesson({scope:'reusable',title:'Sin evidencia',status:'verified',observations:'Dato',tests:'Pruebas'}),/pruebas ejecutadas/i);
 const verified=await saveLesson({scope:'reusable',title:'Verificada',status:'verified',observations:'Observación',tests:'Prueba',testRun:executed});
 assert.equal(verified.status,'verified');assert.equal(verified.testRun.executed,true);assert.equal(verified.author,'user');assert.equal(verified.verifiedBy,'user');assert.equal(verified.source.type,'manual');
 await assert.rejects(saveLesson({scope:'reusable',title:'Autoría falsa',status:'verified',observations:'Obs',tests:'Prueba',verifiedBy:'raptor',testRun:executed}),/Raptor no ejecuta pruebas/);
 await assert.rejects(saveLesson({scope:'reusable',title:'Fecha ausente',status:'verified',observations:'Obs',tests:'Prueba',testRun:{...executed,date:''}}),/fecha/i);
 await assert.rejects(saveLesson({scope:'reusable',title:'Fecha imposible',status:'verified',observations:'Obs',tests:'Prueba',testRun:{...executed,date:'2026-02-30'}}),/fecha/i);
});

test('conserva fallos y bloquea la transición directa de fallida a verificada',async()=>{
 const one=await projectLesson('project-A','Experiencia');
 const failed=await updateLessonState(one.id,'failed');
 assert.equal(failed.status,'failed');assert.equal(failed.history.length,2);
 await assert.rejects(updateLessonState(one.id,'verified','Nueva prueba'),/Cambio de estado no permitido/);
 assert.equal((await listLessons('project-A')).find(x=>x.id===one.id).status,'failed');
});

test('solo permite sustituir una lección con enlace a otra lección activa compatible',async()=>{
 const old=await saveLesson({scope:'reusable',title:'Antigua',status:'verified',observations:'Obs',tests:'Prueba',testRun:executed});
 await assert.rejects(updateLessonState(old.id,'superseded'),/Lección sustituta/);
 const replacement=await saveLesson({scope:'reusable',title:'Nueva'});
 const done=await updateLessonState(old.id,'superseded','',replacement.id);
 assert.equal(done.status,'superseded');assert.equal(done.supersededBy,replacement.id);
 await assert.rejects(saveLesson({scope:'reusable',title:'Superseded directo',status:'superseded'}),/solo puede sustituirse/i);
});

test('las recomendaciones excluyen failed y superseded, pero el historial los conserva',async()=>{
 const active=await saveLesson({scope:'reusable',title:'Eval activa',tags:['eval','js'],status:'verified',observations:'Obs',tests:'Prueba',testRun:executed});
 const failed=await saveLesson({scope:'reusable',title:'Eval fallida',tags:['eval','js'],status:'failed',observations:'Falló'});
 const old=await saveLesson({scope:'reusable',title:'Eval antigua',tags:['eval','js'],status:'verified',observations:'Obs',tests:'Prueba',testRun:executed});
 await updateLessonState(old.id,'superseded','',active.id);
 const issue={code:'Eval',path:'src/app.js'},current=await findRelevantLessons('project-A',issue),history=await findHistoricalLessons('project-A',issue);
 assert.deepEqual(current.map(x=>x.id),[active.id]);
 assert.ok(history.some(x=>x.id===failed.id));assert.ok(history.some(x=>x.id===old.id));
});

test('las propuestas heurísticas se deduplican y enlazan lecciones vigentes',async()=>{
 await saveLesson({scope:'reusable',title:'Eval JS',tags:['eval','js'],observations:'Obs',tests:'Prueba',testRun:executed,status:'verified'});
 const issue={code:'Eval',path:'src/app.js',line:3,detail:'Se encontró eval()'};
 const first=await proposeFromIssue('project-A','project-A:1',issue),again=await proposeFromIssue('project-A','project-A:1',issue);
 assert.equal(first.id,again.id);assert.deepEqual(first.patchHint,{code:'Eval',path:'src/app.js',line:3});assert.equal(first.relatedLessons.length,1);assert.equal(first.relatedLessons[0].author,'user');assert.equal(first.relatedLessons[0].source.type,'manual');assert.equal(first.relatedLessons[0].verifiedBy,'user');
 assert.equal((await listProposals('project-A')).length,1);
});

test('las transiciones de propuesta registran historial y no aplican código',async()=>{
 const p=await createProposal({projectId:'project-A',title:'Revisar',problem:'Problema',evidence:'Hallazgo',recommendation:'Revisar antes de aplicar'});
 const approved=await updateProposalStatus(p.id,'approved-for-preparation','Permiso para preparar solamente');
 assert.equal(approved.status,'approved-for-preparation');assert.equal(approved.history.length,2);
 await assert.rejects(updateProposalStatus(p.id,'validated'),/Transición no permitida/);
});

test('redacta tokens y credenciales antes de persistir',async()=>{
 const secret='ghp_abcdefghijklmnopqrstuvwxyz1234567890';
 const item=await projectLesson('project-A','Credenciales',{observations:'Token '+secret+' api_key=AbCdEfGh1234567890'});
 assert.ok(!item.observations.includes(secret));assert.ok(!item.observations.includes('AbCdEfGh1234567890'));
 assert.ok(item.observations.includes('REDACTADO'));assert.ok(item.redactedFields.includes('observations'));
});

test('la memoria se detiene al alcanzar el límite del proyecto sin borrar datos',async()=>{
 for(let i=0;i<150;i++)await projectLesson('project-A','Lección '+i);
 await assert.rejects(projectLesson('project-A','Lección extra'),/Memoria llena/);
 assert.equal((await listLessons('project-A')).length,150);
});

test('la primera lección offline se crea una sola vez y no se verifica prematuramente',async()=>{
 assert.equal(await ensureInitialLessons(),true);assert.equal(await ensureInitialLessons(),false);
 const rows=await listLessons('project-B'),seed=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-001'),ci=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-004');
 assert.ok(seed);assert.equal(seed.status,'experimental');assert.equal(seed.verificationBlocked,true);
 assert.ok(ci);assert.equal(ci.status,'verified');assert.equal(ci.testRun.result,'passed');assert.equal(ci.author,'raptor');assert.equal(ci.verifiedBy,'external-tool');assert.equal(ci.source.type,'seed');
 await assert.rejects(updateLessonState(seed.id,'verified'),/comprobación pendiente/);
});

test('completa semillas parcialmente presentes sin duplicar las existentes',async()=>{
 await ensureInitialLessons();
 const rows=await listLessons('project-B'),seed=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-001');
 assert.ok(seed);
 await deleteLesson(seed.id);
 assert.equal(await ensureInitialLessons(),true);
 const after=await listLessons('project-B');
 for(const key of ['RAPTOR-LEARN-001','RAPTOR-LEARN-004'])assert.equal(after.filter(x=>x.sourceKey===key).length,1);
});

test('dos inicializaciones concurrentes de semillas no crean duplicados',async()=>{
 const results=await Promise.allSettled([ensureInitialLessons(),ensureInitialLessons()]);
 assert.ok(results.every(x=>x.status==='fulfilled'));
 const rows=await listLessons('project-B');
 for(const key of ['RAPTOR-LEARN-001','RAPTOR-LEARN-004'])assert.equal(rows.filter(x=>x.sourceKey===key).length,1);
});

test('una prueba manual conserva procedencia explícita y puede sustituir una semilla experimental',async()=>{
 await ensureInitialLessons();
 const seed=(await listLessons('project-B')).find(x=>x.sourceKey==='RAPTOR-LEARN-001');
 const evidence=await saveLesson({scope:'reusable',author:'user-reported',source:{type:'manual-test',ref:'selftest_2026-12-07T19:27:48.425Z',context:'Samsung Galaxy A05 · Android 10 · Chrome 158 · modo avión después de reiniciar'},title:'Apertura en frío offline comprobada en Galaxy A05',observations:'El usuario confirmó que Raptor abrió desde cero tras reiniciar el teléfono sin conexión y revisó los proyectos guardados.',tests:'Reinicio del dispositivo, modo avión y apertura desde el icono; autodiagnóstico posterior.',limitations:'Evidencia limitada a este dispositivo, navegador, origen y caché r47; no demuestra universalidad.',status:'verified',testRun:{executed:true,result:'passed',date:'2026-12-07',environment:'Samsung Galaxy A05 · Android 10 · Chrome 158 · caché r47',evidence:'Declaración directa del usuario; ejecución 2026-12-07T19:27:48.425Z'}});
 const old=await updateLessonState(seed.id,'superseded','',evidence.id);
 assert.equal(evidence.author,'user-reported');assert.equal(evidence.source.type,'manual-test');assert.equal(evidence.verifiedBy,'user');
 assert.equal(old.status,'superseded');assert.equal(old.supersededBy,evidence.id);
});

test('completa semillas parcialmente presentes sin duplicar las existentes',async()=>{
 await ensureInitialLessons();
 const rows=await listLessons('project-B'),seed=rows.find(x=>x.sourceKey==='RAPTOR-LEARN-001');
 assert.ok(seed);
 await deleteLesson(seed.id);
 assert.equal(await ensureInitialLessons(),true);
 const after=await listLessons('project-B');
 for(const key of ['RAPTOR-LEARN-001','RAPTOR-LEARN-004'])assert.equal(after.filter(x=>x.sourceKey===key).length,1);
});

test('dos inicializaciones concurrentes de semillas no crean duplicados',async()=>{
 const results=await Promise.allSettled([ensureInitialLessons(),ensureInitialLessons()]);
 assert.ok(results.every(x=>x.status==='fulfilled'));
 const rows=await listLessons('project-B');
 for(const key of ['RAPTOR-LEARN-001','RAPTOR-LEARN-004'])assert.equal(rows.filter(x=>x.sourceKey===key).length,1);
});

test('una prueba manual conserva procedencia explícita y puede sustituir una semilla experimental',async()=>{
 await ensureInitialLessons();
 const seed=(await listLessons('project-B')).find(x=>x.sourceKey==='RAPTOR-LEARN-001');
 const evidence=await saveLesson({scope:'reusable',author:'user',source:{type:'manual-test',ref:'selftest_2026-12-07T19:27:48.425Z',context:'Samsung Galaxy A05 · Android 10 · Chrome 158 · modo avión después de reiniciar'},title:'Apertura en frío offline comprobada en Galaxy A05',observations:'El usuario confirmó que Raptor abrió desde cero tras reiniciar el teléfono sin conexión y revisó los proyectos guardados.',tests:'Reinicio del dispositivo, modo avión y apertura desde el icono; autodiagnóstico posterior.',limitations:'Evidencia limitada a este dispositivo, navegador, origen y caché r47; no demuestra universalidad.',status:'verified',testRun:{executed:true,result:'passed',date:'2026-12-07',environment:'Samsung Galaxy A05 · Android 10 · Chrome 158 · caché r47',evidence:'Declaración directa del usuario; ejecución 2026-12-07T19:27:48.425Z'}});
 const old=await updateLessonState(seed.id,'superseded','',evidence.id);
 assert.equal(evidence.author,'user');assert.equal(evidence.source.type,'manual-test');assert.equal(evidence.verifiedBy,'user');
 assert.equal(old.status,'superseded');assert.equal(old.supersededBy,evidence.id);
});

test('dos transiciones incompatibles simultáneas de una propuesta: solo una se confirma',async()=>{
 const p=await createProposal({projectId:'project-race',title:'Carrera',problem:'Dos pestañas',evidence:'Estado inicial',recommendation:'Revisar'});
 const results=await Promise.allSettled([
  updateProposalStatus(p.id,'approved-for-preparation','Aprobación'),
  updateProposalStatus(p.id,'approved-for-preparation','Aprobación duplicada')
 ]);
 const passed=results.filter(x=>x.status==='fulfilled'),failed=results.filter(x=>x.status==='rejected');
 assert.equal(passed.length,1,'solo una transición incompatible debe confirmarse');
 assert.equal(failed.length,1,'la transición que llega después debe rechazarse');
 const current=(await listProposals('project-race'))[0];
 assert.equal(current.status,'approved-for-preparation');
 assert.equal(current.history.length,2);
 assert.equal(current.revision,2);
});


test('la procedencia se conserva y una lección Raptor no se confunde con una aportada por el usuario',async()=>{
 const manual=await projectLesson('project-A','Manual');
 const generated=await saveLesson({scope:'project',projectId:'project-A',author:'raptor',source:{type:'patch-accept',ref:'project-A:2',context:'Cambio guardado por Raptor'},title:'Generada'});
 const rows=await listLessons('project-A');
 assert.equal(manual.author,'user');assert.equal(manual.source.type,'manual');
 assert.equal(generated.author,'raptor');assert.equal(generated.source.ref,'project-A:2');
 assert.ok(rows.some(x=>x.id===manual.id&&x.author==='user'));
 assert.ok(rows.some(x=>x.id===generated.id&&x.author==='raptor'));
});

test('aceptar un cambio registra author raptor-generated y conserva compatibilidad con raptor',async()=>{
 const context='baseVersionId=project-A:2; baseVersionNumber=2; resultVersionId=project-A:3; file=src/main.js; patchFingerprint='+'a'.repeat(64);
 const generated=await saveLesson({scope:'project',projectId:'project-A',author:'raptor-generated',source:{type:'patch-accept',ref:'project-A:3',context},title:'Cambio de Raptor'});
 const legacy=await saveLesson({scope:'project',projectId:'project-A',author:'raptor',source:{type:'patch-accept',ref:'project-A:2',context:'Registro anterior'},title:'Cambio anterior'});
 assert.equal(generated.author,'raptor-generated');
 assert.equal(legacy.author,'raptor');
 assert.equal((await listLessons('project-A')).find(x=>x.id===generated.id).author,'raptor-generated');
});

test('patch-accept rechaza referencias ausentes y procedencia generada incompleta o incoherente',async()=>{
 await assert.rejects(saveLesson({scope:'project',projectId:'project-A',author:'raptor',source:{type:'patch-accept',context:'Registro sin versión'},title:'Sin referencia'}),/necesita la referencia/i);
 await assert.rejects(saveLesson({scope:'project',projectId:'project-A',author:'raptor-generated',source:{type:'patch-accept',ref:'project-A:3',context:'Cambio sin contexto estructurado'},title:'Sin contexto'}),/versión base/i);
 const wrongRef='baseVersionId=project-A:2; baseVersionNumber=2; resultVersionId=project-A:4; file=src/main.js; patchFingerprint='+'b'.repeat(64);
 await assert.rejects(saveLesson({scope:'project',projectId:'project-A',author:'raptor-generated',source:{type:'patch-accept',ref:'project-A:3',context:wrongRef},title:'Referencia incoherente'}),/versión base/i);
 const badHash='baseVersionId=project-A:2; baseVersionNumber=2; resultVersionId=project-A:3; file=src/main.js; patchFingerprint=not-a-sha';
 await assert.rejects(saveLesson({scope:'project',projectId:'project-A',author:'raptor-generated',source:{type:'patch-accept',ref:'project-A:3',context:badHash},title:'Huella inválida'}),/versión base/i);
});

test('fake-indexeddb emite TransactionInactiveError al escribir tras completar la transacción',async()=>{
 const d=await db.open();
 const tx=d.transaction(['lessons'],'readwrite');
 const store=tx.objectStore('lessons');
 await new Promise((resolve,reject)=>{
  tx.oncomplete=resolve;
  tx.onerror=()=>reject(tx.error||Error('La transacción de prueba falló'));
  tx.onabort=()=>reject(tx.error||Error('La transacción de prueba fue abortada'));
 });
 assert.throws(()=>store.put({id:'late-write',title:'No debe guardarse'}),error=>error?.name==='TransactionInactiveError');
 assert.equal(await db.get('lessons','late-write'),undefined);
});

test('la tabla completa de transiciones de propuestas coincide con el contrato',async()=>{
 const make=()=>createProposal({projectId:'transition-contract',title:'Contrato',problem:'Prueba de transición',evidence:'Estado controlado',recommendation:'Sin cambios'});
 const main=await make();
 const approved=await updateProposalStatus(main.id,'approved-for-preparation');
 await assert.rejects(updateProposalStatus(main.id,'validated'),/Transición no permitida/);
 const prepared=await updateProposalStatus(main.id,'prepared');
 await assert.rejects(updateProposalStatus(main.id,'rejected'),/Transición no permitida/);
 const applied=await updateProposalStatus(main.id,'applied','Cambio guardado e integridad comprobada; sin pruebas funcionales.');
 const validated=await updateProposalStatus(main.id,'validated','Pruebas funcionales descritas y superadas.');
 for(const terminal of ['proposed','approved-for-preparation','prepared','applied','failed','rejected'])await assert.rejects(updateProposalStatus(main.id,terminal),/Transición no permitida/);
 assert.equal(applied.status,'applied');assert.equal(validated.status,'validated');assert.equal(validated.history.length,5);
 const rejected=await make();await updateProposalStatus(rejected.id,'rejected');
 await assert.rejects(updateProposalStatus(rejected.id,'approved-for-preparation'),/Transición no permitida/);
 const failed=await make();await updateProposalStatus(failed.id,'approved-for-preparation');await updateProposalStatus(failed.id,'prepared');
 assert.equal((await updateProposalStatus(failed.id,'failed')).status,'failed');
});


test('al verificar una lección experimental se registra que la verificación la aportó el usuario',async()=>{
 const item=await projectLesson('project-A','Verificación manual',{observations:'Observación registrada',tests:'Prueba ejecutada y superada',testRun:executed});
 assert.equal(item.status,'experimental');
 const verified=await updateLessonState(item.id,'verified');
 assert.equal(verified.status,'verified');assert.equal(verified.verifiedBy,'user');assert.equal(verified.author,'user');
});

test('la procedencia también se somete a redacción de posibles secretos',async()=>{
 const item=await saveLesson({scope:'reusable',author:'user',source:{type:'manual',ref:'normal',context:'api_key=AbCdEfGh1234567890'},title:'Fuente sensible'});
 assert.ok(!item.source.context.includes('AbCdEfGh1234567890'));
 assert.ok(item.source.context.includes('REDACTADO'));
 assert.ok(item.redactedFields.includes('source'));
});


test('el razonamiento local separa hechos, hipótesis y alternativas sin guardar ni modificar datos',async()=>{
 const before=await listProposals('reasoning-project');
 const result=await reasonAboutIssue('reasoning-project','reasoning-project:1',{code:'Eval',path:'src/app.js',line:8,detail:'Se encontró eval()'});
 assert.equal(result.confidence,'low');
 assert.match(result.evidence,/señal estática no demuestra/i);
 assert.equal(result.observedFacts.length,3);
 assert.equal(result.hypotheses.length,1);
 assert.ok(result.alternatives.some(x=>/intencional/i.test(x)));
 assert.ok(result.reasoning.some(x=>/no se ejecutó/i.test(x)));
 assert.equal((await listProposals('reasoning-project')).length,before.length);
});

test('el razonamiento consulta lecciones vigentes e históricas sin reutilizar fallos',async()=>{
 const verified=await saveLesson({scope:'reusable',title:'Uso de eval revisado',tags:['eval','js'],status:'verified',observations:'Se comprobó el contexto',tests:'Prueba documentada',testRun:executed});
 const failed=await saveLesson({scope:'reusable',title:'Sustitución insegura de eval',tags:['eval','js'],status:'failed',observations:'La sustitución rompió el comportamiento'});
 const result=await reasonAboutIssue('reasoning-project','reasoning-project:2',{code:'Eval',path:'src/app.js',line:4,detail:'Se encontró eval()'});
 assert.ok(result.relatedLessons.some(x=>x.id===verified.id));
 assert.ok(!result.relatedLessons.some(x=>x.id===failed.id));
 assert.ok(result.historicalLessons.some(x=>x.id===failed.id));
 assert.equal(result.confidence,'moderate');
 assert.match(result.risks,/Sustitución insegura de eval/);
 assert.match(result.recommendation,/confirma la causa/i);
});

test('el razonamiento rechaza entradas sin proyecto o versión de origen',async()=>{
 await assert.rejects(reasonAboutIssue('','version',{code:'Eval'}),/proyecto y una versión/i);
 await assert.rejects(reasonAboutIssue('project','',{}),/proyecto y una versión/i);
 await assert.rejects(reasonAboutIssue('project','version',null),/formato válido/i);
});

test('el razonamiento incorpora un fragmento real acotado y redacta secretos antes de exponerlo',async()=>{
 const secret='ghp_abcdefghijklmnopqrstuvwxyz1234567890';
 const source='const a = 1;\nconst b = 2;\nconst c = 3;\nconst result = eval(input);\nconst d = 5;\nconst e = 6;\nconst f = 7;';
 const fragment='  1 | '+source.split('\n')[0]+'\n  2 | '+source.split('\n')[1]+'\n  3 | '+source.split('\n')[2]+'\n> 4 | '+source.split('\n')[3]+'\n  5 | '+source.split('\n')[4]+'\n  6 | '+source.split('\n')[5]+'\n  7 | '+source.split('\n')[6];
 const result=await reasonAboutIssue('reasoning-context','reasoning-context:1',{code:'Eval',path:'src/app.js',line:4,detail:'Se encontró eval()',sourceContext:fragment+'\nconst token = "'+secret+'";'});
 assert.match(result.evidence,/const result = eval/);
 assert.match(result.evidence,/CONTEXTO|Contexto de código leído/i);
 assert.ok(!result.evidence.includes(secret));
 assert.match(result.evidence,/TOKEN GITHUB REDACTADO/);
 assert.match(result.risks,/fragmento leído es limitado/i);
 assert.ok(result.evidence.length<3000);
});

test('el razonamiento funciona sin fragmento cuando el archivo no está disponible',async()=>{
 const result=await reasonAboutIssue('reasoning-context','reasoning-context:2',{code:'Eval',path:'missing.js',line:10});
 assert.doesNotMatch(result.evidence,/Contexto de código leído/);
 assert.match(result.reasoning.join(' '),/No se recibió un fragmento/i);
});

test('una propuesta preparada puede volver a autorizarse sin aplicar código',async()=>{
 const p=await createProposal({projectId:'patch-flow',title:'Revisar debugger',problem:'src/app.js línea 2',evidence:'Hallazgo estático',recommendation:'Retirar si no es intencional',patchHint:{code:'Depuración',path:'src/app.js',line:2}});
 await updateProposalStatus(p.id,'approved-for-preparation','Autorizada para preparar');
 const prepared=await updateProposalStatus(p.id,'prepared','Diff preparado; no guardado');
 assert.equal(prepared.status,'prepared');
 const retry=await updateProposalStatus(p.id,'approved-for-preparation','El usuario descartó el diff y desea reintentar');
 assert.equal(retry.status,'approved-for-preparation');
 assert.equal(retry.history.length,4);
 assert.deepEqual(retry.patchHint,{code:'Depuración',path:'src/app.js',line:2});
});

test('solo prepara la eliminación de una instrucción debugger aislada y única',()=>{
 const safe=buildSafeDebuggerPatch('const a = 1;\ndebugger;\nconst b = 2;',2);
 assert.deepEqual(safe,{find:'debugger;\n',replace:''});
 assert.equal(buildSafeDebuggerPatch('const note = "debugger;";',1),null);
 assert.equal(buildSafeDebuggerPatch('// debugger;\nconst a = 1;',1),null);
 assert.equal(buildSafeDebuggerPatch('debugger;\ndebugger;\n',1),null);
 assert.equal(buildSafeDebuggerPatch('debugger;\r\nconst a = 1;',1).find,'debugger;\r\n');
 assert.equal(buildSafeDebuggerPatch('debugger;',2),null);
});

test('un cambio preparado pasa a guardado y exige evidencia para validarse',async()=>{
 const p=await createProposal({projectId:'applied-flow',title:'Cambio seguro',problem:'Retirar debugger',evidence:'Instrucción aislada',recommendation:'Eliminar línea'});
 await updateProposalStatus(p.id,'approved-for-preparation','Autorizada');
 await updateProposalStatus(p.id,'prepared','Diff listo');
 const applied=await updateProposalStatus(p.id,'applied','El usuario aceptó el cambio y la integridad del snapshot fue comprobada; no hubo pruebas funcionales.');
 assert.equal(applied.status,'applied');
 await assert.rejects(updateProposalStatus(p.id,'validated',''),/obligatorio/);
 const validated=await updateProposalStatus(p.id,'validated','Prueba manual de arranque y navegación superada en entorno registrado.');
 assert.equal(validated.status,'validated');
});


test('reasonAboutIssue respeta una cancelación recibida antes de consultar la memoria',async()=>{
 const controller=new AbortController();controller.abort();
 await assert.rejects(reasonAboutIssue('cancelled-project','cancelled-project:1',{code:'Eval'},{signal:controller.signal}),/Razonamiento cancelado/);
});

test('proposeFromIssue descarta el razonamiento si el proyecto dejó de estar vigente',async()=>{
 let checks=0;
 await assert.rejects(proposeFromIssue('stale-project','stale-project:1',{code:'Eval'}, {
  isCurrent:async()=>++checks===1,
  reasoner:async()=>({title:'Propuesta obsoleta',problem:'El proyecto cambió',evidence:'Hecho',recommendation:'No guardar'})
 }),/proyecto cambió durante el razonamiento/i);
 assert.equal(checks,2);
 assert.equal((await listProposals('stale-project')).length,0);
});

test('proposeFromIssue usa el razonador inyectado una sola vez y conserva su resultado',async()=>{
 let calls=0;
 const issue={code:'Eval',path:'src/app.js',line:9,detail:'Se encontró eval()'};
 const result=await proposeFromIssue('central-core','central-core:1',issue,{
  reasoner:async(projectId,versionId,currentIssue)=>{
   calls++;
   assert.equal(projectId,'central-core');
   assert.equal(versionId,'central-core:1');
   assert.equal(currentIssue,issue);
   return {
    title:'Revisar: Eval',problem:'src/app.js · línea 9 · Se encontró eval()',
    evidence:'Hecho observado',observedFacts:['Hecho observado'],
    hypotheses:['Hipótesis prudente'],alternatives:['Puede ser intencional.'],
    reasoning:['No se ejecutó el proyecto.'],cause:'Causa posible',
    recommendation:'Inspeccionar antes de cambiar',tests:'Probar tras revisar',
    risks:'No es un diagnóstico confirmado.',confidence:'low',
    relatedLessons:[],historicalLessons:[],affectedFiles:['src/app.js']
   };
  }
 });
 assert.equal(calls,1);
 assert.deepEqual(result.observedFacts,['Hecho observado']);
 assert.deepEqual(result.hypotheses,['Hipótesis prudente']);
 assert.deepEqual(result.reasoning,['No se ejecutó el proyecto.']);
 assert.match(result.alternatives,/intencional/);
 const stored=(await listProposals('central-core'))[0];
 assert.deepEqual(stored.observedFacts,['Hecho observado']);
 assert.deepEqual(stored.hypotheses,['Hipótesis prudente']);
 assert.deepEqual(stored.reasoning,['No se ejecutó el proyecto.']);
});
