/* Tiny Supabase client (REST only, no library). Used by the app and by the admin console. */
(function(){
  var C=window.CQ_CONFIG||{},SK='cq.session';
  var A=window.CQAPI={cfg:C,enabled:!!(C.url&&C.anonKey)};
  function ses(){try{return JSON.parse(localStorage.getItem(SK)||'null')}catch(e){return null}}
  function put(x){try{if(x)localStorage.setItem(SK,JSON.stringify(x));else localStorage.removeItem(SK)}catch(e){}}
  function store(r){
    if(!r||!r.access_token)return null;
    var s={access_token:r.access_token,refresh_token:r.refresh_token,expires_at:Date.now()+(+r.expires_in||3600)*1000,user:{id:r.user&&r.user.id,email:r.user&&r.user.email}};
    put(s);return s;
  }
  function raw(path,o){
    o=o||{};var h={apikey:C.anonKey,'Content-Type':'application/json'};for(var k in (o.headers||{}))h[k]=o.headers[k];
    return fetch(C.url+path,{method:o.method||'GET',headers:h,body:o.body!==undefined?JSON.stringify(o.body):undefined}).then(function(r){
      return r.text().then(function(t){
        var j=null;try{j=t?JSON.parse(t):null}catch(e){}
        if(!r.ok){var er=new Error((j&&(j.msg||j.message||j.error_description||j.error))||('HTTP '+r.status));er.status=r.status;er.body=j;throw er}
        return j;
      });
    });
  }
  A.session=ses;
  A.signIn=function(email,pw){return raw('/auth/v1/token?grant_type=password',{method:'POST',body:{email:email,password:pw}}).then(store)};
  A.signUp=function(email,pw){return raw('/auth/v1/signup',{method:'POST',body:{email:email,password:pw}}).then(function(r){return store(r)})};
  A.recover=function(email){return raw('/auth/v1/recover',{method:'POST',body:{email:email}})};
  A.signOut=function(){var s=ses();put(null);if(!s)return Promise.resolve();return raw('/auth/v1/logout',{method:'POST',headers:{Authorization:'Bearer '+s.access_token}}).catch(function(){})};
  A.token=function(){
    var s=ses();if(!s)return Promise.reject(Object.assign(new Error('Not signed in'),{status:401}));
    if(Date.now()<s.expires_at-60000)return Promise.resolve(s.access_token);
    return raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:s.refresh_token}}).then(function(r){var n=store(r);if(!n)throw Object.assign(new Error('Session expired'),{status:401});return n.access_token}).catch(function(e){if(e.status===400||e.status===401){put(null);e.status=401}throw e});
  };
  A.rest=function(path,o){
    o=o||{};
    return A.token().then(function(t){
      var h={Authorization:'Bearer '+t};for(var k in (o.headers||{}))h[k]=o.headers[k];
      return raw('/rest/v1'+path,{method:o.method,body:o.body,headers:h});
    });
  };
  A.rpc=function(name,args){return A.rest('/rpc/'+name,{method:'POST',body:args||{}})};
  A.isOffline=function(e){return !e||e.status===undefined};
})();
