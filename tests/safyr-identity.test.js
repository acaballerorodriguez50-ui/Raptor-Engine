// Identidad visual Safyr: estados reales, tokens, recursos y empaquetado. No mide píxeles (eso se comprueba en navegador real, ver docs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { initChat, safyrState } from '../chat-ui.js';
import { makeDoc, CHAT_IDS } from './helpers/fake-dom.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const identityCss = read('safyr-identity.css');
const css = identityCss+'\n'+read('raptor.css');
const flush = () => new Promise(r => setTimeout(r, 0));

// ---------- 1. Los estados corresponden a operaciones reales ----------
test('safyrState: cada estado sale de la operación pedida, no de un temporizador', () => {
  assert.equal(safyrState('intent', 'analyze'), 'analyzing');
  assert.equal(safyrState('intent', 'create'), 'creating');
  for (const id of ['versions', 'files', 'read-file']) assert.equal(safyrState('intent', id), 'reading', id);
  for (const id of ['help', 'restore', 'unknown']) assert.equal(safyrState('intent', id), 'replying', id);
  assert.equal(safyrState('intent', 'change'), 'preparing');
  assert.equal(safyrState('action', 'prepare-change'), 'preparing');
  for (const id of ['accept-change', 'accept-creation', 'confirm-restore']) assert.equal(safyrState('action', id), 'processing', id);
  assert.equal(safyrState('action', 'read-file'), 'reading');
  assert.equal(safyrState('action', 'open-project'), 'switching');
  assert.equal(safyrState('action', 'prepare-restore'), 'preparing');
  for (const id of ['reject-change', 'cancel-restore']) assert.equal(safyrState('action', id), 'replying', id);
});

function setup(handle) {
  const doc = makeDoc(CHAT_IDS);
  initChat({ engine: { handle, perform: handle, capabilities: () => ({ local: [], external: [] }) }, getActiveProject: async () => null, onNavigate() {}, doc });
  const log = doc.getElementById('chatLog'), input = doc.getElementById('chatInput');
  const send = async text => { input.value = text; const p = doc.getElementById('chatSend').onclick(); await flush(); return p; };
  return { log, send, input, getWorkspace: () => log.children.flatMap(message => message.children).find(child => child.className === 'chat-workspace') || null };
}
const waiting = log => log.children.filter(c => /\bchat-wait\b/.test(c.className));

test('mientras se analiza hay UN mensaje de espera con estado «analyzing» y etiqueta de texto; al terminar desaparece y llega el destello', async () => {
  let release; const gate = new Promise(r => { release = r; });
  const { log, send } = setup(async () => { await gate; return { text: 'Análisis listo.' }; });
  await send('analiza el proyecto');
  const w = waiting(log);
  assert.equal(w.length, 1); assert.equal(w[0].dataset.safyr, 'analyzing');
  assert.match(w[0].textContent, /analizando/i, 'el estado también se dice con texto, no solo con color');
  assert.equal(log.getAttribute('aria-busy'), 'true');
  release(); await flush(); await flush();
  assert.equal(waiting(log).length, 0, 'no queda ningún indicador de actividad');
  assert.equal(log.getAttribute('aria-busy'), 'false');
  const last = log.lastElementChild; assert.match(last.textContent, /Análisis listo/); assert.match(last.className, /\bchat-done\b/);
});

test('la ayuda continúa la conversación sin borrar los detalles de la respuesta anterior', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { log, send, getWorkspace } = setup(async text => {
    if (text === 'analiza el proyecto') return { text: 'Informe listo.', view: { kind: 'analysis', versionNumber: 1, fileCount: 0, totalBytes: 0, issues: [], limitations: [] } };
    await gate;
    return { text: 'Esta es la ayuda de Raptor.' };
  });
  await send('analiza el proyecto'); await flush(); await flush();
  const workspace = getWorkspace();
  assert.ok(workspace && !workspace.hidden, 'el informe debe abrir sus detalles dentro de su respuesta');
  await send('ayuda');
  assert.equal(workspace.hidden, false, 'los detalles anteriores permanecen dentro de su mensaje');
  release(); await flush(); await flush();
  assert.equal(workspace.hidden, false, 'la ayuda no altera el resultado anterior');
  assert.match(log.lastElementChild.textContent, /Esta es la ayuda de Raptor/);
});

test('la consulta de versiones indica lectura y la creación indica preparación de propuesta', async () => {
  let seen = [];
  const { log, send } = setup(async x => { seen.push(waiting(log)[0]?.dataset.safyr); return { text: 'ok' }; });
  await send('muestra las versiones'); await flush();
  await send('crea un juego de carreras'); await flush();
  assert.deepEqual(seen, ['reading', 'creating']);
});

test('si la operación falla no hay destello de «completado» y Safyr vuelve a reposo', async () => {
  const { log, send } = setup(async () => { throw Error('falló algo'); });
  await send('analiza el proyecto'); await flush(); await flush();
  assert.equal(waiting(log).length, 0);
  const last = log.lastElementChild; assert.match(last.textContent, /No se pudo completar: falló algo/);
  assert.match(last.className, /\bchat-error\b/); assert.doesNotMatch(last.className, /chat-done/);
});

test('un resultado marcado como error por el motor tampoco recibe el destello', async () => {
  const { log, send } = setup(async () => ({ text: 'No puedo hacer eso.', error: true }));
  await send('haz algo raro'); await flush(); await flush();
  assert.doesNotMatch(log.lastElementChild.className, /chat-done/);
});

// ---------- 2. Tokens, contraste y colores semánticos ----------
const token = name => { const m = css.match(new RegExp('--' + name + ':(#[0-9a-fA-F]{6})\\b')); assert.ok(m, 'falta el token --' + name); return m[1]; };
const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('contraste AA (≥ 4,5:1) en los pares de texto de la identidad', () => {
  const pairs = [['safyr-pearl', 'safyr-night'], ['safyr-pearl', 'safyr-panel'], ['safyr-muted', 'safyr-panel'], ['safyr-muted', 'safyr-night'],
    ['safyr-sapphire-hi', 'safyr-night'], ['safyr-sapphire-hi', 'safyr-panel'], ['safyr-error', 'safyr-panel'], ['safyr-warn', 'safyr-panel'],
    ['safyr-ok', 'safyr-panel'], ['safyr-pearl', 'safyr-sapphire-wash']];
  for (const [fg, bg] of pairs) assert.ok(ratio(token(fg), token(bg)) >= 4.5, fg + ' sobre ' + bg + ' = ' + ratio(token(fg), token(bg)).toFixed(2));
  assert.ok(ratio('#ffffff', token('safyr-sapphire')) >= 4.5, 'texto blanco del botón primario');
});

test('los semánticos siguen siendo distintos del azul de marca y la marca no reutiliza el rojo antiguo', () => {
  const brand = token('safyr-sapphire-hi');
  for (const s of ['safyr-ok', 'safyr-warn', 'safyr-error']) assert.notEqual(token(s).toLowerCase(), brand.toLowerCase());
  for (const old of ['#cf535d', '#e33442', '#704047', '#2a1d21', '#2a2023']) assert.equal(identityCss.toLowerCase().includes(old), false, 'resto de la paleta antigua: ' + old);
  assert.match(css, /--raptor-red:var\(--safyr-error\)/, 'el rojo queda reservado para errores');
  assert.match(css, /button\.primary[^{]*\{[^}]*var\(--safyr-sapphire\)/, 'las acciones importantes usan el zafiro');
});

test('movimiento reducido: ninguna animación de Safyr se ejecuta y el estado sigue visible por texto', () => {
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)[\s\S]*?\.chat-wait \.chat-state-icon[\s\S]*?animation:none/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)[\s\S]*?\.chat-state-complete[\s\S]*?animation:none/);
  // Ninguna animación infinita fuera de los indicadores de actividad.
  const infinite = css.split('\n').filter(l => /infinite/.test(l) && !l.startsWith('@keyframes'));
  assert.ok(infinite.length > 0 && infinite.every(l => l.startsWith('.chat-wait')), 'animación infinita fuera de .chat-wait: ' + infinite.find(l => !l.startsWith('.chat-wait')));
});

// ---------- 3. Recursos, peso y empaquetado offline ----------
const ASSETS = ['safyr-identity.css', 'safyr-emblem-192.webp', 'safyr-avatar-128.webp', 'safyr-wings.svg'];
test('los recursos existen, pesan poco y todo lo que enlaza la hoja existe', () => {
  for (const f of ASSETS) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
  const total = ASSETS.reduce((n, f) => n + statSync(new URL('../' + f, import.meta.url)).size, 0);
  assert.ok(total < 40 * 1024, 'recursos de identidad: ' + total + ' bytes (límite 40 KiB)');
  for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) assert.ok(existsSync(new URL('../' + url, import.meta.url)), 'la hoja enlaza un archivo inexistente: ' + url);
  assert.match(read('index.html'), /raptor-predator-core\.css"><link rel="stylesheet" href="safyr-identity\.css">/, 'la identidad se carga la última');
  assert.doesNotMatch(css, /@import|https?:\/\//, 'sin recursos externos');
});

test('los recursos están en la caché offline, en el build de Pages y en el workflow', () => {
  const sw = read('sw.js'), build = read('scripts/build-pages.mjs'), wf = read('.github/workflows/deploy-pages.yml');
  for (const f of ASSETS) {
    assert.ok(sw.includes("'" + f + "'"), 'sw.js: ' + f);
    assert.ok(build.includes("'" + f + "'"), 'build-pages: ' + f);
    assert.ok(wf.includes(f + ' ') && wf.includes("- '" + f + "'"), 'workflow: ' + f);
  }
});

// ---------- 4. Regresiones detectadas en la revisión visual ----------
const rule = sel => { const i = css.indexOf(sel + '{'); assert.ok(i >= 0, 'falta la regla ' + sel); return css.slice(i, css.indexOf('}', i) + 1); };
const px = (text, prop) => { const m = text.match(new RegExp('(?:^|[{;])' + prop + ':(-?\\d+(?:\\.\\d+)?)(?:px)?(?![\\d.%a-z])')); assert.ok(m, 'falta ' + prop + ' en ' + text.slice(0, 60)); return Number(m[1]); };

test('marca de agua: en su peor caso (pluma plateada) no baja el contraste del texto bajo AA', () => {
  const opacity = Number(rule('.chat-screen::before').match(/opacity:(\.?\d*\.?\d+)/)[1]);
  assert.ok(opacity <= 0.1, 'la marca de agua debe ser discreta (opacidad ' + opacity + ')');
  const hex = n => parseInt(n, 16), night = token('safyr-night'), silver = '#e6ebf2';
  const mix = [1, 3, 5].map(i => Math.round(hex(night.slice(i, i + 2)) * (1 - opacity * 0.96) + hex(silver.slice(i, i + 2)) * opacity * 0.96));
  const worst = '#' + mix.map(v => v.toString(16).padStart(2, '0')).join('');
  assert.ok(ratio(token('safyr-muted'), worst) >= 4.5, 'texto atenuado sobre la marca: ' + ratio(token('safyr-muted'), worst).toFixed(2));
  assert.ok(ratio(token('safyr-pearl'), worst) >= 7, 'texto principal sobre la marca: ' + ratio(token('safyr-pearl'), worst).toFixed(2));
});

test('el emblema del chat conserva la silueta oficial: baldosa completa, sin recorte circular', () => {
  const avatar = rule('.chat-assistant::before');
  assert.match(avatar, /safyr-avatar-128\.webp/);
  assert.match(avatar, /center\/contain/, 'contain: no se recorta ninguna parte del emblema');
  assert.equal(/border-radius:50%/.test(avatar), false, 'un avatar circular recortaría la baldosa oficial');
});

test('cada estado de actividad tiene una animación propia y no duplica pseudoindicadores', () => {
  for (const [state, animation] of [['analyzing','safyr-analyze'],['replying','safyr-writing'],['processing','safyr-process'],['preparing','safyr-prepare'],['creating','safyr-prepare'],['reading','safyr-reading'],['switching','safyr-switch']]) {
    assert.match(css, new RegExp('\\.chat-wait\\[data-safyr="' + state + '"\\] \\.chat-state-icon\\{animation:' + animation));
  }
  assert.doesNotMatch(css, /\.chat-wait\[data-safyr="(?:analyzing|replying|processing)"\]::after/);
});

test('el indicador de escritura permanece junto al texto y es legible sin animación', () => {
  assert.match(css, /\.chat-wait\[data-safyr="replying"\] \.chat-state-icon\{animation:safyr-writing/);
  assert.match(read('chat-ui.js'), /Raptor está escribiendo una respuesta/);
});

test('el estado de éxito del módulo de aprendizaje conserva su color semántico (verde), no el azul de marca', () => {
  const r = rule('.learning-success');
  assert.match(r, /var\(--safyr-ok\)/);
  assert.equal(/sapphire/.test(r), false, 'el azul zafiro queda reservado a acciones, selección e interacción');
  assert.ok(ratio(token('safyr-pearl'), '#10231f') >= 4.5);
});

test('todos los mensajes de Raptor, incluida la ayuda, comparten presentación sin burbuja; solo el usuario usa burbuja', () => {
  assert.match(css, /\.chat-msg\.chat-assistant\.chat-done\{[\s\S]*?background:transparent;color:#e4e9ef;box-shadow:none/);
  assert.match(css, /\.chat-msg\.chat-assistant\.chat-done\{[\s\S]*?border:0;border-radius:0/);
  assert.match(css, /\.chat-capabilities\{[\s\S]*?background:transparent/);
  assert.match(css, /\.chat-user\{align-self:flex-end/);
});

test('el compositor inferior usa superficie plateada, mantiene el botón compacto y respeta el teclado móvil', () => {
  assert.match(css, /\.chat-composer\{[\s\S]*?border-radius:28px/);
  assert.match(css, /\.chat-composer textarea\{[\s\S]*?max-height:min\(24dvh,176px\)/);
  assert.match(css, /\.chat-composer \.primary\{[\s\S]*?border-radius:50%/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)[\s\S]*?\.chat-composer/);
});
