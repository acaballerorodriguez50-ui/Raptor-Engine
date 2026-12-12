import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const ui = await readFile(new URL('../coding-assistant-ui.js', import.meta.url), 'utf8');

test('el asistente acepta instrucciones directas solo mediante el callback de preparación', () => {
  assert.match(ui, /onPrepareInstruction/);
  assert.match(ui, /selectedPaths:\[\.\.\.selected\]/);
  assert.match(ui, /if\(instruction\)\s*\{/);
  assert.match(ui, /if\(!analysisInput\).*consulta primero los hallazgos/);
  assert.match(app, /onPrepareInstruction:async/);
});

test('la instrucción directa exige una sustitución textual exacta y limitada', () => {
  assert.match(app, /cambia el texto/);
  assert.match(app, /reemplaza/);
  assert.match(app, /find,replace/);
  assert.match(app, /operations:\[\{find,replace\}\]/);
  assert.match(app, /Solo puedo preparar sustituciones exactas/);
});

test('la instrucción directa exige ruta seleccionada y rechaza rutas inseguras', () => {
  assert.match(app, /selectedPaths\.includes\(path\)/);
  assert.match(app, /path\.startsWith\('\//);
  assert.ok(app.includes("part==='..'"));
  assert.ok(app.includes(String.raw`path.includes('\\')`));
});

test('la propuesta usa la versión guardada, el hash y el flujo de revisión existente', () => {
  assert.match(app, /const snapshots=await V\.snaps\(id\)/);
  assert.match(app, /const files=await V\.read\(base\.id\)/);
  assert.match(app, /const expectedHash=await V\.sha\(original\)/);
  assert.match(app, /preparePatch\(base,files/);
  assert.match(app, /showPreparedPatch\(\{id,base,files,prepared\}\)/);
});

test('la interfaz no guarda automáticamente y permite preparar sin hallazgos', () => {
  assert.ok(ui.includes("proposeButton.disabled=!analysisInput&&!$('codingAssistantQuestion').value.trim();"));
  assert.match(ui, /Revisa el diff completo/);
  assert.match(ui, /if\(instruction\)/);
});

test('una propuesta preparada abre el panel Cambios para que el diff sea visible', () => {
  assert.match(app, /\$\('patchReview'\)\.hidden=false;window\.RaptorWorkspace\?\.activate\('changes',\{scroll:true\}\)/);
});

test('el resumen se vuelve a consultar después de abrir el editor y guardar una versión', () => {
  assert.match(app, /ss=\(await V\.summaries\(\)\)\.find\(x=>x\.id===id\)/);
  assert.match(app, /raptor-editor-saved[\s\S]{0,180}refreshWorkSummary\(event\.detail\.projectId\)/);
  assert.match(app, /async function refreshWorkSummary\(id=pid\)/);
});
