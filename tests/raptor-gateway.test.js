import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGateway} from '../workers/raptor-gateway/src/index.js';
const env={ALLOWED_ORIGIN:'https://raptor.example',AUTHORIZED_EMAIL:'owner@example.com',OPENAI_API_KEY:'test-openai-key',OPENAI_MODEL:'test-model',ANTHROPIC_API_KEY:'test-claude-key',CLAUDE_MODEL:'test-claude-model',DEEPSEEK_API_KEY:'test-deepseek-key',DEEPSEEK_MODEL:'test-deepseek-model'};
const identity=email=>({access:{getIdentity:async()=>({email})}});
const request=(payload,{method='POST',origin=env.ALLOWED_ORIGIN,signal}={})=>new Request('https://gateway.example/api/consult',{method,headers:{origin,'content-type':'application/json'},body:method==='POST'?JSON.stringify(payload):undefined,signal});
const messages=[{role:'system',content:'Eres un revisor seguro'},{role:'user',content:'Analiza este error'}];
test('OPTIONS solo permite el origen exacto',async()=>{const h=createGateway();assert.equal((await h(request({}, {method:'OPTIONS'}),env,{})).status,204);assert.equal((await h(request({}, {method:'OPTIONS',origin:'https://evil.example'}),env,{})).status,403)});
test('rechaza orígenes distintos del permitido',async()=>{const r=await createGateway()(request({task:'general',provider:'openai',messages},{origin:'https://evil.example'}),env,identity('owner@example.com'));assert.equal(r.status,403)});
test('requiere identidad Access y correo autorizado exacto',async()=>{const h=createGateway(),p={task:'general',provider:'openai',messages};assert.equal((await h(request(p),env,{})).status,401);assert.equal((await h(request(p),env,identity('intruder@example.com'))).status,401)});
test('rechaza métodos distintos de POST',async()=>{assert.equal((await createGateway()(request({}, {method:'GET'}),env,identity('owner@example.com'))).status,405)});
test('rechaza proveedor que no corresponde a la ruta',async()=>{let n=0;const r=await createGateway({fetcher:async()=>{n++;throw Error('unexpected')}})(request({task:'analysis',provider:'unknown-provider',messages}),env,identity('owner@example.com'));assert.equal(r.status,400);assert.equal(n,0)});
test('rechaza mensajes fuera de contrato y cuerpos extensos',async()=>{const h=createGateway();assert.equal((await h(request({task:'general',provider:'openai',messages:[{role:'tool',content:'bad'}]}),env,identity('owner@example.com'))).status,400);assert.equal((await h(request({task:'general',provider:'openai',messages:[{role:'user',content:'x'.repeat(33000)}]}),env,identity('owner@example.com'))).status,413)});
test('rechaza cuerpos chunked superiores al límite mientras los lee y no llama al proveedor',async()=>{
 let calls=0;
 const raw=JSON.stringify({task:'general',provider:'openai',messages,extra:'x'.repeat(33000)});
 const stream=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(raw));controller.close()}});
 const incoming=new Request('https://gateway.example/api/consult',{method:'POST',headers:{origin:env.ALLOWED_ORIGIN,'content-type':'application/json'},body:stream,duplex:'half'});
 assert.equal(incoming.headers.get('content-length'),null);
 const response=await createGateway({fetcher:async()=>{calls++;return new Response('{}')}})(incoming,env,identity('owner@example.com'));
 assert.equal(response.status,413);
 assert.equal(calls,0);
});
test('OpenAI usa endpoint fijo y secreto de servidor',async()=>{let c;const h=createGateway({fetcher:async(url,options)=>{c={url,options};return new Response(JSON.stringify({choices:[{message:{content:'respuesta segura'}}]}))}});const r=await h(request({task:'general',provider:'openai',messages}),env,identity('owner@example.com'));assert.equal(r.status,200);assert.equal((await r.json()).content,'respuesta segura');assert.equal(c.url,'https://api.openai.com/v1/chat/completions');assert.equal(c.options.headers.authorization,'Bearer '+env.OPENAI_API_KEY)});
test('Claude adapta system a campo Anthropic',async()=>{let c;const h=createGateway({fetcher:async(url,options)=>{c={url,body:JSON.parse(options.body)};return new Response(JSON.stringify({content:[{type:'text',text:'Claude respuesta'}]}))}});const r=await h(request({task:'analysis',provider:'claude',messages}),env,identity('owner@example.com'));assert.equal(r.status,200);assert.equal((await r.json()).content,'Claude respuesta');assert.equal(c.url,'https://api.anthropic.com/v1/messages');assert.equal(c.body.system,'Eres un revisor seguro');assert.equal(c.body.messages[0].role,'user')});
test('DeepSeek usa endpoint fijo e ignora URL del cliente',async()=>{let target;const h=createGateway({fetcher:async(url)=>{target=url;return new Response(JSON.stringify({choices:[{message:{content:'DeepSeek respuesta'}}]}))}});const r=await h(request({task:'code',provider:'deepseek',messages,url:'https://evil.example'}),env,identity('owner@example.com'));assert.equal(r.status,200);assert.equal(target,'https://api.deepseek.com/chat/completions')});
test('la cancelación de la solicitud del cliente aborta también la llamada al proveedor',async()=>{
 const controller=new AbortController();let upstreamSignal;
 const h=createGateway({fetcher:async(url,options)=>{upstreamSignal=options.signal;return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Error('upstream aborted')),{once:true}))}});
 const pending=h(request({task:'general',provider:'openai',messages},{signal:controller.signal}),env,identity('owner@example.com'));
 await new Promise(resolve=>setTimeout(resolve,0));
 assert.ok(upstreamSignal);
 controller.abort();
 await pending;
 assert.equal(upstreamSignal.aborted,true);
});
test('no revela errores del proveedor ni credenciales',async()=>{const h=createGateway({fetcher:async()=>new Response('denied',{status:401})});const r=await h(request({task:'general',provider:'openai',messages}),env,identity('owner@example.com'));const d=await r.json();assert.equal(r.status,502);assert.ok(!JSON.stringify(d).includes(env.OPENAI_API_KEY))});
test('limita el cuerpo de respuesta del proveedor antes de parsear JSON',async()=>{
 const oversized=JSON.stringify({choices:[{message:{content:'x'.repeat(130000)}}]});
 const h=createGateway({fetcher:async()=>new Response(oversized,{headers:{'content-type':'application/json'}})});
 const response=await h(request({task:'general',provider:'openai',messages}),env,identity('owner@example.com'));
 assert.equal(response.status,502);
 const body=await response.json();
 assert.match(body.error,/demasiado extensa/);
 assert.ok(!JSON.stringify(body).includes('x'.repeat(100)));
});
test('falla cerrado si falta secreto del proveedor',async()=>{const h=createGateway({fetcher:async()=>{throw Error('no debe llamar')}});const r=await h(request({task:'general',provider:'openai',messages}),{...env,OPENAI_API_KEY:''},identity('owner@example.com'));assert.equal(r.status,502)});
test('no transmite sin Access aunque el correo llegue en JSON',async()=>{let n=0;const h=createGateway({fetcher:async()=>{n++;return new Response('{}')}});const r=await h(request({task:'general',provider:'openai',messages,email:'owner@example.com'}),env,{});assert.equal(r.status,401);assert.equal(n,0)});

test('acepta Content-Length numérico correcto en la solicitud',async()=>{
 const payload={task:'general',provider:'openai',messages};
 const raw=JSON.stringify(payload);
 const incoming=new Request('https://gateway.example/api/consult',{method:'POST',headers:{origin:env.ALLOWED_ORIGIN,'content-type':'application/json','content-length':String(new TextEncoder().encode(raw).byteLength)},body:raw});
 const h=createGateway({fetcher:async()=>new Response(JSON.stringify({choices:[{message:{content:'respuesta válida'}}]}))});
 const response=await h(incoming,env,identity('owner@example.com'));
 assert.equal(response.status,200);
});
test('rechaza Content-Length declarado excesivo del proveedor antes de parsear',async()=>{
 const h=createGateway({fetcher:async()=>new Response('{}',{headers:{'content-length':'128001'}})});
 const response=await h(request({task:'general',provider:'openai',messages}),env,identity('owner@example.com'));
 assert.equal(response.status,502);
 assert.match((await response.json()).error,/demasiado extensa/);
});
