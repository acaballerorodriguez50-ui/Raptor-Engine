// Memoria de aprendizaje local: no entrena un modelo ni transmite datos.
import * as db from './db.js';
import {redactSecrets} from './security.js';

const TYPES=new Set(['project','reusable']);
const LESSON_STATES=new Set(['experimental','verified','failed','superseded']);
const PROPOSAL_STATES=new Set(['proposed','approved-for-preparation','rejected','prepared','applied','validated','failed']);
const CONFIDENCE=new Set(['low','moderate','high']);
// 'raptor' es el valor legacy anterior a v0.3.0: equivale a 'raptor-generated' y se conserva para lectura; las nuevas escrituras usan 'raptor-generated'.
const AUTHORS=new Set(['raptor','raptor-generated','user','user-reported','imported','unknown']);
const SOURCE_TYPES=new Set(['manual','manual-test','patch-accept','seed','import','legacy','unknown']);
const VERIFIERS=new Set(['user','external-tool','raptor','unknown']);
const text=(v,max,name,required=false)=>{if(typeof v!=='string')throw Error(name+' no válido');const raw=v.trim(),s=redactSecrets(raw).value;if(required&&!s)throw Error(name+' es obligatorio');if(s.length>max)throw Error(name+' supera el límite de '+max+' caracteres');return s};
const redactedFields=(input,fields)=>{const out=fields.filter(k=>typeof input[k]==='string'?redactSecrets(input[k]).changed:Array.isArray(input[k])&&input[k].some(v=>typeof v==='string'&&redactSecrets(v).changed));if(input.testRun&&['date','environment','evidence'].some(k=>typeof input.testRun[k]==='string'&&redactSecrets(input.testRun[k]).changed))out.push('testRun');if(input.source&&['ref','context'].some(k=>typeof input.source[k]==='string'&&redactSecrets(input.source[k]).changed))out.push('source');return out};
const MAX_LESSONS=500,MAX_PROPOSALS=500,MAX_PROJECT_RECORDS=150;
const checkCapacity=(rows,projectId,maxTotal,maxProject)=>{if(rows.length>=maxTotal||projectId&&rows.filter(x=>x.projectId===projectId).length>=maxProject)throw Error('Memoria llena: se alcanzó el límite de registros. No se borró ni modificó ningún dato.');};
const id=()=>crypto.randomUUID();
const stamp=()=>Date.now();

export async function saveLesson(input={}){
 const scope=input.scope||'project',status=input.status||'experimental',confidence=input.confidence||'low';
 if(!TYPES.has(scope))throw Error('Tipo de conocimiento no válido');
 if(!LESSON_STATES.has(status))throw Error('Estado de lección no válido');
 if(status==='superseded')throw Error('Una lección solo puede sustituirse enlazándola a otra lección existente');
 if(!CONFIDENCE.has(confidence))throw Error('Nivel de confianza no válido');
 const projectId=scope==='project'?text(input.projectId,100,'Proyecto',true):null;
 const author=AUTHORS.has(input.author)?input.author:'user';
 const sourceInput=input.source&&typeof input.source==='object'?input.source:{};
 const sourceType=SOURCE_TYPES.has(sourceInput.type)?sourceInput.type:(author==='user'?'manual':author==='raptor'?'patch-accept':author==='imported'?'import':'unknown');
 const source={type:sourceType,ref:text(sourceInput.ref||'',300,'Referencia de procedencia'),context:text(sourceInput.context||'',500,'Contexto de procedencia')};
 if(source.type==='patch-accept'&&!source.ref)throw Error('Una procedencia patch-accept necesita la referencia de la versión resultante');
 if(author==='raptor-generated'&&source.type==='patch-accept'){
  const field=name=>source.context.match(new RegExp('(?:^|;)\\s*'+name+'\\s*=([^;]+)'))?.[1]?.trim()||'';
  const baseVersionId=field('baseVersionId'),baseVersionNumber=field('baseVersionNumber'),resultVersionId=field('resultVersionId'),file=field('file'),patchFingerprint=field('patchFingerprint');
  if(!baseVersionId||!/^\d+$/.test(baseVersionNumber)||Number(baseVersionNumber)<1||!resultVersionId||resultVersionId!==source.ref||!file||!/^[a-f0-9]{64}$/i.test(patchFingerprint))throw Error('Una lección patch-accept generada por Raptor necesita versión base, número base, versión resultante coincidente, archivo y huella SHA-256 válidos');
 }
 if(status==='verified'&&input.verifiedBy==='raptor')throw Error('Raptor no ejecuta pruebas funcionales; no puede atribuirse la verificación a sí mismo');
 const verifiedBy=status==='verified'?(VERIFIERS.has(input.verifiedBy)&&input.verifiedBy!=='raptor'?input.verifiedBy:'user'):null;
 if(status==='verified'&&verifiedBy==='unknown')throw Error('Una lección nueva no puede verificarse sin indicar quién aportó la verificación');
 if(status==='verified'&&input.verificationBlocked)throw Error('Esta lección tiene una comprobación pendiente y no puede verificarse todavía');
 const testRun={executed:input.testRun?.executed===true,result:['passed','failed','not-run'].includes(input.testRun?.result)?input.testRun.result:'not-run',date:text(input.testRun?.date||'',40,'Fecha de pruebas'),environment:text(input.testRun?.environment||'',300,'Entorno de pruebas'),evidence:text(input.testRun?.evidence||'',500,'Evidencia de ejecución')};
 const validISODate=d=>d.length===10&&d[4]==='-'&&d[7]==='-'&&!Number.isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 if(testRun.executed&&(!validISODate(testRun.date)||!testRun.environment||!testRun.evidence))throw Error('Una ejecución real necesita fecha, entorno y evidencia');
 if(status==='verified'&&(!text(input.tests||'',3000,'Pruebas',true)||!text(input.observations||'',3000,'Observaciones',true)||!testRun.executed||testRun.result!=='passed'||!testRun.date||!testRun.environment||!testRun.evidence))throw Error('Para verificar hace falta registrar observaciones, pruebas ejecutadas y evidencia de que fueron superadas');
 if(status==='failed'&&!text(input.observations||input.tests||'',3000,'Evidencia del fallo',true))throw Error('Una lección fallida necesita describir qué ocurrió o qué prueba falló');
 const record={id:id(),scope,projectId,status,confidence,author,source,verifiedBy,
  title:text(input.title,120,'Título',true),summary:text(input.summary||'',600,'Resumen'),
  problem:text(input.problem||'',2000,'Problema'),observations:text(input.observations||'',3000,'Observaciones'),
  hypotheses:text(input.hypotheses||'',3000,'Hipótesis'),solution:text(input.solution||'',3000,'Solución'),
  tests:text(input.tests||'',3000,'Pruebas'),testRun,limitations:text(input.limitations||'',2000,'Limitaciones'),
  references:Array.isArray(input.references)?input.references.slice(0,20).map(x=>text(x,300,'Referencia')):[],
  tags:Array.isArray(input.tags)?[...new Set(input.tags.map(x=>text(String(x),50,'Etiqueta').toLowerCase()).filter(Boolean))].slice(0,20):[],
  redactedFields:redactedFields(input,['title','summary','problem','observations','hypotheses','solution','tests','limitations','references','tags']),
  verificationBlocked:!!input.verificationBlocked,verificationReason:text(input.verificationReason||'',500,'Motivo de verificación pendiente'),
  createdAt:stamp(),updatedAt:stamp(),revision:1,history:[{from:null,to:status,at:stamp(),note:'Lección creada'}]};
 await db.tx(['lessons'],async o=>{const rows=await o.lessons.all();checkCapacity(rows,projectId,MAX_LESSONS,MAX_PROJECT_RECORDS);await o.lessons.add(record)});
 return record;
}
export async function listLessons(projectId=null){
 const all=await db.all('lessons');
 return all.filter(x=>x.scope==='reusable'||(projectId&&x.scope==='project'&&x.projectId===projectId)).sort((a,b)=>b.updatedAt-a.updatedAt);
}
export async function updateLessonState(lessonId,status,tests='',supersededBy=null){
 if(!LESSON_STATES.has(status))throw Error('Estado de lección no válido');
 return db.tx(['lessons'],async o=>{const old=await o.lessons.get(lessonId);if(!old)throw Error('Lección no encontrada');
  const allowed=(old.status==='experimental'&&['verified','failed','superseded'].includes(status))||(['verified','failed'].includes(old.status)&&status==='superseded');
  if(!allowed)throw Error('Cambio de estado no permitido. Conserva la lección anterior y crea otra si hay nueva evidencia.');
  const nextTests=tests?text(tests,3000,'Pruebas'):old.tests;
  if(status==='verified'&&old.verificationBlocked)throw Error('Esta lección todavía tiene una comprobación pendiente: '+(old.verificationReason||'faltan pruebas'));
  if(status==='verified'&&(!text(nextTests||'',3000,'Pruebas',true)||!text(old.observations||'',3000,'Observaciones',true)||old.testRun?.executed!==true||old.testRun?.result!=='passed'||!old.testRun?.date||!old.testRun?.environment||!old.testRun?.evidence))throw Error('No se puede verificar sin observaciones, pruebas ejecutadas y evidencia de resultado satisfactorio');
  if(status==='superseded'){const replacementId=text(String(supersededBy||''),100,'Lección sustituta',true),replacement=await o.lessons.get(replacementId);if(replacementId===lessonId||!replacement||!['experimental','verified'].includes(replacement.status))throw Error('La lección sustituta debe existir, estar vigente y ser distinta');if(old.scope==='reusable'&&replacement.scope!=='reusable'||old.scope==='project'&&!(replacement.scope==='reusable'||replacement.scope==='project'&&replacement.projectId===old.projectId))throw Error('La lección sustituta debe pertenecer al mismo ámbito o ser reutilizable');}
  if(status==='failed'&&!text(old.observations||nextTests||'',3000,'Evidencia del fallo',true))throw Error('Para conservar un fallo hace falta registrar qué ocurrió');
  const at=stamp(),history=[...(Array.isArray(old.history)?old.history:[]),{from:old.status,to:status,at,note:'Cambio de estado registrado',...(status==='superseded'?{supersededBy}: {})}];
  const next={...old,status,tests:nextTests,...(status==='verified'?{verifiedBy:'user'}:{}),...(status==='superseded'?{supersededBy}:{}),history,updatedAt:at,revision:(old.revision||1)+1};
  await o.lessons.put(next);return next});
}
export async function createProposal(input={}){
 const projectId=text(input.projectId,100,'Proyecto',true);
 const record={id:id(),projectId,sourceVersionId:text(input.sourceVersionId||'',120,'Versión de origen'),
  title:text(input.title,160,'Título',true),problem:text(input.problem,2000,'Problema',true),
  evidence:text(input.evidence,3000,'Evidencia',true),cause:text(input.cause||'',2000,'Causa probable'),
  alternatives:text(input.alternatives||'',2000,'Alternativas'),recommendation:text(input.recommendation,3000,'Propuesta',true),
  affectedFiles:Array.isArray(input.affectedFiles)?input.affectedFiles.slice(0,30).map(x=>text(x,300,'Archivo')):[],
  patchHint:input.patchHint&&typeof input.patchHint==='object'?{code:text(input.patchHint.code||'',80,'Código de hallazgo'),path:text(input.patchHint.path||'',300,'Archivo de hallazgo'),line:Number.isSafeInteger(input.patchHint.line)&&input.patchHint.line>0?input.patchHint.line:null}:null,
  risks:text(input.risks||'',2000,'Riesgos'),tests:text(input.tests||'',2000,'Pruebas propuestas'),
  observedFacts:Array.isArray(input.observedFacts)?input.observedFacts.slice(0,8).map(x=>text(x,1000,'Hecho observado')):[],
  hypotheses:Array.isArray(input.hypotheses)?input.hypotheses.slice(0,8).map(x=>text(x,1000,'Hipótesis')):[],
  reasoning:Array.isArray(input.reasoning)?input.reasoning.slice(0,8).map(x=>text(x,1000,'Paso de razonamiento')):[],
  confidence:CONFIDENCE.has(input.confidence)?input.confidence:'low',
  relatedLessons:Array.isArray(input.relatedLessons)?input.relatedLessons.slice(0,5).map(x=>({id:text(x.id,100,'Lección relacionada',true),title:text(x.title,120,'Título relacionado',true),scope:TYPES.has(x.scope)?x.scope:'project',status:LESSON_STATES.has(x.status)?x.status:'experimental',confidence:CONFIDENCE.has(x.confidence)?x.confidence:'low',author:AUTHORS.has(x.author)?x.author:'unknown',source:{type:SOURCE_TYPES.has(x.source?.type)?x.source.type:'unknown',ref:text(x.source?.ref||'',300,'Referencia relacionada'),context:text(x.source?.context||'',500,'Contexto relacionado')},verifiedBy:VERIFIERS.has(x.verifiedBy)?x.verifiedBy:'unknown',limitations:text(x.limitations||'',1000,'Limitaciones relacionadas')})):[],
  historicalLessons:Array.isArray(input.historicalLessons)?input.historicalLessons.slice(0,5).map(x=>({id:text(x.id,100,'Lección histórica',true),title:text(x.title,120,'Título histórico',true),scope:TYPES.has(x.scope)?x.scope:'project',status:LESSON_STATES.has(x.status)?x.status:'failed',confidence:CONFIDENCE.has(x.confidence)?x.confidence:'low',author:AUTHORS.has(x.author)?x.author:'unknown',source:{type:SOURCE_TYPES.has(x.source?.type)?x.source.type:'unknown',ref:text(x.source?.ref||'',300,'Referencia histórica'),context:text(x.source?.context||'',500,'Contexto histórico')},verifiedBy:VERIFIERS.has(x.verifiedBy)?x.verifiedBy:'unknown',limitations:text(x.limitations||'',1000,'Limitaciones históricas')})):[],
  redactedFields:redactedFields(input,['title','problem','evidence','cause','alternatives','recommendation','risks','tests','affectedFiles','observedFacts','hypotheses','reasoning']),status:'proposed',
  approvalNote:'',createdAt:stamp(),updatedAt:stamp(),revision:1,history:[{from:null,to:'proposed',at:stamp(),note:'Propuesta creada'}]};
 await db.tx(['proposals'],async o=>{const rows=await o.proposals.all();checkCapacity(rows,projectId,MAX_PROPOSALS,MAX_PROJECT_RECORDS);await o.proposals.add(record)});return record;
}
export async function listProposals(projectId){
 const all=await db.all('proposals');
 return all.filter(x=>x.projectId===projectId).sort((a,b)=>b.updatedAt-a.updatedAt);
}
// Contrato de transiciones: proposed → approved-for-preparation/rejected;
// approved-for-preparation → prepared/rejected; prepared → approved-for-preparation (reintento), applied/failed; applied → validated/failed;
// validated, rejected y failed son estados terminales.
const NEXT={
 proposed:new Set(['approved-for-preparation','rejected']),
 'approved-for-preparation':new Set(['prepared','rejected']),
 prepared:new Set(['approved-for-preparation','applied','failed']),
 applied:new Set(['validated','failed']),
 validated:new Set(),rejected:new Set(),failed:new Set()
};
export async function updateProposalStatus(proposalId,status,note=''){
 if(!PROPOSAL_STATES.has(status))throw Error('Estado de propuesta no válido');
 return db.tx(['proposals'],async o=>{const old=await o.proposals.get(proposalId);if(!old)throw Error('Propuesta no encontrada');
  if(!NEXT[old.status]?.has(status))throw Error('Transición no permitida: '+old.status+' → '+status);
  const detail=text(note,1000,'Nota',old.status==='applied'&&(status==='validated'||status==='failed'));
  const at=stamp(),history=[...(Array.isArray(old.history)?old.history:[]),{from:old.status,to:status,at,note:detail}];
  const next={...old,status,approvalNote:text(note,1000,'Nota'),history,updatedAt:at,revision:(old.revision||1)+1};
  await o.proposals.put(next);return next});
}

const GUIDANCE={
 'JSON inválido':{cause:'El contenido no cumple el formato JSON esperado.',recommendation:'Revisar el mensaje del analizador, localizar el carácter o estructura incorrecta y corregir el JSON respetando comillas, comas, llaves y corchetes.',tests:'Volver a analizar el archivo y comprobar que JSON.parse lo acepta; revisar también que la aplicación consuma las claves esperadas.'},
 'Eval':{cause:'Se detectó eval(), que interpreta texto como código y puede abrir riesgos si la entrada no es confiable.',recommendation:'Investigar de dónde procede el texto. Si es posible, sustituir eval() por JSON.parse, una tabla de funciones permitidas o una lógica explícita. No cambiarlo sin entender su uso.',tests:'Buscar todos los usos, probar los casos que dependían de esa expresión y confirmar que datos externos no se ejecutan como código.'},
 'Depuración':{cause:'Quedó una instrucción debugger en el archivo.',recommendation:'Comprobar si es intencional. Si no lo es, retirarla mediante un cambio revisado.',tests:'Ejecutar las comprobaciones del proyecto y buscar otras instrucciones debugger.'},
 'Llaves CSS':{cause:'El número de llaves de apertura y cierre no coincide.',recommendation:'Revisar bloques CSS cercanos y comentarios; no añadir o quitar llaves automáticamente sin localizar el bloque afectado.',tests:'Volver a analizar el CSS y comprobar la vista en los tamaños de pantalla usados.'},
 'Evento HTML':{cause:'Se detectó un atributo de evento en línea.',recommendation:'Revisar el origen de los datos y si conviene mover el controlador a JavaScript separado. Comprobar validación y seguridad antes de cambiarlo.',tests:'Probar el control con teclado y pantalla táctil, y comprobar que el evento se ejecuta una sola vez.'},
 'Conexión externa':{cause:'El archivo parece realizar una conexión externa.',recommendation:'Confirmar que el destino es necesario, conocido y autorizado; documentar qué datos se envían y qué ocurre sin conexión.',tests:'Probar con y sin conexión y verificar que no se envían datos no previstos.'},
 'Pendiente':{cause:'Existe una anotación TODO/FIXME/HACK que indica trabajo pendiente.',recommendation:'Determinar si la tarea sigue vigente, describir el resultado esperado y convertirla en una tarea concreta o retirar la anotación obsoleta.',tests:'Comprobar el comportamiento relacionado y confirmar que la tarea queda resuelta o documentada.'}
};
export function guidanceForIssue(issue){
 const g=GUIDANCE[issue?.code]||{cause:'El analizador ha señalado un patrón que necesita revisión humana.',recommendation:'Inspeccionar el fragmento y su contexto antes de cambiar nada. Buscar documentación oficial y reproducir el comportamiento si es posible.',tests:'Repetir el análisis y ejecutar las pruebas relevantes del proyecto.'};
 return {...g,confidence:GUIDANCE[issue?.code]?'moderate':'low'};
}
const CONTEXT_STOP_WORDS=new Set(['para','como','pero','porque','desde','hasta','sobre','entre','cuando','donde','este','esta','estos','estas','tambien','solo','sido','ser','estar','hacer','puede','debe','deben','conviene','revisar','ejecuta','codigo','texto','archivo','archivos','problema','solucion','prueba','pruebas','proyecto','version','caso','general','funcion','funciones','datos','forma','parte','usar','uso','tener','tiene','tienen','del','las','los','una','uno','unos','unas','con','sin','por','que','the','and','for','from','with','this','that','into','when','where','should','could','would','file','files','code','issue','test','tests','project','solution','problem']);
const contextTokens=value=>{
 const normalized=String(value||'').normalize('NFD').toLowerCase()
  .replace(/n\u0303/g,'ñ')
  .replace(/u\u0308/g,'ü')
  .replace(/c\u0327/g,'ç')
  .replace(/[\u0300-\u036f]/g,'');
 return normalized.match(/[a-z0-9ñüç]{4,}/g)||[];
};
const statusRank=status=>status==='verified'?2:status==='experimental'?1:0;
const confidenceRank=confidence=>confidence==='high'?2:confidence==='moderate'?1:0;
const rankLessons=async(projectId,issue={})=>{
 const path=String(issue.path||''),ext=(path.split('.').pop()||'').toLowerCase(),code=String(issue.code||'').trim().toLowerCase();
 const codeTerms=new Set(contextTokens(code));
 const queryTerms=[...new Set([issue.detail,issue.description,issue.context].flatMap(contextTokens).filter(token=>!codeTerms.has(token)&&!CONTEXT_STOP_WORDS.has(token)))];
 const rows=await listLessons(projectId);
 return rows.map(x=>{
  const tags=Array.isArray(x.tags)?x.tags:[],codeMatch=!!code&&tags.includes(code),extensionMatch=!!ext&&tags.includes(ext);
  const lessonText=[x.title,x.summary,x.problem,x.observations,x.hypotheses,x.solution,x.tests,x.limitations].filter(Boolean).join(' ');
  const availableTerms=new Set(contextTokens(lessonText));
  const contextMatches=queryTerms.filter(token=>availableTerms.has(token));
  const acceptedContextMatches=contextMatches.length>=2?contextMatches:[];
  const matchReasons=[];
  if(codeMatch)matchReasons.push('code:'+code);
  if(extensionMatch)matchReasons.push('extension:'+ext);
  if(acceptedContextMatches.length)matchReasons.push('context:'+acceptedContextMatches.join(','));
  return{...x,_score:(codeMatch?3:0)+(extensionMatch?2:0),_contextMatches:acceptedContextMatches,_matchReasons:matchReasons};
 })
  // La extensión solo refuerza una coincidencia por código; nunca incorpora una lección por sí sola.
  .filter(x=>x._matchReasons.some(reason=>reason.startsWith('code:')))
  // El contexto ordena primero; estado y confianza solo desempatan candidatos ya relacionados.
  .sort((a,b)=>b._contextMatches.length-a._contextMatches.length||b._score-a._score||statusRank(b.status)-statusRank(a.status)||confidenceRank(b.confidence)-confidenceRank(a.confidence)||b.updatedAt-a.updatedAt);
};
const compactRelated=x=>({id:x.id,title:x.title,scope:x.scope,status:x.status,confidence:x.confidence,author:x.author||'unknown',source:x.source||{type:'unknown',ref:'',context:''},verifiedBy:x.verifiedBy||'unknown',limitations:x.limitations,tests:x.tests,solution:x.solution,matchReasons:[...(x._matchReasons||[])]});
export async function findRelevantLessons(projectId,issue={}){
 return(await rankLessons(projectId,issue)).filter(x=>['experimental','verified'].includes(x.status)).slice(0,5).map(compactRelated);
}
export async function findHistoricalLessons(projectId,issue={}){
 return(await rankLessons(projectId,issue)).filter(x=>['failed','superseded'].includes(x.status)).slice(0,5).map(compactRelated);
}
export async function ensureInitialLessons(){
 const existing=await db.all('lessons'),now=stamp();
 const seeds=[
  {id:'raptor-learning-001-offline',sourceKey:'RAPTOR-LEARN-001',scope:'reusable',projectId:null,status:'experimental',confidence:'moderate',
   title:'Distinguir una sesión abierta de una apertura offline real',
   summary:'Una página que sigue respondiendo tras perder internet no demuestra que pueda abrirse desde cero sin conexión.',
   problem:'Comprobar el funcionamiento sin conexión de una PWA en Chrome para Android.',
   observations:'En la prueba manual del 7 de diciembre de 2026, Raptor ya estaba abierto cuando se activó el modo avión. La página permaneció visible, no mostró error y sus botones siguieron respondiendo. La barra blanca de progreso de recarga se detuvo. El usuario observó el mismo comportamiento en dos páginas.',
   hypotheses:'La sesión cargada pudo seguir ejecutándose desde la memoria del navegador. No se confirmó que la navegación se atendiera desde la caché del Service Worker.',
   solution:'Separar las pruebas de continuidad de una sesión, recarga offline y apertura en frío. No afirmar que el modo offline está completo hasta probar la apertura en frío.',
   tests:'Prueba manual: sesión previamente abierta sin conexión; controles siguieron respondiendo. Apertura en frío: pendiente.',
   limitations:'No demuestra que Chrome pueda abrir la app desde cero sin internet, que todas las rutas estén en caché ni que todos los recursos estén disponibles.',
   references:['Informe manual del usuario, 2026-12-07','docs/learning/lessons/LESSON-001-offline-observation.md'],
   author:'raptor',source:{type:'seed',ref:'RAPTOR-LEARN-001',context:'Observación inicial registrada por Raptor a partir de una prueba manual del usuario'},verifiedBy:null,
   verificationBlocked:true,verificationReason:'Falta comprobar una apertura en frío sin conexión',
   testRun:{executed:false,result:'not-run',date:'',environment:'Chrome Android',evidence:'Apertura en frío pendiente'},
   history:[{from:null,to:'experimental',at:now,note:'Observación inicial; apertura en frío pendiente'}],
   tags:['offline','pwa','service-worker','chrome-android','cache','navigation'],createdAt:now,updatedAt:now,revision:1,redactedFields:[]},
  {id:'raptor-learning-004-date-validation',sourceKey:'RAPTOR-LEARN-004',scope:'reusable',projectId:null,status:'verified',confidence:'moderate',
   title:'Investigar fallos de CI por fecha ISO con el dato real del fixture',
   summary:'Una validación debe aceptar fechas ISO válidas y rechazar fechas inexistentes sin debilitar las pruebas.',
   problem:'El primer CI de la nueva memoria de aprendizaje rechazó una fecha ISO válida en saveLesson.',
   observations:'La primera ejecución falló en cuatro pruebas por la validación de fecha. Se inspeccionaron los logs y el fixture; después de sustituir la validación por parseo de calendario y conversión de vuelta a ISO, la suite completa pasó.',
   hypotheses:'La validación anterior no aceptaba el dato válido en el entorno de prueba. No se atribuye una causa más específica sin evidencia.',
   solution:'Validar longitud y separadores, comprobar Date.parse y comparar la conversión a ISO con el valor original. Mantener pruebas para fechas válidas e inexistentes.',
   tests:'GitHub Actions: 48/48 pruebas superadas; ejecución 47878386591, commit d1dd5f8429eecfc7d61a651f104be38a20cf6ee2.',
   limitations:'CI usa IndexedDB simulado para Node. La fecha, el entorno y la referencia de ejecución son datos registrados; no constituyen una firma criptográfica ni validan la app en Android.',
   references:['https://github.com/acaballerorodriguez50-ui/oc-developer-assistant/actions/runs/47878386591','docs/learning/lessons/LESSON-004-ci-date-validation.md'],
   author:'raptor',source:{type:'seed',ref:'RAPTOR-LEARN-004',context:'Evidencia externa de GitHub Actions; Raptor no ejecutó ese CI'},verifiedBy:'external-tool',
   verificationBlocked:false,verificationReason:'',
   testRun:{executed:true,result:'passed',date:'2026-12-07',environment:'GitHub Actions · Node.js · fake-indexeddb',evidence:'48/48 pruebas superadas; run 47878386591; commit d1dd5f8429eecfc7d61a651f104be38a20cf6ee2'},
   history:[{from:null,to:'verified',at:now,note:'CI ejecutada: 48/48 pruebas superadas'}],
   tags:['date-validation','iso-date','javascript','node','github-actions','testing'],createdAt:now,updatedAt:now,revision:1,redactedFields:[]}
 ];
 let added=false;
 for(const record of seeds){
  if(existing.some(x=>x.sourceKey===record.sourceKey))continue;
  await db.tx(['lessons'],async o=>{const rows=await o.lessons.all();checkCapacity(rows,null,MAX_LESSONS,MAX_PROJECT_RECORDS);if(!await o.lessons.get(record.id)){await o.lessons.add(record);added=true}});
 }
 return added;
}
export async function proposeFromIssue(projectId,versionId,issue,{reasoner=reasonAboutIssue,isCurrent}={}){
 if(typeof reasoner!=='function')throw Error('El razonador local no está disponible');
 const assertCurrent=async()=>{if(typeof isCurrent==='function'&&!await isCurrent())throw Error('El proyecto cambió durante el razonamiento. Se detuvo la generación para no guardar una propuesta obsoleta.');};
 await assertCurrent();
 const analysis=await reasoner(projectId,versionId,issue);
 await assertCurrent();
 const previous=(await listProposals(projectId)).find(x=>x.sourceVersionId===versionId&&x.title===analysis.title&&x.problem===analysis.problem);
 if(previous)return previous;
 await assertCurrent();
 return createProposal({...analysis,projectId,sourceVersionId:versionId,
  patchHint:{code:issue.code||'',path:issue.path||'',line:issue.line||null},
  alternatives:analysis.alternatives.join(' '),
  risks:analysis.risks+' Hipótesis alternativas: '+analysis.alternatives.join(' ')+' Razonamiento: '+analysis.reasoning.join(' ')});
}

 
// Razonamiento local explicable: separa señales observadas de hipótesis y recomendaciones.
export async function reasonAboutIssue(projectId,versionId,issue={}, {signal}={}){
 if(!projectId||typeof projectId!=='string'||!versionId||typeof versionId!=='string')throw Error('Se necesita un proyecto y una versión de origen');
 if(!issue||typeof issue!=='object'||Array.isArray(issue))throw Error('El hallazgo no tiene un formato válido');
 if(signal?.aborted)throw Error('Razonamiento cancelado');
 const guidance=guidanceForIssue(issue);
 const [relatedLessons,historicalLessons]=await Promise.all([findRelevantLessons(projectId,issue),findHistoricalLessons(projectId,issue)]);
 if(signal?.aborted)throw Error('Razonamiento cancelado');
 const code=String(issue.code||'hallazgo').trim()||'hallazgo';
 const path=typeof issue.path==='string'?issue.path:'';
 const line=Number.isSafeInteger(issue.line)&&issue.line>0?issue.line:null;
 const observedFacts=['El analizador local señaló «'+code+'»'+(path?' en '+path:'')+(line?' (línea '+line+')':'')+'.'];
 if(typeof issue.detail==='string'&&issue.detail.trim())observedFacts.push('Detalle del analizador: '+issue.detail.trim());
 const sourceContext=typeof issue.sourceContext==='string'?redactSecrets(issue.sourceContext.slice(0,1800)).value:'';
 if(sourceContext)observedFacts.push('Contexto de código leído del archivo (fragmento acotado; no fue ejecutado):\\n'+sourceContext);
 observedFacts.push('La señal estática no demuestra por sí sola que exista un defecto.');
 const verified=relatedLessons.filter(x=>x.status==='verified');
 const experimental=relatedLessons.filter(x=>x.status==='experimental');
 const hypotheses=[guidance.cause];
 const alternatives=['El patrón puede ser intencional.','La regla estática puede haber interpretado un fragmento sin todo su contexto.','La causa real puede encontrarse en otra parte del proyecto.'];
 const reasoning=[
  'Se parte de una señal estática; no se ejecutó ni modificó el proyecto.',
  'Se compararon '+relatedLessons.length+' lección(es) vigente(s) y '+historicalLessons.length+' experiencia(s) histórica(s).',
  verified.length?'Existe conocimiento relacionado verificado, pero hay que confirmar que el contexto coincide.':experimental.length?'Solo hay experiencias experimentales relacionadas; no son soluciones confirmadas.':'No se encontró corroboración en la memoria.',
  sourceContext?'Se leyó un fragmento acotado del archivo señalado; no se ejecutó ni se inspeccionó todo el proyecto.':'No se recibió un fragmento de código utilizable; hace falta inspeccionar el archivo antes de preparar un cambio.',
  'Se recomienda inspeccionar y probar antes de preparar cualquier cambio.'
 ];
 const risks=['Razonamiento local basado en reglas y memoria; no demuestra la causa.','No se ejecutó el proyecto ni se inspeccionó todo su contexto.',...(sourceContext?['El fragmento leído es limitado y puede omitir dependencias o llamadas relevantes.']:[]),...historicalLessons.map(x=>'Advertencia: «'+x.title+'» está '+x.status+' y no debe reutilizarse como solución vigente.')].join(' ');
 return {projectId,sourceVersionId:versionId,title:'Revisar: '+code.slice(0,120),
  problem:[path,line?'línea '+line:null,issue.detail||code].filter(Boolean).join(' · '),
  evidence:observedFacts.join(' '),observedFacts,hypotheses,alternatives,
  cause:guidance.cause,recommendation:guidance.recommendation+' Inspecciona el archivo y confirma la causa antes de proponer un parche.',
  tests:guidance.tests+' Registra el resultado real y el entorno de prueba.',
  risks,reasoning,confidence:verified.length?'moderate':'low',
  relatedLessons,historicalLessons,affectedFiles:path?[path]:[]};
}
