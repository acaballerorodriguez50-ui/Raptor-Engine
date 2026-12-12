import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectSecurityChanges, redactSecrets } from '../security.js';

const bytes = text => new TextEncoder().encode(text);

test('redactSecrets conserva texto normal y declara que no hubo cambios', () => {
  assert.deepEqual(redactSecrets('const value = 42;'), { value: 'const value = 42;', changed: false });
});

test('redactSecrets oculta tokens conocidos y no conserva el valor original', () => {
  const secret = ['ghp_', 'abcdefghijklmnopqrstuvwxyz1234567890'].join('');
  const result = redactSecrets('Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456\nGITHUB=' + secret);
  assert.equal(result.changed, true);
  assert.ok(!result.value.includes(secret));
  assert.ok(!result.value.includes('abcdefghijklmnopqrstuvwxyz123456'));
  assert.match(result.value, /TOKEN GITHUB REDACTADO/);
});

test('redactSecrets oculta claves privadas, claves API y tokens Slack', () => {
  const result = redactSecrets([
    '-----BEGIN PRIVATE KEY-----\nprivate-material\n-----END PRIVATE KEY-----',
    'key=' + ['sk-ant-api03-', 'abcdefghijklmnopqrstuvwxyz1234567890'].join(''),
    'slack=' + ['xox', 'b-1234567890-abcdefghijklmnop'].join(''),
    'aws=' + ['AKIA', '1234567890ABCDEF'].join('')
  ].join('\n'));
  assert.match(result.value, /CLAVE PRIVADA REDACTADA/);
  assert.match(result.value, /CLAVE API REDACTADA/);
  assert.match(result.value, /TOKEN SLACK REDACTADO/);
  assert.match(result.value, /IDENTIFICADOR AWS REDACTADO/);
  assert.doesNotMatch(result.value, /private-material|sk-ant-api03|xoxb-/);
});

test('la inspección detecta asignaciones de secretos sin revelar sus valores', () => {
  const secret = 'very-secret-value-123';
  const result = inspectSecurityChanges({ 'src/config.js': 'const api_key = "' + secret + '";\nconst normal = true;' });
  assert.equal(result.status, 'review-required');
  assert.equal(result.complete, true);
  assert.equal(result.findings[0].id, 'secret-assignment');
  assert.equal(result.findings[0].line, 1);
  assert.ok(!JSON.stringify(result).includes(secret));
});

test('la inspección detecta credenciales en propiedades JSON con clave entre comillas', () => {
  const result = inspectSecurityChanges({ 'settings.json': '{"api_key": "secret-value-123456"}' });
  assert.ok(result.findings.some(item => item.id === 'secret-assignment'));
});

test('la inspección detecta formatos de proveedor sin incluir el token en el informe', () => {
  const token = ['ghp_', 'abcdefghijklmnopqrstuvwxyz1234567890'].join('');
  const result = inspectSecurityChanges({ 'src/api.js': 'const value = "' + token + '";' });
  assert.ok(result.findings.some(item => item.id === 'github-token'));
  assert.ok(!JSON.stringify(result).includes(token));
});

test('la inspección detecta archivos de entorno y claves por su nombre', () => {
  const result = inspectSecurityChanges({
    '.env.production': 'MODE=production',
    'certs/server.pem': 'not-a-real-key',
    'src/app.js': 'export const ok = true;'
  });
  assert.ok(result.findings.some(item => item.id === 'environment-file' && item.path === '.env.production'));
  assert.ok(result.findings.some(item => item.id === 'credential-file' && item.path === 'certs/server.pem'));
});

test('los archivos de ejemplo de entorno no se marcan solo por su nombre', () => {
  const result = inspectSecurityChanges({ '.env.example': 'API_KEY=your_api_key_here' });
  assert.equal(result.findings.length, 0);
  assert.equal(result.status, 'no-matches');
});

test('la inspección acepta contenido Uint8Array sin modificarlo', () => {
  const content = bytes('const password = "secret-value-12345";');
  const original = content.slice();
  const result = inspectSecurityChanges({ 'config.js': content });
  assert.ok(result.findings.some(item => item.id === 'secret-assignment'));
  assert.deepEqual(content, original);
});

test('el contenido binario se informa como omitido y la inspección queda incompleta', () => {
  const result = inspectSecurityChanges({ 'image.bin': new Uint8Array([0xff, 0xfe, 0xfd]) });
  assert.equal(result.complete, false);
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(result.skipped, [{ path: 'image.bin', reason: 'binary-or-invalid-utf8' }]);
});

test('los límites de tamaño se informan y nunca se presentan como inspección completa', () => {
  const result = inspectSecurityChanges({ 'large.txt': 'x'.repeat(20) }, { maxFileBytes: 10 });
  assert.equal(result.complete, false);
  assert.equal(result.skipped[0].reason, 'file-size-limit');
});

test('el límite de cantidad de archivos deja constancia de todos los omitidos', () => {
  const result = inspectSecurityChanges({ 'a.js': 'const a=1;', 'b.js': 'const b=2;', 'c.js': 'const c=3;' }, { maxFiles: 2 });
  assert.equal(result.scannedFiles, 2);
  assert.equal(result.complete, false);
  assert.deepEqual(result.skipped, [{ path: 'c.js', reason: 'file-count-limit' }]);
});

test('el límite total detiene el análisis y marca los archivos restantes como omitidos', () => {
  const result = inspectSecurityChanges({ 'a.js': '12345', 'b.js': '67890', 'c.js': 'abcde' }, { maxTotalBytes: 8 });
  assert.equal(result.totalBytes, 5);
  assert.equal(result.complete, false);
  assert.deepEqual(result.skipped.map(item => item.path), ['b.js', 'c.js']);
});

test('la inspección es determinista y ordena los archivos', () => {
  const result = inspectSecurityChanges({ 'z.js': 'token=abcdefghijklmno', 'a.js': 'password=abcdefghijkl' });
  assert.deepEqual([...new Set(result.findings.map(item => item.path))], ['a.js', 'z.js']);
});

test('rechaza entradas y límites inválidos', () => {
  assert.throws(() => inspectSecurityChanges(null), /objeto de archivos/);
  assert.throws(() => inspectSecurityChanges({ 'bad.js': 42 }), /contenido de un archivo/);
  assert.throws(() => inspectSecurityChanges({ 'a.js': 'ok' }, { maxFiles: 0 }), /Límite de inspección/);
});

test('el informe no declara seguro al proyecto cuando no encuentra patrones', () => {
  const result = inspectSecurityChanges({ 'src/app.js': 'export function start(){ return true; }' });
  assert.equal(result.status, 'no-matches');
  assert.match(result.scope, /no demuestra que un proyecto sea seguro/);
});
