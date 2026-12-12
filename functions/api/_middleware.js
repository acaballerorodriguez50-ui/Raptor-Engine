import cloudflareAccessPlugin from '@cloudflare/pages-plugin-cloudflare-access';
import {validatePagesAccessConfig} from '../../pages-gateway.js';

const json=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});

// Protege únicamente /api/*; la PWA estática sigue disponible sin iniciar sesión.
// Falla de forma cerrada: sin configuración válida no se llega al plugin ni al gateway.
export async function onRequest(context){
 const config=validatePagesAccessConfig(context.env);
 if(!config.ok)return json({error:'La autenticación de colaboración no está configurada'},503);
 let reachedHandler=false;
 // El plugin valida firma, expiración y, si vienen, audiencia y emisor. Aquí se exige además que
 // el token traiga audiencia, emisor y expiración propios de esta aplicación antes de continuar.
 const guarded={...context,next:(...args)=>{
  const payload=context.data?.cloudflareAccess?.JWT?.payload;
  const audiences=[].concat(payload?.aud??[]);
  if(!payload||payload.iss!==config.domain||!audiences.includes(config.aud)||!Number.isFinite(payload.exp)||payload.exp<=Math.floor(Date.now()/1000))return json({error:'Sesión de acceso no válida'},403);
  reachedHandler=true;
  return context.next(...args);
 }};
 try{return await cloudflareAccessPlugin({domain:config.domain,aud:config.aud})(guarded)}
 catch{return reachedHandler?json({error:'Error interno de la pasarela'},500):json({error:'No se pudo validar la sesión de acceso'},403)}
}
