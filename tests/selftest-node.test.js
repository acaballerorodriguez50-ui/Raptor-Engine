import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { run, must } from '../selftest.js';

const EXPECTED_SKIPS = [
  'Almacenamiento persistente concedido',
  'Persistencia tras cerrar y reabrir la app',
  'Service worker: activo, de esta versión y con la caché completa'
].sort();

function assertReport(report) {
  const rows = report?.rows;
  assert.ok(Array.isArray(rows), 'el autodiagnóstico no devolvió filas');
  const failures = rows.filter(([, state]) => state === 'fail');
  assert.equal(failures.length, 0,
    'El autodiagnóstico encontró fallos:\n' +
    failures.map(([name, , detail]) => '- ' + name + (detail ? ': ' + detail : '')).join('\n'));

  const skips = rows.filter(([, state]) => state === 'skip').map(([name]) => name).sort();
  assert.deepEqual(skips, EXPECTED_SKIPS,
    'La lista de pruebas no comprobadas cambió. Revisar si la nueva omisión depende realmente del navegador.');

  const warnings = rows.filter(([, state]) => state === 'warn');
  assert.deepEqual(warnings, [],
    'El autodiagnóstico produjo avisos inesperados:\n' +
    warnings.map(([name, , detail]) => '- ' + name + (detail ? ': ' + detail : '')).join('\n'));
}

test('autodiagnóstico completo en Node: cero fallos y solo tres comprobaciones de navegador omitidas', async () => {
  const report = await run({ ver: '0.3.3' });
  assertReport(report);
});

test('la lista cerrada rechaza una nueva fila skip inesperada', () => {
  const report = { rows: EXPECTED_SKIPS.map(name => [name, 'skip', 'simulado']) };
  report.rows.push(['Nueva comprobación omitida', 'skip', 'motivo']);
  assert.throws(() => assertReport(report), error => error?.code === 'ERR_ASSERTION');
});

test('los diagnósticos nombran las comprobaciones fallidas y usan datos técnicos', () => {
  assert.throws(
    () => must({ 'registros de descarga = 1': false, 'verificación presente': true }, { dl: 2, ver: 1 }),
    error => {
      assert.match(error.message, /registros de descarga = 1/);
      assert.match(error.message, /dl/);
      assert.doesNotMatch(error.message, /contenido privado|código del proyecto/i);
      return true;
    }
  );
});
