import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSnapshot, classifyFile, formatBytes, analysisStatusLabel } from '../analyzer.js';
import { listAnalyzerPlugins } from '../analyzer-plugins.js';

const bytes = value => new TextEncoder().encode(value);
const fixture = files => Object.fromEntries(Object.entries(files).map(([name,value]) => [name, bytes(value)]));

test('clasifica extensiones habituales sin distinguir mayúsculas', () => {
  assert.equal(classifyFile('src/main.JS').type, 'JavaScript');
  assert.equal(classifyFile('scene.glb').category, '3D');
  assert.equal(classifyFile('project.godot').type, 'Proyecto Godot');
  assert.equal(classifyFile('README').known, false);
});

test('rechaza una entrada de análisis incompleta', async () => {
  await assert.rejects(() => analyzeSnapshot(null, {}), /versión válida/);
  await assert.rejects(() => analyzeSnapshot({n:1}, null), /versión válida/);
});

test('resume archivos, tamaños y categorías', async () => {
  const report = await analyzeSnapshot({n:4,msg:'prueba'}, fixture({
    'src/main.js':'const ready = true;',
    'README.md':'# Demo',
    'scene.glb':'modelo'
  }));
  assert.equal(report.version, 4);
  assert.equal(report.fileCount, 3);
  assert.equal(report.textCount, 3);
  assert.equal(report.binaryCount, 0);
  assert.equal(report.byCategory['Código'], 1);
  assert.equal(report.byCategory['3D'], 1);
  assert.equal(report.totalBytes, 6 + 6 + 19);
});

test('detecta JSON inválido, debugger, eval y tareas pendientes', async () => {
  const report = await analyzeSnapshot({n:1}, fixture({
    'config.json':'{mal}',
    'src/app.js':'debugger;\nconst x = eval("1");\n// TODO: revisar'
  }));
  const codes = report.issues.map(x => x.code);
  assert.ok(codes.includes('JSON inválido'));
  assert.ok(codes.includes('Depuración'));
  assert.ok(codes.includes('Eval'));
  assert.ok(codes.includes('Pendiente'));
  assert.equal(report.issues.find(x => x.code === 'Eval').line, 2);
});

test('identifica bytes binarios y textos demasiado grandes sin analizarlos', async () => {
  const large = new Uint8Array(1024 * 1024 + 1).fill(65);
  const binary = Uint8Array.from([0x89, 0x50, 0x00, 0x01]);
  const report = await analyzeSnapshot({n:2}, {
    'large.txt': large,
    'image.png': binary
  });
  assert.equal(report.binaryCount, 1);
  assert.equal(report.skippedLargeCount, 1);
  assert.equal(report.textCount, 0);
});

test('el análisis local se puede cancelar durante el recorrido de archivos', async () => {
  const controller = new AbortController();
  const files = fixture(Object.fromEntries(Array.from({length:64}, (_,i) => [`file-${i}.js`, 'const value = '+i+';'])));
  const pending = analyzeSnapshot({n:7}, files, {signal:controller.signal});
  setTimeout(() => controller.abort(), 0);
  await assert.rejects(pending, /Análisis cancelado/);
});

test('detecta llaves CSS desbalanceadas', async () => {
  const report = await analyzeSnapshot({n:3}, fixture({'site.css':'body { color: red;'}));
  assert.ok(report.issues.some(x => x.code === 'Llaves CSS'));
});

test('formatea tamaños en unidades legibles', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1048576), '1.00 MB');
});

test('las palabras comunes y el contenido que no es comentario no generan pendientes', async () => {
  const report = await analyzeSnapshot({n:1}, fixture({
    'README.md':'No reescribir todo el proyecto: corregir únicamente lo necesario.',
    'notes.txt':'Esto es todo lo que tenemos por ahora.',
    'src/url.js':'const endpoint = "http://todo:8080";',
    'src/string.js':'const example = "// TODO: esto es texto";',
    'src/plain.js':'// TODO revisar sin puntuación',
    'src/lower.js':'// todo: revisar en minúsculas',
    'config.json':'{"task":"TODO: revisar"}',
    'unknown.custom':'// TODO: no se conoce este formato'
  }));
  assert.equal(report.issues.filter(x => x.code === 'Pendiente').length, 0);
});

test('reconoce marcadores explícitos en comentarios según la extensión', async () => {
  const report = await analyzeSnapshot({n:2}, fixture({
    'src/app.js':'// TODO: revisar\n/* FIXME(alguien): corregir */',
    'src/module.py':'# HACK: simplificar',
    'src/site.css':'/* XXX: validar estilos */',
    'src/query.sql':'-- TODO: revisar consulta',
    'src/view.html':'<!--\nTODO: revisar estructura\n-->',
    'README.md':'- TODO: documentar instalación',
    'notes.txt':'   FIXME: comprobar pasos'
  }));
  const pending = report.issues.filter(x => x.code === 'Pendiente');
  assert.equal(pending.length, 8);
  assert.deepEqual(new Set(pending.map(x => x.path)), new Set([
    'src/app.js','src/module.py','src/site.css','src/query.sql',
    'src/view.html','README.md','notes.txt'
  ]));
});

test('ignora marcadores dentro de bloques de código Markdown', async () => {
  const report = await analyzeSnapshot({n:3}, fixture({
    'README.md':'Texto normal\n```js\n// TODO: ejemplo\n```\n- FIXME: tarea real'
  }));
  const pending = report.issues.filter(x => x.code === 'Pendiente');
  assert.equal(pending.length, 1);
  assert.equal(pending[0].line, 5);
});

test('acepta marcadores aislados solo si ocupan todo el comentario', async () => {
  const report = await analyzeSnapshot({n:4}, fixture({
    'src/alone.js':'// TODO\n// el estado es TODO\n// TODO   ',
    'src/words.py':'# esto es todo'
  }));
  const pending = report.issues.filter(x => x.code === 'Pendiente');
  assert.equal(pending.length, 2);
  assert.deepEqual(pending.map(x => x.line), [1,3]);
});

test('PHP admite comentarios de línea y de bloque sin mezclar familias', async () => {
  const report = await analyzeSnapshot({n:5}, fixture({
    'src/page.php':'# TODO: revisar cabecera\n// FIXME: validar entrada\n/* HACK: simplificar */'
  }));
  const pending = report.issues.filter(x => x.code === 'Pendiente');
  assert.equal(pending.length, 3);
  assert.deepEqual(pending.map(x => x.line), [1,2,3]);
});


test('explica el estado de análisis de cada archivo y los formatos no reconocidos', async () => {
  const large = new Uint8Array(1024 * 1024 + 1).fill(65);
  const binary = Uint8Array.from([0x89, 0x50, 0x00, 0x01]);
  const report = await analyzeSnapshot({n:6}, {
    'large.txt': large,
    'image.png': binary,
    'notes.custom': bytes('Texto sin reglas específicas del formato')
  });
  const byPath = Object.fromEntries(report.items.map(item => [item.path, item]));

  assert.equal(report.fileCount, 3);
  assert.equal(report.textCount, 1);
  assert.equal(report.binaryCount, 1);
  assert.equal(report.skippedLargeCount, 1);
  assert.equal(report.unknownCount, 1);
  assert.equal(byPath['notes.custom'].analysisStatus, 'analyzed');
  assert.equal(byPath['notes.custom'].known, false);
  assert.equal(byPath['large.txt'].analysisStatus, 'size-limit');
  assert.equal(byPath['large.txt'].isBinary, false);
  assert.equal(byPath['image.png'].analysisStatus, 'binary-skipped');
  assert.equal(byPath['image.png'].isBinary, true);
});

test('distingue en la presentación la codificación UTF-8 inválida del límite de tamaño', () => {
  assert.equal(analysisStatusLabel('encoding-invalid'), 'codificación UTF-8 inválida');
  assert.equal(analysisStatusLabel('size-limit'), 'supera el límite de 1 MiB');
  assert.equal(analysisStatusLabel('binary-skipped'), 'contenido binario');
  assert.notEqual(analysisStatusLabel('encoding-invalid'), analysisStatusLabel('size-limit'));
});

test('omite texto con UTF-8 inválido y lo informa sin sustituir bytes', async () => {
  const report = await analyzeSnapshot({n:8}, {
    'src/broken.js': Uint8Array.from([0x63, 0x6f, 0x6e, 0x73, 0x74, 0x20, 0xff, 0x3b]),
    'src/valid.js': bytes('const ok = true;')
  });
  const broken = report.items.find(item => item.path === 'src/broken.js');

  assert.equal(report.textCount, 1);
  assert.equal(report.invalidEncodingCount, 1);
  assert.equal(broken.analysisStatus, 'encoding-invalid');
  assert.equal(broken.isText, false);
  assert.equal(broken.lines, null);
  assert.ok(broken.issues.some(issue => issue.code === 'Codificación inválida'));
  assert.ok(report.issues.some(issue => issue.path === 'src/broken.js'));
});

test('normaliza hallazgos con regla, severidad, ubicación, evidencia y método', async () => {
  const report = await analyzeSnapshot({n:9}, fixture({
    'src/app.js':'const safe = true;\nconst result = eval("1");',
    'config.json':'{mal}'
  }));
  const evalIssue = report.issues.find(issue => issue.code === 'Eval');
  const jsonIssue = report.issues.find(issue => issue.code === 'JSON inválido');

  assert.equal(evalIssue.ruleId, 'raptor.eval');
  assert.equal(evalIssue.category, 'security-review');
  assert.equal(evalIssue.severity, 'warning');
  assert.deepEqual(evalIssue.location, {startLine:2,endLine:2});
  assert.equal(evalIssue.evidence, 'const result = eval("1");');
  assert.equal(evalIssue.explanation, evalIssue.detail);
  assert.equal(evalIssue.confidence, 'medium');
  assert.equal(evalIssue.method, 'static-heuristic');

  assert.equal(jsonIssue.ruleId, 'raptor.json-invalido');
  assert.equal(jsonIssue.severity, 'error');
  assert.equal(jsonIssue.confidence, 'high');
  assert.equal(jsonIssue.method, 'parser');
  assert.equal(report.items.find(item => item.path === 'src/app.js').issues[0].ruleId, 'raptor.eval');
});

test('respeta el límite exacto de 1 MiB y acota la evidencia de líneas extensas', async () => {
  const exactLimit = new Uint8Array(1024 * 1024).fill(65);
  const longLine = 'debugger; ' + 'x'.repeat(400);
  const report = await analyzeSnapshot({n:10}, {
    'boundary.txt': exactLimit,
    'src/long.js': bytes(longLine)
  });
  const boundary = report.items.find(item => item.path === 'boundary.txt');
  const finding = report.issues.find(issue => issue.code === 'Depuración');

  assert.equal(boundary.analysisStatus, 'analyzed');
  assert.equal(boundary.isText, true);
  assert.equal(report.textCount, 2);
  assert.equal(finding.evidence.length, 240);
  assert.equal(finding.evidenceTruncated, true);
  assert.equal(finding.path, 'src/long.js');
});

test('rechaza inmediatamente una señal de cancelación ya activada', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => analyzeSnapshot({n:11}, fixture({'src/app.js':'const ready = true;'}), {signal:controller.signal}),
    /Análisis cancelado/
  );
});


test('registra Acorn como complemento local y reemplazable', () => {
  const plugins = listAnalyzerPlugins();
  const plugin = plugins.find(item => item.id === 'javascript-acorn');
  assert.ok(plugin);
  assert.equal(plugin.version, '8.15.0');
  assert.deepEqual(plugin.extensions, ['js','mjs','cjs']);
  assert.equal(plugin.enabled, true);
});

test('Acorn detecta sintaxis JavaScript inválida con ubicación precisa', async () => {
  const report = await analyzeSnapshot({n:12}, fixture({
    'src/broken.js':'const ready = true;\nconst = ;\n'
  }));
  const finding = report.issues.find(issue => issue.code === 'JavaScript inválido');
  assert.ok(finding);
  assert.equal(finding.level, 'error');
  assert.equal(finding.method, 'parser');
  assert.equal(finding.confidence, 'high');
  assert.equal(finding.line, 2);
  assert.ok(finding.location.startColumn >= 1);
  assert.equal(finding.evidence, 'const = ;');
});

test('Acorn no confunde comentarios ni cadenas con sintaxis ejecutable', async () => {
  const report = await analyzeSnapshot({n:13}, fixture({
    'src/valid.js':'const text = "const ="; /* if ( */ // import {\nconst next = text?.length ?? 0;'
  }));
  assert.equal(report.issues.filter(issue => issue.code === 'JavaScript inválido').length, 0);
});

test('Acorn analiza módulos, imports y clases modernas', async () => {
  const report = await analyzeSnapshot({n:14}, fixture({
    'src/module.mjs':'import { value } from "./value.js";\nexport class Demo { field = value; method(){ return this.field?.name ?? "ok"; } }'
  }));
  assert.equal(report.issues.filter(issue => issue.code === 'JavaScript inválido').length, 0);
});

test('Acorn trata CommonJS como script sin habilitar JSX o TypeScript', async () => {
  const report = await analyzeSnapshot({n:15}, fixture({
    'src/module.cjs':'return module.exports;'
  }));
  assert.equal(report.issues.filter(issue => issue.code === 'JavaScript inválido').length, 0);
  const plugin = listAnalyzerPlugins().find(item => item.id === 'javascript-acorn');
  assert.equal(plugin.extensions.includes('jsx'), false);
  assert.equal(plugin.extensions.includes('ts'), false);
});
