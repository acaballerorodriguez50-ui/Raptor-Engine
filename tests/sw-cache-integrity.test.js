import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import test from 'node:test';

// Verificación de integridad del conjunto completo de recursos offline.
const root = new URL('../', import.meta.url);
const swSource = await readFile(new URL('sw.js', root), 'utf8');
const listMatch = swSource.match(/\bF=\[([^\]]*)\]/);
assert.ok(listMatch, 'no se pudo leer la lista F de sw.js');
const entries = listMatch[1].split(',').map(x => x.trim().replace(/^'|'$/g, '')).filter(Boolean);
// './' y 'index.html' son claves distintas de caché aunque sus bytes procedan del mismo archivo.
const files = entries.filter(x => x !== 'sw.js').sort();
const cacheMatch = swSource.match(/C=PFX\+VER\+'-r(\d+)'/);
const stampMatch = swSource.match(/^const BUILD='r(\d+):([0-9a-f]{64})';$/m);

export function fingerprint(items) {
  const hash = createHash('sha256');
  for (const [path, bytes] of [...items].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    hash.update(`${path}\n${bytes.length}\n`);
    hash.update(bytes);
  }
  return hash.digest('hex');
}

const sourcePath = path => path === './' ? 'index.html' : path;
async function currentFingerprint() {
  const items = [];
  for (const path of files) items.push([path, await readFile(new URL(sourcePath(path), root))]);
  return fingerprint(items);
}

test('todos los recursos de F existen y no hay entradas duplicadas', async () => {
  assert.equal(new Set(entries).size, entries.length, 'la lista F tiene entradas repetidas');
  assert.equal(files.length, 36, 'se esperaba incluir las 39 claves de caché');
  for (const path of files) {
    await assert.doesNotReject(() => readFile(new URL(sourcePath(path), root)), `falta el recurso declarado en F: ${path}`);
  }
});

test('BUILD y nombre de caché declaran el mismo rN', () => {
  assert.ok(cacheMatch, 'no se encontró el nombre de caché C=PFX+VER+\'-rN\'');
  assert.ok(stampMatch, "sw.js debe contener const BUILD='rN:<64 caracteres hexadecimales>'");
  assert.equal(stampMatch[1], cacheMatch[1], `BUILD usa r${stampMatch[1]} pero la caché es r${cacheMatch[1]}`);
});

test('BUILD coincide con los bytes actuales de las 36 claves cacheadas', async () => {
  assert.ok(cacheMatch && stampMatch, 'falta el nombre de caché o la línea BUILD');
  const actual = await currentFingerprint();
  const next = Number(cacheMatch[1]) + 1;
  assert.equal(stampMatch[2], actual,
    `La huella de recursos no coincide. Huella calculada: ${actual}.\n` +
    `Si ya subiste la caché a r19 y solo falta el sello, escribe const BUILD='r${cacheMatch[1]}:${actual}';\n` +
    `Si cambiaste recursos después de r19, sube C a r${next} y escribe const BUILD='r${next}:${actual}';\n` +
    'La entrada ./ se cuenta separadamente de index.html aunque ambas usan los mismos bytes.');
});

test('la huella detecta cambios de bytes, rutas, recursos ausentes y límites ambiguos', () => {
  const enc = new TextEncoder();
  const base = [['a.js', enc.encode('uno')], ['b.js', enc.encode('dos')]];
  const ref = fingerprint(base);
  assert.equal(ref, fingerprint([...base].reverse()), 'el orden no debe influir');
  assert.notEqual(ref, fingerprint([['a.js', enc.encode('unO')], base[1]]));
  assert.notEqual(ref, fingerprint([['c.js', enc.encode('uno')], base[1]]));
  assert.notEqual(ref, fingerprint([base[0]]));
  assert.notEqual(fingerprint([['ab', enc.encode('c')]]), fingerprint([['a', enc.encode('bc')]]));
  assert.notEqual(fingerprint([['./', enc.encode('x')], ['index.html', enc.encode('x')]]),
    fingerprint([['index.html', enc.encode('x')]]), './ e index.html deben seguir siendo claves distintas');
});
