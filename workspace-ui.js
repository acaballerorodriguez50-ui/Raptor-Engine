/* Navegación de una sola pantalla de trabajo. No duplica ni mueve datos: solo presenta un panel a la vez. */
const DESCRIPTIONS={
 files:'Archivos, copias y exploración del proyecto.',
 analysis:'Analiza la última versión y consulta los hallazgos y el aprendizaje.',
 changes:'Prepara una modificación, revisa el diff y autoriza o rechaza el guardado.',
 history:'Consulta, compara y recupera versiones anteriores.',
 assistant:'Programa, analiza y consulta el proyecto desde el asistente integrado.'
};
const nav=document.getElementById('workspaceNav');
const hint=document.getElementById('workspaceHint');
const panels=[...document.querySelectorAll('[data-workspace-panel]')];
const tabs=[...document.querySelectorAll('[data-workspace-target]')];
function activate(name,{scroll=false}={}){
 const panel=panels.find(item=>item.dataset.workspacePanel===name);
 if(!panel)return false;
 for(const item of panels)item.open=item===panel;
 for(const tab of tabs){
  const active=tab.dataset.workspaceTarget===name;
  tab.setAttribute('aria-selected',String(active));
  tab.tabIndex=active?0:-1;
 }
 if(hint)hint.textContent=DESCRIPTIONS[name]||'Área de trabajo del proyecto.';
 const drawerNav=document.querySelectorAll('#chatDrawer [data-chat-nav]');
 for(const item of drawerNav){const active=item.dataset.chatNav===(name==='history'?'history':'work');item.setAttribute('aria-current',active?'page':'false')}
 if(scroll)panel.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 return true;
}
for(const tab of tabs){
 tab.addEventListener('click',()=>activate(tab.dataset.workspaceTarget));
 tab.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const index=tabs.indexOf(tab);
  const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  tabs[next].focus();activate(tabs[next].dataset.workspaceTarget);
 });
}
for(const panel of panels)panel.addEventListener('toggle',()=>{
 if(panel.open)activate(panel.dataset.workspacePanel);
});
window.RaptorWorkspace={activate,reset:()=>activate('files')};
document.body.classList.add('workspace-ready');
activate('files');
