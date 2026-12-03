/* MFGNOVA module hooks: who is signed in, which tabs this person/customer may see, view-only mode, activity log. */
(function(){
  var Q=new URLSearchParams(location.search),M=Q.get('m')||'';
  function rd(k){try{return JSON.parse(sessionStorage.getItem(k)||'null')}catch(e){return null}}
  var mods=rd('mfg.mods')||{},feat=rd('mfg.feat')||{},who=rd('mfg.who')||{};
  var level=M&&mods[M]?mods[M]:'full';
  window.__ro=(level==='view');
  window.__who=function(){return who.email?{e:who.email,n:who.name||''}:null};
  window.__act=function(app,action,ref,detail){try{if(window.CQAPI&&CQAPI.enabled&&CQAPI.session())CQAPI.rpc('log_activity',{p_app:app,p_action:action,p_ref:ref||null,p_detail:detail||null}).catch(function(){})}catch(e){}};
  /* tabs each module owns, per app */
  var MAP={
    tracker:{po:['dash','pos','orders','rej','docs','customers','vendors','rates','setup'],stock:['materials'],sales:['sales']},
    quote:{quotes:['quote','quotation','dashboard','customers','orders','rates','backup'],invoices:['invoices','dues','customers','rates','backup']}
  };
  var APP=(window.CQ_CONFIG||{}).app,SUB={order:1,newpo:1,doc:1,docform:1,invoice:1};
  var hide=(feat.hide&&feat.hide[APP])||[];
  function allowed(){var a=(MAP[APP]||{})[M];return a||null}
  window.__demo=!!feat.demo;
  window.__tabOk=function(t){if(SUB[t])return true;var a=allowed();if(a&&a.indexOf(t)<0)return false;return hide.indexOf(t)<0};
  window.__tabFix=function(t,first){if(window.__tabOk(t))return t;var a=allowed()||[];for(var i=0;i<a.length;i++)if(window.__tabOk(a[i]))return a[i];return first||t};
  window.__roWarn=function(){if(window.__roWarned)return;window.__roWarned=1;var d=document.createElement('div');d.textContent='View only access: your changes are not saved.';d.style.cssText='position:fixed;left:50%;top:12px;transform:translateX(-50%);background:#F57C00;color:#fff;padding:8px 16px;border-radius:99px;font:600 13px system-ui;z-index:99999;box-shadow:0 2px 10px #0006';document.body.appendChild(d);setTimeout(function(){d.remove();window.__roWarned=0},3500)};
  if(window.__ro)document.addEventListener('DOMContentLoaded',function(){var b=document.createElement('div');b.textContent='View only';b.style.cssText='position:fixed;left:10px;bottom:10px;background:#0B1F4D;color:#fff;padding:5px 12px;border-radius:99px;font:600 12px system-ui;z-index:9999;border:1px solid #F57C00';document.body.appendChild(b)});
})();
