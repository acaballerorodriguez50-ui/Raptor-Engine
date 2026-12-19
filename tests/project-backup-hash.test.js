import 'fake-indexeddb/auto';
import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as db from '../db.js';
import { newProject, commit, makeProjectBackup } from '../vcs.js';

beforeEach(async () => {
  await db.close();
  db.use(db.TEMP + crypto.randomUUID());
});

afterEach(async () => {
  await db.drop();
});

test('makeProjectBackup devuelve el SHA-256 exacto de los bytes del ZIP generado', async () => {
  const project = await newProject('Verificación SHA-256');
  await commit(
    project.id,
    {
      'README.md': new TextEncoder().encode('# Respaldo verificable'),
      'src/main.js': new TextEncoder().encode('export const ready = true;')
    },
    'Versión inicial',
    'test',
    project.id + ':0'
  );

  const backup = await makeProjectBackup(project.id);
  const bytes = Buffer.from(await backup.blob.arrayBuffer());
  const independentlyCalculated = createHash('sha256').update(bytes).digest('hex');

  assert.equal(backup.size, bytes.byteLength, 'el tamaño informado debe corresponder al ZIP');
  assert.match(backup.sha256, /^[0-9a-f]{64}$/, 'la huella debe ser SHA-256 hexadecimal');
  assert.equal(
    backup.sha256,
    independentlyCalculated,
    'la huella devuelta debe coincidir con un cálculo independiente sobre el ZIP'
  );
  assert.equal(
    backup.recordId,
    'project-backup:' + project.id + ':' + independentlyCalculated,
    'el registro del respaldo debe quedar vinculado a la misma huella'
  );
});

test('la interfaz muestra la huella SHA-256 devuelta por makeProjectBackup', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.ok(
    app.includes("SHA-256 del respaldo: '+result.sha256+'"),
    'el resultado visible debe mostrar la huella del ZIP generado'
  );
});
