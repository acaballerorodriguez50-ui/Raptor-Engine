import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseDirectTextInstruction } from '../patch.js';

const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const ui = await readFile(new URL('../coding-assistant-ui.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../raptor.css', import.meta.url), 'utf8');

test('interpreta una sustitución exacta con punto final sin incorporarlo a la ruta', () => {
  assert.deepEqual(
    parseDirectTextInstruction('Cambia el texto "Versión inicial" por "Versión modificada" en nuevo.js.', ['nuevo.js']),
    { find: 'Versión inicial', replace: 'Versión modificada', path: 'nuevo.js' }
  );
});

test('acepta comillas tipográficas y conserva rutas relativas válidas', () => {
  assert.deepEqual(
    parseDirectTextInstruction('Reemplaza “antes” por “después” en src/nuevo.js.', ['src/nuevo.js']),
    { find: 'antes', replace: 'después', path: 'src/nuevo.js' }
  );
});

test('rechaza rutas inseguras y archivos no seleccionados con mensajes precisos', () => {
  assert.throws(
    () => parseDirectTextInstruction('Cambia el texto "a" por "b" en ../secreto.js', ['../secreto.js']),
    /ruta no son válidos/
  );
  assert.throws(
    () => parseDirectTextInstruction('Cambia el texto "a" por "b" en nuevo.js.', []),
    /Selecciona primero el archivo/
  );
});

test('la instrucción directa prepara sobre la última versión guardada y no escribe automáticamente', () => {
  assert.match(app, /parseDirectTextInstruction\(instruction,selectedPaths\)/);
  assert.match(app, /const files=await V\.read\(base\.id\)/);
  assert.match(app, /preparePatch\(base,files/);
  assert.match(app, /showPreparedPatch\(\{id,base,files,prepared\}\)/);
  assert.match(app, /No se modificó ningún archivo/);
});

test('guardar desde el editor vuelve a dibujar el espacio de trabajo completo', () => {
  assert.match(app, /raptor-editor-saved[\s\S]{0,180}void renderWork\(\)/);
  assert.doesNotMatch(app, /refreshWorkSummary/);
});

test('el estado del asistente aparece junto a las acciones de propuesta', () => {
  assert.match(ui, /proposeButton\.parentElement\.after\(status\)/);
  assert.match(ui, /coding-assistant-status/);
  assert.match(ui, /status\.remove\(\)/);
  assert.match(css, /\.coding-assistant-status/);
});

test('la revisión se coloca por encima de la navegación fija y deja margen inferior', () => {
  assert.match(app, /patchReview'\)\.scrollIntoView\(\{block:'start'/);
  assert.match(css, /scroll-margin-bottom:calc\(190px \+ env\(safe-area-inset-bottom\)\)/);
});
