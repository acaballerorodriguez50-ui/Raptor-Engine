import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { initChat, raptorState } from '../chat-ui.js';
import { makeDoc, CHAT_IDS } from './helpers/fake-dom.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test('Raptor asigna estados según la operación real, no según un temporizador', () => {
  assert.equal(raptorState('intent', 'analyze'), 'analyzing');
  assert.equal(raptorState('intent', 'create'), 'creating');
  for (const id of ['versions', 'files', 'read-file']) assert.equal(raptorState('intent', id), 'reading', id);
  for (const id of ['help', 'restore', 'unknown']) assert.equal(raptorState('intent', id), 'replying', id);
  assert.equal(raptorState('intent', 'change'), 'preparing');
  assert.equal(raptorState('action', 'prepare-change'), 'preparing');
  for (const id of ['accept-change', 'accept-creation', 'confirm-restore']) assert.equal(raptorState('action', id), 'processing', id);
  assert.equal(raptorState('action', 'read-file'), 'reading');
  assert.equal(raptorState('action', 'open-project'), 'switching');
  assert.equal(raptorState('action', 'prepare-restore'), 'preparing');
});

function setup(handle) {
  const doc = makeDoc(CHAT_IDS);
  initChat({ engine: { handle, perform: handle, capabilities: () => ({ local: [], external: [] }) }, getActiveProject: async () => null, onNavigate() {}, doc });
  const log = doc.getElementById('chatLog'), input = doc.getElementById('chatInput');
  const send = async text => { input.value = text; const result = doc.getElementById('chatSend').onclick(); await flush(); return result; };
  return { log, send };
}
const waiting = log => log.children.filter(node => /\bchat-wait\b/.test(node.className));

test('el indicador de análisis aparece mientras trabaja y desaparece al terminar', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { log, send } = setup(async () => { await gate; return { text: 'Análisis listo.' }; });
  await send('analiza el proyecto');
  assert.equal(waiting(log).length, 1);
  assert.equal(waiting(log)[0].dataset.raptor, 'analyzing');
  assert.match(waiting(log)[0].textContent, /analizando/i);
  release(); await flush(); await flush();
  assert.equal(waiting(log).length, 0);
  assert.match(log.lastElementChild.textContent, /Análisis listo/);
});

test('la ayuda no borra los detalles de una respuesta anterior', async () => {
  const { log, send } = setup(async text => text === 'analiza el proyecto'
    ? { text: 'Informe listo.', view: { kind: 'analysis', versionNumber: 1, fileCount: 0, totalBytes: 0, issues: [], limitations: [] } }
    : { text: 'Esta es la ayuda de Raptor.' });
  await send('analiza el proyecto'); await flush(); await flush();
  const workspace = log.children.flatMap(message => message.children).find(child => child.className === 'chat-workspace');
  assert.ok(workspace && !workspace.hidden);
  await send('ayuda'); await flush(); await flush();
  assert.equal(workspace.hidden, false);
  assert.match(log.lastElementChild.textContent, /Esta es la ayuda de Raptor/);
});

test('errores del motor nunca se presentan como operaciones completadas', async () => {
  const { log, send } = setup(async () => { throw Error('falló algo'); });
  await send('analiza el proyecto'); await flush(); await flush();
  assert.equal(waiting(log).length, 0);
  assert.match(log.lastElementChild.textContent, /No se pudo completar: falló algo/);
  assert.match(log.lastElementChild.className, /chat-error/);
  assert.doesNotMatch(log.lastElementChild.className, /chat-done/);
});

test('CABALLERO usa el emblema nuevo en bienvenida, navegación y encabezado', () => {
  const html = read('index.html'), css = read('caballero-identity.css');
  assert.match(html, /<img class="welcome-emblem" src="caballero-mark\.svg"/);
  assert.match(html, /<img src="caballero-mark\.svg" alt="Emblema CABALLERO">/);
  assert.match(css, /#chatDrawer \.drawer-brand img\{display:block/);
  assert.match(css, /#chatDrawerOpen\{/);
  assert.match(css, /background:url\('caballero-mark\.svg'\)/);
  assert.ok(existsSync(new URL('../caballero-mark.svg', import.meta.url)));
});

test('todas las áreas comparten el tema CABALLERO y la navegación lateral', () => {
  const html = read('index.html'), css = read('caballero-identity.css');
  for (const id of ['chatScreen', 'home', 'work', 'toolsScreen', 'settingsScreen', 'chatDrawer']) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /data-chat-nav="projects"/);
  assert.match(html, /data-chat-nav="work"/);
  assert.match(html, /data-chat-nav="history"/);
  assert.match(css, /#home>section/);
  assert.match(css, /#work \.workspace-nav/);
  assert.match(css, /#settingsScreen>section/);
});

test('la bienvenida se puede omitir y respeta movimiento reducido', () => {
  const html = read('index.html'), welcome = read('welcome.js');
  assert.match(html, /id="welcomeSkip"/);
  assert.match(welcome, /addEventListener\('click',close/);
  assert.match(welcome, /prefers-reduced-motion: reduce/);
  assert.match(welcome, /reduced\?0:900/);
});

test('la caché, Pages y el HTML de Android usan CABALLERO y no dependen de recursos Safyr', () => {
  const sw = read('sw.js'), build = read('scripts/build-pages.mjs'), android = read('scripts/build-android-preview.mjs');
  for (const file of ['caballero-identity.css', 'caballero-mark.svg']) {
    assert.ok(sw.includes("'" + file + "'"), 'falta en la caché: ' + file);
    assert.ok(build.includes("'" + file + "'"), 'falta en Pages: ' + file);
  }
  assert.ok(android.includes("'caballero-identity.css'"));
  assert.doesNotMatch(read('index.html'), /safyr-/i);
  assert.doesNotMatch(sw, /safyr-/i);
});
