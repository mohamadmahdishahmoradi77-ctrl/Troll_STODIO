const base=String(process.env.APP_URL||'').replace(/\/$/,'');
if(!base){console.error('Set APP_URL=https://your-domain.example');process.exit(2)}
const checks=[['health','/api/health'],['status','/api/status']];
let failed=false;
for(const [name,path] of checks){try{const r=await fetch(base+path,{redirect:'manual'});const text=await r.text();let data;try{data=JSON.parse(text)}catch{data=text.slice(0,300)};console.log(JSON.stringify({check:name,status:r.status,ok:r.ok,data}));if(!r.ok)failed=true}catch(e){console.error(JSON.stringify({check:name,error:e.message}));failed=true}}
process.exit(failed?1:0);
