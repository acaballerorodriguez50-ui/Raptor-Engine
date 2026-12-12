import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {webcrypto} from 'node:crypto';

globalThis.indexedDB=new IDBFactory();
if(!globalThis.crypto)globalThis.crypto=webcrypto;

const db=await import('../db.js');
const V=await import('../vcs.js');
const enc=new TextEncoder();
const files=value=>({'a.txt':enc.encode(value)});

test('repara automáticamente un contador entero atrasado usando el historial existente',async()=>{
 const project=await V.newProject('Sequence repair success');
 const first=await V.commit(project.id,files('base'),'base');
 const current=await db.get('projects',project.id);
 await db.tx(['projects'],o=>o.projects.put({...current,seq:0}));

 const saved=await V.commit(project.id,files('next'),'next','dev',first.id);
 const after=await db.get('projects',project.id);
 const history=await V.snaps(project.id);
 const repairs=(await db.all('meta')).filter(row=>row.op==='repair-project-seq'&&row.projectId===project.id);

 assert.equal(saved.n,2);
 assert.deepEqual(saved.sequenceRepair&&{
  previousSeq:saved.sequenceRepair.previousSeq,
  repairedSeq:saved.sequenceRepair.repairedSeq,
  headId:saved.sequenceRepair.headId
 },{previousSeq:0,repairedSeq:1,headId:first.id});
 assert.equal(after.seq,2);
 assert.equal(history.length,2);
 assert.equal(repairs.length,1);
 assert.equal(repairs[0].st,'committed');
 assert.equal(repairs[0].committedVersionId,saved.id);
});

test('revierte el contador si falla el guardado posterior a la reparación',async()=>{
 const project=await V.newProject('Sequence repair rollback');
 const first=await V.commit(project.id,files('base'),'base');
 const current=await db.get('projects',project.id);
 await db.tx(['projects'],o=>o.projects.put({...current,seq:0}));

 db.inject(3);
 let failed=false;
 try{await V.commit(project.id,files('next'),'will fail','dev',first.id)}catch{failed=true}
 db.inject(0);

 const after=await db.get('projects',project.id);
 const history=await V.snaps(project.id);
 const repairs=(await db.all('meta')).filter(row=>row.op==='repair-project-seq'&&row.projectId===project.id);

 assert.equal(failed,true);
 assert.equal(after.seq,0);
 assert.equal(history.length,1);
 assert.equal(repairs.length,1);
 assert.equal(repairs[0].st,'reverted');
 const pending=(await V.pendingSequenceRepairs()).filter(row=>row.projectId===project.id);
 assert.equal(pending.length,1);
 assert.equal(pending[0].st,'reverted');
});

test('propaga el resultado de la reparación cuando se restaura una versión',async()=>{
 const project=await V.newProject('Sequence repair restore');
 const first=await V.commit(project.id,files('base'),'base');
 const current=await db.get('projects',project.id);
 await db.tx(['projects'],o=>o.projects.put({...current,seq:0}));

 const restored=await V.restore(project.id,first.id);
 const after=await db.get('projects',project.id);

 assert.equal(restored.sequenceRepair?.previousSeq,0);
 assert.equal(restored.sequenceRepair?.repairedSeq,1);
 assert.equal(restored.sequenceRepair?.headId,first.id);
 assert.equal(after.seq,3);
 assert.equal((await V.snaps(project.id)).length,3);
});

test('conserva el aviso de reparación hasta que la interfaz lo registra',async()=>{
 const project=await V.newProject('Sequence repair notice');
 const first=await V.commit(project.id,files('base'),'base');
 const current=await db.get('projects',project.id);
 await db.tx(['projects'],o=>o.projects.put({...current,seq:0}));

 const saved=await V.commit(project.id,files('next'),'next','dev',first.id);
 let pending=(await V.pendingSequenceRepairs()).filter(row=>row.projectId===project.id);
 assert.equal(pending.length,1);
 assert.equal(pending[0].st,'committed');
 assert.equal(pending[0].committedVersionId,saved.id);
 assert.equal(await V.markSequenceRepairReported(pending[0].k),true);
 assert.equal(await V.markSequenceRepairReported(pending[0].k),false);
 pending=(await V.pendingSequenceRepairs()).filter(row=>row.projectId===project.id);
 assert.equal(pending.length,0);
});

test('no repara automáticamente un contador de tipo inválido',async()=>{
 const project=await V.newProject('Sequence repair invalid');
 const first=await V.commit(project.id,files('base'),'base');
 const current=await db.get('projects',project.id);
 await db.tx(['projects'],o=>o.projects.put({...current,seq:'2'}));

 await assert.rejects(V.commit(project.id,files('must not save'),'must not save','dev',first.id),/contador de versiones/);
 const after=await db.get('projects',project.id);
 const history=await V.snaps(project.id);
 const repairs=(await db.all('meta')).filter(row=>row.op==='repair-project-seq'&&row.projectId===project.id);

 assert.equal(after.seq,'2');
 assert.equal(history.length,1);
 assert.equal(repairs.length,0);
});

test('no repara automáticamente un historial con huecos',async()=>{
 const project=await V.newProject('Sequence repair gap');
 const first=await V.commit(project.id,files('base'),'base');
 const current=await db.get('projects',project.id);
 await db.tx(['projects','snaps'],async o=>{
  await o.projects.put({...current,seq:0});
  await o.snaps.add({...first,id:project.id+':3',n:3,parent:2,msg:'injected gap'});
 });
 await assert.rejects(V.commit(project.id,files('must not save'),'must not save','dev',first.id),/contador de versiones/);
 const after=await db.get('projects',project.id);
 const history=await V.snaps(project.id);
 const repairs=(await db.all('meta')).filter(row=>row.op==='repair-project-seq'&&row.projectId===project.id);
 assert.equal(after.seq,0);
 assert.deepEqual(history.map(row=>row.n),[1,3]);
 assert.equal(repairs.length,0);
});
