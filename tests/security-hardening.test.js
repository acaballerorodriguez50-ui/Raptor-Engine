import test from 'node:test';
import assert from 'node:assert/strict';
import {redactSecrets} from '../security.js';

test('redacta identificadores AWS aislados',()=>{
 const values=['AKIAIOSFODNN7EXAMPLE','ASIA1234567890ABCDEF'];
 for(const secret of values){
  const result=redactSecrets('credencial detectada: '+secret);
  assert.equal(result.changed,true);
  assert.ok(!result.value.includes(secret));
  assert.match(result.value,/AWS REDACTADO/);
 }
});

test('redacta JWT compactos sin depender del nombre del campo',()=>{
 const token='eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signatureexample123456';
 const result=redactSecrets('Authorization: '+token);
 assert.equal(result.changed,true);
 assert.ok(!result.value.includes(token));
 assert.match(result.value,/JWT REDACTADO/);
});

test('redacta URI de conexión con usuario y contraseña',()=>{
 const uri='postgresql://app_user:p%40ssw0rd@db.example.com:5432/app?sslmode=require';
 const result=redactSecrets('DATABASE_URL='+uri);
 assert.equal(result.changed,true);
 assert.ok(!result.value.includes('app_user'));
 assert.ok(!result.value.includes('p%40ssw0rd'));
 assert.ok(!result.value.includes('db.example.com'));
 assert.match(result.value,/CREDENCIALES DE CONEXIÓN REDACTADAS/);
});

test('no altera URL pública ni texto normal',()=>{
 const input='Documentación: https://example.com/docs y el servicio PostgreSQL está disponible.';
 const result=redactSecrets(input);
 assert.equal(result.changed,false);
 assert.equal(result.value,input);
});
