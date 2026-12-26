const CACHE='galaxy-studio-v21';
const CORE=['/','/index.html','/club.html','/assets/images/logo.jpg','/assets/images/game-troll-text.png','/assets/images/hero.jpg','/assets/images/last-of-us.jpg','/assets/images/icon-192.png','/assets/images/icon-512.png','/manifest.webmanifest','/assets/club/currency/gt-coin.svg','/assets/club/currency/xp-crystal.svg','/assets/club/badges/blue-badge.svg','/assets/club/levels/level-emblem.svg'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('message',e=>{if(e.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 if(u.origin!==location.origin)return;
 // API responses and URLs carrying credential/reset tokens must never enter the cache.
 const sensitive=u.pathname.startsWith('/api/')||u.searchParams.has('reset')||u.searchParams.has('token')||u.searchParams.has('code');
 if(sensitive){e.respondWith(fetch(e.request));return;}
 e.respondWith(fetch(e.request).then(r=>{
  if(r.ok&&['document','script','style','image'].includes(e.request.destination)){
   const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{});
  }
  return r;
 }).catch(async()=>{
  const cached=await caches.match(e.request);
  if(cached)return cached;
  if(e.request.mode==='navigate'){
   const shell=await caches.match('/index.html');
   if(shell)return shell;
  }
  throw new Error('Network unavailable');
 }));
});
self.addEventListener('push',e=>{let data={title:'GALAXY STUDIO',body:'New notification',url:'/'};try{data=Object.assign(data,e.data?e.data.json():{})}catch{};e.waitUntil(self.registration.showNotification(data.title,{body:data.body,icon:'/assets/images/icon-192.png',badge:'/assets/images/icon-192.png',data:{url:data.url||'/'},dir:'ltr',lang:'en'}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=e.notification.data?.url||'/';e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const c of list){if('focus' in c){c.navigate(url);return c.focus()}}return clients.openWindow(url)}))});
