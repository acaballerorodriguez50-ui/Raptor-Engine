import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handlePagesConsult} from '../pages-gateway.js';
import {createGateway} from '../workers/raptor-gateway/src/index.js';

const env={ALLOWED_ORIGIN:'https://raptor.example',AUTHORIZED_EMAIL:'owner@example.com',OPENAI_API_KEY:'test-secret',OPENAI_MODEL:'test-model'};
const messages=[{role:'system',content:'Eres un revisor seguro'},{role:'user',content:'Revisa este error'}];
function context({email='owner@example.com',origin='https://raptor.example',body={task:'general',provider:'openai',messages},extraEnv={}}={}){
 return {request:new Request('https://raptor.example/api/consult',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),env:{...env,...extraEnv},data:email===null?{}:{cloudflareAccess:{JWT:{payload:{email}}}}};
}

test('Pages rechaza solicitudes sin identidad validada por Access',async()=>{let calls=0;const gateway=createGateway({fetcher:async()=>{calls++;return new Response('{}')}});const result=await handlePagesConsult(context({email:null}),{gateway});assert.equal(result.status,401);assert.equal(calls,0)});
test('Pages rechaza un correo distinto del autorizado',async()=>{let calls=0;const gateway=createGateway({fetcher:async()=>{calls++;return new Response('{}')}});const result=await handlePagesConsult(context({email:'intruder@example.com'}),{gateway});assert.equal(result.status,401);assert.equal(calls,0)});
test('Pages entrega al gateway la identidad validada y conserva el origen same-origin',async()=>{let seen;const result=await handlePagesConsult(context(),{gateway:async(request,receivedEnv,ctx)=>{seen={request,receivedEnv,email:(await ctx.access.getIdentity()).email};return new Response('{}',{status:200})}});assert.equal(result.status,200);assert.equal(seen.email,'owner@example.com');assert.equal(seen.receivedEnv.ALLOWED_ORIGIN,'https://raptor.example')});
test('Pages no confía en un correo enviado dentro del cuerpo',async()=>{const body={task:'general',provider:'openai',messages,email:'owner@example.com'};const result=await handlePagesConsult(context({email:null,body}),{gateway:createGateway({fetcher:async()=>new Response('{}')})});assert.equal(result.status,401)});
test('Pages gateway acepta el correo Access autorizado y usa proveedor simulado',async()=>{const gateway=createGateway({fetcher:async()=>new Response(JSON.stringify({choices:[{message:{content:'respuesta de prueba'}}]}))});const result=await handlePagesConsult(context(),{gateway});assert.equal(result.status,200);assert.deepEqual(await result.json(),{provider:'openai',content:'respuesta de prueba'})});
