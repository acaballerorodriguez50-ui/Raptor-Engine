import 'fake-indexeddb/auto';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as db from '../db.js';
import * as V from '../vcs.js';
import { classify, createChatEngine, describeCapabilities, MAX_INPUT } from '../chat-engine.js';
import { initChat, safyrState } from '../chat-ui.js';
import { createForgeFlow } from '../forge-flow.js';
import { createChangeFlow } from '../change-flow.js';
import { preparePatch } from '../patch.js';
import { commitApprovedPatch } from '../repair-workflow.js';
import { analyzeSnapshot, assessAnalysisDelivery } from '../analyzer.js';
import { redactSecrets } from '../security.js';
import { createRaptorCore } from '../raptor-core.js';
import { createProjectAnalysis } from '../project-analysis.js';
import { makeDoc, CHAT_IDS } from './helpers/fake-dom.js';

const enc = new TextEncoder();
beforeEach(async () => { await db.close(); db.use(db.TEMP + randomUUID().replaceAll('-', '')); });

// ---------- Estados visuales reales de Safyr ----------
test('Safyr distingue análisis, escritura, lectura, preparación y ejecución según la acción real',()=>{
  assert.equal(safyrState('intent','analyze'),'analyzing');
  assert.equal(safyrState('intent','unknown'),'replying');
  assert.equal(safyrState('intent','read-file'),'reading');
  assert.equal(safyrState('intent','change'),'preparing');
  assert.equal(safyrState('intent','create'),'creating');
  assert.equal(safyrState('action','prepare-change'),'preparing');
  assert.equal(safyrState('action','read-file'),'reading');
  assert.equal(safyrState('action','open-project'),'switching');
  assert.equal(safyrState('action','confirm-restore'),'processing');
});

// ---------- Clasificador determinista ----------
test('el clasificador reconoce las órdenes documentadas y no inventa intenciones', () => {
  const cases = [
    ['hola', 'greeting'], ['ayuda', 'help'], ['qué puedes hacer', 'help'],
    ['analiza el proyecto', 'analyze'], ['haz un análisis', 'analyze'], ['hay errores?', 'analyze'],
    ['muestra los archivos', 'files'], ['abre index.html', 'read-file'], ['mis proyectos', 'projects'],
    ['abre el proyecto Turbo', 'open-project'], ['muestra las versiones', 'versions'], ['quiero ver el historial', 'versions'],
    ['restaura la versión 2', 'restore'], ['crea un juego de carreras llamado "Turbo"', 'create'],
    ['programa de inventario con campos: producto, cantidad', 'create'], ['cambia el color del botón', 'change'],
    ['dame los archivos', 'files'], ['', 'empty'], ['   ', 'empty'], ['cuéntame un chiste', 'unknown'], ['qué hora es', 'unknown']
  ];
  for (const [text, intent] of cases) assert.equal(classify(text).intent, intent, text);
  assert.equal(classify('restaura la versión 2').n, 2);
  assert.equal(classify('restaura #5').n, 5);
  assert.equal(classify('abre index.html').text, 'abre index.html');
  assert.equal(classify('abre el proyecto Turbo').query, 'turbo');
});

// ---------- Motor con herramientas simuladas ----------
function fakeTools(overrides = {}) {
  const calls = [];
  const rec = (name, value) => async (...args) => { calls.push([name, ...args]); return typeof value === 'function' ? value(...args) : value; };
  const tools = {
    externalReady: false, calls,
    activeProject: rec('activeProject', { id: 'p1', name: 'Turbo' }),
    listProjects: rec('listProjects', [{ id: 'p1', name: 'Turbo', versions: 2, files: 3 }]),
    openProject: rec('openProject', q => ({ id: 'p1', name: q })),
    analyze: rec('analyze', { projectName: 'Turbo', versionNumber: 2, fileCount: 3, totalBytes: 99, issueTotal: 2, issues: [{ level: 'error', path: 'a.js', line: 3, code: 'X', detail: 'd' }, { level: 'review', path: 'b.js', line: null, code: 'Y', detail: 'e' }], limitations: ['Análisis estático inicial: no ejecuta el proyecto.'] }),
    listFilePaths: rec('listFilePaths', { projectName: 'Turbo', versionNumber: 2, paths: ['a.js'] }),
    readFile: rec('readFile', p => ({ path: p, size: 3, text: 'abc', truncated: false })),
    listVersions: rec('listVersions', { projectName: 'Turbo', versions: [{ id: 'p1:2', n: 2, msg: 'dos', ts: 1, kind: '', isCurrent: true }, { id: 'p1:1', n: 1, msg: 'uno', ts: 1, kind: '', isCurrent: false }] }),
    prepareRestore: rec('prepareRestore', n => ({ id: 'p1:' + n, projectId: 'p1', n, msg: 'uno', ts: 1, headN: 2, headId: 'p1:2' })),
    confirmRestore: rec('confirmRestore', { message: 'Listo: restaurada.' }),
    prepareCreation: rec('prepareCreation', { path: 'turbo.html', templateName: 'juego de carreras', bytes: 10, text: '<html>', baseVersionNumber: 2, projectId: 'p1' }),
    acceptCreation: rec('acceptCreation', { status: 'saved', message: 'Creación aceptada.' }),
    rejectCreation: rec('rejectCreation', undefined),
    prepareChange: rec('prepareChange', a => ({ path: a.path, projectId: 'p1', baseVersionNumber: 2, oldBytes: 5, newBytes: 6, diff: ['- a', '+ b'], diffTotal: 2, diffComplete: true })),
    acceptChange: rec('acceptChange', { status: 'saved', message: 'Cambio aceptado.' }),
    rejectChange: rec('rejectChange', undefined),
    openClassic: rec('openClassic', undefined),
    ...overrides
  };
  return tools;
}

test('motor: ayuda y capacidades distinguen lo local de la IA externa no disponible', async () => {
  const engine = createChatEngine(fakeTools());
  const help = await engine.handle('ayuda');
  assert.match(help.text, /Puedo ayudarte a revisar un proyecto/);
  assert.match(help.text, /todavía no tengo conectada una IA externa/i);
  assert.equal(help.view, undefined);
  const local = describeCapabilities({ externalReady: false });
  assert.ok(local.local.length >= 5);
  assert.equal(local.external[0].state, 'unavailable');
  assert.match(local.external[0].note, /No disponible/);
  assert.equal(describeCapabilities({ externalReady: true }).external[0].state, 'connected');
  const unknown = await engine.handle('cuéntame un chiste');
  assert.match(unknown.text, /no entiendo/i);
  assert.match(unknown.text, /IA externa no está conectada/);
});

test('motor: analizar usa la herramienta real y presenta el informe en el espacio de trabajo', async () => {
  const tools = fakeTools(), engine = createChatEngine(tools);
  const r = await engine.handle('analiza el proyecto');
  assert.deepEqual(tools.calls.filter(c => c[0] === 'analyze').length, 1);
  assert.equal(r.view.kind, 'analysis');
  assert.match(r.text, /1 error, 1 a revisar/);
  assert.match(r.text, /no ejecuta el proyecto/);
  assert.match(r.text, /Estado operativo: No verificado/);
});

test('motor: sin proyecto activo no llama a ninguna herramienta de proyecto y orienta al usuario', async () => {
  const tools = fakeTools({ activeProject: async () => null }), engine = createChatEngine(tools);
  for (const text of ['analiza el proyecto', 'muestra los archivos', 'muestra las versiones', 'restaura la versión 1', 'crea un juego de carreras']) {
    const r = await engine.handle(text);
    assert.match(r.text, /Primero necesito un proyecto/, text);
  }
  assert.deepEqual(tools.calls.map(c => c[0]).filter(n => n !== 'activeProject'), []);
});

test('motor: restaurar exige confirmación explícita y puede cancelarse', async () => {
  const tools = fakeTools(), engine = createChatEngine(tools);
  const ask = await engine.handle('restaura la versión 1');
  assert.equal(ask.view.kind, 'restore');
  assert.deepEqual(ask.actions.map(a => a.id), ['confirm-restore', 'cancel-restore']);
  assert.equal(tools.calls.filter(c => c[0] === 'confirmRestore').length, 0, 'pedir no restaura');
  const cancel = await engine.perform({ id: 'cancel-restore' });
  assert.equal(cancel.status, 'cancelled');
  assert.equal((await engine.perform({ id: 'confirm-restore' })).text.includes('No hay ninguna restauración pendiente'), true);
  await engine.handle('restaura la versión 1');
  await engine.handle('analiza el proyecto');           // otra orden anula la restauración pendiente
  assert.match((await engine.perform({ id: 'confirm-restore' })).text, /No hay ninguna restauración pendiente/);
  await engine.handle('restaura la versión 1');
  const done = await engine.perform({ id: 'confirm-restore' });
  assert.equal(done.status, 'restored');
  assert.equal(tools.calls.filter(c => c[0] === 'confirmRestore').length, 1);
  assert.match((await engine.perform({ id: 'confirm-restore' })).text, /No hay ninguna restauración pendiente/, 'no se puede repetir');
  assert.match((await engine.handle('restaura la versión')).text, /qué versión/);
});

test('motor: crear con la Forja propone y no guarda hasta aceptar', async () => {
  const tools = fakeTools(), engine = createChatEngine(tools);
  const r = await engine.handle('crea un juego de carreras llamado "Turbo"');
  assert.equal(r.view.kind, 'proposal');
  assert.deepEqual(r.actions.map(a => a.id), ['accept-creation', 'reject-creation']);
  assert.equal(tools.calls.filter(c => c[0] === 'acceptCreation').length, 0);
  assert.equal((await engine.perform({ id: 'accept-creation' })).refresh, true);
  assert.equal((await engine.perform({ id: 'reject-creation' })).status, 'rejected');
});

test('motor: modificar archivos abre el formulario de cambio en el chat, sin navegar ni inventar un cambio', async () => {
  const tools = fakeTools(), engine = createChatEngine(tools);
  const r = await engine.handle('cambia el color del botón');
  assert.equal(r.view.kind, 'change-form');
  assert.match(r.text, /IA externa no está conectada/);
  assert.equal(tools.calls.some(c => ['openClassic', 'prepareChange', 'acceptChange', 'prepareCreation', 'confirmRestore', 'acceptCreation'].includes(c[0])), false);
  assert.ok(!r.actions?.some(a => a.id === 'open-changes'), 'ya no existe el desvío a la interfaz antigua');
  assert.equal((await engine.perform({ id: 'open-changes' })).error, true, 'la acción antigua ya no está reconocida');
});

test('motor: errores de herramientas, mensajes largos y tareas simultáneas', async () => {
  const failing = createChatEngine(fakeTools({ analyze: async () => { throw Error('Sin versión'); } }));
  const r = await failing.handle('analiza el proyecto');
  assert.equal(r.error, true); assert.match(r.text, /No se pudo completar: Sin versión/);
  const engine = createChatEngine(fakeTools());
  assert.match((await engine.handle('x'.repeat(MAX_INPUT + 1))).text, /demasiado largo/);
  let release; const gate = new Promise(res => { release = res; });
  const slow = createChatEngine(fakeTools({ analyze: async () => { await gate; return { projectName: 'T', versionNumber: 1, fileCount: 0, totalBytes: 0, issueTotal: 0, issues: [], limitations: [] }; } }));
  const first = slow.handle('analiza el proyecto');
  assert.match((await slow.handle('muestra los archivos')).text, /Espera/);
  release(); await first;
  assert.equal(slow.isBusy(), false);
  assert.match((await createChatEngine({}).handle('analiza el proyecto')).text, /No se pudo completar/);
});

// ---------- Herramientas reales de app.js con el sistema de versiones real ----------
const appSource = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const toolsBlock = appSource.slice(appSource.indexOf('// ---- Chat de Raptor'), appSource.indexOf("document.addEventListener('raptor-legacy-imported'"));

async function setup() {
  const captured = {};
  const core = createRaptorCore({});
  const context = {
    V, TextDecoder, Error, Object, String, Promise, Uint8Array, Math, Array,
    pid: null, seq: 0, busy: false, backupTargetSid: null, chatProjectId: null, chatController: null,
    raptorAI: core, assessAnalysisDelivery, redactSecrets, clearPatchReview() {}, clearForgeReview() {}, sequenceRepairNote: () => '', acknowledgeSequenceRepair: async () => {},
    openProject: async id => { context.opened = id; }, goHome: async () => { context.wentHome = true; }, window: {},
    createChatEngine: tools => { captured.tools = tools; return createChatEngine(tools); },
    initChat: args => { captured.args = args; return { refreshProject() {}, closeDrawer() {} }; },
    $: () => ({ click() {} })
  };
  context.projectAnalysis = createProjectAnalysis({
    getProjectId: () => context.pid, getHead: async id => (await V.snaps(id)).reduce((a, b) => !a || b.n > a.n ? b : a, null),
    readFiles: id => V.read(id), analyze: analyzeSnapshot, core
  });
  context.forgeFlow = createForgeFlow({ vcs: V, getProjectId: () => context.pid, commit: commitApprovedPatch, analysis: context.projectAnalysis });
  context.changeFlow = createChangeFlow({ vcs: V, getProjectId: () => context.pid, prepare: preparePatch, commit: commitApprovedPatch, analysis: context.projectAnalysis });
  vm.runInNewContext(toolsBlock, context);
  const project = await V.newProject('Turbo Dos');
  const v1 = await V.commit(project.id, { 'index.html': enc.encode('<p>uno</p>\n'), 'src/app.js': enc.encode('// TODO\nconst a = 1;\n'), 'logo.bin': new Uint8Array([0, 1, 2]) }, 'inicial', 'dev', project.id + ':0');
  return { context, captured, project, v1, engine: createChatEngine(captured.tools) };
}

test('app.js: el bloque del chat usa el motor y no incorpora almacenamiento, red ni iframes', () => {
  assert.ok(toolsBlock.length > 1500);
  assert.equal(appSource.split('// ---- Chat de Raptor').length, 2);
  assert.ok(!/localStorage|sessionStorage|fetch\(|srcdoc|iframe|innerHTML/.test(toolsBlock));
});

test('la vista del chat muestra el estado operativo del análisis', () => {
  const ui = readFileSync(new URL('../chat-ui.js', import.meta.url), 'utf8');
  assert.ok(ui.includes("line(wsBody, 'chat-ws-meta', 'Estado operativo: ' + delivery.label"));
  assert.ok(ui.includes("No se recibió una evaluación completa del estado de entrega."));
});

test('herramientas reales: abrir proyecto, listar archivos, leer y analizar', async () => {
  const { context, project, engine } = await setup();
  assert.match((await engine.handle('analiza el proyecto')).text, /Primero necesito un proyecto/);
  assert.match((await engine.handle('abre el proyecto zzz')).text, /No encuentro ningún proyecto/);
  assert.match((await engine.handle('abre el proyecto turbo dos')).text, /Proyecto activo: Turbo Dos/);
  assert.equal(context.pid, project.id);
  const files = await engine.handle('muestra los archivos');
  assert.deepEqual(files.view.files.map(f => f.path), ['index.html', 'logo.bin', 'src/app.js'], 'la lista sale del árbol, sin leer contenidos');
  const file = await engine.handle('abre app.js');
  assert.equal(file.view.path, 'src/app.js'); assert.match(file.view.text, /const a = 1/);
  assert.match((await engine.handle('abre logo.bin')).text, /no es un texto UTF-8/);
  assert.match((await engine.handle('abre nada.txt')).text, /No encuentro el archivo/);
  const analysis = await engine.handle('analiza el proyecto');
  assert.equal(analysis.view.kind, 'analysis');
  assert.equal(analysis.view.fileCount, 3);
  assert.ok(analysis.view.issues.some(i => i.path === 'src/app.js'), 'el analizador real encuentra el TODO');
  assert.match(analysis.text, /versión #1/);
  assert.equal(analysis.view.delivery.status, 'not-verified');
  assert.equal(analysis.view.satisfactory, false);
  assert.match(analysis.text, /Estado operativo: No verificado/);
});

test('herramientas reales: la selección del chat sobrevive a pasar por Proyectos (pid=null)', async () => {
  const { context, project, engine } = await setup();
  await engine.handle('abre el proyecto turbo');
  context.pid = null;                       // goHome() deja pid en null
  assert.match((await engine.handle('muestra las versiones')).text, /1 versión/);
  assert.equal(context.pid, project.id);
});

test('herramientas reales: versiones y restauración con confirmación', async () => {
  const { context, project, v1, engine } = await setup();
  await engine.handle('abre el proyecto turbo');
  const v2 = await V.commit(project.id, { 'index.html': enc.encode('<p>dos</p>\n') }, 'solo index', 'dev', v1.id);
  const list = await engine.handle('muestra las versiones');
  assert.deepEqual(list.view.versions.map(v => [v.n, v.isCurrent]), [[2, true], [1, false]]);
  assert.match((await engine.handle('restaura la versión 9')).text, /No existe la versión #9/);
  assert.match((await engine.handle('restaura la versión 2')).text, /ya es la actual/);
  const ask = await engine.handle('restaura la versión 1');
  assert.equal((await V.snaps(project.id)).length, 2, 'pedir no cambia nada');
  const done = await engine.perform({ id: 'confirm-restore' });
  assert.equal(done.status, 'restored'); assert.match(done.text, /versión #1/);
  const snaps = await V.snaps(project.id);
  assert.equal(snaps.length, 4, 'punto de restauración previo + versión restaurada');
  assert.deepEqual(Object.keys(await V.read(snaps.at(-1).id)).sort(), ['index.html', 'logo.bin', 'src/app.js']);
  assert.deepEqual(Object.keys(await V.read(v2.id)), ['index.html'], 'las versiones anteriores permanecen intactas');
  // restauración obsoleta: otra versión aparece entre la petición y la confirmación
  await engine.handle('restaura la versión 1');
  await V.commit(project.id, { 'otro.txt': enc.encode('x') }, 'otra pestaña', 'dev', snaps.at(-1).id);
  const stale = await engine.perform({ id: 'confirm-restore' });
  assert.match(stale.text, /cambió desde que pediste la restauración/);
  assert.equal((await V.snaps(project.id)).length, 5);
});

test('herramientas reales: la Forja desde el chat usa el flujo aprobado y guarda una versión', async () => {
  const { context, project, engine } = await setup();
  await engine.handle('abre el proyecto turbo');
  const proposal = await engine.handle('crea un juego de carreras de 4 vueltas llamado "Turbo"');
  assert.equal(proposal.view.kind, 'proposal'); assert.equal(proposal.view.path, 'turbo.html');
  assert.equal((await V.snaps(project.id)).length, 1, 'proponer no guarda');
  const rejected = await engine.perform({ id: 'reject-creation' });
  assert.equal(rejected.status, 'rejected');
  assert.match((await engine.perform({ id: 'accept-creation' })).text, /No hay ninguna propuesta/);
  await engine.handle('crea un juego de carreras llamado "Turbo"');
  const accepted = await engine.perform({ id: 'accept-creation' });
  assert.equal(accepted.status, 'saved'); assert.equal(accepted.refresh, true);
  const snaps = await V.snaps(project.id);
  assert.equal(snaps.length, 2);
  assert.ok('turbo.html' in await V.read(snaps.at(-1).id));
  assert.match((await engine.handle('crea un juego de carreras llamado "Turbo"')).text, /Ya existe un archivo/);
  assert.match((await engine.handle('crea un juego')).text, /Plantillas disponibles/);
});

test('herramientas reales: «proyectos» vuelve a la lista y ya no hay navegación a «Cambios seguros» de la interfaz antigua', async () => {
  const { context, engine } = await setup();
  const r = await engine.perform({ id: 'open-projects' });
  assert.equal(r.status, 'navigated'); assert.equal(context.wentHome, true);
  assert.equal((await engine.perform({ id: 'open-changes' })).error, true);
  assert.equal(context.opened, undefined, 'nunca se abre el panel clásico de cambios');
});

// ---------- Interfaz con DOM simulado ----------
function uiSetup(engine) {
  const doc = makeDoc(CHAT_IDS), navigated = [];
  const ui = initChat({ engine, getActiveProject: async () => ({ id: 'p1', name: 'Turbo' }), onNavigate: t => navigated.push(t), doc });
  return { doc, ui, navigated, $: id => doc.getElementById(id) };
}
const flush = () => new Promise(r => setTimeout(r, 0));
const texts = box => box.children.map(c => c.textContent);

test('interfaz: saluda, muestra el proyecto y las capacidades locales y externas', async () => {
  const { $ } = uiSetup(createChatEngine(fakeTools({ externalReady: false })));
  await flush();
  assert.match($('chatLog').children[0].textContent, /sin IA externa/);
  assert.equal($('chatProject').textContent, 'Proyecto: Turbo');
  const caps = $('chatDrawerCaps').textContent;
  assert.match(caps, /Disponible ahora, sin conexión/); assert.match(caps, /Todavía no disponible/); assert.match(caps, /No disponible/);
});

test('interfaz: enviar un mensaje añade la respuesta y abre el espacio de trabajo, que se puede ocultar', async () => {
  const { $ } = uiSetup(createChatEngine(fakeTools()));
  assert.equal($('chatWorkspace'), null, 'no existe un panel de trabajo separado antes de una respuesta');
  $('chatInput').value = 'analiza el proyecto';
  await $('chatSend').onclick(); await flush();
  const msgs = texts($('chatLog'));
  assert.equal(msgs.at(-2), 'analiza el proyecto'); assert.match(msgs.at(-1), /Análisis estático de «Turbo»/);
  assert.equal($('chatInput').value, ''); assert.equal($('chatSend').disabled, false);
  assert.equal($('chatWorkspace').hidden, false);
  assert.equal($('chatWorkspace').parent, $('chatLog').lastElementChild, 'los detalles pertenecen a la respuesta que los produjo');
  assert.match($('chatWorkspaceBody').textContent, /\[ERROR\] a\.js:3 — X: d/);
  $('chatWorkspaceClose').onclick();
  assert.equal($('chatWorkspace').hidden, true);
  assert.equal($('chatWorkspaceToggle').hidden, false, 'se puede volver a abrir');
  $('chatWorkspaceToggle').onclick();
  assert.equal($('chatWorkspace').hidden, false);
});

test('interfaz: Enter envía, Shift+Enter no, y no se envían mensajes vacíos', async () => {
  const tools = fakeTools(), { $ } = uiSetup(createChatEngine(tools));
  $('chatInput').value = '   ';
  await $('chatInput').onkeydown({ key: 'Enter', shiftKey: false, preventDefault() {} });
  assert.equal(tools.calls.length > 0 && tools.calls.some(c => c[0] === 'analyze'), false);
  $('chatInput').value = 'muestra los archivos';
  await $('chatInput').onkeydown({ key: 'Enter', shiftKey: true, preventDefault() {} });
  assert.equal(tools.calls.some(c => c[0] === 'listFilePaths'), false);
  await $('chatInput').onkeydown({ key: 'Enter', shiftKey: false, preventDefault() {} }); await flush();
  assert.equal(tools.calls.some(c => c[0] === 'listFilePaths'), true);
});

test('interfaz: propuesta y restauración muestran sus botones junto al contenido y no se repiten tras usarlos', async () => {
  const tools = fakeTools(), { $ } = uiSetup(createChatEngine(tools));
  $('chatInput').value = 'crea un juego de carreras llamado "Turbo"';
  await $('chatSend').onclick(); await flush();
  const wsButtons = $('chatWorkspaceActions').querySelectorAll('button');
  assert.deepEqual(wsButtons.map(b => b.textContent), ['Aceptar y guardar como nueva versión', 'Rechazar']);
  assert.equal($('chatWorkspaceActions').querySelectorAll('button').length, 2, 'las acciones se muestran una sola vez en los detalles de esta respuesta');
  assert.equal($('chatLog').lastElementChild.querySelectorAll('button').filter(b => /Aceptar y guardar|Rechazar/.test(b.textContent)).length, 2, 'los botones pertenecen a la respuesta y no están duplicados');
  assert.equal($('chatWorkspace').parent, $('chatLog').lastElementChild, 'los controles y el contenido están dentro de la respuesta');
  assert.match($('chatWorkspaceBody').textContent, /<html>/);
  wsButtons[0].onclick(); await flush();
  assert.equal(tools.calls.filter(c => c[0] === 'acceptCreation').length, 1);
  assert.ok(wsButtons.every(b => b.disabled), 'los botones se desactivan tras pulsar');
  assert.match($('chatWorkspaceBody').textContent, /Creación aceptada/);
  assert.equal($('chatWorkspaceActions').querySelectorAll('button').length, 0);
});

test('interfaz: las acciones del espacio de trabajo (abrir archivo, restaurar) pasan por el motor', async () => {
  const tools = fakeTools(), { $ } = uiSetup(createChatEngine(tools));
  $('chatInput').value = 'muestra los archivos';
  await $('chatSend').onclick(); await flush();
  $('chatWorkspaceBody').querySelectorAll('button')[0].onclick(); await flush();
  assert.deepEqual(tools.calls.find(c => c[0] === 'readFile'), ['readFile', 'a.js']);
  assert.match($('chatWorkspaceBody').textContent, /abc/);
  $('chatInput').value = 'muestra las versiones';
  await $('chatSend').onclick(); await flush();
  const buttons = $('chatWorkspaceBody').querySelectorAll('button');
  assert.equal(buttons.length, 1, 'la versión actual no ofrece restaurar');
  buttons[0].onclick(); await flush();
  assert.deepEqual($('chatWorkspaceActions').querySelectorAll('button').map(b => b.textContent), ['Sí, restaurar la versión #1', 'Cancelar']);
  assert.equal(tools.calls.filter(c => c[0] === 'confirmRestore').length, 0);
});

test('interfaz: panel lateral, navegación, nueva conversación y errores visibles', async () => {
  const { $, navigated, doc } = uiSetup(createChatEngine(fakeTools({ analyze: async () => { throw Error('Sin versión'); } })));
  $('chatDrawerOpen').onclick();
  assert.equal($('chatDrawer').hidden, false); assert.equal($('chatBackdrop').hidden, false);
  assert.equal($('chatDrawerOpen').getAttribute('aria-expanded'), 'true');
  $('chatDrawer').querySelectorAll('[data-chat-nav]')[1].onclick();
  assert.deepEqual(navigated, ['settings']); assert.equal($('chatDrawer').hidden, true);
  $('chatDrawerOpen').onclick(); doc.fire('keydown', { key: 'Escape' });
  assert.equal($('chatDrawer').hidden, true, 'Escape cierra el panel');
  $('chatInput').value = 'analiza el proyecto';
  await $('chatSend').onclick(); await flush();
  assert.match($('chatLog').lastElementChild.textContent, /No se pudo completar: Sin versión/);
  assert.equal($('chatSend').disabled, false);
  $('chatNew').onclick();
  assert.equal($('chatLog').children.length, 1); assert.equal($('chatWorkspaceToggle'), null, 'una conversación nueva no conserva controles de respuestas anteriores');
});

test('interfaz: el historial visible está acotado y el código no usa innerHTML ni almacenamiento', async () => {
  const { $ } = uiSetup(createChatEngine(fakeTools()));
  for (let i = 0; i < 70; i++) { $('chatInput').value = 'hola'; await $('chatSend').onclick(); }
  await flush();
  assert.ok($('chatLog').children.length <= 60);
  for (const file of ['chat-ui.js', 'chat-engine.js', 'forge-flow.js', 'change-flow.js']) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8').split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
    for (const forbidden of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'iframe', 'srcdoc', 'eval(', 'new Function', 'document.write']) assert.ok(!source.includes(forbidden), file + ' no debe contener ' + forbidden);
  }
});

test('index.html: estructura del chat con navegación lateral y sin barra inferior', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of CHAT_IDS.filter(id => !['chatProject','chatWorkspace','chatWorkspaceTitle','chatWorkspaceBody','chatWorkspaceActions','chatWorkspaceToggle','chatWorkspaceClose'].includes(id)).concat(['chatScreen', 'chatProject', 'chatDrawerOpen', 'chatDrawer', 'chatDrawerClose'])) assert.ok(html.includes('id="' + id + '"'), id);
  for (const id of ['chatWorkspace','chatWorkspaceTitle','chatWorkspaceBody','chatWorkspaceActions','chatWorkspaceToggle','chatWorkspaceClose']) assert.equal(html.includes('id="' + id + '"'), false, id+' se crea dentro de la respuesta que lo necesita');
  assert.match(html, /<main id="home" hidden>/);
  assert.match(html, /class="side-menu-handle"/);
  assert.match(html, /data-chat-nav="chat"/);
  for (const target of ['projects', 'work', 'history', 'settings', 'logs', 'tools']) assert.ok(html.includes('data-chat-nav="' + target + '"'), target);
  assert.doesNotMatch(html, /id="bottomNav"/);
  assert.doesNotMatch(html, /id="menuToggle"/);
  assert.ok(!/<iframe/i.test(html));
  const ui = readFileSync(new URL('../chat-ui.js', import.meta.url), 'utf8');
  for (const id of ['chatDrawerOpen', 'chatDrawerClose', 'chatNew', 'chatSend', 'chatWorkspaceClose', 'chatWorkspaceToggle']) assert.match(ui, new RegExp("\\\\$\\\\('" + id + "'\\\\)\\\\.onclick|" + id.replace('chat', '').toLowerCase() + '|' + id), id);
});

// ---------- Fase 1: Cambios seguros dentro del chat y lectura bajo demanda (herramientas reales de app.js) ----------
const countBlobReads = () => {
  const proto = IDBObjectStore.prototype, original = proto.get; let n = 0;
  proto.get = function (...args) { if (this.name === 'blobs') n++; return original.apply(this, args); };
  return { count: () => n, stop: () => { proto.get = original; } };
};

test('herramientas reales: listar y abrir un archivo NO carga todo el proyecto (lectura bajo demanda)', async () => {
  const { engine } = await setup();
  await engine.handle('abre el proyecto turbo');
  const spy = countBlobReads();
  try {
    const list = await engine.handle('muestra los archivos');
    assert.equal(list.view.files.length, 3); assert.equal(spy.count(), 0, 'listar no lee ningún contenido');
    const file = await engine.handle('abre app.js');
    assert.match(file.view.text, /const a = 1/); assert.equal(spy.count(), 1, 'abrir un archivo lee solo su blob');
    assert.match((await engine.handle('abre logo.bin')).text, /no es un texto UTF-8/); assert.equal(spy.count(), 2);
    const form = await engine.handle('quiero modificar index.html');
    assert.equal(form.view.kind, 'change-form'); assert.equal(form.view.selected, 'index.html'); assert.equal(spy.count(), 2, 'mostrar el formulario no lee contenidos');
    assert.equal((await engine.handle('abre "nada de esto.txt"')).error, undefined);
    assert.equal(spy.count(), 2, 'un nombre que no existe no lee nada');
  } finally { spy.stop(); }
});

test('herramientas reales: proyecto grande (300 archivos) se lista y se abre un archivo con una sola lectura de contenido', async () => {
  const { context, engine } = await setup();
  const big = await V.newProject('Grande');
  const files = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['carpeta/archivo ' + i + '.txt', enc.encode('contenido ' + i)]));
  await V.commit(big.id, files, 'grande', 'dev', big.id + ':0');
  await engine.handle('abre el proyecto grande');
  const spy = countBlobReads();
  try {
    const list = await engine.handle('muestra los archivos');
    assert.equal(list.view.total, 300); assert.equal(spy.count(), 0);
    const one = await engine.handle('abre "carpeta/archivo 42.txt"');
    assert.equal(one.view.path, 'carpeta/archivo 42.txt'); assert.equal(one.view.text, 'contenido 42'); assert.equal(spy.count(), 1);
    const dubious = await engine.handle('lee carpeta/mi archivo 42.txt');
    assert.match(dubious.text, /No encuentro|No puedo saber/); assert.equal(spy.count(), 1, 'ante la duda no se abre ni lee otro archivo');
  } finally { spy.stop(); }
  assert.equal(context.pid, big.id);
});

test('herramientas reales: cambio completo desde el chat (formulario → diff → aprobar) sin salir del chat', async () => {
  const { context, project, v1, engine } = await setup();
  await engine.handle('abre el proyecto turbo');
  const review = await engine.perform({ id: 'prepare-change', path: 'index.html', find: 'uno', replace: 'dos' });
  assert.equal(review.view.kind, 'change'); assert.deepEqual(review.view.diff, ['- <p>uno</p>', '+ <p>dos</p>']);
  assert.equal((await V.snaps(project.id)).length, 1, 'revisar no guarda');
  const done = await engine.perform({ id: 'accept-change' });
  assert.equal(done.status, 'saved'); assert.equal(done.refresh, true); assert.match(done.text, /Versión #2 guardada y verificada/);
  const snaps = await V.snaps(project.id), v2 = await V.read(snaps.at(-1).id);
  assert.equal(snaps.length, 2); assert.equal(new TextDecoder().decode(v2['index.html']), '<p>dos</p>\n');
  assert.deepEqual([...v2['logo.bin']], [0, 1, 2]); assert.equal(new TextDecoder().decode(v2['src/app.js']), '// TODO\nconst a = 1;\n');
  assert.equal(new TextDecoder().decode((await V.read(v1.id))['index.html']), '<p>uno</p>\n');
  assert.equal(context.opened, undefined, 'no se abrió el panel clásico de cambios');
  assert.match((await engine.perform({ id: 'accept-change' })).text, /No hay ningún cambio pendiente/);
});

test('herramientas reales: base obsoleta y cambio de proyecto con propuesta pendiente no guardan nada', async () => {
  const { context, project, v1, engine } = await setup();
  const other = await V.newProject('Otro proyecto');
  await V.commit(other.id, { 'z.txt': enc.encode('z') }, 'z', 'dev', other.id + ':0');
  await engine.handle('abre el proyecto turbo');
  await engine.perform({ id: 'prepare-change', path: 'index.html', find: 'uno', replace: 'dos' });
  await V.commit(project.id, { 'index.html': enc.encode('<p>tres</p>\n') }, 'otra pestaña', 'dev', v1.id);
  const stale = await engine.perform({ id: 'accept-change' });
  assert.equal(stale.status, 'stale'); assert.equal((await V.snaps(project.id)).length, 2);
  await engine.perform({ id: 'prepare-change', path: 'index.html', find: 'tres', replace: 'cuatro' });
  await engine.handle('abre el proyecto otro proyecto');
  const pending = await engine.perform({ id: 'accept-change' });
  assert.match(pending.text, /No hay ningún cambio pendiente/);
  assert.equal((await V.snaps(project.id)).length, 2, 'el proyecto original no recibió el cambio');
  assert.equal((await V.snaps(other.id)).length, 1);
  assert.equal(context.pid, other.id);
});

test('herramientas reales: peticiones de cambio inválidas o ambiguas informan y no dejan propuesta', async () => {
  const { project, engine } = await setup();
  await engine.handle('abre el proyecto turbo');
  assert.match((await engine.perform({ id: 'prepare-change', path: 'index.html', find: 'inexistente', replace: 'x' })).text, /No se encontró el fragmento/);
  assert.match((await engine.perform({ id: 'prepare-change', path: 'logo.bin', find: 'a', replace: 'b' })).text, /No se pudo completar/);
  assert.match((await engine.perform({ id: 'prepare-change', path: '', find: 'a', replace: 'b' })).text, /Elige el archivo/);
  assert.match((await engine.perform({ id: 'accept-change' })).text, /No hay ningún cambio pendiente/);
  assert.equal((await V.snaps(project.id)).length, 1);
  const noProject = createChatEngine((await setup()).captured.tools);
  assert.match((await noProject.perform({ id: 'prepare-change', path: 'a', find: 'a', replace: 'b' })).text, /Primero abre un proyecto/);
});

// ---------- Interfaz: el formulario y la revisión viven en el espacio de trabajo del chat ----------
const findAll = (node, tag) => node.children.flatMap(c => [...(c.tagName === tag ? [c] : []), ...findAll(c, tag)]);

test('interfaz: formulario de cambio → diff con marcas + / − → aceptar, todo dentro del chat', async () => {
  const tools = fakeTools({ listFilePaths: async () => ({ projectName: 'Turbo', versionNumber: 2, paths: ['a.js', 'b.js'] }) });
  const { $ } = uiSetup(createChatEngine(tools));
  $('chatInput').value = 'quiero modificar b.js';
  await $('chatSend').onclick(); await flush();
  const select = findAll($('chatWorkspaceBody'), 'SELECT')[0], areas = findAll($('chatWorkspaceBody'), 'TEXTAREA'), go = $('chatWorkspaceBody').querySelectorAll('button')[0];
  assert.equal($('chatWorkspaceTitle').textContent, 'Cambiar un archivo');
  assert.equal(select.value, 'b.js', 'el archivo nombrado queda preseleccionado');
  assert.equal(areas.length, 2); assert.ok(areas.every(a => a.maxLength === 20000));
  assert.equal(findAll($('chatWorkspaceBody'), 'OPTION').map(o => o.value).join(','), ',a.js,b.js');
  areas[0].value = 'viejo'; areas[1].value = 'nuevo';
  go.onclick(); await flush();
  assert.deepEqual(tools.calls.find(c => c[0] === 'prepareChange'), ['prepareChange', { path: 'b.js', find: 'viejo', replace: 'nuevo' }]);
  assert.equal(tools.calls.some(c => c[0] === 'acceptChange'), false, 'preparar no acepta');
  assert.equal($('chatWorkspaceTitle').textContent, 'Cambio propuesto: b.js');
  assert.match($('chatWorkspaceBody').textContent, /- a[\s\S]*\+ b/, 'las líneas llevan marca textual, no solo color');
  const buttons = $('chatWorkspaceActions').querySelectorAll('button');
  assert.deepEqual(buttons.map(b => b.textContent), ['Aceptar y guardar como nueva versión', 'Rechazar']);
  assert.equal($('chatWorkspaceActions').querySelectorAll('button').length, 2, 'las acciones se muestran una sola vez en los detalles de esta respuesta');
  buttons[0].onclick(); await flush();
  assert.equal(tools.calls.filter(c => c[0] === 'acceptChange').length, 1);
  assert.ok(buttons.every(b => b.disabled)); assert.match($('chatWorkspaceBody').textContent, /Cambio aceptado/);
  assert.equal(tools.calls.some(c => c[0] === 'openClassic'), false, 'nunca se navega a la interfaz antigua');
});

test('interfaz: rechazar un cambio propuesto no guarda y los errores de preparación mantienen el formulario', async () => {
  const tools = fakeTools({ prepareChange: async a => { if (!a.find) throw Error('Escribe el fragmento exacto que quieres cambiar.'); return { path: a.path, projectId: 'p1', baseVersionNumber: 2, oldBytes: 1, newBytes: 2, diff: null, diffTotal: null, diffComplete: false }; } });
  const { $ } = uiSetup(createChatEngine(tools));
  $('chatInput').value = 'necesito editar el programa de gestion';
  await $('chatSend').onclick(); await flush();
  const form = $('chatWorkspaceBody').querySelectorAll('button')[0];
  findAll($('chatWorkspaceBody'), 'SELECT')[0].value = 'a.js';
  form.onclick(); await flush();
  assert.match($('chatLog').lastElementChild.textContent, /Escribe el fragmento exacto/);
  assert.equal($('chatWorkspaceTitle').textContent, 'Cambiar un archivo', 'el formulario sigue visible tras el error');
  findAll($('chatWorkspaceBody'), 'TEXTAREA')[0].value = 'x';
  $('chatWorkspaceBody').querySelectorAll('button')[0].onclick(); await flush();
  assert.match($('chatWorkspaceBody').textContent, /supera el límite de comparación/);
  $('chatWorkspaceActions').querySelectorAll('button')[1].onclick(); await flush();
  assert.equal(tools.calls.filter(c => c[0] === 'rejectChange').length, 1);
  assert.equal(tools.calls.some(c => c[0] === 'acceptChange'), false);
  assert.match($('chatWorkspaceBody').textContent, /Cambio descartado/);
});


test('todas las respuestas estructuradas se integran en su propio mensaje, no en un panel separado', async () => {
  const views = [
    { kind: 'analysis', title: 'Análisis', versionNumber: 1, fileCount: 0, totalBytes: 0, issues: [], limitations: [] },
    { kind: 'files', title: 'Archivos', files: [], total: 0 },
    { kind: 'file', title: 'Archivo', text: 'contenido' },
    { kind: 'versions', title: 'Versiones', versions: [] },
    { kind: 'restore', title: 'Restauración', n: 1, msg: 'copia', ts: 0, headN: 1 },
    { kind: 'change-form', title: 'Cambiar', projectName: 'Turbo', versionNumber: 1, files: [], filesTotal: 0, selected: '' },
    { kind: 'change', title: 'Propuesta', path: 'a.js', baseVersionNumber: 1, oldBytes: 1, newBytes: 1, diff: [], diffComplete: true, diffTotal: 0 },
    { kind: 'proposal', title: 'Crear', templateName: 'HTML', path: 'index.html', bytes: 1, baseVersionNumber: 1, text: '<html></html>' },
    { kind: 'projects', title: 'Proyectos', projects: [], activeId: null },
    { kind: 'result', title: 'Resultado', text: 'Operación terminada' }
  ];
  let index = 0;
  const doc = makeDoc(CHAT_IDS);
  initChat({
    engine: { handle: async () => ({ text: 'Respuesta ' + views[index].kind, view: views[index++] }), perform: async () => ({ text: 'ok' }), capabilities: () => ({ local: [], external: [] }) },
    getActiveProject: async () => null, onNavigate() {}, doc
  });
  for (const view of views) {
    const input = doc.getElementById('chatInput'); input.value = 'consulta';
    await doc.getElementById('chatSend').onclick(); await flush();
    const message = doc.getElementById('chatLog').lastElementChild;
    assert.match(message.className, /chat-assistant/);
    assert.equal(doc.getElementById('chatWorkspace').parent, message, view.kind + ' debe vivir dentro de su respuesta');
    assert.equal(doc.getElementById('chatWorkspaceToggle').parent, message, view.kind + ' debe tener su control dentro de la respuesta');
    assert.match(message.textContent, new RegExp('Respuesta ' + view.kind));
  }
});

test('la ayuda se muestra dentro de la respuesta y una consulta nueva no deja detalles anteriores superpuestos', async () => {
  let index = 0;
  const results = [
    { text: 'Ayuda de Raptor', view: { kind: 'capabilities', capabilities: { local: [{ label: 'Análisis', example: 'analiza' }], external: [{ label: 'IA externa', note: 'No disponible' }] } } },
    { text: 'Respuesta normal sin panel' }
  ];
  const doc = makeDoc(CHAT_IDS);
  initChat({ engine: { handle: async () => results[index++], perform: async () => ({ text: 'ok' }), capabilities: () => ({ local: [], external: [] }) }, getActiveProject: async () => null, onNavigate() {}, doc });
  const input = doc.getElementById('chatInput');
  input.value = 'ayuda'; await doc.getElementById('chatSend').onclick(); await flush();
  let message = doc.getElementById('chatLog').lastElementChild;
  assert.ok(message.children.some(child => child.className === 'chat-capabilities'));
  assert.equal(message.children.some(child => child.className === 'chat-workspace'), false, 'la ayuda no crea un panel independiente');
  input.value = 'hola'; await doc.getElementById('chatSend').onclick(); await flush();
  message = doc.getElementById('chatLog').lastElementChild;
  assert.equal(message.children.some(child => child.id === 'chatWorkspaceToggle'), false, 'una respuesta normal no hereda controles anteriores');
  assert.equal(message.children.some(child => child.className === 'chat-capabilities'), false);
});


test('chat: el diseño impide que mensajes largos se contraigan y se superpongan', () => {
  const css = readFileSync(new URL('../raptor.css', import.meta.url), 'utf8');
  assert.match(css, /\.chat-log\s*>\s*\.chat-msg\s*\{[^}]*flex:\s*0\s+0\s+auto/s,
    'cada mensaje debe conservar su altura natural dentro del historial');
  assert.match(css, /\.chat-log\s*>\s*\.chat-msg\s*\{[^}]*isolation:\s*isolate/s,
    'cada mensaje debe tener una capa de composición independiente');
});

test('motor: la ayuda describe claramente el contenido y la estructura de archivos', async () => {
  const engine = createChatEngine({ getActiveProject: async () => null, tools: {} });
  const help = await engine.handle('ayuda');
  assert.match(help.text, /consultar el contenido de los archivos y revisar su estructura/);
  assert.doesNotMatch(help.text, /contenido v estructura/);
});
