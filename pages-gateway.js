import {createGateway} from './workers/raptor-gateway/src/index.js';

// El middleware oficial ya validó la firma y el Audience Tag del JWT de Access.
export async function handlePagesConsult(context,{gateway=createGateway()}={}){
 const request=context?.request;
 if(!(request instanceof Request))return new Response(JSON.stringify({error:'Solicitud no válida'}),{status:400,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
 const payload=context?.data?.cloudflareAccess?.JWT?.payload;
 const identity=payload&&typeof payload==='object'?{email:payload.email}:null;
 return gateway(request,context?.env||{},{access:{getIdentity:async()=>identity}});
}

// Validación estricta de la configuración de Access y del gateway. Devuelve {ok:false} o los valores
// validados. Solo ACCESS_TEAM_DOMAIN se normaliza (barra final opcional, a origen); ACCESS_AUD,
// ALLOWED_ORIGIN y AUTHORIZED_EMAIL se devuelven idénticos al valor recibido, sin trim ni cambio de
// mayúsculas, para que el valor validado sea el que usan el plugin y el gateway. Nunca se incluyen
// valores rechazados en el resultado.
function strictHttpsOrigin(value,{allowTrailingSlash=false}={}){
 if(typeof value!=='string')return null;
 const text=value.trim();
 if(!text||text!==value)return null;
 let url;try{url=new URL(text)}catch{return null}
 const plain=allowTrailingSlash?text.replace(/\/$/,''):text;
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||url.origin!==plain)return null;
 return url.origin;
}
export function validatePagesAccessConfig(env){
 const domain=strictHttpsOrigin(env?.ACCESS_TEAM_DOMAIN,{allowTrailingSlash:true});
 const origin=strictHttpsOrigin(env?.ALLOWED_ORIGIN);
 const aud=typeof env?.ACCESS_AUD==='string'&&/^[a-f0-9]{64}$/.test(env.ACCESS_AUD)?env.ACCESS_AUD:null;
 const email=typeof env?.AUTHORIZED_EMAIL==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.AUTHORIZED_EMAIL)?env.AUTHORIZED_EMAIL:null;
 if(!domain||!origin||!aud||!email)return {ok:false};
 return {ok:true,domain,aud,origin,email};
}
