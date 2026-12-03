(function(){
function mk(){var a=document.createElement('a');a.id='mfghome';a.href='index.html';a.innerHTML='&larr;&nbsp; MFGNOVA home &middot; all modules';a.style.cssText='display:block;margin:10px 12px;padding:11px 14px;border-radius:10px;background:#0B1F4D;color:#fff;font:600 13px system-ui,sans-serif;text-decoration:none;border-left:4px solid #F57C00';return a}
function put(){var d=document.getElementById('drawer');if(!d||d.querySelector('#mfghome'))return;var b=d.querySelector('.brand');
 if(b){b.parentNode.insertBefore(mk(),b.nextSibling)}else{d.insertBefore(mk(),d.firstChild)}
 var br=d.querySelector('.brand');if(br&&!br.querySelector('img.mfg')){var i=document.createElement('img');i.className='mfg';i.src='logo.png';i.alt='MFGNOVA';br.insertBefore(i,br.firstChild)}}
document.addEventListener('DOMContentLoaded',function(){put();var d=document.getElementById('drawer');if(d)new MutationObserver(put).observe(d,{childList:true})})})();
/* Phone back button: close drawer/dialog first, then return to the MFGNOVA home screen (never leave the app). */
(function(){
var home='index.html',armed=false;
function drawerOpen(){var d=document.getElementById('drawer');return !!(d&&d.classList.contains('show')||d&&d.classList.contains('open'))}
function modalOpen(){var l=document.getElementById('layer');return !!(l&&l.children.length&&l.querySelector('.modal,.sheet,.dialog,[role=dialog]'))}
function closeOverlay(){
 var s=document.getElementById('scrim');
 if(modalOpen()){var c=document.querySelector('#layer [data-act=closeModal]');if(c){c.click();return true}var l=document.getElementById('layer');l.innerHTML='';return true}
 if(drawerOpen()){if(s)s.click();else{var d=document.getElementById('drawer');d.classList.remove('show','open')}return true}
 return false}
function arm(){if(armed)return;armed=true;try{history.replaceState(Object.assign({},history.state,{mfgBase:1}),'');history.pushState({mfgGuard:1},'')}catch(e){}}
window.addEventListener('popstate',function(e){
 var st=e.state||history.state||{};
 if(!st.mfgBase)return;           /* normal in-module navigation: let the app handle it */
 if(closeOverlay()){try{history.pushState({mfgGuard:1},'')}catch(x){}return}
 location.replace(home)});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',arm);else arm();
})();
