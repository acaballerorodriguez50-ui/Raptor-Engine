import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const controller=readFileSync(new URL('../workspace-ui.js',import.meta.url),'utf8');
const cssFallback=readFileSync(new URL('../raptor.css',import.meta.url),'utf8');
const predatorCss=readFileSync(new URL('../raptor-predator-core.css',import.meta.url),'utf8');
const worker=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const assistant=readFileSync(new URL('../coding-assistant-ui.js',import.meta.url),'utf8');
const legacyImport=readFileSync(new URL('../legacy-assistant-import.js',import.meta.url),'utf8');
const learningUi=readFileSync(new URL('../learning-ui.js',import.meta.url),'utf8');
const vcs=readFileSync(new URL('../vcs.js',import.meta.url),'utf8');
const analysisCoordinator=readFileSync(new URL('../project-analysis.js',import.meta.url),'utf8');
const repairWorkflow=readFileSync(new URL('../repair-workflow.js',import.meta.url),'utf8');
const raptorCore=readFileSync(new URL('../raptor-core.js',import.meta.url),'utf8');
const security=readFileSync(new URL('../security.js',import.meta.url),'utf8');

test('la pantalla de trabajo ofrece cinco áreas y cada pestaña apunta a un panel real',()=>{
  const targets=[...html.matchAll(/data-workspace-target="([^"]+)"/g)].map(x=>x[1]);
  const panels=[...html.matchAll(/data-workspace-panel="([^"]+)"/g)].map(x=>x[1]);
  assert.deepEqual(targets,['files','analysis','assistant','changes','history']);
  assert.deepEqual(panels,['files','history','assistant','analysis','changes']);
  for(const name of targets){
    assert.match(html,new RegExp('id="workspace'+name[0].toUpperCase()+name.slice(1)+'"'));
    assert.match(html,new RegExp('aria-controls="workspace'+name[0].toUpperCase()+name.slice(1)+'"'));
  }
});

test('el asistente integrado tiene una pestaña real y reutiliza el editor existente',()=>{
 assert.match(html,/id="workspaceAssistant"[^>]*data-workspace-panel="assistant"/);
 assert.match(html,/id="codingAssistantFiles"/);
 assert.match(html,/id="codingAssistantPrepare"/);
 assert.match(html,/id="codingAssistantAnalyze"/);
 assert.match(html,/id="codingAssistantExplain"/);
 assert.match(app,/initCodingAssistantPanel\(\{projectId:id,core:raptorAI/);
 assert.match(app,/assistantEditor\.selectFile\(path\)/);
 assert.match(controller,/assistant:'Programa, analiza y consulta/);
});
test('los módulos del asistente se incluyen en la caché offline versionada',()=>{
 assert.match(worker,/'coding-assistant-adapter\.js'/);
 assert.match(worker,/'coding-assistant-ui\.js'/);
 assert.match(worker,/'repair-workflow\.js'/);
 assert.match(worker,/const VER='0\.3\.3',PFX='oc-dev-',C=PFX\+VER\+'-r\d+'/);
});
test('la navegación mantiene una sola sección abierta y admite teclado',()=>{
  assert.match(controller,/for\(const item of panels\)item\.open=item===panel/);
  assert.match(controller,/ArrowLeft.*ArrowRight.*Home.*End/);
  assert.match(controller,/aria-selected/);
  assert.match(controller,/window\.RaptorWorkspace/);
  assert.match(controller,/workspace-ready/);
  assert.match(cssFallback,/workspace-ready/);
});

test('el service worker incluye el controlador nuevo y usa una caché versionada',()=>{
  assert.match(worker,/'workspace-ui\.js'/);
  assert.match(worker,/const VER='0\.3\.3'/);
  assert.match(worker,/C=PFX\+VER\+'-r\d+'/);
});

test('un cambio aprobado solicita el reanálisis de la versión guardada al coordinador compartido',()=>{
  assert.match(app,/raptorAI\.executeTask\(\{\s*type:'repair-workflow'/);
  assert.match(repairWorkflow,/expectedVersionId: saved\.id/);
  assert.match(repairWorkflow,/vcs\.read\(saved\.id\)/);
  assert.match(app,/window\.RaptorWorkspace\?\.activate\('analysis'\)/);
  assert.match(app,/No ejecuta el proyecto ni demuestra que funcione correctamente\./);
});


test('RaptorCore registra fases seguras y Repair Workflow las comunica sin exponer archivos',()=>{
 assert.ok(raptorCore.includes("setPhase(phase)"));
 assert.ok(raptorCore.includes("event:'phase',phase"));
 assert.ok(raptorCore.includes("phase:task.phase??null"));
 assert.ok(repairWorkflow.includes("setPhase?.('security-inspection')"));
 assert.ok(repairWorkflow.includes("setPhase?.('saving')"));
 assert.ok(repairWorkflow.includes("setCancellable?.(false)"));
 assert.ok(repairWorkflow.includes("signal?.aborted"));
 assert.match(app,/Seguimiento Raptor:/);
 assert.match(app,/getExecutionTrace\(\)/);
});

test('Security es una dependencia interna obligatoria del flujo de reparación',()=>{
 assert.ok(repairWorkflow.includes("import { inspectSecurityChanges } from './security.js'"));
 assert.ok(repairWorkflow.includes("inspectSecurityChanges(changedFiles)"));
 assert.ok(repairWorkflow.includes("securityBlocked: true"));
 assert.ok(repairWorkflow.includes("securityReport.findings.length > 0"));
 assert.match(app,/Raptor bloqueó el guardado por seguridad/);
});

test('un fallo al refrescar la interfaz no oculta que la reparación ya quedó guardada',()=>{
 const start=app.indexOf("$('patchAccept').onclick");
 const end=app.indexOf("document.addEventListener('raptor-legacy-imported'",start);
 const handler=app.slice(start,end);
 assert.match(handler,/await acknowledgeSequenceRepair\(saved\)/);
 assert.match(handler,/try\{\s*await renderWork\(\);/);
 assert.match(handler,/La versión quedó guardada y verificada, pero no se pudo actualizar la vista/);
 assert.match(handler,/V\.log\('warn','La versión #'\+saved\.n\+' se guardó y verificó, pero la vista no pudo actualizarse/);
});

test('Análisis, Asistente y Reparaciones utilizan un único coordinador',()=>{
  assert.match(app,/createProjectAnalysis\(/);
  assert.match(app,/analysis:projectAnalysis/);
  assert.match(app,/projectAnalysis\.request\(\{projectId:id,expectedVersionId:latest\.id\}\)/);
  assert.match(app,/projectAnalysis\.cancel\(\)/);
  assert.doesNotMatch(app,/analyzeSnapshot\(latest,files,\{signal\}\)/);
  assert.doesNotMatch(app,/analyzeSnapshot\(saved,verified\)/);
  assert.match(assistant,/analysis\.request\(\{projectId,expectedVersionId:workspace\.version\.id\}\)/);
  assert.match(assistant,/analysis\.readFiles\(projectId,input\.latest\.id\)/);
  assert.doesNotMatch(assistant,/analyzeSnapshot/);
  assert.match(html,/id="codingAssistantAnalyze" type="button">Ver hallazgos</);
  assert.match(analysisCoordinator,/active\?\.key===key/);
  assert.match(analysisCoordinator,/cached\?\.key===key/);
  assert.match(analysisCoordinator,/El resultado obsoleto fue descartado/);
  assert.match(analysisCoordinator,/core\.executeTask/);
  const generate=learningUi.indexOf('async function generateProposals');
  const prepare=learningUi.indexOf('async function preparePreview',generate);
  const advanced=learningUi.slice(generate,prepare);
  assert.doesNotMatch(advanced,/analyzeSnapshot|V\.snaps|V\.read/);
  assert.match(learningUi,/return \{generateProposals\}/);
});


test('el área Análisis permite cancelar una ejecución compartida iniciada desde el Asistente',()=>{
 assert.match(html,/id="analysisCancel" type="button" hidden disabled>Cancelar análisis compartido/);
 assert.match(app,/onStateChange:state=>\{const button=\$\('analysisCancel'\)/);
 assert.match(app,/\$\('analysisCancel'\)\.onclick=\(\)=>\{projectAnalysis\.cancel\(\)\}/);
 assert.match(assistant,/analysis\.request\(\{projectId,expectedVersionId:workspace\.version\.id\}\)/);
 assert.doesNotMatch(assistant,/analysis\.cancel\(/);
});

test('la consulta externa muestra destinos posibles y consume la autorización después del intento',()=>{
  assert.match(learningUi,/Proveedores que podrían recibir la consulta/);
  assert.match(learningUi,/preview\.providers/);
  assert.match(learningUi,/preparedConsultation=null/);
  assert.match(learningUi,/prepara una vista previa nueva y autoriza de nuevo/);
  assert.match(learningUi,/sendButton\.disabled=true/);
});

test('la importación GitHub usa el coordinador común y un solo control de cancelación',()=>{
  const start=app.indexOf("$('ghOpen').onclick=");
  const end=app.indexOf("$('msgX').onclick",start);
  const command=app.slice(start,end);
  assert.match(command,/raptorAI\.executeTask\(\{type:'github-import'/);
  assert.match(command,/importGitHubProject\(\{\.\.\.options,signal\}\)/);
  assert.match(command,/raptorAI\.cancelTask\(importTaskId\)/);
  assert.doesNotMatch(command,/new AbortController\(\)/);
  assert.doesNotMatch(command,/importController/);
  assert.match(command,/onPhase:phase=>\{if\(phase==='saving'\)[\s\S]*?false\}/);
  assert.match(command,/phase==='finalizing'/);
});

test('guardar y cargar copias usan el coordinador común y un único control de cancelación',()=>{
  assert.match(html,/id="backupProgress"/);
  assert.match(html,/id="backupCancel"/);
  const start=app.indexOf("let backupTaskId=null;");
  const end=app.indexOf("// Prepara cambios procedentes del análisis local",start);
  const command=app.slice(start,end);
  assert.match(command,/raptorAI\.executeTask\(\{[\s\S]*?type:'backup-create'/);
  assert.match(command,/type:'backup-load'/);
  assert.match(command,/raptorAI\.cancelTask\(backupTaskId\)/);
  assert.match(command,/V\.makeProjectBackup\(id,\{signal,setCancellable,onPhase/);
  assert.match(command,/V\.loadAnyBackup\(id,bytes,options\)/);
  assert.match(command,/phase==='atomic-write'/);
});

test('los cambios manuales y las propuestas comparten una sola revisión segura',()=>{
  assert.equal((app.match(/function showPreparedPatch\(/g)||[]).length,1);
  assert.equal((app.match(/pendingPatch=\{/g)||[]).length,1);
  assert.match(app,/showPreparedPatch\(\{id:pid,base,files,prepared,proposal\}\)/);
  assert.match(app,/showPreparedPatch\(\{id,base,files,prepared\}\)/);
  assert.match(app,/function clearPatchReview\(\)/);
});

test('marcar una versión estable no duplica la exportación de copias',()=>{
  const stable=app.indexOf("B('Marcar como estable'");
  const restore=app.indexOf("B('Volver a esta versión'",stable);
  const action=app.slice(stable,restore);
  assert.match(action,/V\.markStable\(s\.id\)/);
  assert.doesNotMatch(action,/makeBackup|makeProjectBackup|zipIt/);
  assert.match(app,/V\.makeBackup\(selected\.id\)/);
  assert.match(app,/V\.makeProjectBackup\(id,\{signal,setCancellable,onPhase/);
});

test('la cabecera refleja la sección actual y el proyecto abierto',()=>{
  assert.match(html,/id="sectionLabel"[^>]*>Mis proyectos</);
  assert.ok(app.includes("$('sectionLabel').textContent=ss.name"));
  assert.match(app,/label\.textContent=v==='home'\?'Mis proyectos'/);
});

test('el menú contextual queda sobre la barra general y se desplaza horizontalmente',()=>{
  assert.match(predatorCss,/overflow-x:auto/);
  assert.match(predatorCss,/#work>#workspaceNav\{position:fixed/);
  assert.match(predatorCss,/bottom:calc\(66px \+ env\(safe-area-inset-bottom\)\)/);
});

test('Configuración muestra iconos lineales y describe la protección real',()=>{
  assert.match(html,/<h3><svg viewBox="0 0 24 24" aria-hidden="true">/);
  assert.match(html,/Seguridad<\/h3>/);
  assert.match(html,/no puede garantizar que detecte todos los secretos/);
});

test('las copias registran generación y descarga iniciada sin afirmar que ya se guardaron',()=>{
  assert.match(vcs,/copia de versión generada/);
  assert.match(vcs,/descarga de copia iniciada/);
  assert.match(vcs,/pendiente de verificación/);
});

test('la interfaz muestra las reparaciones automáticas y recupera avisos pendientes al reabrir',()=>{
  assert.match(vcs,/pendingSequenceRepairs/);
  assert.match(vcs,/markSequenceRepairReported/);
  assert.match(app,/sequenceRepairNote/);
  assert.match(app,/V\.pendingSequenceRepairs\(\)/);
  assert.match(app,/Resultado de reparaciones pendientes/);
  assert.match(app,/V\.markSequenceRepairReported/);
});

test('el inicio muestra el estado persistente del autodiagnóstico',()=>{
  assert.match(html,/id="healthStatus"/);
  assert.match(html,/id="healthSummary"/);
  assert.match(html,/id="healthDetail"/);
  assert.match(html,/id="healthRunNow"/);
  assert.match(app,/HEALTH_INTERVAL=24\*60\*60\*1000/);
  assert.match(app,/setInterval\(\(\)=>void runDiagnostic\(false\),15\*60\*1000\)/);
  assert.match(app,/document\.addEventListener\('visibilitychange'/);
});

test('el autodiagnóstico usa un único comando con dos capas de ejecución',()=>{
  assert.equal((app.match(/async function runDiagnostic\(/g)||[]).length,1);
  assert.equal((app.match(/async function runAutomaticDiagnostic\(/g)||[]).length,0);
  assert.match(app,/\$\('healthRunNow'\)\.onclick=\(\)=>void runDiagnostic\(true\)/);
  assert.match(app,/\$\('tt'\)\.onclick=\(\)=>void runDiagnostic\(true,\{showReport:true\}\)/);
});

test('el registro de actividad comparte un comando con capa reciente y detallada',()=>{
  assert.equal((app.match(/async function showActivityLog\(/g)||[]).length,1);
  assert.match(app,/void guard\(\(\)=>showActivityLog\(\)\)\(\)/);
  assert.match(app,/\$\('lg'\)\.onclick=guard\(\(\)=>showActivityLog\(\{detailed:true\}\)\)/);
  assert.match(app,/const limit=detailed\?40:10/);
  assert.match(html,/id="lg">Ver registro completo</);
});

test('el autodiagnóstico se aplaza si hay operaciones o un proyecto abierto',()=>{
  assert.match(app,/if\(autoDiagnosticRunning\|\|busy\|\|document\.hidden\|\|currentView==='work'\|\|hasUnsavedDraft\(\)\|\|learningOperationActive\(\)\)return false/);
  assert.match(app,/HEALTH_KEY='raptor-health-auto-diagnostic-v1'/);
  assert.match(app,/writeHealthState\(state\)/);
});

test('el autoaprendizaje registra fallos como observaciones experimentales, nunca como soluciones verificadas',()=>{
  assert.match(app,/scope:'reusable',author:'raptor-generated'/);
  assert.match(app,/status:'experimental',confidence:'low'/);
  assert.match(app,/La causa todavía no está confirmada/);
  assert.match(app,/No se aplicó ninguna reparación/);
  assert.match(app,/Raptor no puede marcarla como conocimiento verificado por sí solo/);
});

test('el aprendizaje automático consulta lecciones actuales e históricas antes de guardar un fallo',()=>{
  assert.match(app,/findRelevantLessons\(null,issue\)/);
  assert.match(app,/findHistoricalLessons\(null,issue\)/);
  assert.match(app,/Conocimientos relacionados/);
  assert.match(app,/Antecedentes fallidos o sustituidos/);
});

test('la migración antigua exige vista previa y aprobación explícita',()=>{
 assert.match(html,/id="codingAssistantLegacyOpen"/);
 assert.match(html,/id="codingAssistantLegacyPreview"/);
 assert.match(html,/id="codingAssistantLegacyConfirm"[^>]*disabled/);
 assert.match(assistant,/prepareLegacyAssistantImport/);
 assert.match(assistant,/importLegacyAssistantData\(legacyPrepared\)/);
 assert.match(assistant,/raptor-legacy-imported/);
 assert.match(app,/raptor-legacy-imported/);
});
test('la migración valida el formato, los límites y las rutas antes de escribir',()=>{
 assert.match(legacyImport,/data\.app!=='asistente-codigo'\|\|data\.v!==1/);
 assert.match(legacyImport,/MAX_JSON=8\*1024\*1024/);
 assert.match(legacyImport,/validateHistory/);
 assert.match(legacyImport,/validateLessons/);
 assert.match(legacyImport,/checkPath\(path\)/);
 assert.match(legacyImport,/checkCollisions/);
 assert.match(legacyImport,/LIM\.one/);
 assert.match(legacyImport,/LIM\.total/);
});
test('la migración conserva el historial legado y no lo convierte en snapshots falsos',()=>{
 assert.match(legacyImport,/asistente-codigo-history-v1\.json/);
 assert.match(legacyImport,/hist:history/);
 assert.match(legacyImport,/parent:n-1/);
 assert.match(legacyImport,/Migración de Asistente de Código v1/);
 assert.match(legacyImport,/status:'experimental',confidence:'low',author:'imported'/);
 assert.match(legacyImport,/testRun:\{executed:false,result:'not-run'/);
});
test('la migración no sobrescribe archivos y su escritura es atómica y condicionada a la versión revisada',()=>{
 assert.match(legacyImport,/uniquePath\(item\.path,used\)/);
 assert.match(legacyImport,/baseVersionId/);
 assert.match(legacyImport,/No se importó nada; actualiza y prepara la migración otra vez/);
 assert.match(legacyImport,/db\.tx\(\['blobs','projects','snaps','lessons','meta'\]/);
 assert.match(legacyImport,/await o\.blobs\.put/);
 assert.match(legacyImport,/await o\.snaps\.add\(snapshot\)/);
 assert.match(legacyImport,/await o\.lessons\.add\(lesson\)/);
 assert.doesNotMatch(legacyImport,/localStorage|eval\s*\(|iframe/);
});

test('repetir la misma copia no duplica archivos, historial ni lecciones',()=>{
 assert.match(legacyImport,/sourceFingerprint=await V\.sha/);
 assert.match(legacyImport,/legacy-assistant-import:'\+projectId/);
 assert.match(legacyImport,/if\(prior\)/);
 assert.match(legacyImport,/duplicateImport:true/);
 assert.match(legacyImport,/o\.meta\.add\(\{k:importKey,op:'legacy-assistant-import'/);
});

test('el historial antiguo conserva el nombre de archivo usado por cada entrada',()=>{
 assert.match(legacyImport,/typeof row\.n==='string'/);
 assert.match(legacyImport,/Referencia de archivo del historial/);
 assert.match(legacyImport,/previewOnly:true/);
 assert.match(legacyImport,/const lessons=await o\.lessons\.all\(\),refs=new Set\(lessons\.filter\(x=>x\.scope==='project'&&x\.projectId===projectId\)/);
});


test('la UI bloquea el guardado si la revisión del diff no está completa',()=>{
  assert.match(html,/id="patchAccept" disabled/);
  assert.match(app,/reviewComplete:review\.complete/);
  assert.match(app,/\$\('patchAccept'\)\.disabled=!review\.complete/);
  assert.match(app,/p\.reviewComplete!==true\|\|\$\('patchAccept'\)\.disabled/);
  assert.match(app,/function clearPatchReview\(\)\{pendingPatch=null;\$\('patchAccept'\)\.disabled=true/);
  assert.match(app,/Diff completo: '\+review\.lineCount\+' líneas/);
  assert.doesNotMatch(app,/lines\.slice\(0,240\)/);
});
