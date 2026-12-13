import 'fake-indexeddb/auto';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as db from '../db.js';
import * as V from '../vcs.js';
import { classify, createChatEngine, resolveFileRequest } from '../chat-engine.js';
import { createChangeFlow, MAX_FRAGMENT, MAX_DIFF_LINES } from '../change-flow.js';
import { commitApprovedPatch } from '../repair-workflow.js';
import { preparePatch } from '../patch.js';

const enc = new TextEncoder(), dec = new TextDecoder();
beforeEach(async () => { await db.close(); db.use(db.TEMP + randomUUID().replaceAll('-', '')); });

// ---------- 1-2. Clasificador: modificar tiene prioridad sobre crear, y crear legítimo no se rompe ----------
test('regresión: las tres frases de modificación ya NO se clasifican como creación', () => {
  for (const text of ['Quiero cambiar el juego de carreras', 'Quiero modificar el programa de inventario', 'necesito editar el programa de gestion']) {
    assert.equal(classify(text).intent, 'change', text);
  }
});

test('regresión: variantes con quiero/necesito/quisiera/hacer un cambio y sustantivos de plantillas siguen siendo modificación', () => {
  for (const text of [
    'necesito modificar el programa de ventas', 'quiero editar la app de clientes', 'Quisiera corregir el juego de carreras',
    'quiero hacer un cambio en el programa de inventario', 'quiero poder modificar la agenda', 'cambia el juego de carreras',
    'modifica el programa de inventario', 'quiero reemplazar el registro de gastos', 'hazme un cambio en el programa de stock'
  ]) assert.equal(classify(text).intent, 'change', text);
});

test('las órdenes legítimas de creación se mantienen, incluso si mencionan verbos de modificación como parte del programa', () => {
  for (const text of [
    'crea un juego de carreras llamado "Turbo"', 'quiero un programa de inventario con campos: producto, cantidad', 'dame un juego de carreras',
    'necesito un programa de gastos', 'genera una app de ventas', 'hazme un programa para editar fotos', 'crea un programa para modificar precios',
    'quiero un juego donde pueda cambiar de color', 'forja una agenda', 'construye un programa de inventario'
  ]) assert.equal(classify(text).intent, 'create', text);
});

test('abrir o cambiar de proyecto no se confunde con modificar un archivo', () => {
  assert.equal(classify('cambia a proyecto turbo').intent, 'open-project');
  assert.equal(classify('abre el proyecto Turbo').intent, 'open-project');
  // «cambiar DE proyecto» es navegar, no modificar archivos; «cambiar de color» sigue siendo modificar.
  assert.equal(classify('quiero cambiar de proyecto').intent, 'projects');
  assert.equal(classify('necesito cambiar de proyecto').intent, 'projects');
  assert.equal(classify('quiero cambiar de color el titulo en index.html').intent, 'change');
});

// ---------- 3. Rutas con espacios: nunca abrir otro archivo en silencio ----------
const PATHS = ['index.html', 'src/mi archivo.js', 'src/app.js', 'docs/leeme.md', 'a/x.js', 'b/x.js'];

test('rutas: nombre completo con espacios, ruta completa o comillas se resuelven al archivo exacto', () => {
  assert.deepEqual(resolveFileRequest('lee src/mi archivo.js', PATHS), { status: 'found', path: 'src/mi archivo.js' });
  assert.deepEqual(resolveFileRequest('abre "mi archivo.js"', PATHS), { status: 'found', path: 'src/mi archivo.js' });
  assert.deepEqual(resolveFileRequest('abre "src/mi archivo.js"', PATHS), { status: 'found', path: 'src/mi archivo.js' });
  assert.deepEqual(resolveFileRequest('abre app.js', PATHS), { status: 'found', path: 'src/app.js' });
  assert.deepEqual(resolveFileRequest('muestra index.html por favor', PATHS), { status: 'found', path: 'index.html' });
});

test('rutas: si el nombre completo no es seguro se pide aclaración y no se elige ningún archivo', () => {
  // Solo existe «archivo.js» en la raíz: «src/mi» delante podría ser parte del nombre pedido.
  const r = resolveFileRequest('lee src/mi archivo.js', ['archivo.js', 'src/app.js']);
  assert.equal(r.status, 'ambiguous'); assert.equal(r.reason, 'prefix'); assert.equal(r.prefix, 'src/mi');
  assert.equal(resolveFileRequest('abre nuevo index.html', PATHS).status, 'ambiguous');
  const many = resolveFileRequest('abre x.js', PATHS);
  assert.equal(many.status, 'ambiguous'); assert.deepEqual(many.candidates.sort(), ['a/x.js', 'b/x.js']);
});

test('rutas: un nombre sin carpeta que es el final de OTRA ruta con espacios es ambiguo, y un nombre con espacios se encuentra sin comillas', () => {
  // «mi archivo.js» puede ser «src/mi archivo.js» o «archivo.js» con «mi» como palabra suelta: no se adivina.
  const both = resolveFileRequest('lee mi archivo.js', ['archivo.js', 'src/mi archivo.js']);
  assert.equal(both.status, 'ambiguous'); assert.deepEqual([...both.candidates].sort(), ['archivo.js', 'src/mi archivo.js']);
  // Si se escribe la ruta completa, manda la más larga y exacta.
  assert.deepEqual(resolveFileRequest('lee src/mi archivo.js', ['archivo.js', 'src/mi archivo.js']), { status: 'found', path: 'src/mi archivo.js' });
  // Nombre con espacios, único, sin comillas ni carpeta.
  assert.deepEqual(resolveFileRequest('abre notas finales.md', ['docs/Notas Finales.md', 'index.html']), { status: 'found', path: 'docs/Notas Finales.md' });
});

test('rutas: lo que no existe devuelve «none» (nunca un archivo parecido) y una ruta escrita no se acorta', () => {
  assert.equal(resolveFileRequest('abre nada.txt', PATHS).status, 'none');
  assert.equal(resolveFileRequest('abre "mi archivo.md"', PATHS).status, 'none');
  assert.equal(resolveFileRequest('abre index.html.bak', PATHS).status, 'none');
  assert.equal(resolveFileRequest('abre src/archivo.js', ['archivo.js']).status, 'none', 'src/archivo.js no es archivo.js');
  assert.equal(resolveFileRequest('abre "mi archivo.js"', ['archivo.js']).status, 'none');
});

function toolsFor(paths, extra = {}) {
  const calls = [];
  const rec = (name, fn) => async (...a) => { calls.push([name, ...a]); return fn(...a); };
  return { calls, activeProject: rec('activeProject', () => ({ id: 'p1', name: 'P' })),
    listFilePaths: rec('listFilePaths', () => ({ projectName: 'P', versionNumber: 3, paths })),
    readFile: rec('readFile', p => ({ path: p, size: 1, text: 'x', truncated: false })), ...extra };
}

test('motor: ante un nombre dudoso NO llama a readFile y ofrece los candidatos como botones', async () => {
  const tools = toolsFor(['archivo.js', 'src/app.js']), engine = createChatEngine(tools);
  const r = await engine.handle('lee src/mi archivo.js');
  assert.match(r.text, /No puedo saber con seguridad el nombre completo/);
  assert.match(r.text, /No he abierto ninguno/);
  assert.equal(tools.calls.some(c => c[0] === 'readFile'), false);
  assert.deepEqual(r.actions.map(a => [a.id, a.path]), [['read-file', 'archivo.js']]);
  // pulsar el candidato abre exactamente esa ruta, sin reinterpretarla
  const opened = await engine.perform(r.actions[0]);
  assert.deepEqual(tools.calls.find(c => c[0] === 'readFile'), ['readFile', 'archivo.js']);
  assert.equal(opened.view.kind, 'file');
  const none = await engine.handle('abre nada.txt');
  assert.match(none.text, /No encuentro el archivo «nada\.txt»/);
  assert.equal(tools.calls.filter(c => c[0] === 'readFile').length, 1);
});

// ---------- 4. Asincronía de la navegación ----------
test('navegación: «Ir a Proyectos» espera a que la navegación termine antes de responder', async () => {
  const order = [];
  const tools = toolsFor([], { openClassic: async section => { order.push('inicio:' + section); await new Promise(r => setTimeout(r, 25)); order.push('fin'); } });
  const engine = createChatEngine(tools);
  const result = await engine.perform({ id: 'open-projects' });
  order.push('respuesta');
  assert.deepEqual(order, ['inicio:projects', 'fin', 'respuesta'], 'la respuesta no puede adelantarse a la navegación');
  assert.equal(result.status, 'navigated');
  assert.equal(engine.isBusy(), false);
});

test('navegación: si falla, se informa del error (no «Abriendo Proyectos») y el motor queda libre', async () => {
  const tools = toolsFor([], { openClassic: async () => { throw Error('fallo de navegación'); } });
  const engine = createChatEngine(tools);
  const result = await engine.perform({ id: 'open-projects' });
  assert.equal(result.error, true);
  assert.match(result.text, /fallo de navegación/);
  assert.notEqual(result.status, 'navigated');
  assert.equal(engine.isBusy(), false, 'el motor no queda bloqueado tras el fallo');
  const again = await engine.handle('hola'); assert.match(again.text, /Soy Raptor/);
});

test('navegación: mientras se navega, una segunda petición espera (sin ejecuciones fuera de secuencia)', async () => {
  let release; const gate = new Promise(r => { release = r; });
  const engine = createChatEngine(toolsFor([], { openClassic: () => gate }));
  const first = engine.perform({ id: 'open-projects' });
  const second = await engine.handle('hola');
  assert.match(second.text, /todavía estoy terminando/);
  release(); assert.equal((await first).status, 'navigated');
});

// ---------- 5-6. Cambios seguros dentro del chat (change-flow con VCS real) ----------
async function projectWith(files) {
  const project = await V.newProject('P');
  const base = await V.commit(project.id, Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? enc.encode(v) : v])), 'inicial', 'dev', project.id + ':0');
  return { project, base };
}
const flowFor = (state, over = {}) => {
  const commits = [];
  const analysis = { request: async ({ projectId, expectedVersionId, files }) => ({ projectId, latest: { id: expectedVersionId }, report: { issues: [{}, {}] } }) };
  const commit = args => { commits.push(args); return commitApprovedPatch(args); };
  const flow = createChangeFlow({ vcs: V, getProjectId: () => state.pid, prepare: preparePatch, commit, analysis, ...over });
  return { flow, commits };
};

test('cambios: preparar muestra la diferencia pero NO guarda nada', async () => {
  const { project } = await projectWith({ 'index.html': '<h1>Hola</h1>\n<p>x</p>\n', 'otro.txt': 'igual' });
  const state = { pid: project.id }, { flow, commits } = flowFor(state);
  const view = await flow.prepareChange({ path: 'index.html', find: 'Hola', replace: 'Adiós' });
  assert.equal(view.path, 'index.html'); assert.equal(view.baseVersionNumber, 1);
  assert.deepEqual(view.diff, ['- <h1>Hola</h1>', '+ <h1>Adiós</h1>']);
  assert.equal(view.diffComplete, true);
  assert.equal((await V.snaps(project.id)).length, 1, 'preparar no crea versiones');
  assert.equal(commits.length, 0, 'no se llama al guardado sin aprobación');
  assert.equal(flow.hasPending(), true);
});

test('cambios: aceptar guarda UNA versión nueva, verificada, solo con el archivo cambiado y reanalizada', async () => {
  const { project, base } = await projectWith({ 'index.html': '<h1>Hola</h1>\n', 'otro.txt': 'igual', 'bin.dat': new Uint8Array([0, 1, 2]) });
  const state = { pid: project.id }, { flow, commits } = flowFor(state);
  await flow.prepareChange({ path: 'index.html', find: 'Hola', replace: 'Adiós' });
  const r = await flow.accept({ getMessage: d => d });
  assert.equal(r.status, 'saved'); assert.equal(r.saved.n, 2);
  assert.match(r.message, /Versión #2 guardada y verificada/); assert.match(r.message, /Reanálisis estático completado: 2 resultados/);
  assert.equal(commits.length, 1); assert.equal(commits[0].approved, true); assert.equal(commits[0].baseVersionId, base.id);
  const v2 = await V.read(r.saved.id), v1 = await V.read(base.id);
  assert.equal(dec.decode(v2['index.html']), '<h1>Adiós</h1>\n');
  assert.equal(dec.decode(v2['otro.txt']), 'igual'); assert.deepEqual([...v2['bin.dat']], [0, 1, 2]);
  assert.equal(dec.decode(v1['index.html']), '<h1>Hola</h1>\n', 'la versión anterior queda intacta');
  assert.equal(flow.hasPending(), false);
  assert.equal((await flow.accept()).status, 'no-pending', 'aceptar dos veces no guarda dos veces');
  assert.equal((await V.snaps(project.id)).length, 2);
});

test('cambios: rechazar descarta la propuesta y no guarda', async () => {
  const { project } = await projectWith({ 'a.txt': 'uno dos' });
  const { flow, commits } = flowFor({ pid: project.id });
  await flow.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' });
  flow.reject();
  assert.equal((await flow.accept()).status, 'no-pending');
  assert.equal(commits.length, 0); assert.equal((await V.snaps(project.id)).length, 1);
});

test('cambios: versión base obsoleta → no se guarda nada y se explica', async () => {
  const { project, base } = await projectWith({ 'a.txt': 'uno dos' });
  const { flow, commits } = flowFor({ pid: project.id });
  await flow.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' });
  await V.commit(project.id, { 'a.txt': enc.encode('otro cambio') }, 'desde otra pestaña', 'dev', base.id);
  const r = await flow.accept({ getMessage: d => d });
  assert.equal(r.status, 'stale'); assert.match(r.message, /No se guardó nada/);
  assert.equal(commits.length, 0); assert.equal((await V.snaps(project.id)).length, 2);
  assert.equal(flow.hasPending(), false);
});

test('cambios: cambiar de proyecto con una propuesta pendiente impide guardarla', async () => {
  const a = await projectWith({ 'a.txt': 'uno dos' }), b = await V.newProject('Otro');
  const state = { pid: a.project.id }, { flow, commits } = flowFor(state);
  await flow.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' });
  state.pid = b.id;
  const r = await flow.accept({ getMessage: d => d });
  assert.equal(r.status, 'other-project');
  assert.equal(commits.length, 0); assert.equal((await V.snaps(a.project.id)).length, 1);
  // y si el proyecto cambia MIENTRAS se prepara, no queda ninguna propuesta
  state.pid = a.project.id;
  const { flow: f2 } = flowFor(state, { prepare: async (...args) => { const out = await preparePatch(...args); state.pid = b.id; return out; } });
  assert.equal(await f2.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' }), null);
  assert.equal(f2.hasPending(), false);
});

test('cambios: peticiones inválidas o ambiguas se rechazan con un mensaje y sin propuesta (nunca se adivina)', async () => {
  const { project } = await projectWith({ 'a.txt': 'x y x', 'bin.dat': new Uint8Array([0, 159, 146, 150]), 'u.txt': 'uno' });
  const { flow } = flowFor({ pid: project.id });
  const bad = (args, re) => assert.rejects(() => flow.prepareChange(args), re);
  await bad({ path: 'a.txt', find: 'x', replace: 'z' }, /aparece más de una vez/);
  await bad({ path: 'a.txt', find: 'nada', replace: 'z' }, /No se encontró el fragmento/);
  await bad({ path: 'a.txt', find: 'y', replace: 'y' }, /no produce cambios/);
  await bad({ path: 'bin.dat', find: 'a', replace: 'b' }, /binario|UTF-8|No se encontró/);
  await bad({ path: 'no.txt', find: 'a', replace: 'b' }, /no existe en la última versión/);
  await bad({ path: '', find: 'a', replace: 'b' }, /Elige el archivo/);
  await bad({ path: 'a.txt', find: '', replace: 'b' }, /fragmento exacto/);
  await bad({ path: 'a.txt', find: 'y', replace: 5 }, /texto nuevo/);
  await bad({ path: 'a.txt', find: 'y'.repeat(MAX_FRAGMENT + 1), replace: 'b' }, /demasiado largos/);
  await bad({ path: '../a.txt', find: 'y', replace: 'b' }, /./);
  assert.equal(flow.hasPending(), false);
  assert.equal((await V.snaps(project.id)).length, 1);
});

test('cambios: un diff muy largo se recorta para mostrar y se avisa', async () => {
  const body = Array.from({ length: 400 }, (_, i) => 'linea ' + i).join('\n');
  const { project } = await projectWith({ 'g.txt': body });
  const { flow } = flowFor({ pid: project.id });
  const view = await flow.prepareChange({ path: 'g.txt', find: body, replace: body.replaceAll('linea', 'fila') });
  assert.equal(view.diff.length, MAX_DIFF_LINES); assert.equal(view.diffComplete, false); assert.ok(view.diffTotal > MAX_DIFF_LINES);
});

test('cambios: fallo al guardar → «failed» sin versión nueva y sin reintento automático', async () => {
  const { project } = await projectWith({ 'a.txt': 'uno dos' });
  const failing = { ...V, commit: async () => { throw Error('disco lleno'); } };
  const commits = [];
  const flow = createChangeFlow({ vcs: failing, getProjectId: () => project.id, prepare: preparePatch, commit: args => { commits.push(1); return commitApprovedPatch(args); }, analysis: { request: async () => { throw Error('no debe llamarse'); } } });
  await flow.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' });
  const r = await flow.accept({ getMessage: d => d });
  assert.equal(r.status, 'failed'); assert.match(r.message, /No se creó una versión nueva/); assert.match(r.message, /disco lleno/);
  assert.equal((await V.snaps(project.id)).length, 1);
  assert.equal(commits.length, 1);
  assert.equal((await flow.accept()).status, 'no-pending'); assert.equal(commits.length, 1, 'no se repite solo');
});

test('cambios: guardado NO verificado se informa por separado, ordena no repetir y no reintenta', async () => {
  const { project } = await projectWith({ 'a.txt': 'uno dos' });
  const real = V.read; let calls = 0;
  const vcs = { ...V, read: async sid => { calls++; if (calls > 1) throw Error('lectura posterior fallida'); return real(sid); } };
  const commits = [];
  const flow = createChangeFlow({ vcs, getProjectId: () => project.id, prepare: preparePatch, commit: args => { commits.push(1); return commitApprovedPatch(args); }, analysis: { request: async () => { throw Error('no debe llamarse'); } } });
  await flow.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' });
  const r = await flow.accept({ getMessage: d => d });
  assert.equal(r.status, 'saved-unverified'); assert.match(r.message, /SÍ quedó guardada/); assert.match(r.message, /No repitas el cambio/);
  assert.equal((await V.snaps(project.id)).length, 2, 'la versión existe: no se revierte en silencio');
  assert.equal((await flow.accept()).status, 'no-pending'); assert.equal(commits.length, 1);
});

test('cambios: reanálisis fallido se informa por separado y el cambio sigue guardado y verificado', async () => {
  const { project } = await projectWith({ 'a.txt': 'uno dos' });
  const { flow } = flowFor({ pid: project.id }, { analysis: { request: async () => { throw Error('análisis roto'); } } });
  await flow.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' });
  const r = await flow.accept({ getMessage: d => d });
  assert.equal(r.status, 'saved-reanalysis-failed'); assert.match(r.message, /guardada y verificada/); assert.match(r.message, /reanálisis estático no se completó/);
  assert.match(r.message, /análisis roto/);
  assert.equal((await V.snaps(project.id)).length, 2);
});

test('cambios: cancelar el mensaje no guarda y deja la propuesta pendiente', async () => {
  const { project } = await projectWith({ 'a.txt': 'uno dos' });
  const { flow, commits } = flowFor({ pid: project.id });
  await flow.prepareChange({ path: 'a.txt', find: 'uno', replace: '1' });
  assert.equal((await flow.accept({ getMessage: () => null })).status, 'cancelled');
  assert.equal(commits.length, 0); assert.equal(flow.hasPending(), true);
});

test('cambios: el motor del chat pasa por prepare → revisión → aceptar, y rechazar no guarda', async () => {
  const { project } = await projectWith({ 'a.txt': 'uno dos' });
  const state = { pid: project.id }, { flow } = flowFor(state);
  const tools = { activeProject: async () => ({ id: project.id, name: 'P' }), listFilePaths: async () => ({ projectName: 'P', versionNumber: 1, paths: ['a.txt'] }),
    prepareChange: a => flow.prepareChange(a), acceptChange: () => flow.accept({ getMessage: d => d }), rejectChange: () => flow.reject() };
  const engine = createChatEngine(tools);
  const form = await engine.handle('quiero modificar a.txt');
  assert.equal(form.view.kind, 'change-form'); assert.equal(form.view.selected, 'a.txt');
  const review = await engine.perform({ id: 'prepare-change', path: 'a.txt', find: 'uno', replace: '1' });
  assert.equal(review.view.kind, 'change'); assert.deepEqual(review.actions.map(a => a.id), ['accept-change', 'reject-change']);
  assert.equal((await V.snaps(project.id)).length, 1);
  assert.equal((await engine.perform({ id: 'reject-change' })).status, 'rejected');
  assert.equal((await engine.perform({ id: 'accept-change' })).status, 'no-pending');
  await engine.perform({ id: 'prepare-change', path: 'a.txt', find: 'uno', replace: '1' });
  const done = await engine.perform({ id: 'accept-change' });
  assert.equal(done.status, 'saved'); assert.equal(done.refresh, true);
  assert.equal((await V.snaps(project.id)).length, 2);
});

// ---------- 7. Lectura bajo demanda en el sistema de versiones ----------
function countBlobReads() {
  const proto = IDBObjectStore.prototype, original = proto.get; let n = 0;
  proto.get = function (...args) { if (this.name === 'blobs') n++; return original.apply(this, args); };
  return { count: () => n, stop: () => { proto.get = original; } };
}

test('vcs.readPaths no lee ningún blob; readOne lee exactamente uno; read lee todos (el contador funciona)', async () => {
  const files = Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['f' + i + '.txt', 'contenido ' + i]));
  const { project, base } = await projectWith(files);
  const spy = countBlobReads();
  try {
    const paths = await V.readPaths(base.id);
    assert.equal(paths.length, 40); assert.equal(spy.count(), 0, 'listar rutas no carga contenidos');
    const one = await V.readOne(base.id, 'f7.txt');
    assert.equal(dec.decode(one), 'contenido 7'); assert.equal(spy.count(), 1, 'leer un archivo carga un solo blob');
    await V.read(base.id);
    assert.equal(spy.count(), 1 + 40, 'la lectura completa sí carga todo: referencia para comparar');
  } finally { spy.stop(); }
  assert.ok(project.id);
});

test('vcs.readOne conserva las verificaciones de integridad: ruta ausente, blob dañado o faltante, instantánea manipulada', async () => {
  const { base } = await projectWith({ 'a.txt': 'uno', 'b.txt': 'dos' });
  await assert.rejects(() => V.readOne(base.id, 'c.txt'), /no existe en esa versión/);
  await assert.rejects(() => V.readOne(base.id, '__proto__'), /no existe en esa versión/);
  await assert.rejects(() => V.readOne('x:9', 'a.txt'), /Versión inexistente/);
  const snap = await db.get('snaps', base.id), hash = snap.tree['a.txt'];
  await db.tx(['blobs'], o => o.blobs.put(enc.encode('manipulado').buffer, hash));
  await assert.rejects(() => V.readOne(base.id, 'a.txt'), /Archivo dañado: a\.txt/);
  assert.equal(dec.decode(await V.readOne(base.id, 'b.txt')), 'dos', 'los demás archivos no se ven afectados');
  const missing = 'ab'.repeat(32), tree = { ...snap.tree, 'a.txt': missing };
  const th2 = await V.th(tree);
  await db.tx(['snaps'], o => o.snaps.put({ ...snap, tree, th: th2 }));
  await assert.rejects(() => V.readOne(base.id, 'a.txt'), /Falta contenido: a\.txt/);
  await db.tx(['snaps'], o => o.snaps.put(snap));
  await db.tx(['snaps'], o => o.snaps.put({ ...snap, tree: { ...snap.tree, 'a.txt': snap.tree['b.txt'] } }));
  await assert.rejects(() => V.readPaths(base.id), /Instantánea manipulada/);
  await assert.rejects(() => V.readOne(base.id, 'b.txt'), /Instantánea manipulada/);
});
