// La bienvenida visual se conserva íntegra, pero queda desactivada temporalmente.
// Para recuperarla, cambia ENABLE_WELCOME_ANIMATION a true.
const ENABLE_WELCOME_ANIMATION = true;
const panel=document.getElementById('predatorWelcome');
const skip=document.getElementById('welcomeSkip');
if(panel&&skip&&!ENABLE_WELCOME_ANIMATION){
 panel.hidden=true;
 document.body.classList.remove('welcome-active');
}else if(panel&&skip){
 let closed=false;
 let timer=0;
 const close=()=>{
  if(closed)return;
  closed=true;
  if(timer)window.clearTimeout(timer);
  document.body.classList.remove('welcome-active');
  panel.classList.add('is-closing');
  const finish=()=>{panel.hidden=true;panel.removeEventListener('transitionend',onEnd)};
  const onEnd=e=>{if(e.target===panel)finish()};
  panel.addEventListener('transitionend',onEnd);
  timer=window.setTimeout(finish,520);
 };
 skip.addEventListener('click',close,{once:true});
 const reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 timer=window.setTimeout(close,reduced?900:4300);
}