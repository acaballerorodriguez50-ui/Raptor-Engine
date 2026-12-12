import 'fake-indexeddb/auto';
import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as db from '../db.js';
import * as V from '../vcs.js';
import { preparePatch } from '../patch.js';
import { analyzeSnapshot } from '../analyzer.js';
import { createRaptorCore } from '../raptor-core.js';
import { createProjectAnalysis } from '../project-analysis.js';
import { commitApprovedPatch } from '../repair-workflow.js';

const enc = new TextEncoder();
let activeDb, project, base, prepared, baseFiles;

beforeEach(async () => {
  await db.close();
  activeDb = db.TEMP + randomUUID().replaceAll('-', '');
  db.use(activeDb);
  project = await V.newProject('Integración de reparación');
  base = await V.commit(project.id, {
    'src/app.js': enc.encode('const status = "old";\n'),
    'README.txt': enc.encode('Proyecto de prueba\n'),
    'assets/image.bin': new Uint8Array([0xff, 0xfe, 0xfd])
  }, 'Versión inicial', 'dev', project.id + ':0');
  baseFiles = await V.read(base.id);
  prepared = await preparePatch(base, baseFiles, {
    baseVersionId: base.id,
    changes: [{
      path: 'src/app.js',
      expectedHash: await V.sha(baseFiles['src/app.js']),
      operations: [{ find: '"old"', replace: '"new"' }]
    }]
  });
});

afterEach(async () => {
  await db.close();
  await db.dropTemp(activeDb);
  db.use('oc-assistant');
});

function makeAnalysis({ analyze = analyzeSnapshot } = {}) {
  const core = createRaptorCore();
  return createProjectAnalysis({
    getProjectId: () => project.id,
    getHead: async id => (await V.snaps(id)).reduce((latest, row) => !latest || row.n > latest.n ? row : latest, null),
    readFiles: id => V.read(id),
    analyze,
    core
  });
}

const args = (overrides = {}) => ({
  approved: true,
  projectId: project.id,
  baseVersionId: base.id,
  files: prepared.files,
  message: 'Cambio aprobado en prueba',
  vcs: V,
  analysis: makeAnalysis(),
  ...overrides
});

test('los recursos binarios intactos no bloquean la inspección de los archivos modificados', async () => {
  const result = await commitApprovedPatch(args());
  assert.equal(result.verified, true);
  assert.ok(result.files['assets/image.bin'] instanceof Uint8Array);
});

test('bloquea una reparación con una credencial detectada antes de llamar a VCS', async () => {
  const files = Object.assign(Object.create(null), prepared.files);
  files['src/app.js'] = enc.encode('const api_key = "secret-value-123456";\\n');
  let commitCalled = false;
  const vcs = { ...V, commit: async (...args) => { commitCalled = true; return V.commit(...args); } };
  const result = await commitApprovedPatch(args({ files, vcs }));
  assert.equal(result.securityBlocked, true);
  assert.ok(result.securityReport.findings.some(item => item.id === 'secret-assignment'));
  assert.equal(result.saved, null);
  assert.equal(commitCalled, false);
  assert.equal((await V.snaps(project.id)).length, 1);
  assert.ok(!JSON.stringify(result.securityReport).includes('secret-value-123456'));
});

test('bloquea una reparación si un archivo modificado no puede inspeccionarse completamente', async () => {
  const files = Object.assign(Object.create(null), prepared.files);
  files['src/app.js'] = new Uint8Array([0xff, 0xfe, 0xfd]);
  const result = await commitApprovedPatch(args({ files }));
  assert.equal(result.securityBlocked, true);
  assert.equal(result.securityReport.complete, false);
  assert.equal(result.securityReport.skipped[0].reason, 'binary-or-invalid-utf8');
  assert.equal((await V.snaps(project.id)).length, 1);
});

test('no escribe si no puede leer la versión base para determinar qué archivos cambiaron', async () => {
  const vcs = { ...V, read: async id => {
    if (id === base.id) throw Error('lectura base no disponible');
    return V.read(id);
  }};
  await assert.rejects(commitApprovedPatch(args({ vcs })), /lectura base no disponible/);
  assert.equal((await V.snaps(project.id)).length, 1);
});

test('integra parche real, guardado atómico, lectura verificada y reanálisis de la versión nueva', async () => {
  const analysis = makeAnalysis();
  const result = await commitApprovedPatch(args({ analysis }));

  assert.equal(result.verified, true);
  assert.equal(result.saved.id, project.id + ':2');
  assert.equal(new TextDecoder().decode(result.files['src/app.js']), 'const status = "new";\n');
  assert.ok(Array.isArray(result.report.issues));
  assert.equal(analysis.inspect().cached.versionId, result.saved.id);

  const history = await V.snaps(project.id);
  assert.equal(history.length, 2);
  assert.equal(history[1].id, result.saved.id);
  assert.equal(new TextDecoder().decode((await V.read(result.saved.id))['src/app.js']), 'const status = "new";\n');
});

test('rechaza una versión base obsoleta y no crea una versión de reparación', async () => {
  await V.commit(project.id, { 'src/app.js': enc.encode('intervención externa') }, 'Otra pestaña guardó', 'dev', base.id);
  await assert.rejects(commitApprovedPatch(args()), /cambió mientras se preparaba/i);
  assert.equal((await V.snaps(project.id)).length, 2);
});

test('un fallo de verificación posterior informa el fallo sin borrar ni repetir la versión guardada', async () => {
  const alteredVcs = {
    ...V,
    read: async id => {
      const files = await V.read(id);
      files['src/app.js'] = enc.encode('contenido distinto');
      return files;
    }
  };
  const result = await commitApprovedPatch(args({ vcs: alteredVcs }));

  assert.equal(result.verified, false);
  assert.match(result.verificationError.message, /no coincide/i);
  assert.equal((await V.snaps(project.id)).length, 2);
  assert.equal((await V.snaps(project.id))[1].id, result.saved.id);
  assert.equal(new TextDecoder().decode((await V.read(result.saved.id))['src/app.js']), 'const status = "new";\n');
});

test('un fallo del reanálisis no revierte la versión que ya se guardó y verificó', async () => {
  const analysis = { request: async () => { throw Error('fallo controlado del reanálisis'); } };
  const result = await commitApprovedPatch(args({ analysis }));

  assert.equal(result.verified, true);
  assert.equal(result.report, null);
  assert.match(result.reanalysisError.message, /fallo controlado/);
  assert.equal((await V.snaps(project.id)).length, 2);
  assert.equal(new TextDecoder().decode((await V.read(result.saved.id))['src/app.js']), 'const status = "new";\n');
});


test('cancelar el reanálisis posterior no revierte la versión ya guardada y verificada', async () => {
  let started;
  const analysisStarted = new Promise(resolve => { started = resolve; });
  const analysis = makeAnalysis({
    analyze: async (_snapshot, _files, { signal }) => {
      started();
      await new Promise((resolve, reject) => {
        if (signal.aborted) return reject(Error('análisis cancelado'));
        signal.addEventListener('abort', () => reject(Error('análisis cancelado')), { once: true });
      });
      return { issues: [] };
    }
  });

  const pending = commitApprovedPatch(args({ analysis }));
  await analysisStarted;
  assert.equal(analysis.cancel(), true);

  const result = await pending;
  assert.equal(result.verified, true);
  assert.equal(result.report, null);
  assert.match(result.reanalysisError.message, /cancelado/i);
  assert.equal((await V.snaps(project.id)).length, 2);
  assert.equal((await V.snaps(project.id))[1].id, result.saved.id);
  assert.equal(new TextDecoder().decode((await V.read(result.saved.id))['src/app.js']), 'const status = "new";\n');
});

test('exige aprobación explícita y no guarda cuando se rechaza', async () => {
  await assert.rejects(commitApprovedPatch(args({ approved: false })), /aprobación explícita/i);
  assert.equal((await V.snaps(project.id)).length, 1);
});

test('RaptorCore registra las fases reales de una reparación y desactiva cancelación al comenzar el guardado', async () => {
  const core = createRaptorCore();
  let task = null;
  const result = await core.executeTask({
    type: 'repair-workflow',
    onTaskCreated: created => { task = created; },
    run: ({ signal, setCancellable, setPhase }) =>
      commitApprovedPatch(args({ signal, setCancellable, setPhase }))
  });
  assert.equal(result.verified, true);
  const trace = core.getExecutionTrace().filter(item => item.taskId === task.id);
  assert.deepEqual(trace.filter(item => item.event === 'phase').map(item => item.phase), [
    'preparing', 'security-inspection', 'saving', 'verification', 'reanalyzing'
  ]);
  assert.ok(trace.some(item => item.event === 'cancellation-disabled'));
  assert.equal(core.getTaskStatus(task.id).status, 'completed');
  assert.equal(core.getTaskStatus(task.id).phase, 'reanalyzing');
  assert.ok(!JSON.stringify(trace).includes('const status ='));
});

test('RaptorCore registra el bloqueo de Security y la reparación no llega a VCS', async () => {
  const core = createRaptorCore();
  let task = null, commitCalled = false;
  const files = Object.assign(Object.create(null), prepared.files);
  files['src/app.js'] = enc.encode('const api_key = "private-secret-123456";\\n');
  const vcs = { ...V, commit: async (...args) => { commitCalled = true; return V.commit(...args); } };
  const result = await core.executeTask({
    type: 'repair-workflow',
    onTaskCreated: created => { task = created; },
    run: ({ signal, setCancellable, setPhase }) =>
      commitApprovedPatch(args({ files, vcs, signal, setCancellable, setPhase }))
  });
  assert.equal(result.securityBlocked, true);
  assert.equal(commitCalled, false);
  assert.deepEqual(core.getExecutionTrace().filter(item => item.taskId === task.id && item.event === 'phase').map(item => item.phase), [
    'preparing', 'security-inspection', 'security-blocked'
  ]);
  assert.equal(core.getTaskStatus(task.id).status, 'completed');
  assert.equal((await V.snaps(project.id)).length, 1);
});

test('cancelar durante la preparación detiene la reparación antes de crear una versión', async () => {
  const core = createRaptorCore();
  let task = null;
  const vcs = {
    ...V,
    read: async id => {
      const files = await V.read(id);
      if (id === base.id) assert.equal(core.cancelTask(task.id), true);
      return files;
    }
  };
  const pending = core.executeTask({
    type: 'repair-workflow',
    onTaskCreated: created => { task = created; },
    run: ({ signal, setCancellable, setPhase }) =>
      commitApprovedPatch(args({ vcs, signal, setCancellable, setPhase }))
  });
  await assert.rejects(pending, /Tarea cancelada/);
  assert.equal(core.getTaskStatus(task.id).status, 'cancelled');
  assert.equal((await V.snaps(project.id)).length, 1);
  assert.ok(!core.getExecutionTrace().some(item => item.taskId === task.id && item.phase === 'saving'));
});

