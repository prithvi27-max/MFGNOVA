/* Login, sync, subscription gate and account panel for the Quote Desk. */
(function(){
  var A=window.CQAPI,C=window.CQ_CONFIG||{};
  var APP=C.app||'quote',PFX=C.keyPrefix||'cncq.v1',NAME=C.appName||'Quote Desk',LEGACY=C.legacyKey||'cncq.v1';
  var st=null,version=0,orgKey='',seq=0,sent=0,busy=false,timer=null,started=false,locked=false,pill=null,state=null;

  function e(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function css(){
    if(document.getElementById('cqcss'))return;
    var s=document.createElement('style');s.id='cqcss';
    s.textContent=':root{--cq-bg:#f5f6f7;--cq-card:#fff;--cq-fg:#17202a;--cq-mut:#5b6773;--cq-line:#d9dee3;--cq-acc:#0f6b5c;--cq-accfg:#fff;--cq-bad:#b42318;--cq-warn:#9a5b00}'+
    '@media(prefers-color-scheme:dark){:root{--cq-bg:#111518;--cq-card:#1a2025;--cq-fg:#e8ecef;--cq-mut:#9aa6b1;--cq-line:#2c353c;--cq-acc:#3fb59e;--cq-accfg:#06251f;--cq-bad:#ff8a80;--cq-warn:#f0b45a}}'+
    '.cqo{position:fixed;inset:0;z-index:9999;background:var(--cq-bg);color:var(--cq-fg);display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;overflow:auto}'+
    '.cqc{width:100%;max-width:380px;background:var(--cq-card);border:1px solid var(--cq-line);border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:12px}'+
    '.cqc h2{margin:0;font-size:20px}.cqc p{margin:0;color:var(--cq-mut)}.cqc label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--cq-mut)}'+
    '.cqc input{font:inherit;font-size:16px;min-height:44px;padding:10px 12px;border:1px solid var(--cq-line);border-radius:9px;background:var(--cq-bg);color:var(--cq-fg)}'+
    '.cqb{font:inherit;font-weight:600;padding:10px 14px;border-radius:9px;border:1px solid var(--cq-line);background:var(--cq-card);color:var(--cq-fg);cursor:pointer}.cqb.p{background:var(--cq-acc);color:var(--cq-accfg);border-color:var(--cq-acc)}'+
    '.cqt{display:flex;gap:6px}.cqt .cqb{flex:1;padding:8px}.cqt .cqb.on{background:var(--cq-acc);color:var(--cq-accfg);border-color:var(--cq-acc)}'+
    '.cqe{color:var(--cq-bad);font-size:13px;min-height:1em}.cqm{color:var(--cq-mut);font-size:13px}.cql{background:none;border:0;color:var(--cq-acc);font:inherit;cursor:pointer;padding:12px 0;min-height:44px;text-align:left}'+
    '#cqPill{position:fixed;top:calc(8px + env(safe-area-inset-top,0px));right:calc(8px + env(safe-area-inset-right,0px));z-index:60;font:600 12px system-ui,sans-serif;padding:6px 10px;border-radius:99px;border:1px solid var(--cq-line);background:var(--cq-card);color:var(--cq-fg);cursor:pointer}'+
    '#cqPill.warn{color:var(--cq-warn)}#cqPill.bad{color:var(--cq-bad)}'+
    '#cqPill[data-bar]{position:static;flex:none;margin-left:auto;min-width:86px;text-align:center;white-space:nowrap}'+
    '.appbar>div{min-width:0;flex:1 1 auto}.appbar h1,.appbar .eyebrow{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}'+
    '@media(max-width:430px){#cqPill[data-bar]{min-width:0;padding:6px 8px;font-size:11px}}'+
    '#cqBan{position:relative;z-index:55;padding:10px 16px;background:var(--cq-warn);color:#fff;font:600 13px system-ui,sans-serif;display:flex;gap:10px;justify-content:space-between;align-items:center}'+
    '#cqBan button{background:none;border:0;color:#fff;font:inherit;cursor:pointer}'+
    '.cqp{position:fixed;top:calc(44px + env(safe-area-inset-top,0px));right:8px;z-index:61;width:min(300px,calc(100vw - 16px));background:var(--cq-card);color:var(--cq-fg);border:1px solid var(--cq-line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;font:14px system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.18)}';
    document.head.appendChild(s);
  }
  function ov(html){var o=document.getElementById('cqo');if(!o){o=document.createElement('div');o.id='cqo';o.className='cqo';document.body.appendChild(o)}o.innerHTML='<div class="cqc">'+html+'</div>';return o}
  function closeOv(){var o=document.getElementById('cqo');if(o)o.remove()}
  function $(id){return document.getElementById(id)}
  function say(id,m){var x=$(id);if(x)x.textContent=m||''}
  function brand(){return '<div class="cqm">'+e(NAME)+'</div>'}

  /* ---------- screens ---------- */
  function showLogin(mode,msg){
    mode=mode||'in';locked=false;
    ov(brand()+'<h2>'+(mode==='in'?'Sign in':'Create your account')+'</h2>'+
      '<div class="cqt"><button class="cqb'+(mode==='in'?' on':'')+'" id="cqTi">Sign in</button><button class="cqb'+(mode==='up'?' on':'')+'" id="cqTu">I have an invite code</button></div>'+
      '<label>Email<input id="cqEm" type="email" autocomplete="username" inputmode="email"></label>'+
      '<label>Password<input id="cqPw" type="password" autocomplete="'+(mode==='in'?'current-password':'new-password')+'"></label>'+
      (mode==='up'?'<label>Invite code<input id="cqCode" autocapitalize="characters" placeholder="8 characters, from your provider"></label><div class="cqm">Use at least 8 characters for the password.</div>':'')+
      '<div class="cqe" id="cqEr">'+e(msg||'')+'</div>'+
      '<button class="cqb p" id="cqGo">'+(mode==='in'?'Sign in':'Create account')+'</button>'+
      (mode==='in'?'<button class="cql" id="cqFg">Forgot password?</button>':''));
    $('cqTi').onclick=function(){showLogin('in')};$('cqTu').onclick=function(){showLogin('up')};
    var go=function(){
      var em=$('cqEm').value.trim(),pw=$('cqPw').value;if(!em||!pw){say('cqEr','Enter email and password');return}
      $('cqGo').disabled=true;say('cqEr','');
      if(mode==='in'){A.signIn(em,pw).then(gate).catch(function(er){$('cqGo').disabled=false;say('cqEr',A.isOffline(er)?'No internet connection':'Wrong email or password')})}
      else{
        var code=($('cqCode').value||'').trim();if(!code){$('cqGo').disabled=false;say('cqEr','Enter the invite code');return}
        if(pw.length<8){$('cqGo').disabled=false;say('cqEr','Password needs at least 8 characters');return}
        A.signUp(em,pw).then(function(s){
          if(!s){showLogin('in','Check your email to confirm your address, then sign in. You will be asked for the invite code.');return}
          return A.rpc('claim_invite',{p_code:code,p_email:em}).then(gate,function(er){say('cqEr',er.message);$('cqGo').disabled=false;showInvite(er.message)});
        }).catch(function(er){$('cqGo').disabled=false;say('cqEr',A.isOffline(er)?'No internet connection':er.message)});
      }
    };
    $('cqGo').onclick=go;$('cqPw').onkeydown=function(ev){if(ev.key==='Enter')go()};
    if($('cqFg'))$('cqFg').onclick=function(){var em=$('cqEm').value.trim();if(!em){say('cqEr','Type your email first');return}A.recover(em).then(function(){say('cqEr','');showLogin('in','If that email has an account, a reset link is on its way.')},function(){say('cqEr','Could not send the email')})};
  }
  function showInvite(msg){
    locked=false;
    ov(brand()+'<h2>Enter your invite code</h2><p>Your account is not linked to a shop yet. Ask your provider (or your shop owner) for an invite code.</p>'+
      '<label>Invite code<input id="cqCode" autocapitalize="characters"></label><div class="cqe" id="cqEr">'+e(msg||'')+'</div><button class="cqb p" id="cqGo">Join</button><button class="cql" id="cqOut">Sign out</button>');
    $('cqGo').onclick=function(){var c=$('cqCode').value.trim(),s=A.session();if(!c)return;A.rpc('claim_invite',{p_code:c,p_email:s&&s.user.email}).then(gate,function(er){say('cqEr',er.message)})};
    $('cqOut').onclick=signOut;
  }
  function showLocked(s){
    locked=true;clearTimeout(timer);
    var why=s.suspended?'This account has been switched off.':'The subscription ended on '+e(s.paid_until)+'.';
    ov(brand()+'<h2>Access is paused</h2><p>'+e(s.org_name)+': '+why+'</p><p>'+e(C.support||'Please contact your provider.')+'</p><div class="cqm">Your data is safe and will be there as soon as the subscription is renewed.</div>'+
      '<button class="cqb p" id="cqRe">Check again</button><button class="cql" id="cqOut">Sign out</button>');
    $('cqRe').onclick=function(){gate()};$('cqOut').onclick=signOut;
  }
  function showConflict(remote){
    ov(brand()+'<h2>Someone saved first</h2><p>Another device or person saved changes to this shop while you were editing.</p>'+
      '<button class="cqb p" id="cqTheirs">Load their version</button><button class="cqb" id="cqMine">Keep mine and overwrite</button><div class="cqm">Loading theirs discards the changes you just made on this device.</div>');
    $('cqTheirs').onclick=function(){try{localStorage.removeItem(PFX+'.'+orgKey);localStorage.removeItem('cqc.last')}catch(x){}location.reload()};
    $('cqMine').onclick=function(){version=remote.version;closeOv();seq++;schedule(200)};
  }
  function signOut(){A.signOut().then(function(){try{localStorage.removeItem('cqc.last')}catch(x){}location.reload()})}

  /* ---------- flow ---------- */
  function gate(){
    css();
    if(!A.session()){showLogin('in');return}
    ov(brand()+'<p>Loading...</p>');
    A.rpc('my_status').then(function(rows){
      if(!rows||!rows.length){showInvite();return}
      var s=rows[0];
      if(!s.live){st=s;if(started){showLocked(s)}else showLocked(s);return}
      st=s;if(started){closeOv();locked=false;mount();return}
      loadData(s);
    }).catch(function(er){
      if(er.status===401){showLogin('in','Please sign in again');return}
      var c=cache();
      if(c&&!started){offlineStart(c)}else ov(brand()+'<h2>No connection</h2><p>Could not reach the server.</p><button class="cqb p" id="cqRe">Try again</button>'),$('cqRe').onclick=gate;
    });
  }
  function cache(){try{var c=JSON.parse(localStorage.getItem('cqc.last')||'null');var s=A.session();return c&&s&&c.uid===s.user.id?c:null}catch(x){return null}}
  function writeCache(){try{var s=A.session();localStorage.setItem('cqc.last',JSON.stringify({uid:s&&s.user.id,org:orgKey,version:version,state:state,st:st,dirty:seq>sent}))}catch(x){}}
  function begin(s,data,note){
    orgKey=s.org_id;st=s;state=data;window.__CQ_STATE=data;window.__cqKey=PFX+'.'+orgKey;window.__cqSaved=onSaved;
    closeOv();started=true;window.__startApp();mount();writeCache();
    if(note)setTimeout(function(){alert(note)},300);
  }
  function offlineStart(c){version=c.version;sent=c.dirty?0:1;seq=c.dirty?1:0;begin(c.st,c.state);setPill('Offline','warn');schedule(20000)}
  function loadData(s){
    A.rpc('ensure_data',{p_app:APP}).then(function(){return A.rest('/org_data?select=data,version&org_id=eq.'+s.org_id+'&app=eq.'+APP)}).then(function(rows){
      var d=rows&&rows[0];if(!d){ov(brand()+'<h2>Not available</h2><p>Your shop data could not be opened.</p>');return}
      version=d.version;var data=d.data;
      if(!data||!data.rates){
        var legacy=null;try{legacy=JSON.parse(localStorage.getItem(LEGACY)||'null')}catch(x){}
        if(legacy&&legacy.rates&&(legacy.job||legacy.orders)){
          ov(brand()+'<h2>Data found on this device</h2><p>This browser has Quote Desk data from before sign-in. Use it as the starting data for '+e(s.org_name)+'?</p><button class="cqb p" id="cqY">Yes, use it</button><button class="cqb" id="cqN">No, start fresh</button>');
          $('cqY').onclick=function(){seq=1;sent=0;begin(s,legacy)};$('cqN').onclick=function(){begin(s,null)};
          return;
        }
        begin(s,null);return;
      }
      begin(s,data);
    }).catch(function(er){if(er.status===401)showLogin('in','Please sign in again');else{var c=cache();if(c)offlineStart(c);else ov(brand()+'<h2>No connection</h2><button class="cqb p" id="cqRe">Try again</button>'),$('cqRe').onclick=gate}});
  }

  /* ---------- saving ---------- */
  function onSaved(S){state=S;seq++;writeCache();setPill('Saving...');schedule(2500)}
  function schedule(ms){clearTimeout(timer);timer=setTimeout(push,ms)}
  function push(){
    if(locked||seq===sent)return;
    if(busy){schedule(1000);return}
    busy=true;var mine=seq;
    A.rest('/org_data?org_id=eq.'+orgKey+'&app=eq.'+APP+'&version=eq.'+version,{method:'PATCH',body:{data:state},headers:{Prefer:'return=representation'}}).then(function(rows){
      busy=false;
      if(rows&&rows.length){version=rows[0].version;sent=mine;writeCache();if(seq!==sent)schedule(500);else setPill('Saved');return}
      // nothing updated: either the subscription ended or someone else saved first
      return A.rpc('my_status').then(function(r){
        var s=r&&r[0];if(!s||!s.live){st=s||st;showLocked(st);return}
        return A.rest('/org_data?select=data,version&org_id=eq.'+orgKey+'&app=eq.'+APP).then(function(x){var d=x&&x[0];if(d&&d.version!==version)showConflict(d);else schedule(1500)});
      });
    }).catch(function(er){
      busy=false;
      if(er.status===401){showLogin('in','Please sign in again to save your changes');return}
      setPill(A.isOffline(er)?'Offline':'Save failed','bad');schedule(20000);
    });
  }
  window.addEventListener('online',function(){if(started)schedule(300)});
  window.addEventListener('beforeunload',function(ev){if(started&&seq!==sent){ev.preventDefault();ev.returnValue=''}});
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState!=='visible'||!started||locked||busy)return;
    if(seq!==sent){schedule(300);return}
    checkRemote(function(newer){if(newer)location.reload()});
  });

  function checkRemote(cb){
    A.rpc('my_status').then(function(r){
      var s=r&&r[0];if(!s)return;st=s;if(!s.live){showLocked(s);return}mount();
      return A.rest('/org_data?select=version&org_id=eq.'+orgKey+'&app=eq.'+APP).then(function(x){cb(!!(x&&x[0]&&x[0].version>version))});
    }).catch(function(){});
  }

  /* ---------- pill, banner, account panel ---------- */
  function setPill(t,cls){if(!pill)return;pill.textContent=t;pill.className=cls||''}
  function mount(){
    css();
    if(!pill){pill=document.createElement('button');pill.id='cqPill';pill.setAttribute('aria-live','polite');pill.setAttribute('aria-label','Save status. Open account and sync');
      /* sits inside the app bar as a normal flex item, so it can never cover the title, menu or the page's main button */
      var bar=document.querySelector('.appbar');
      if(bar){pill.setAttribute('data-bar','1');var act=bar.querySelector('#topAdd,[data-act=newPo]');act?bar.insertBefore(pill,act):bar.appendChild(pill)}
      else document.body.appendChild(pill);
      pill.onclick=panel}
    setPill(seq>sent?'Saving...':'Saved');
    var b=$('cqBan');if(b)b.remove();
    if(st&&st.days_left<=7&&!sessionStorage.getItem('cqBanOff')){
      var over=st.days_left<0;
      b=document.createElement('div');b.id='cqBan';
      b.innerHTML='<span>'+(over?'Payment overdue. Access stops on '+e(addDays(st.paid_until,st.grace_days))+'.':'Subscription ends in '+Math.max(st.days_left,0)+' day'+(st.days_left===1?'':'s')+' ('+e(st.paid_until)+').')+'</span><button aria-label="Dismiss">Dismiss</button>';
      b.querySelector('button').onclick=function(){try{sessionStorage.setItem('cqBanOff','1')}catch(x){}b.remove()};
      document.body.insertBefore(b,document.body.firstChild);
    }
  }
  function addDays(d,n){var x=new Date(d+'T00:00:00');x.setDate(x.getDate()+(+n||0));return x.toISOString().slice(0,10)}
  function panel(){
    var o=$('cqPanel');if(o){o.remove();return}
    var s=A.session();o=document.createElement('div');o.id='cqPanel';o.className='cqp';
    o.innerHTML='<b>'+e(st&&st.org_name)+'</b><div class="cqm">'+e(s&&s.user.email)+' · '+e(st&&st.role)+'</div><div class="cqm">Paid until '+e(st&&st.paid_until)+'</div><button class="cqb" id="cqSy">Sync now</button><button class="cqb" id="cqSo">Sign out</button>';
    document.body.appendChild(o);
    $('cqSy').onclick=function(){o.remove();seq===sent?checkRemote(function(newer){if(newer)location.reload();else setPill('Saved')}):schedule(100)};
    $('cqSo').onclick=function(){if(seq!==sent&&!confirm('You have changes not saved to the server yet. Sign out anyway?'))return;signOut()};
  }

  window.__cqBoot=function(){if(!A||!A.enabled){window.__startApp();return}gate()};
})();
