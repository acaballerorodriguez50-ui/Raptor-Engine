import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessAnalysisDelivery,
  assertAnalysisDeliverable,
  normalizeFinding,
  analyzeSnapshot
} from '../analyzer.js';
import { readFileSync } from 'node:fs';

const baseReport = overrides => ({
  fileCount: 1,
  unknownCount: 0,
  items: [{ path: 'src/app.js', analysisStatus: 'analyzed' }],
  issues: [],
  ...overrides
});

test('solo un informe completo sin hallazgos pendientes queda listo para entregar', () => {
  const state = assessAnalysisDelivery(baseReport({}));
  assert.equal(state.status, 'ready');
  assert.equal(state.label, 'Listo para entregar');
  assert.equal(assertAnalysisDeliverable(baseReport({})).status, 'ready');
});

test('un hallazgo de error o advertencia pone el informe en cuarentena', () => {
  for (const severity of ['error', 'warning']) {
    const report = baseReport({ issues: [{ severity }] });
    assert.equal(assessAnalysisDelivery(report).status, 'quarantine');
    assert.throws(() => assertAnalysisDeliverable(report), /Entrega satisfactoria bloqueada.*En cuarentena/);
  }
});

test('un archivo omitido impide la entrega y deja el informe no verificado', () => {
  const report = baseReport({
    items: [{ path: 'large.txt', analysisStatus: 'size-limit' }]
  });
  assert.equal(assessAnalysisDelivery(report).status, 'not-verified');
  assert.throws(() => assertAnalysisDeliverable(report), /No verificado/);
});

test('un proyecto sin archivos dentro del alcance queda fuera de alcance', () => {
  const report = baseReport({
    fileCount: 2,
    unknownCount: 2,
    items: [
      { path: 'one.custom', analysisStatus: 'analyzed' },
      { path: 'two.custom', analysisStatus: 'analyzed' }
    ]
  });
  assert.equal(assessAnalysisDelivery(report).status, 'out-of-scope');
  assert.throws(() => assertAnalysisDeliverable(report), /Fuera de alcance/);
});

test('un informe con recuentos inconsistentes queda no verificado', () => {
  const report = baseReport({ fileCount: 2 });
  assert.equal(assessAnalysisDelivery(report).status, 'not-verified');
  assert.throws(() => assertAnalysisDeliverable(report), /recuentos del informe no coinciden/);
});

test('un informe incompleto nunca puede superar la compuerta', () => {
  assert.equal(assessAnalysisDelivery(null).status, 'not-verified');
  assert.throws(() => assertAnalysisDeliverable(null), /Entrega satisfactoria bloqueada/);
});

test('normalizeFinding redacta evidencia, detalle, explicación, ruta y otros textos', () => {
  const githubToken = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890';
  const bearer = 'Bearer abcdefghijklmnopqrstuvwxyz123456';
  const finding = normalizeFinding({
    level: 'review',
    code: 'Eval',
    detail: 'Credencial detectada: ' + githubToken,
    path: 'src/' + githubToken + '.js',
    extra: bearer,
    line: 1
  }, 'src/' + githubToken + '.js', 'debugger; ' + githubToken + '; ' + bearer);

  const serialized = JSON.stringify(finding);
  assert.ok(!serialized.includes(githubToken));
  assert.ok(!serialized.includes('abcdefghijklmnopqrstuvwxyz123456'));
  assert.match(finding.evidence, /REDACTADO/);
  assert.match(finding.detail, /REDACTADO/);
  assert.match(finding.explanation, /REDACTADO/);
  assert.match(finding.path, /REDACTADO/);
  assert.match(finding.extra, /REDACTADO/);
});

test('analyzeSnapshot redacta secretos del texto, la ruta y el mensaje antes de devolver el informe', async () => {
  const secret = 'ghp_abcdefghijklmnopqrstuvwxyz1234567890';
  const path = 'src/' + secret + '.js';
  const source = 'debugger; // ' + secret;
  const report = await analyzeSnapshot({ n: 4, msg: 'Token ' + secret }, {
    [path]: new TextEncoder().encode(source)
  });
  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes(secret));
  assert.match(report.items[0].path, /REDACTADO/);
  assert.match(report.issues[0].evidence, /REDACTADO/);
  assert.match(report.message, /REDACTADO/);
});

test('la ruta de exportación de la interfaz exige la compuerta central antes de crear el JSON', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const start = app.indexOf("$('analysisExport').onclick=guard(async()=>{");
  const end = app.indexOf("$('cmp').onclick=guard(async()=>{", start);
  assert.ok(start >= 0 && end > start, 'no se encontró el controlador de exportación');
  const handler = app.slice(start, end);
  assert.ok(handler.includes('assertAnalysisDeliverable(current.report)'));
  assert.ok(handler.includes('projectAnalysis.isCurrent(current.projectId,current.versionId)'));
  assert.ok(handler.indexOf('assertAnalysisDeliverable') < handler.indexOf('new Blob'));
  assert.ok(app.includes("satisfactory:delivery.status==='ready'"), 'el asistente debe recibir el estado operativo y no declarar éxito por su cuenta');
});
