import test from 'node:test';
import assert from 'node:assert/strict';
import {redactSecrets} from '../security.js';

test('redacta AWS_SECRET_ACCESS_KEY en formato de entorno',()=>{
 const secret='wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';
 const result=redactSecrets('AWS_SECRET_ACCESS_KEY='+secret);
 assert.equal(result.changed,true);
 assert.ok(!result.value.includes(secret));
 assert.match(result.value,/REDACTADO/);
});

test('redacta credenciales AWS en JSON y camelCase',()=>{
 const values=[
  ['"AWS_SECRET_ACCESS_KEY":"wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"','wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'],
  ['awsSecretAccessKey: AbCdEfGh1234567890','AbCdEfGh1234567890'],
  ['AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE','AKIAIOSFODNN7EXAMPLE'],
  ['AWS_SESSION_TOKEN: AQoDYXdzEJr...ExampleToken123','AQoDYXdzEJr...ExampleToken123']
 ];
 for(const [input,secret] of values){
  const result=redactSecrets(input);
  assert.equal(result.changed,true,input);
  assert.ok(!result.value.includes(secret),input);
 }
});

test('conserva texto normal y no modifica claves sin valor secreto',()=>{
 const input='El proyecto usa AWS y tiene una variable API_KEY pendiente.';
 const result=redactSecrets(input);
 assert.equal(result.changed,false);
 assert.equal(result.value,input);
});
