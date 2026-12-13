import 'fake-indexeddb/auto';
import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../db.js';
import {
  newProject, commit, snaps, read, markStable, sha,
  makeBackup, makeProjectBackup, markProjectBackupDownloaded, projectBackupStatus, verifyProjectBackup, confirmProjectBackup, confirmAnyBackup,
  restoreProjectBackup, deleteProject, loadAnyBackup
} from '../vcs.js';
import { zip, unzip } from '../zip.js';
import { saveLesson, createProposal } from '../learning.js';

const enc = new TextEncoder();
const rewriteProjectManifest=async(bytes,mutate)=>{const entries=unzip(bytes),manifest=JSON.parse(new TextDecoder().decode(entries['PROJECT.json']));mutate(manifest);const{manifestHash,...unsigned}=manifest;manifest.manifestHash=await sha(enc.encode(JSON.stringify(unsigned)));entries['PROJECT.json']=enc.encode(JSON.stringify(manifest));return new Uint8Array(await zip(entries).arrayBuffer())};
let activeDb;
let project;
let first;
let second;

beforeEach(async () => {
  await db.close();
  activeDb = db.TEMP + crypto.randomUUID().replaceAll('-', '');
  db.use(activeDb);
  project = await newProject('Proyecto completo');
  first = await commit(project.id, {
    'src/main.txt': enc.encode('contenido compartido'),
    'assets/data.bin': Uint8Array.from([0, 1, 127, 128, 255])
  }, 'Primera versión', 'dev', project.id + ':0');
  await markStable(first.id);
  second = await commit(project.id, {
    'src/main.txt': enc.encode('contenido compartido'),
    'assets/data.bin': Uint8Array.from([0, 1, 127, 128, 255]),
    'docs/nota.md': enc.encode('segunda versión')
  }, 'Segunda versión', 'dev', first.id);
});

afterEach(async () => {
  await db.close();
  await db.dropTemp(activeDb);
  db.use('oc-assistant');
});


test('cancelar la preparación de una copia completa no modifica el proyecto ni registra una copia',async()=>{
 const controller=new AbortController();
 await assert.rejects(makeProjectBackup(project.id,{signal:controller.signal,onPhase:phase=>{if(phase==='validating')controller.abort()}}),/cancelada/i);
 assert.equal((await db.get('projects',project.id)).seq,2);
 assert.equal((await projectBackupStatus(project.id)).latest,null);
 assert.equal((await snaps(project.id)).length,2);
});

test('la recuperación completa permite cancelar antes de la transacción de escritura',async()=>{
 const {blob}=await makeProjectBackup(project.id),bytes=new Uint8Array(await blob.arrayBuffer());
 const controller=new AbortController();
 await assert.rejects(restoreProjectBackup(bytes,null,{signal:controller.signal,onPhase:phase=>{if(phase==='ready-to-restore')controller.abort()}}),/cancelada/i);
 assert.equal((await db.get('projects',project.id)).seq,2);
 assert.equal((await snaps(project.id)).length,2);
});

test('la recuperación desactiva la cancelación antes de iniciar la escritura atómica',async()=>{
 const {blob}=await makeProjectBackup(project.id),bytes=new Uint8Array(await blob.arrayBuffer());
 let cancellable=true,atomicStarted=false;
 const result=await restoreProjectBackup(bytes,null,{allowUpdate:true,setCancellable:value=>{cancellable=value},onPhase:phase=>{if(phase==='atomic-write'){atomicStarted=true;assert.equal(cancellable,false)}}});
 assert.equal(atomicStarted,true);
 assert.equal(cancellable,false);
 assert.equal(result.alreadyPresent,true);
});

test('el comprobador unificado reconoce copias de versión y copias completas', async () => {
  const versionZip = await makeBackup(second.id);
  const versionBytes = new Uint8Array(await versionZip.blob.arrayBuffer());
  const versionResult = await confirmAnyBackup(project.id, versionBytes);
  assert.equal(versionResult.type, 'version');
  assert.equal(versionResult.record.n, second.n);

  const projectZip = await makeProjectBackup(project.id);
  const projectBytes = new Uint8Array(await projectZip.blob.arrayBuffer());
  const projectResult = await confirmAnyBackup(project.id, projectBytes);
  assert.equal(projectResult.type, 'project');
  assert.equal(projectResult.stats.versions, 2);

  const unknownZip = new Uint8Array(await zip({ 'otro.txt': enc.encode('no es una copia de Raptor') }).arrayBuffer());
  await assert.rejects(confirmAnyBackup(project.id, unknownZip), /Formato de copia desconocido/i);
});

test('crea una copia completa con todo el historial y deduplica blobs compartidos', async () => {
  const result = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await result.blob.arrayBuffer());
  const checked = await verifyProjectBackup(bytes);

  assert.equal(checked.manifest.project.id, project.id);
  assert.equal(checked.manifest.snapshots.length, 2);
  assert.equal(checked.manifest.stats.versions, 2);
  assert.equal(checked.manifest.marks.length, 1);
  assert.equal(checked.manifest.marks[0].id, first.id);
  assert.equal(checked.manifest.blobs.length, 3);
  assert.equal(checked.manifest.stats.uniqueBlobs, 3);
  assert.equal(checked.manifest.snapshots[0].tree['src/main.txt'], checked.manifest.snapshots[1].tree['src/main.txt']);
  assert.equal(checked.stats.totalBytes, enc.encode('contenido compartido').length + 5 + enc.encode('segunda versión').length);
  assert.equal(result.sha256.length, 64);
});

test('incluye solo memoria y propuestas exclusivas del proyecto', async () => {
  const local = await saveLesson({
    scope: 'project', projectId: project.id, title: 'Lección local',
    problem: 'Problema del proyecto', observations: 'Observación', tests: 'Prueba'
  });
  await saveLesson({ scope: 'reusable', title: 'Lección global' });
  await saveLesson({
    scope: 'project', projectId: 'otro-proyecto', title: 'Lección ajena',
    problem: 'Otro problema', observations: 'Otra observación', tests: 'Otra prueba'
  });
  const proposal = await createProposal({
    projectId: project.id, sourceVersionId: second.id,
    title: 'Propuesta local', problem: 'Problema', evidence: 'Evidencia',
    recommendation: 'Recomendación'
  });
  await createProposal({
    projectId: 'otro-proyecto', sourceVersionId: 'otro-proyecto:1',
    title: 'Propuesta ajena', problem: 'Otro problema', evidence: 'Otra evidencia',
    recommendation: 'Otra recomendación'
  });

  const { blob } = await makeProjectBackup(project.id);
  const checked = await verifyProjectBackup(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(checked.manifest.lessons.map(x => x.id), [local.id]);
  assert.deepEqual(checked.manifest.proposals.map(x => x.id), [proposal.id]);
});

test('registra generated, downloaded y verified sin afirmar que Chrome conserva el archivo', async () => {
  const generated = await makeProjectBackup(project.id);
  assert.equal((await projectBackupStatus(project.id)).latest.state, 'generated');
  await markProjectBackupDownloaded(generated.recordId);
  assert.equal((await projectBackupStatus(project.id)).latest.state, 'downloaded');
  const bytes = new Uint8Array(await generated.blob.arrayBuffer());
  const result = await confirmProjectBackup(project.id, bytes);
  assert.equal(result.manifest.project.id, project.id);
  assert.equal((await projectBackupStatus(project.id)).verified.projectSeq, 2);
  await assert.rejects(confirmProjectBackup('otro-proyecto', bytes), /pertenece a otro proyecto/i);
});

test('rechaza un blob alterado aunque el ZIP vuelva a tener CRC correcto', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const entries = unzip(new Uint8Array(await blob.arrayBuffer()));
  const blobPath = Object.keys(entries).find(x => x.startsWith('blobs/'));
  entries[blobPath][0] ^= 1;
  const altered = new Uint8Array(await zip(entries).arrayBuffer());
  await assert.rejects(verifyProjectBackup(altered), /SHA-256 incorrecto/i);
});

test('rechaza metadatos manipulados sin una huella de manifiesto válida', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const entries = unzip(new Uint8Array(await blob.arrayBuffer()));
  const manifest = JSON.parse(new TextDecoder().decode(entries['PROJECT.json']));
  manifest.project.name = 'Proyecto alterado';
  entries['PROJECT.json'] = enc.encode(JSON.stringify(manifest));
  const altered = new Uint8Array(await zip(entries).arrayBuffer());
  await assert.rejects(verifyProjectBackup(altered), /huella del manifiesto/i);
});

test('rechaza entradas inesperadas dentro de la copia', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const entries = unzip(new Uint8Array(await blob.arrayBuffer()));
  entries['files/extra.txt'] = enc.encode('no declarado');
  const altered = new Uint8Array(await zip(entries).arrayBuffer());
  await assert.rejects(verifyProjectBackup(altered), /entrada inesperada/i);
});

test('no exporta un estado intermedio mientras hay una operación del proyecto activa', async () => {
  await db.tx(['meta'], o => o.meta.put({
    k: 'restore-in-progress', op: 'restore', pid: project.id, st: 'start', t: Date.now()
  }));
  await assert.rejects(makeProjectBackup(project.id), /operación del proyecto en curso/i);
  assert.equal((await snaps(project.id)).length, 2);
  await db.tx(['meta'], o => o.meta.del('restore-in-progress'));
});




test('rechaza cargar una copia de versión de otro proyecto sin mezclar archivos', async () => {
  const other = await newProject('Otro proyecto');
  const otherVersion = await commit(other.id, {
    'src/secret.txt': enc.encode('contenido de otro proyecto')
  }, 'Versión ajena', 'dev', other.id + ':0');
  const { blob } = await makeBackup(otherVersion.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());

  await assert.rejects(loadAnyBackup(project.id, bytes), /pertenece a otro proyecto/i);
  assert.equal((await snaps(project.id)).length, 2);
  assert.equal((await read(second.id))['src/main.txt'].length, enc.encode('contenido compartido').length);
  assert.equal((await db.get('projects', project.id)).seq, 2);
});

test('la carga unificada reconoce una copia de versión y no crea duplicados', async () => {
  const { blob } = await makeBackup(second.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const result = await loadAnyBackup(project.id, bytes);
  assert.equal(result.type, 'version');
  assert.equal(result.alreadyPresent, true);
  assert.equal(result.snapshot.id, second.id);
  assert.equal((await snaps(project.id)).length, 2);
});

test('la carga unificada recupera un proyecto completo y deja registrada su verificación', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await deleteProject(project.id);
  const result = await loadAnyBackup('proyecto-abierto-distinto', bytes);
  assert.equal(result.type, 'project');
  assert.equal(result.project.id, project.id);
  assert.equal(result.created, true);
  assert.equal((await projectBackupStatus(project.id)).verified.projectSeq, 2);
});

test('recupera una copia completa en su identidad original y repetirla no duplica datos', async () => {
  const lesson = await saveLesson({
    scope: 'project', projectId: project.id, title: 'Memoria recuperable',
    problem: 'Contexto', observations: 'Decisión', tests: 'Prueba'
  });
  const proposal = await createProposal({
    projectId: project.id, sourceVersionId: second.id, title: 'Propuesta recuperable',
    problem: 'Problema', evidence: 'Evidencia', recommendation: 'Recomendación'
  });
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await deleteProject(project.id);

  const restored = await restoreProjectBackup(bytes);
  assert.equal(restored.created, true);
  assert.equal(restored.project.id, project.id);
  assert.equal(restored.addedVersions, 2);
  assert.equal((await snaps(project.id)).length, 2);
  assert.equal((await read(second.id))['src/main.txt'].length, enc.encode('contenido compartido').length);
  assert.equal((await db.get('marks', first.id)).kind, 'stable');
  assert.equal((await db.get('lessons', lesson.id)).projectId, project.id);
  assert.equal((await db.get('proposals', proposal.id)).projectId, project.id);

  const repeated = await restoreProjectBackup(bytes);
  assert.equal(repeated.created, false);
  assert.equal(repeated.alreadyPresent, true);
  assert.equal(repeated.addedVersions, 0);
  assert.equal((await snaps(project.id)).length, 2);
});

test('una copia antigua que ya es prefijo del historial actual no duplica ni revierte versiones', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const third = await commit(project.id, {
    'src/main.txt': enc.encode('tercera versión')
  }, 'Tercera versión', 'dev', second.id);

  const restored = await restoreProjectBackup(bytes);
  assert.equal(restored.alreadyPresent, true);
  assert.equal(restored.addedVersions, 0);
  assert.equal((await snaps(project.id)).length, 3);
  assert.equal((await snaps(project.id))[2].id, third.id);
});

test('una copia más nueva amplía un historial local coincidente sin sobrescribirlo', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await db.tx(['snaps', 'projects'], async o => {
    await o.snaps.del(second.id);
    const current = await o.projects.get(project.id);
    current.seq = 1;
    await o.projects.put(current);
  });

  await assert.rejects(restoreProjectBackup(bytes), error => error.code === 'RESTORE_CONFIRMATION_REQUIRED');
  assert.equal((await snaps(project.id)).length, 1);
  const restored = await restoreProjectBackup(bytes, null, { allowUpdate: true });
  assert.equal(restored.addedVersions, 1);
  assert.equal((await snaps(project.id)).length, 2);
  assert.equal((await snaps(project.id))[1].id, second.id);
  assert.equal((await db.get('projects', project.id)).seq, 2);
});


test('pide autorización antes de reparar un archivo ausente en un proyecto existente', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const hash = first.tree['src/main.txt'];
  await db.tx(['blobs'], o => o.blobs.del(hash));

  await assert.rejects(restoreProjectBackup(bytes), error => error.code === 'RESTORE_CONFIRMATION_REQUIRED');
  assert.equal(await db.get('blobs', hash), undefined);

  const restored = await restoreProjectBackup(bytes, null, { allowUpdate: true });
  assert.equal(restored.addedBlobs, 1);
  assert.equal((await read(first.id))['src/main.txt'].length, enc.encode('contenido compartido').length);
});

test('detiene la recuperación si el historial del mismo proyecto diverge', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await db.tx(['snaps'], async o => {
    const current = await o.snaps.get(second.id);
    current.msg = 'Contenido local diferente';
    await o.snaps.put(current);
  });

  await assert.rejects(restoreProjectBackup(bytes), /historial local y la copia divergen/i);
  assert.equal((await snaps(project.id)).length, 2);
  assert.equal((await db.get('snaps', second.id)).msg, 'Contenido local diferente');
});

test('evita nombres duplicados al recuperar un proyecto cuya identidad ya no existe', async () => {
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await deleteProject(project.id);
  await newProject('Proyecto completo');

  const restored = await restoreProjectBackup(bytes);
  assert.equal(restored.created, true);
  assert.equal(restored.renamed, true);
  assert.match(restored.project.name, /\(recuperado\)/);
  const projects = await db.all('projects');
  assert.equal(new Set(projects.map(x => x.name.toLowerCase())).size, projects.length);
});

test('rechaza copias completas que exceden el límite de memoria de aprendizaje por proyecto',async()=>{
 const{blob}=await makeProjectBackup(project.id),bytes=new Uint8Array(await blob.arrayBuffer());
 const tooManyLessons=await rewriteProjectManifest(bytes,m=>{m.lessons=Array.from({length:151},(_,i)=>({id:'lesson-'+i,scope:'project',projectId:project.id,status:'experimental',confidence:'low',title:'Lección'}));m.stats.projectLessons=151});
 await assert.rejects(verifyProjectBackup(tooManyLessons),/límite de memoria|demasiados registros/i);
 const tooManyProposals=await rewriteProjectManifest(bytes,m=>{m.proposals=Array.from({length:151},(_,i)=>({id:'proposal-'+i,projectId:project.id,status:'proposed',title:'Propuesta',problem:'Problema',evidence:'Evidencia',recommendation:'Recomendación'}));m.stats.proposals=151});
 await assert.rejects(verifyProjectBackup(tooManyProposals),/límite de memoria|demasiados registros/i);
});

test('rechaza recuperar memoria cuando se superaría el límite global de registros',async()=>{
 await saveLesson({scope:'project',projectId:project.id,title:'Lección de copia',problem:'Problema',observations:'Contexto',tests:'Prueba'});
 const{blob}=await makeProjectBackup(project.id),bytes=new Uint8Array(await blob.arrayBuffer());
 await deleteProject(project.id);
 await db.tx(['lessons'],async o=>{for(let i=0;i<500;i++)await o.lessons.add({id:'global-'+i,scope:'reusable',projectId:null,status:'experimental',confidence:'low',title:'Global '+i})});
 await assert.rejects(restoreProjectBackup(bytes),/límite global de memoria/i);
 assert.equal(await db.get('projects',project.id),undefined);
 assert.equal((await db.all('lessons')).length,500);
});

test('rechaza registros de aprendizaje con campos internos fuera de sus límites',async()=>{
 await saveLesson({scope:'project',projectId:project.id,title:'Lección',problem:'Problema',observations:'Contexto',tests:'Prueba'});
 const{blob}=await makeProjectBackup(project.id),bytes=new Uint8Array(await blob.arrayBuffer());
 const malformed=await rewriteProjectManifest(bytes,m=>{m.lessons[0].testRun={executed:false,result:'not-run',date:'',environment:'',evidence:'x'.repeat(2000)}});
 await assert.rejects(verifyProjectBackup(malformed),/memoria ajena o registros de aprendizaje inválidos/i);
});

test('rechaza recuperar propuestas cuando se superaría el límite global',async()=>{
 await createProposal({projectId:project.id,sourceVersionId:second.id,title:'Propuesta de copia',problem:'Problema',evidence:'Evidencia',recommendation:'Recomendación'});
 const{blob}=await makeProjectBackup(project.id),bytes=new Uint8Array(await blob.arrayBuffer());
 await deleteProject(project.id);
 await db.tx(['proposals'],async o=>{for(let i=0;i<500;i++)await o.proposals.add({id:'proposal-global-'+i,projectId:'otro-proyecto',status:'proposed'})});
 await assert.rejects(restoreProjectBackup(bytes),/límite global de propuestas/i);
 assert.equal(await db.get('projects',project.id),undefined);
 assert.equal((await db.all('proposals')).length,500);
});

test('rechaza recuperar memoria cuando se superaría el límite por proyecto',async()=>{
 await saveLesson({scope:'project',projectId:project.id,title:'Lección de copia',problem:'Problema',observations:'Contexto',tests:'Prueba'});
 const{blob}=await makeProjectBackup(project.id),bytes=new Uint8Array(await blob.arrayBuffer());
 await deleteProject(project.id);
 await db.tx(['lessons'],async o=>{for(let i=0;i<150;i++)await o.lessons.add({id:'project-'+i,scope:'project',projectId:project.id,status:'experimental',confidence:'low',title:'Local '+i})});
 await assert.rejects(restoreProjectBackup(bytes),/límite por proyecto/i);
 assert.equal(await db.get('projects',project.id),undefined);
 assert.equal((await db.all('lessons')).length,150);
});

test('un proyecto vacío también puede conservarse como copia completa', async () => {
  const empty = await newProject('Proyecto vacío');
  const { blob } = await makeProjectBackup(empty.id);
  const checked = await verifyProjectBackup(new Uint8Array(await blob.arrayBuffer()));
  assert.equal(checked.manifest.project.id, empty.id);
  assert.equal(checked.stats.versions, 0);
  assert.equal(checked.stats.uniqueBlobs, 0);
});

test('si el almacenamiento contiene un blob dañado no crea una copia ni modifica el historial', async () => {
  const tree = first.tree;
  const hash = tree['src/main.txt'];
  await db.tx(['blobs'], async o => {
    await o.blobs.put(enc.encode('contenido alterado'), hash);
  });
  await assert.rejects(makeProjectBackup(project.id), /no coincide con su huella SHA-256/i);
  const history = await snaps(project.id);
  assert.equal(history.length, 2);
  assert.equal(history[0].id, first.id);
  assert.equal(history[1].id, second.id);
  const savedProject = await db.get('projects', project.id);
  assert.equal(savedProject.seq, 2);
  assert.equal((await snaps(project.id)).length, 2);
});

test('una interrupción durante la restauración revierte todas las escrituras y permite reintentar', async () => {
  const lesson = await saveLesson({
    scope: 'project', projectId: project.id, title: 'Lección atómica',
    problem: 'Problema', observations: 'Contexto', tests: 'Prueba'
  });
  const proposal = await createProposal({
    projectId: project.id, sourceVersionId: second.id, title: 'Propuesta atómica',
    problem: 'Problema', evidence: 'Evidencia', recommendation: 'Recomendación'
  });
  const { blob } = await makeProjectBackup(project.id);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const archiveHash = await crypto.subtle.digest('SHA-256', bytes);
  const digest = [...new Uint8Array(archiveHash)].map(x => x.toString(16).padStart(2, '0')).join('');
  const restoreKey = 'project-restore:' + project.id + ':' + digest;
  const backupKey = 'project-backup:' + project.id + ':' + digest;

  await deleteProject(project.id);

  // La segunda escritura de blob falla: la primera ya se había solicitado
  // dentro de la misma transacción y debe quedar revertida también.
  db.inject(2);
  await assert.rejects(restoreProjectBackup(bytes), /Fallo de almacenamiento simulado/i);

  assert.equal(await db.get('projects', project.id), undefined);
  assert.deepEqual(await db.all('snaps'), []);
  assert.deepEqual(await db.all('blobs'), []);
  assert.deepEqual(await db.all('marks'), []);
  assert.deepEqual(await db.all('lessons'), []);
  assert.deepEqual(await db.all('proposals'), []);
  assert.equal(await db.get('meta', restoreKey), undefined);
  assert.equal(await db.get('meta', backupKey), undefined);

  // El fallo simulado no deja la base bloqueada ni registros parciales.
  const retried = await restoreProjectBackup(bytes);
  assert.equal(retried.created, true);
  assert.equal(retried.project.id, project.id);
  assert.equal((await snaps(project.id)).length, 2);
  assert.equal((await read(second.id))['docs/nota.md'].length, enc.encode('segunda versión').length);
  assert.equal((await db.get('lessons', lesson.id)).projectId, project.id);
  assert.equal((await db.get('proposals', proposal.id)).projectId, project.id);
  assert.equal((await db.get('meta', restoreKey)).state, 'restored');
});
