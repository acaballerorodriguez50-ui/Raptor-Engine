import 'fake-indexeddb/auto';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as db from '../db.js';
import * as V from '../vcs.js';
import { forge, prepareCreation, listTemplates, MAX_LAPS, MAX_INSTRUCTION } from '../forge.js';
import { commitApprovedPatch } from '../repair-workflow.js';
import { createForgeFlow } from '../forge-flow.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const only = created => { const [[path, bytes]] = Object.entries(created.files); return { path, bytes, html: dec.decode(bytes) }; };
const scriptsOf = html => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
const compiles = html => { const code = scriptsOf(html); assert.ok(code.length > 100, 'la plantilla debe contener un script'); new vm.Script(code); };

beforeEach(async () => { await db.close(); db.use(db.TEMP + randomUUID().replaceAll('-', '')); });

test('carreras: usa título entre comillas, color y vueltas, y su JavaScript compila', () => {
  const { path, html } = only(forge('hazme un juego de carreras de 5 vueltas, azul, llamado "Turbo"'));
  assert.equal(path, 'turbo.html');
  assert.match(html, /<title>Turbo<\/title>/);
  assert.match(html, /LAPS=5,COL='#4da3ff'/);
  compiles(html);
});

test('carreras: acota las vueltas y usa 3 por defecto', () => {
  assert.match(only(forge('juego de carreras de 99999 vueltas')).html, new RegExp('LAPS=' + MAX_LAPS + ','));
  assert.match(only(forge('juego de carreras de 0 vueltas')).html, /LAPS=3,/);
  assert.match(only(forge('juego de carreras')).html, /LAPS=3,/);
});

test('administrativo: campos indicados, valores por defecto y JavaScript válido', () => {
  const custom = only(forge('programa de inventario llamado Tienda con campos: producto, cantidad y precio'));
  assert.equal(custom.path, 'tienda.html');
  assert.match(custom.html, /const F=\["producto","cantidad","precio"\],K=/);
  compiles(custom.html);
  const dflt = only(forge('quiero un programa de gastos'));
  assert.match(dflt.html, /const F=\["Nombre","Cantidad","Precio"\]/);
  compiles(dflt.html);
});

test('un título hostil no inyecta HTML ni rompe el reemplazo con patrones $', () => {
  const { html } = only(forge('juego de carreras llamado "<script>alert(1)</script> $& $1"'));
  assert.ok(!html.includes('<title><script>'), 'el título debe ir escapado');
  assert.match(html, /<title>&#60;script&#62;alert\(1\)&#60;\/script&#62; \$&#38; \$1<\/title>/);
  compiles(html);
  const fields = only(forge('programa con campos: </script><script>alert(1)</script>, b')).html;
  assert.ok(!/const F=[^;]*<\/script>/.test(fields), 'los campos no pueden cerrar el script');
  compiles(fields);
});

test('instrucciones vacías, demasiado largas o sin plantilla se rechazan con un mensaje útil', () => {
  assert.throws(() => forge('   '), /Escribe qué programa/);
  assert.throws(() => forge('x'.repeat(MAX_INSTRUCTION + 1)), /supera el máximo/);
  assert.throws(() => forge('dibuja un dragón'), /juego de carreras/);
  assert.deepEqual(listTemplates().map(t => t.id), ['carreras', 'administrativo']);
});

test('nombres de dispositivo reservados reciben un nombre de archivo portable', () => {
  assert.equal(Object.keys(forge('juego de carreras llamado "con"').files)[0], 'programa-con.html');
});

test('el módulo no incorpora los mecanismos inseguros de forja.html', () => {
  const source = readFileSync(new URL('../forge.js', import.meta.url), 'utf8');
  const code = (source.slice(0, source.indexOf('const RACE=')) + source.slice(source.indexOf('function racing'))).split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  for (const forbidden of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'api.anthropic', 'x-api-key', 'srcdoc', 'iframe', 'localStorage', 'sessionStorage', 'indexedDB', 'eval(', 'new Function', 'innerHTML']) {
    assert.ok(!code.includes(forbidden), 'forge.js no debe contener ' + forbidden);
  }
});

test('prepareCreation añade el archivo sin mutar la base y exige aprobación', async () => {
  const base = { 'README.txt': enc.encode('hola') };
  const prepared = await prepareCreation({ baseVersionId: 'p:1', baseFiles: base, creation: forge('juego de carreras llamado "Turbo"') });
  assert.equal(prepared.requiresApproval, true);
  assert.deepEqual(Object.keys(prepared.files).sort(), ['README.txt', 'turbo.html']);
  assert.deepEqual(Object.keys(base), ['README.txt']);
  assert.equal(prepared.summary[0].newHash, await V.sha(prepared.files['turbo.html']));
  assert.notEqual(prepared.files['README.txt'], base['README.txt'], 'debe copiar los bytes base');
});

test('prepareCreation no sobrescribe archivos ni acepta rutas o colisiones inválidas', async () => {
  const creation = forge('juego de carreras llamado "Turbo"');
  await assert.rejects(() => prepareCreation({ baseVersionId: 'p:1', baseFiles: { 'turbo.html': enc.encode('mío') }, creation }), /no sobrescribe/);
  await assert.rejects(() => prepareCreation({ baseVersionId: 'p:1', baseFiles: { 'TURBO.html': enc.encode('mío') }, creation }), /mayúsculas|Unicode/);
  await assert.rejects(() => prepareCreation({ baseVersionId: 'p:1', baseFiles: {}, creation: { files: { '../fuera.html': enc.encode('x') } } }), /Ruta no permitida/);
  await assert.rejects(() => prepareCreation({ baseVersionId: 'p:1', baseFiles: {}, creation: { files: { 'a.html': new Uint8Array(0) } } }), /Contenido no válido/);
  await assert.rejects(() => prepareCreation({ baseVersionId: '', baseFiles: {}, creation }), /Versión base/);
  await assert.rejects(() => prepareCreation({ baseVersionId: 'p:0', baseFiles: {}, creation: { files: {} } }), /entre 1 y 20/);
});

test('integración: la creación se guarda con el flujo aprobado existente y la versión anterior permanece', async () => {
  const project = await V.newProject('Forja');
  const first = await V.commit(project.id, { 'LEEME.txt': enc.encode('base') }, 'inicial', 'dev', project.id + ':0');
  const prepared = await prepareCreation({ baseVersionId: first.id, baseFiles: await V.read(first.id), creation: forge('programa de ventas llamado "Caja" con campos: producto, precio') });
  await assert.rejects(() => commitApprovedPatch({ approved: false, projectId: project.id, baseVersionId: first.id, files: prepared.files, message: 'x', vcs: V, analysis: { request: async () => ({}) } }), /aprobación explícita/);
  assert.equal((await V.snaps(project.id)).length, 1, 'sin aprobación no se guarda nada');
  const result = await commitApprovedPatch({ approved: true, projectId: project.id, baseVersionId: first.id, files: prepared.files, message: 'Creado con la Forja', vcs: V, analysis: { request: async () => { throw Error('sin análisis en la prueba'); } } });
  assert.equal(result.verified, true);
  assert.equal(result.saved.n, 2);
  const v2 = await V.read(result.saved.id), v1 = await V.read(first.id);
  assert.deepEqual(Object.keys(v1), ['LEEME.txt']);
  assert.deepEqual(Object.keys(v2).sort(), ['LEEME.txt', 'caja.html']);
  assert.deepEqual([...v2['caja.html']], [...prepared.files['caja.html']]);
  // Una segunda propuesta preparada sobre la versión antigua es rechazada por la comprobación de versión base.
  await assert.rejects(() => commitApprovedPatch({ approved: true, projectId: project.id, baseVersionId: first.id, files: prepared.files, message: 'obsoleta', vcs: V, analysis: { request: async () => ({}) } }), /cambió mientras se preparaba/);
});

test('integración: un proyecto sin versiones puede recibir su primera versión desde la Forja', async () => {
  const project = await V.newProject('Vacío');
  const baseVersionId = project.id + ':0';
  const prepared = await prepareCreation({ baseVersionId, baseFiles: {}, creation: forge('juego de carreras') });
  const result = await commitApprovedPatch({ approved: true, projectId: project.id, baseVersionId, files: prepared.files, message: 'Primera versión', vcs: V, analysis: { request: async () => { throw Error('n/a'); } } });
  assert.equal(result.verified, true);
  assert.equal(result.saved.n, 1);
  assert.deepEqual(Object.keys(await V.read(result.saved.id)), ['carreras.html']);
});

// ---- Interfaz: se ejecuta el bloque real de la Forja de app.js con un DOM simulado y el sistema de versiones real ----
const appSource = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const forgeBlock = appSource.slice(appSource.indexOf('// ---- Forja:'), appSource.indexOf('// ---- Chat de Raptor'));

function harness(projectId) {
  const els = Object.create(null);
  const $ = id => els[id] ??= { hidden: true, textContent: '', value: '', scrollIntoView() {} };
  const messages = [], renders = [], prompts = [];
  const context = {
    $, V, TextDecoder, Error, Object, String,
    guard: fn => fn, pid: projectId, promptAnswer: 'Creado con la Forja',
    out: m => messages.push(m), prompt: (q, d) => { prompts.push(q); return context.promptAnswer; },
    acknowledgeSequenceRepair: async () => {}, renderWork: async () => { renders.push(1); }
  };
  context.forgeFlow = createForgeFlow({ vcs: V, getProjectId: () => context.pid, commit: commitApprovedPatch, analysis: { request: async () => { throw Error('sin análisis en la prueba'); } } });
  vm.runInNewContext(forgeBlock, context);
  return { els, context, messages, renders, prompts };
}

test('interfaz: el bloque de la Forja existe una sola vez y vive dentro del panel Asistente', () => {
  assert.ok(forgeBlock.length > 500);
  assert.equal(appSource.split('// ---- Forja:').length, 2);
  const assistantPanel = html.slice(html.indexOf('id="workspaceAssistant"'), html.indexOf('id="workspaceAnalysis"'));
  for (const id of ['forgePanel', 'forgeInput', 'forgePrepare', 'forgeReview', 'forgeSource', 'forgeAccept', 'forgeReject']) assert.ok(assistantPanel.includes('id="' + id + '"'), id);
  assert.ok(!/<iframe/i.test(html), 'la interfaz de Raptor no debe incluir iframes');
  assert.match(readFileSync(new URL('../forge-flow.js', import.meta.url), 'utf8'), /commit\(\{ approved: true/);
  assert.ok(!/localStorage|fetch\(|srcdoc|iframe/.test(forgeBlock));
  assert.match(appSource, /pendingPatch\|\|forgeFlow\.hasPending\(\)\|\|assistantEditor\.hasUnsaved\(\)/);
});

test('interfaz: preparar muestra la revisión y no guarda nada; aceptar guarda una versión verificada', async () => {
  const project = await V.newProject('UI');
  const first = await V.commit(project.id, { 'LEEME.txt': enc.encode('base') }, 'inicial', 'dev', project.id + ':0');
  const h = harness(project.id);
  h.els.forgeInput = { value: 'juego de carreras llamado "Turbo"' };
  await h.els.forgePrepare.onclick();
  assert.equal(h.els.forgeReview.hidden, false);
  assert.match(h.els.forgeSource.textContent, /<title>Turbo<\/title>/);
  assert.match(h.els.forgeMeta.textContent, /turbo\.html.*Versión base: #1.*Aún no se ha guardado/);
  assert.equal((await V.snaps(project.id)).length, 1, 'preparar no guarda');
  await h.els.forgeAccept.onclick();
  assert.equal(h.prompts.length, 1);
  const snaps = await V.snaps(project.id);
  assert.equal(snaps.length, 2);
  assert.deepEqual(Object.keys(await V.read(snaps.find(s => s.n === 2).id)).sort(), ['LEEME.txt', 'turbo.html']);
  assert.match(h.messages.at(-1), /Versión #2 guardada y verificada: turbo\.html/);
  assert.equal(h.els.forgeReview.hidden, true);
  assert.equal(h.context.forgeFlow.hasPending(), false);
  assert.equal(h.renders.length, 1);
  assert.deepEqual(Object.keys(await V.read(first.id)), ['LEEME.txt'], 'la versión anterior permanece intacta');
});

test('interfaz: cancelar el aviso, rechazar o una versión obsoleta no guardan nada', async () => {
  const project = await V.newProject('UI2');
  const first = await V.commit(project.id, { 'LEEME.txt': enc.encode('base') }, 'inicial', 'dev', project.id + ':0');
  const h = harness(project.id);
  h.els.forgeInput = { value: 'programa de gastos' };
  await h.els.forgePrepare.onclick();
  h.context.promptAnswer = null;
  await h.els.forgeAccept.onclick();
  assert.equal((await V.snaps(project.id)).length, 1, 'cancelar la descripción no guarda');
  assert.ok(h.context.forgeFlow.hasPending(), 'la propuesta sigue pendiente');
  h.els.forgeReject.onclick();
  assert.equal(h.context.forgeFlow.hasPending(), false);
  await h.els.forgeAccept.onclick();
  assert.match(h.messages.at(-1), /No hay ninguna propuesta/);
  await h.els.forgePrepare.onclick();
  await V.commit(project.id, { 'LEEME.txt': enc.encode('otro') }, 'otra pestaña', 'dev', first.id);
  h.context.promptAnswer = 'x';
  await h.els.forgeAccept.onclick();
  assert.match(h.messages.at(-1), /versión del proyecto cambió/);
  assert.equal((await V.snaps(project.id)).length, 2, 'la propuesta obsoleta no se guardó');
});

test('interfaz: sin proyecto abierto o con instrucción sin plantilla no hay propuesta', async () => {
  const none = harness(null);
  none.els.forgeInput = { value: 'juego de carreras' };
  await none.els.forgePrepare.onclick();
  assert.match(none.messages.at(-1), /Abre primero un proyecto/);
  const project = await V.newProject('UI3');
  const h = harness(project.id);
  h.els.forgeInput = { value: 'dibuja un dragón' };
  await assert.rejects(() => h.els.forgePrepare.onclick(), /Plantillas disponibles/);
  assert.equal(h.context.forgeFlow.hasPending(), false);
});

test('interfaz: un proyecto vacío recibe su primera versión desde la Forja', async () => {
  const project = await V.newProject('UI4');
  const h = harness(project.id);
  h.els.forgeInput = { value: 'programa de inventario con campos: producto, cantidad' };
  await h.els.forgePrepare.onclick();
  assert.match(h.els.forgeMeta.textContent, /Proyecto sin versiones/);
  await h.els.forgeAccept.onclick();
  const snaps = await V.snaps(project.id);
  assert.equal(snaps.length, 1);
  assert.deepEqual(Object.keys(await V.read(snaps[0].id)), ['mi-programa.html']);
});

test('caché y despliegue incluyen forge.js', () => {
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /'patch\.js','forge\.js','forge-flow\.js','chat-engine\.js','chat-ui\.js'/);
  assert.match(readFileSync(new URL('../scripts/build-pages.mjs', import.meta.url), 'utf8'), /'patch\.js','forge\.js','forge-flow\.js','chat-engine\.js','chat-ui\.js'/);
  const wf = readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8');
  assert.equal((wf.match(/forge\.js/g) || []).length, 2);
  assert.equal((wf.match(/chat-ui\.js/g) || []).length, 2);
});
