import 'fake-indexeddb/auto';
import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../db.js';
import { newProject, commit, snaps, read, makeBackup, importZip } from '../vcs.js';

let project;
let initial;

beforeEach(async () => {
  db.use(db.TEMP + crypto.randomUUID());
  project = await newProject('CAS test');
  initial = await commit(
    project.id,
    { 'a.txt': new TextEncoder().encode('initial') },
    'Versión inicial',
    'dev',
    project.id + ':0'
  );
});

afterEach(async () => {
  await db.drop();
});

test('commit rechaza una cabeza esperada obsoleta y conserva la versión actual', async () => {
  await assert.rejects(
    commit(
      project.id,
      { 'a.txt': new TextEncoder().encode('stale') },
      'Intento obsoleto',
      'dev',
      project.id + ':0'
    ),
    /cambió mientras se preparaba/
  );

  const history = await snaps(project.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].id, initial.id);
});

test('dos commits concurrentes con la misma cabeza: exactamente uno gana', async () => {
  const results = await Promise.allSettled([
    commit(
      project.id,
      { 'a.txt': new TextEncoder().encode('candidate A') },
      'Candidato A',
      'dev',
      initial.id
    ),
    commit(
      project.id,
      { 'a.txt': new TextEncoder().encode('candidate B') },
      'Candidato B',
      'dev',
      initial.id
    )
  ]);

  const fulfilled = results.filter(x => x.status === 'fulfilled');
  const rejected = results.filter(x => x.status === 'rejected');
  assert.equal(fulfilled.length, 1, 'solo una escritura debe superar el CAS');
  assert.equal(rejected.length, 1, 'la otra escritura debe detectar la cabeza obsoleta');

  const history = await snaps(project.id);
  assert.equal(history.length, 2);
  assert.equal(history[1].id, fulfilled[0].value.id);
});

test('commit rechaza una cabeza esperada perteneciente a otro proyecto', async () => {
  await assert.rejects(
    commit(
      project.id,
      { 'a.txt': new TextEncoder().encode('wrong project') },
      'Cabeza ajena',
      'dev',
      'otro-proyecto:1'
    ),
    /cambió mientras se preparaba/
  );

  assert.equal((await snaps(project.id)).length, 1);
});

test('importZip rechaza una cabeza obsoleta y conserva la versión concurrente', async () => {
  const backup = await makeBackup(initial.id);
  const bytes = new Uint8Array(await backup.blob.arrayBuffer());
  const concurrent = await commit(
    project.id,
    { 'a.txt': new TextEncoder().encode('newer concurrent state') },
    'Guardado concurrente',
    'dev',
    initial.id
  );

  await assert.rejects(
    importZip(project.id, bytes, initial.id),
    /cambió mientras se preparaba/
  );

  const history = await snaps(project.id);
  assert.equal(history.length, 2);
  assert.equal(history[1].id, concurrent.id);
  const current = await read(concurrent.id);
  assert.equal(
    new TextDecoder().decode(current['a.txt']),
    'newer concurrent state'
  );
});

test('importZip rechaza un guardado paralelo durante la verificación asíncrona del ZIP', async () => {
  const backup = await makeBackup(initial.id);
  const bytes = new Uint8Array(await backup.blob.arrayBuffer());
  const subtle = crypto.subtle;
  const originalDigest = subtle.digest;
  const hadOwnDigest = Object.prototype.hasOwnProperty.call(subtle, 'digest');
  let verificationStarted;
  let releaseVerification;
  const started = new Promise(resolve => { verificationStarted = resolve; });
  const gate = new Promise(resolve => { releaseVerification = resolve; });
  let paused = false;

  subtle.digest = async function (...args) {
    if (!paused) {
      paused = true;
      verificationStarted();
      await gate;
    }
    return originalDigest.apply(this, args);
  };

  let importing;
  try {
    importing = importZip(project.id, bytes, initial.id);
    await started;

    const concurrent = await commit(
      project.id,
      { 'a.txt': new TextEncoder().encode('saved while ZIP is being verified') },
      'Guardado durante verificación',
      'dev',
      initial.id
    );

    releaseVerification();
    await assert.rejects(importing, /cambió mientras se preparaba/);

    const history = await snaps(project.id);
    assert.equal(history.length, 2);
    assert.equal(history[1].id, concurrent.id);
    const current = await read(concurrent.id);
    assert.equal(
      new TextDecoder().decode(current['a.txt']),
      'saved while ZIP is being verified'
    );
  } finally {
    releaseVerification();
    if (hadOwnDigest) subtle.digest = originalDigest;
    else delete subtle.digest;
  }
});
