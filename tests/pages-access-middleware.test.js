import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {onRequest as accessMiddleware} from '../functions/api/_middleware.js';
import {onRequest as consultHandler} from '../functions/api/consult.js';
import {validatePagesAccessConfig} from '../pages-gateway.js';

// Estas pruebas ejecutan el _middleware.js real, el plugin oficial real de Cloudflare Access
// (verificación RS256 con WebCrypto) y el consult.js real. Lo único simulado es la red:
// el endpoint /cdn-cgi/access/certs del equipo y el proveedor de IA. No prueban el servicio
// Cloudflare Access real ni la configuración de la cuenta.

const DOMAIN='https://equipo.cloudflareaccess.com';
const AUD='a'.repeat(32)+'b'.repeat(32);
const ORIGIN='https://raptor.example';
const OWNER='owner@example.com';
const SECRET='sk-'+'Z9x8y7w6'.repeat(4);
const KID='clave-de-prueba';
const baseEnv=Object.freeze({ACCESS_TEAM_DOMAIN:DOMAIN,ACCESS_AUD:AUD,ALLOWED_ORIGIN:ORIGIN,AUTHORIZED_EMAIL:OWNER,OPENAI_API_KEY:SECRET,OPENAI_MODEL:'modelo-de-prueba'});
const messages=[{role:'system',content:'Eres un revisor seguro'},{role:'user',content:'Revisa este error'}];
const b64url=value=>Buffer.from(value).toString('base64url');

async function makeKey(){
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk=await crypto.subtle.exportKey('jwk',pair.publicKey);
 return {privateKey:pair.privateKey,jwk:{...jwk,kid:KID,alg:'RS256',use:'sig'}};
}
const realKey=await makeKey();
const attackerKey=await makeKey();

async function sign(payload,{key=realKey.privateKey,header={alg:'RS256',kid:KID,typ:'JWT'}}={}){
 const signingInput=b64url(JSON.stringify(header))+'.'+b64url(JSON.stringify(payload));
 const signature=Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,Buffer.from(signingInput))).toString('base64url');
 return signingInput+'.'+signature;
}
const now=()=>Math.floor(Date.now()/1000);
const claims=(extra={})=>({aud:[AUD],iss:DOMAIN,email:OWNER,iat:now()-10,exp:now()+600,...extra});
const without=(object,key)=>{const copy={...object};delete copy[key];return copy};

let calls,logs,originalFetch,originalConsole;
beforeEach(()=>{
 calls=[];logs=[];originalFetch=globalThis.fetch;originalConsole={};
 for(const level of ['log','info','warn','error','debug']){originalConsole[level]=console[level];console[level]=(...args)=>{logs.push(args.map(String).join(' '))}}
 globalThis.fetch=async(input,init={})=>{
  const url=typeof input==='string'?input:input.url;
  calls.push({url,init});
  if(url===DOMAIN+'/cdn-cgi/access/certs')return new Response(JSON.stringify({keys:[realKey.jwk],public_cert:{},public_certs:[]}),{status:200,headers:{'content-type':'application/json'}});
  if(url==='https://api.openai.com/v1/chat/completions')return new Response(JSON.stringify({choices:[{message:{content:'respuesta simulada'}}]}),{status:200,headers:{'content-type':'application/json'}});
  throw Error('Red no simulada: '+url);
 };
});
afterEach(()=>{globalThis.fetch=originalFetch;for(const level of Object.keys(originalConsole))console[level]=originalConsole[level]});

const providerCalls=()=>calls.filter(call=>!call.url.includes('/cdn-cgi/access/'));

// Reproduce la cadena de Pages Functions para /api/consult: middleware -> handler, con el mismo
// objeto context.data compartido, como hace el runtime de Pages.
async function run({headers={},env=baseEnv,body={task:'general',provider:'openai',messages},origin=ORIGIN}={}){
 const request=new Request(ORIGIN+'/api/consult',{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
 const context={request,env,data:{},params:{},functionPath:'/api/consult',waitUntil(){},passThroughOnException(){}};
 context.next=()=>consultHandler(context);
 return accessMiddleware(context);
}
const withJwt=async(payload,options)=>({'Cf-Access-Jwt-Assertion':await sign(payload,options)});
const text=async response=>await response.text();

// --- Configuración ausente o inválida ---------------------------------------------------------

for(const name of ['ACCESS_TEAM_DOMAIN','ACCESS_AUD','ALLOWED_ORIGIN','AUTHORIZED_EMAIL']){
 test('configuración ausente ('+name+') falla cerrado con 503 sin tocar Access ni proveedores',async()=>{
  const env={...baseEnv};delete env[name];
  const response=await run({env,headers:await withJwt(claims())});
  assert.equal(response.status,503);
  assert.equal(calls.length,0);
  const body=await text(response);
  assert.ok(!body.includes(SECRET)&&!body.includes(AUD)&&!body.includes(OWNER));
 });
}

const invalid=[
 ['ACCESS_TEAM_DOMAIN','http://equipo.cloudflareaccess.com'],
 ['ACCESS_TEAM_DOMAIN','https://equipo.cloudflareaccess.com/ruta'],
 ['ACCESS_TEAM_DOMAIN','https://usuario:clave@equipo.cloudflareaccess.com'],
 ['ACCESS_TEAM_DOMAIN','https://equipo.cloudflareaccess.com?x=1'],
 ['ACCESS_TEAM_DOMAIN','equipo.cloudflareaccess.com'],
 ['ACCESS_TEAM_DOMAIN',' https://equipo.cloudflareaccess.com'],
 ['ACCESS_AUD','abc123'],
 ['ACCESS_AUD','g'.repeat(64)],
 ['ACCESS_AUD',AUD+'0'],
 ['ACCESS_AUD',' '+AUD],
 ['ALLOWED_ORIGIN','http://raptor.example'],
 ['ALLOWED_ORIGIN','https://raptor.example/'],
 ['ALLOWED_ORIGIN','https://raptor.example/app'],
 ['ALLOWED_ORIGIN','*'],
 ['AUTHORIZED_EMAIL','owner'],
 ['AUTHORIZED_EMAIL','owner@localhost'],
 ['AUTHORIZED_EMAIL','dos palabras@example.com'],
 ['ACCESS_AUD',12345]
];
for(const [name,value] of invalid){
 test('configuración inválida ('+name+'='+JSON.stringify(value)+') falla cerrado con 503',async()=>{
  const response=await run({env:{...baseEnv,[name]:value},headers:await withJwt(claims())});
  assert.equal(response.status,503);
  assert.equal(calls.length,0);
 });
}

test('configuración válida con barra final en ACCESS_TEAM_DOMAIN se normaliza y funciona',async()=>{
 const response=await run({env:{...baseEnv,ACCESS_TEAM_DOMAIN:DOMAIN+'/'},headers:await withJwt(claims())});
 assert.equal(response.status,200);
});

// --- AUTHORIZED_EMAIL y ACCESS_AUD: el valor validado es exactamente el valor usado ----------------

const outerSpaces=[' '+OWNER,OWNER+' ','  '+OWNER+'  ','\t'+OWNER,OWNER+'\n',OWNER+'\r\n','\u00a0'+OWNER,OWNER+'\u00a0'];
for(const value of outerSpaces){
 test('AUTHORIZED_EMAIL con espacios exteriores ('+JSON.stringify(value)+') se rechaza con 503 sin tocar Access ni proveedores',async()=>{
  const response=await run({env:{...baseEnv,AUTHORIZED_EMAIL:value},headers:await withJwt(claims())});
  assert.equal(response.status,503);
  assert.equal(calls.length,0);
  assert.ok(!(await text(response)).includes(OWNER));
  assert.deepEqual(validatePagesAccessConfig({...baseEnv,AUTHORIZED_EMAIL:value}),{ok:false});
 });
}

test('AUTHORIZED_EMAIL sin espacios se acepta y el validador lo devuelve idéntico al recibido',async()=>{
 const config=validatePagesAccessConfig(baseEnv);
 assert.equal(config.ok,true);
 assert.equal(config.email,baseEnv.AUTHORIZED_EMAIL);
 const response=await run({headers:await withJwt(claims())});
 assert.equal(response.status,200);
});

test('AUTHORIZED_EMAIL con mayúsculas se acepta tal cual; la comparación sin distinguir mayúsculas es del gateway',async()=>{
 const mixed='Owner@Example.com';
 const config=validatePagesAccessConfig({...baseEnv,AUTHORIZED_EMAIL:mixed});
 assert.equal(config.email,mixed);
 const response=await run({env:{...baseEnv,AUTHORIZED_EMAIL:mixed},headers:await withJwt(claims({email:'owner@example.com'}))});
 assert.equal(response.status,200);
});

for(const value of ['A'.repeat(32)+'B'.repeat(32),AUD.slice(0,63)+'B',AUD+'\n','\t'+AUD,AUD+'\u00a0']){
 test('ACCESS_AUD fuera del formato exacto en minúsculas ('+JSON.stringify(value.slice(0,6)+'…'+value.slice(-3))+') se rechaza con 503',async()=>{
  const response=await run({env:{...baseEnv,ACCESS_AUD:value},headers:await withJwt(claims())});
  assert.equal(response.status,503);
  assert.equal(calls.length,0);
  assert.deepEqual(validatePagesAccessConfig({...baseEnv,ACCESS_AUD:value}),{ok:false});
 });
}

test('ACCESS_AUD válido no se normaliza: el validador devuelve el mismo valor que verifica el JWT',async()=>{
 const config=validatePagesAccessConfig(baseEnv);
 assert.equal(config.ok,true);
 assert.equal(config.aud,baseEnv.ACCESS_AUD);
 assert.equal((await run({headers:await withJwt(claims({aud:[config.aud]}))})).status,200);
});

test('un JWT con la audiencia en mayúsculas no coincide con la configuración en minúsculas (comparación exacta)',async()=>{
 const response=await run({headers:await withJwt(claims({aud:[AUD.toUpperCase()]}))});
 assertDenied(response);
});

// --- Identidad no autenticada o falsificada ----------------------------------------------------

function assertDenied(response,{expectLogin=true}={}){
 assert.notEqual(response.status,200);
 assert.equal(providerCalls().length,0,'no debe llamarse a ningún proveedor');
 if(expectLogin){assert.equal(response.status,302);assert.ok(response.headers.get('location').startsWith(DOMAIN+'/cdn-cgi/access/login'))}
}

test('sin JWT de Access: el plugin redirige al login y no se llama a ningún proveedor',async()=>{
 const response=await run();
 assertDenied(response);
});

test('cabeceras de identidad falsificadas sin JWT no sirven',async()=>{
 const response=await run({headers:{'Cf-Access-Authenticated-User-Email':OWNER,'x-email':OWNER,'x-forwarded-email':OWNER,'authorization':'Bearer '+OWNER,'cookie':'CF_Authorization=falso'}});
 assertDenied(response);
});

test('identidad en el cuerpo de la petición se ignora (sin JWT)',async()=>{
 const body={task:'general',provider:'openai',messages,email:OWNER,cloudflareAccess:{JWT:{payload:{email:OWNER}}}};
 const response=await run({body});
 assertDenied(response);
});

test('JWT válido de otro usuario con correo y datos del dueño en el cuerpo y cabeceras: 401 del gateway',async()=>{
 const body={task:'general',provider:'openai',messages,email:OWNER,cloudflareAccess:{JWT:{payload:{email:OWNER}}}};
 const response=await run({body,headers:{...await withJwt(claims({email:'intruso@example.com'})),'Cf-Access-Authenticated-User-Email':OWNER,'x-email':OWNER}});
 assert.equal(response.status,401);
 assert.equal(providerCalls().length,0);
});

test('JWT con formato inválido o algoritmo no permitido se rechaza',async()=>{
 const payload=claims();
 const hmac=await crypto.subtle.importKey('raw',Buffer.from('secreto'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const hmacInput=b64url(JSON.stringify({alg:'HS256',kid:KID,typ:'JWT'}))+'.'+b64url(JSON.stringify(payload));
 const hs256=hmacInput+'.'+Buffer.from(await crypto.subtle.sign('HMAC',hmac,Buffer.from(hmacInput))).toString('base64url');
 const none=b64url(JSON.stringify({alg:'none',typ:'JWT'}))+'.'+b64url(JSON.stringify(payload))+'.';
 for(const token of ['','abc','a.b','a.b.c.d',none,hs256]){
  const response=await run({headers:{'Cf-Access-Jwt-Assertion':token}});
  assertDenied(response);
 }
});

test('JWT firmado con otra clave pero con el mismo kid se rechaza',async()=>{
 const response=await run({headers:await withJwt(claims(),{key:attackerKey.privateKey})});
 assertDenied(response);
});

test('JWT con kid desconocido se rechaza',async()=>{
 const response=await run({headers:await withJwt(claims(),{header:{alg:'RS256',kid:'otra',typ:'JWT'}})});
 assertDenied(response);
});

test('payload alterado después de firmar (cambio de correo) se rechaza',async()=>{
 const stranger=await sign(claims({email:'intruso@example.com'}));
 const [header,,signature]=stranger.split('.');
 const forged=header+'.'+b64url(JSON.stringify(claims({email:OWNER})))+'.'+signature;
 const response=await run({headers:{'Cf-Access-Jwt-Assertion':forged}});
 assertDenied(response);
});

test('JWT caducado, aún no válido, de otra audiencia o de otro emisor se rechaza',async()=>{
 for(const extra of [{exp:now()-5},{nbf:now()+3600},{aud:['f'.repeat(64)]},{iss:'https://otro.cloudflareaccess.com'}]){
  const response=await run({headers:await withJwt(claims(extra))});
  assertDenied(response);
 }
});

test('JWT con exp=0 se rechaza como expirado aunque el plugin oficial no lo trate como expiración por su comprobación truthy',async()=>{
 const response=await run({headers:await withJwt(claims({exp:0}))});
 assert.equal(response.status,403);
 assert.equal(providerCalls().length,0);
});

test('JWT con firma válida pero sin audiencia, emisor o caducidad se rechaza con 403 (endurecimiento propio del middleware)',async()=>{
 for(const key of ['aud','iss','exp']){
  const response=await run({headers:await withJwt(without(claims(),key))});
  assert.equal(response.status,403,'falta '+key);
  assert.equal(providerCalls().length,0);
 }
});

test('audiencia como cadena en lugar de lista se rechaza si no coincide y se acepta si coincide exactamente',async()=>{
 assert.equal((await run({headers:await withJwt(claims({aud:'f'.repeat(64)}))})).status,302);
 assert.equal((await run({headers:await withJwt(claims({aud:AUD}))})).status,200);
});

// --- Correo no autorizado y acceso autorizado -------------------------------------------------

test('JWT válido con correo no autorizado: 401 y no se llama a ningún proveedor',async()=>{
 const response=await run({headers:await withJwt(claims({email:'intruso@example.com'}))});
 assert.equal(response.status,401);
 assert.equal(providerCalls().length,0);
});

test('JWT válido sin correo (por ejemplo un service token): 401',async()=>{
 const response=await run({headers:await withJwt(without(claims({common_name:'servicio'}),'email'))});
 assert.equal(response.status,401);
 assert.equal(providerCalls().length,0);
});

test('acceso autorizado: 200, el proveedor recibe la clave solo desde el servidor y la respuesta no la contiene',async()=>{
 const response=await run({headers:await withJwt(claims())});
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'no-store');
 const body=await text(response);
 assert.deepEqual(JSON.parse(body),{provider:'openai',content:'respuesta simulada'});
 assert.ok(!body.includes(SECRET));
 const provider=providerCalls();
 assert.equal(provider.length,1);
 assert.equal(provider[0].url,'https://api.openai.com/v1/chat/completions');
 assert.equal(provider[0].init.headers.authorization,'Bearer '+SECRET);
 assert.ok(!JSON.stringify(logs).includes(SECRET));
});

test('el correo autorizado se compara sin distinguir mayúsculas',async()=>{
 const response=await run({headers:await withJwt(claims({email:'OWNER@Example.com'}))});
 assert.equal(response.status,200);
});

// --- Origen, proveedor y errores --------------------------------------------------------------

test('origen incorrecto con JWT válido: 403 y no se llama a ningún proveedor',async()=>{
 const response=await run({origin:'https://malo.example',headers:await withJwt(claims())});
 assert.equal(response.status,403);
 assert.equal(providerCalls().length,0);
});

test('proveedor no configurado: error sin filtrar secretos',async()=>{
 const env={...baseEnv};delete env.OPENAI_API_KEY;
 const response=await run({env,headers:await withJwt(claims())});
 assert.equal(response.status,502);
 const body=await text(response);
 assert.ok(!body.includes(SECRET));
 assert.equal(providerCalls().length,0);
});

test('error del proveedor que contiene una clave: se redacta en la respuesta y no se registra',async()=>{
 const leaked='sk-'+'Q1w2e3r4'.repeat(4);
 const previous=globalThis.fetch;
 globalThis.fetch=async(input,init)=>{const url=typeof input==='string'?input:input.url;if(url.startsWith('https://api.openai.com'))throw Error('fallo con '+leaked);return previous(input,init)};
 const response=await run({headers:await withJwt(claims())});
 assert.equal(response.status,502);
 const body=await text(response);
 assert.ok(!body.includes(leaked));
 assert.ok(!JSON.stringify(logs).includes(leaked));
});

test('un fallo interno tras la autenticación devuelve 500 genérico, no un 403 engañoso',async()=>{
 const env={...baseEnv};
 const request=new Request(ORIGIN+'/api/consult',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/json',...await withJwt(claims())},body:'{}'});
 const context={request,env,data:{},params:{},functionPath:'/api/consult',waitUntil(){},passThroughOnException(){}};
 context.next=async()=>{throw Error('fallo interno con '+SECRET)};
 const response=await accessMiddleware(context);
 assert.equal(response.status,500);
 assert.ok(!(await text(response)).includes(SECRET));
});

// --- Secretos en artefactos del cliente -------------------------------------------------------

test('los recursos estáticos que publica build-pages no contienen nombres de secretos ni claves',async()=>{
 const script=await readFile(new URL('../scripts/build-pages.mjs',import.meta.url),'utf8');
 const assets=[...script.matchAll(/'([\w.-]+\.(?:html|js|css|json|svg|png))'/g)].map(match=>match[1]);
 assert.ok(assets.length>=20);
 for(const forbidden of ['pages-gateway.js','_middleware.js','consult.js','wrangler.toml'])assert.ok(!assets.includes(forbidden),forbidden+' no debe publicarse como recurso estático');
 for(const asset of assets){
  const content=await readFile(new URL('../'+asset,import.meta.url),'latin1');
  assert.ok(!/OPENAI_API_KEY|ANTHROPIC_API_KEY|DEEPSEEK_API_KEY|ACCESS_AUD|ACCESS_TEAM_DOMAIN|AUTHORIZED_EMAIL|sk-[A-Za-z0-9_-]{20,}/.test(content),asset+' contiene un nombre de secreto o una clave');
 }
});
