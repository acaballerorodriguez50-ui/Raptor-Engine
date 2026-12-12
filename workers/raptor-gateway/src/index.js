import {redactSecrets} from '../../../security.js';
const PROVIDER_ROUTES=Object.freeze({code:['deepseek','claude','openai'],analysis:['claude','openai','deepseek'],general:['openai','deepseek','claude']});
const PROVIDERS=new Set(['openai','claude','deepseek']),ROLES=new Set(['system','user','assistant']);
const MAX_BODY=32000,MAX_PROVIDER_BODY=128000,MAX_TOTAL=24000,MAX_MESSAGE=12000,MAX_RESPONSE=24000;
const json=(body,status,headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...headers}});
const safeError=value=>redactSecrets(String(value||'')).value.slice(0,160);
function corsHeaders(origin,env){const allowed=typeof env.ALLOWED_ORIGIN==='string'?env.ALLOWED_ORIGIN.trim():'';if(!allowed||origin!==allowed)return null;return {'access-control-allow-origin':allowed,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'Content-Type','access-control-allow-credentials':'true','access-control-max-age':'600','vary':'Origin'}}
async function readBoundedBody(request,limit){
 const declared=request.headers.get('content-length');
 if(declared!==null){
  if(!/^(?:0|[1-9]\\d*)$/.test(declared))throw Error('Longitud declarada no válida');
  const size=Number(declared);
  if(!Number.isSafeInteger(size))throw Error('Longitud declarada no válida');
  if(size>limit)throw Object.assign(Error('Cuerpo demasiado extenso'),{code:'BODY_TOO_LARGE'});
 }
 if(!request.body)return '';
 const reader=request.body.getReader(),chunks=[];
 let total=0;
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   total+=value.byteLength;
   if(total>limit){
    try{await reader.cancel()}catch{}
    throw Object.assign(Error('Cuerpo demasiado extenso'),{code:'BODY_TOO_LARGE'});
   }
   chunks.push(value);
  }
 }catch(error){
  if(error?.code==='BODY_TOO_LARGE')throw error;
  throw Error('No se pudo leer el cuerpo de la solicitud');
 }
 const bytes=new Uint8Array(total);
 let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{throw Error('El cuerpo no contiene texto UTF-8 válido')}
}
function validateMessages(messages){if(!Array.isArray(messages)||messages.length<1||messages.length>12)throw Error('Formato de mensajes no válido');let total=0;return messages.map(message=>{if(!message||!ROLES.has(message.role)||typeof message.content!=='string'||!message.content.trim()||message.content.length>MAX_MESSAGE)throw Error('Mensaje no válido o demasiado extenso');const content=redactSecrets(message.content).value;total+=content.length;if(total>MAX_TOTAL)throw Error('Consulta demasiado extensa');return{role:message.role,content}})}
async function readBoundedResponse(response,limit){
 const declared=response.headers.get('content-length');
 if(declared!==null&&/^\\d+$/.test(declared)&&Number(declared)>limit)throw Error('Respuesta del proveedor demasiado extensa');
 if(!response.body)return '';
 const reader=response.body.getReader(),chunks=[];
 let total=0;
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   total+=value.byteLength;
   if(total>limit){
    try{await reader.cancel()}catch{}
    throw Error('Respuesta del proveedor demasiado extensa');
   }
   chunks.push(value);
  }
 }catch(error){
  if(error?.message==='Respuesta del proveedor demasiado extensa')throw error;
  throw Error('No se pudo leer la respuesta del proveedor');
 }
 const bytes=new Uint8Array(total);
 let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{throw Error('Respuesta del proveedor no válida')}
}
async function providerRequest(provider,messages,env,fetcher,clientSignal){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),35000);
 const abortFromClient=()=>controller.abort();
 if(clientSignal?.aborted)controller.abort();
 else clientSignal?.addEventListener('abort',abortFromClient,{once:true});
 try{
  let url,headers,body;
  if(provider==='claude'){
   const key=env.ANTHROPIC_API_KEY,model=env.CLAUDE_MODEL;if(!key||!model)throw Error('Proveedor Claude no configurado en el servidor');
   const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n\n');
   const conversation=messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'assistant':'user',content:m.content}));
   if(!conversation.length)throw Error('La consulta no contiene mensajes de usuario');
   url='https://api.anthropic.com/v1/messages';headers={'content-type':'application/json','x-api-key':key,'anthropic-version':'2023-06-01'};body={model,max_tokens:2048,system,messages:conversation};
  }else{
   const isOpenAI=provider==='openai',key=isOpenAI?env.OPENAI_API_KEY:env.DEEPSEEK_API_KEY,model=isOpenAI?env.OPENAI_MODEL:env.DEEPSEEK_MODEL;
   if(!key||!model)throw Error('Proveedor '+provider+' no configurado en el servidor');
   url=isOpenAI?'https://api.openai.com/v1/chat/completions':'https://api.deepseek.com/chat/completions';
   headers={'content-type':'application/json','authorization':'Bearer '+key};body={model,messages,max_tokens:2048,stream:false};
  }
  const response=await fetcher(url,{method:'POST',headers,body:JSON.stringify(body),signal:controller.signal});
  if(!response.ok)throw Error('Proveedor rechazó la consulta (HTTP '+response.status+')');
  const data=JSON.parse(await readBoundedResponse(response,MAX_PROVIDER_BODY)),content=provider==='claude'?data?.content?.filter(x=>x.type==='text').map(x=>x.text).join('\n'):data?.choices?.[0]?.message?.content;
  if(typeof content!=='string'||!content.trim()||content.length>MAX_RESPONSE)throw Error('Respuesta del proveedor no válida');
  return redactSecrets(content).value;
 }finally{clearTimeout(timeout);clientSignal?.removeEventListener('abort',abortFromClient)}
}
export function createGateway({fetcher=fetch}={}){return async function fetchHandler(request,env={},ctx={}){
 const origin=request.headers.get('origin')||'',cors=corsHeaders(origin,env);
 if(request.method==='OPTIONS')return cors?new Response(null,{status:204,headers:cors}):new Response(null,{status:403});
 if(!cors)return json({error:'Origen no autorizado'},403);
 if(request.method!=='POST')return json({error:'Método no permitido'},405,cors);
 const identity=ctx?.access?await ctx.access.getIdentity().catch(()=>null):null;
 const authorized=String(env.AUTHORIZED_EMAIL||'').trim().toLowerCase(),email=String(identity?.email||'').trim().toLowerCase();
 if(!identity||!authorized||!email||email!==authorized)return json({error:'Acceso no autorizado'},401,cors);
 let raw,payload;
 try{raw=await readBoundedBody(request,MAX_BODY)}
 catch(error){return error?.code==='BODY_TOO_LARGE'?json({error:'Consulta demasiado extensa'},413,cors):json({error:'Solicitud JSON no válida o demasiado extensa'},400,cors)}
 try{payload=JSON.parse(raw)}
 catch{return json({error:'Solicitud JSON no válida o demasiado extensa'},400,cors)}
 const {task,provider}=payload||{};
 if(!Object.hasOwn(PROVIDER_ROUTES,task)||!PROVIDERS.has(provider)||!PROVIDER_ROUTES[task].includes(provider))return json({error:'Ruta de proveedor no permitida'},400,cors);
 let messages;try{messages=validateMessages(payload.messages)}catch(error){return json({error:safeError(error.message)},400,cors)}
 try{const content=await providerRequest(provider,messages,env,fetcher,request.signal);return json({provider,content},200,cors)}
 catch(error){const message=safeError(error?.message);return json({error:message||'No se pudo completar la consulta'},502,cors)}
}}
export default {fetch:async(request,env,ctx)=>createGateway()(request,env,ctx)};
