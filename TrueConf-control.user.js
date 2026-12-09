// ==UserScript==
// @name         TrueConf Control
// @namespace    trueconf-custom
// @version      4.1
// @description  Громкость, восстановление и штатный повторный вход
// @match        https://as10.trueconf.rt.ru/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @noframes
// ==/UserScript==
(() => {
  'use strict';
  const ID = 'tc-control-panel';
  if (document.getElementById(ID)) return;
  const clamp = n => Number.isFinite(Number(n)) ? Math.max(0, Math.min(100, Number(n))) : 100;
  let volume = clamp(GM_getValue('volume', 100));
  let previous = clamp(GM_getValue('previousVolume', 100)) || 100;
  let collapsed = !!GM_getValue('collapsed', false), busy = false, drag = null;
  let reloadTimer = null;
  const host = document.createElement('div'); host.id = ID;
  host.style.cssText = 'all:initial;position:fixed;right:20px;bottom:100px;z-index:2147483647;width:290px;max-width:calc(100vw - 16px);box-sizing:border-box;';
  const root = host.attachShadow({mode:'closed'});
  root.innerHTML = `<style>
    *{box-sizing:border-box} #panel{background:#191b20;color:white;border:1px solid #444;border-radius:12px;padding:13px;font:13px Arial,sans-serif;box-shadow:0 4px 20px #0008}
    #header{display:flex;align-items:center;gap:8px;cursor:grab;user-select:none;touch-action:none} #header b{flex:1} small{color:#a0a8b5}
    .row{display:flex;align-items:center;gap:8px;margin-top:10px} .row span:first-child{flex:1} #slider{flex:1;min-width:0;accent-color:#6797ff} .actions{display:grid;gap:7px;margin-top:12px}
    button{color:white;background:#30343c;border:1px solid #484e58;border-radius:7px;padding:8px;cursor:pointer;font:12px Arial,sans-serif} button:disabled{opacity:.5;cursor:default} #reconnect{background:#254c87} #status{color:#a0a8b5;font-size:11px;line-height:1.5;margin-top:8px;overflow-wrap:anywhere} #collapse{padding:2px 8px} [hidden]{display:none!important}
  </style><div id="panel"><div id="header"><span>⠿</span><b>TrueConf Control</b><small>v4.1</small><button id="collapse" aria-label="Свернуть">−</button></div><div id="body"><div class="row"><span>Громкость</span><b id="value"></b></div><div class="row"><button id="mute" title="Громкость 0%">🔊</button><input id="slider" type="range" min="0" max="100" aria-label="Громкость"></div><div class="actions"><button id="repair">↻ Восстановить воспроизведение</button><button id="reconnect">⟳ Переподключиться (обновить вкладку)</button><button id="native">Штатный выход / повторный вход</button></div><div id="status" role="status">Панель готова</div></div></div>`;
  document.body.append(host);
  const $ = id => root.getElementById(id);
  function status(s, color='#a0a8b5'){ $('status').textContent=s; $('status').style.color=color; console.info('[TrueConf Control]',s); }
  function setBusy(v){busy=v; for(const id of ['repair','reconnect','native']) $(id).disabled=v;}
  // Only TrueConf's actual conference players. Do not touch local preview devices.
  function players(){return [...document.querySelectorAll('audio#conference__audio,video#conference__video')];}
  function apply(){for(const m of players()) try{if(Math.abs(m.volume-volume/100)>.001)m.volume=volume/100;}catch{}}
  function setVolume(v){volume=clamp(v);$('slider').value=volume;$('value').textContent=volume+'%';$('mute').textContent=volume?'🔊':'🔇';GM_setValue('volume',volume);apply();}
  $('slider').addEventListener('input',()=>setVolume($('slider').value));
  $('mute').addEventListener('click',()=>{if(volume){previous=volume;GM_setValue('previousVolume',previous);setVolume(0);}else setVolume(previous);});
  function move(x,y){host.style.right=host.style.bottom='auto';host.style.left=Math.max(0,Math.min(innerWidth-host.offsetWidth,x))+'px';host.style.top=Math.max(0,Math.min(innerHeight-host.offsetHeight,y))+'px';}
  function constrain(){const r=host.getBoundingClientRect();move(r.left,r.top);}
  function save(){const r=host.getBoundingClientRect();GM_setValue('panelPosition',{x:r.left,y:r.top});}
  const saved=GM_getValue('panelPosition',null);if(Number.isFinite(saved?.x)&&Number.isFinite(saved?.y))move(saved.x,saved.y);
  const head=$('header');head.title='Перетащите. Двойной щелчок — сброс позиции.';
  head.addEventListener('pointerdown',e=>{if(!e.isTrusted||e.button!==0||e.target.closest('button'))return;e.preventDefault();const r=host.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top};head.setPointerCapture(e.pointerId);head.style.cursor='grabbing';});
  head.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)move(e.clientX-drag.x,e.clientY-drag.y);});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])head.addEventListener(name,e=>{if(drag?.id!==e.pointerId)return;drag=null;head.style.cursor='grab';save();});
  head.addEventListener('dblclick',e=>{if(e.target.closest('button'))return;GM_setValue('panelPosition',null);host.style.left=host.style.top='auto';host.style.right='20px';host.style.bottom='100px';});
  function fold(){ $('body').hidden=collapsed;$('collapse').textContent=collapsed?'+':'−'; }
  $('collapse').addEventListener('click',()=>{collapsed=!collapsed;GM_setValue('collapsed',collapsed);fold();constrain();});
  window.addEventListener('resize',constrain);
  // Local playback only. Respect TrueConf's mute/pause and never enable capture.
  $('repair').addEventListener('click',async e=>{if(!e.isTrusted||busy)return;setBusy(true);try{
    const list=players().filter(m=>!m.paused&&(m.tagName==='VIDEO'||!m.muted)&&m.srcObject?.getTracks?.().some(t=>t.readyState==='live'));
    if(!list.length){status('Нет активных незаглушённых проигрывателей. Проверьте динамики или переподключитесь.','#fbbf24');return;}
    status('Перезапуск воспроизведения...');
    const jobs=list.map(m=>{try{m.pause();return Promise.resolve(m.play());}catch(err){return Promise.reject(err);}});
    let timer;const results=await Promise.race([Promise.allSettled(jobs),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),5000);})]);clearTimeout(timer);apply();
    if(!results){status('Воспроизведение не подтвердилось. Переподключитесь.','#fbbf24');return;}
    const ok=results.filter(r=>r.status==='fulfilled').length;
    status(`Запуск плееров: ${ok}/${list.length}. Это не проверка поступления RTP.`,ok===list.length?'#4ade80':'#fbbf24');
  }catch(err){status(String(err?.message||err),'#f87171');}finally{setBusy(false);}});
  // Full document reinitialization: no stale listeners, no manual SDP/ICE or login changes.
  $('reconnect').addEventListener('click',e=>{
    if(!e.isTrusted||busy)return;
    if(!confirm('Переподключиться, обновив эту же вкладку? Несохранённые данные сайта могут быть потеряны.'))return;
    save();setBusy(true);status('Обновление вкладки...');
    // If navigation was cancelled or never starts, unlock the control. No automatic retry.
    clearTimeout(reloadTimer);
    reloadTimer=setTimeout(()=>{setBusy(false);status('Обновление не завершилось. Можно повторить попытку.','#fbbf24');},8000);
    try{location.reload();}catch(err){clearTimeout(reloadTimer);setBusy(false);status(String(err?.message||err),'#f87171');}
  });
  window.addEventListener('pageshow',e=>{if(e.persisted){clearTimeout(reloadTimer);setBusy(false);status('Панель готова');}});
  // Native hang-up flow only; no automatic clicking of a host's end-for-all action.
  $('native').addEventListener('click',e=>{if(!e.isTrusted||busy)return;const b=document.getElementById('conference-footer__button-hangUp');if(!b||b.disabled){status('Штатная кнопка выхода недоступна. Используйте обновление вкладки.','#fbbf24');return;}
    if(!confirm('Выйти штатным способом? Для повторного входа используйте интерфейс TrueConf. Может потребоваться PIN или авторизация.'))return;save();status('Вызван штатный выход. Войдите повторно через TrueConf.','#fbbf24');b.click();});
  let scheduled=false;function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;apply();});}
  const observer=new MutationObserver(records=>{if(records.some(r=>r.type==='attributes'||[...r.addedNodes].some(n=>n.nodeType===1&&(n.matches?.('audio,video')||n.querySelector?.('audio,video')))))schedule();});
  observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['id']});
  for(const name of ['loadedmetadata','playing','volumechange'])document.addEventListener(name,schedule,true);
  setInterval(apply,2000);fold();setVolume(volume);console.info('[TrueConf Control] v4.1 loaded');
})();
