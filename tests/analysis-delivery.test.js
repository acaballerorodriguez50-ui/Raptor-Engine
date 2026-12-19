import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessAnalysisDelivery,
  assertAnalysisDeliverable,
  normalizeFinding
} from '../analyzer.js';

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
