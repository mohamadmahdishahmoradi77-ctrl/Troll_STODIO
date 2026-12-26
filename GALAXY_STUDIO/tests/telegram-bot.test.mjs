import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.TELEGRAM_BOT_TOKEN = '123456:test-token';
process.env.TELEGRAM_WEBHOOK_SECRET = 'a'.repeat(40);
process.env.TELEGRAM_ADMIN_IDS = '77';
process.env.APP_URL = 'https://example.test';

const outbound = [];
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body || '{}');
  outbound.push({ url: String(url), body });
  return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: outbound.length } }) };
};
const routes = new Map();
const app = { post: (path, ...handlers) => routes.set(`POST ${path}`, handlers), get: (path, ...handlers) => routes.set(`GET ${path}`, handlers) };
const actions = new Map();
const links = new Map();
const codes = new Map();
const orders = new Map();
let orderInsertCount = 0;
const tickets = new Map();
const sqlCalls = [];
const db = {
  async run(sql, params = []) {
    sqlCalls.push({ sql, params });
    if (sql.includes('INSERT INTO telegram_bot_actions')) {
      const [id, action_type] = params;
      if (actions.has(String(id))) return { affectedRows: 0, changes: 0, rowCount: 0 };
      actions.set(String(id), { update_id: String(id), action_type, result_id: null, result_value: null });
      return { affectedRows: 1, changes: 1, rowCount: 1 };
    }
    if (sql.includes('UPDATE telegram_bot_actions SET result_id')) {
      const [result_id, result_value, id] = params; const a = actions.get(String(id)); if (a) Object.assign(a, { result_id, result_value });
    }
    if (sql.includes('INSERT INTO orders')) { const [id,user_id,,,,item_id,item_name,amount,status] = params; orderInsertCount++; if (orders.has(id)) { const error = new Error('Duplicate entry for PRIMARY'); error.code = 'ER_DUP_ENTRY'; error.errno = 1062; throw error; } orders.set(id,{id,user_id,item_id,item_name,amount,status}); return { affectedRows:1,changes:1,rowCount:1 }; }
    if (sql.includes('INSERT INTO tickets')) { const [id,user_id,subject,type,description] = params; tickets.set(id,{id,user_id,subject,type,description,status:'investigating'}); return { affectedRows:1,changes:1,rowCount:1 }; }
    if (sql.includes('INSERT INTO telegram_link_codes')) { const [hash,user_id,expires_at]=params; codes.set(String(hash),{code_hash:String(hash),user_id:String(user_id),expires_at,used_at:false}); }
    if (sql.includes('UPDATE telegram_link_codes SET used_at') && sql.includes('WHERE user_id=?')) { for(const row of codes.values()) if(row.user_id===String(params[0])&&!row.used_at) row.used_at=true; }
    else if (sql.includes('UPDATE telegram_link_codes SET used_at')) { const row=codes.get(String(params[0])); if(row) row.used_at=true; }
    if (sql.includes('DELETE FROM telegram_bot_links WHERE user_id=? OR chat_id=?')) { for(const [chat,user] of links) if(user===params[0]||chat===params[1]) links.delete(chat); }
    if (sql.includes('INSERT INTO telegram_bot_links')) { links.set(String(params[0]),String(params[1])); }
    return { affectedRows:1,changes:1,rowCount:1 };
  },
  async get(sql, params = []) {
    if (sql.includes('FROM telegram_link_codes')) { const row=codes.get(String(params[0])); return row&&!row.used_at?{code_hash:row.code_hash,user_id:row.user_id}:null; }
    if (sql.includes('FROM telegram_bot_links') && sql.includes('JOIN users')) { const userId=links.get(String(params[0])); return userId?{id:userId,username:'tester',email:'tester@example.test',role:'user',status:'active'}:null; }
    if (sql.includes('SELECT id,name,price,status,access_level FROM packs')) return String(params[0])==='pack-1'?{id:'pack-1',name:'پک آزمایشی',price:199000,status:'published',access_level:'public'}:null;
    if (sql.includes('SELECT id,item_name,amount FROM orders')) return orders.get(String(params[0]))||null;
    if (sql.includes('COUNT(*) count FROM orders')) return {count:orders.size};
    if (sql.includes('COUNT(*) count FROM tickets')) return {count:tickets.size};
    if (sql.includes('SELECT chat_id FROM telegram_bot_links WHERE user_id=?')) { for (const [chat,user] of links) if (user===String(params[0])) return {chat_id:chat}; return null; }
    if (sql.includes('FROM telegram_bot_actions')) return actions.get(String(params[0]))||null;
    return null;
  },
  async all(sql, params = []) {
    if (sql.includes('FROM games')) return [{id:'game-1',name:'بازی آزمایشی',console:'PS5',platform:'PS5'}];
    if (sql.includes('FROM packs') && sql.includes("status='published'")) return [{id:'pack-1',name:'پک آزمایشی',price:199000,old_price:250000}];
    if (sql.includes("u.role='admin'")) return [];
    if (sql.includes('FROM orders WHERE user_id=?')) return [...orders.values()].filter(o=>o.user_id===params[0]);
    return [];
  },
  async transaction(fn) { return fn({run:(sql,p=[])=>db.run(sql,p),get:(sql,p=[])=>db.get(sql,p),all:(sql,p=[])=>db.all(sql,p)}); }
};
const requireAuth = (req,res,next) => { req.user={id:'user-1',username:'tester',email:'tester@example.test',role:'user',status:'active'}; return next(); };
const { setupTelegramBot } = await import('../telegram-bot.js');
const bot = await setupTelegramBot(app,{db,requireAuth,startPaymentForUser:async(_user,orderId)=>({status:200,body:{payment_url:`https://pay.example.test/${orderId}`}})});
assert.equal(typeof bot.notifyUser,'function');
assert.ok(routes.has('POST /api/telegram/webhook'));
assert.ok(routes.has('POST /api/telegram/link-code'));

async function deliver(update, secret='a'.repeat(40)) {
  const handlers=routes.get('POST /api/telegram/webhook');
  const req={body:update,headers:{'x-telegram-bot-api-secret-token':secret},get(name){return this.headers[name.toLowerCase()];}};
  let status=0, body=null;
  const res={status(code){status=code;return this;},json(data){body=data;return this;}};
  await handlers[0](req,res);
  return {status,body};
}
assert.equal((await deliver({update_id:1,message:{text:'/start',chat:{id:10,type:'private'},from:{id:10}}})).status,200);
assert.ok(outbound.some(x=>x.url.endsWith('/sendMessage')&&x.body.chat_id==='10'&&x.body.text.includes('GALAXY STUDIO')));
assert.equal((await deliver({update_id:2,message:{text:'/games',chat:{id:10,type:'private'},from:{id:10}}})).status,200);
assert.ok(outbound.some(x=>x.url.endsWith('/sendMessage')&&x.body.text.includes('بازی آزمایشی')));
assert.equal((await deliver({update_id:3,message:{text:'/start',chat:{id:10,type:'private'},from:{id:10}}},'bad')).status,404);
assert.equal((await deliver({update_id:4,message:{text:'/start',chat:{id:10,type:'group'},from:{id:11}}})).body.ignored,true);
const linkHandlers=routes.get('POST /api/telegram/link-code');
let linkResponse=null;
const linkReq={headers:{authorization:'Bearer fake'},user:null};
const linkRes={status(){return this;},json(value){linkResponse=value;return this;}};
await linkHandlers[0](linkReq,linkRes,()=>{});
await linkHandlers[1](linkReq,linkRes);
assert.ok(linkResponse?.code && linkResponse.expires_in_seconds===600,'authenticated profile endpoint issues a time-limited linking code');
const code=linkResponse.code;
assert.equal((await deliver({update_id:5,message:{text:`/link ${code}`,chat:{id:10,type:'private'},from:{id:10}}})).status,200);
assert.equal(links.get('10'),'user-1');
await deliver({update_id:6,message:{text:'/buy pack-1',chat:{id:10,type:'private'},from:{id:10}}});
assert.equal(orders.size,1,'buy creates one pending order');
assert.equal(orderInsertCount,1,'buy update inserts the order row exactly once');
assert.equal([...orders.values()][0].user_id,'user-1');
assert.ok(outbound.some(x=>x.url.endsWith('/sendMessage')&&x.body.text.includes('https://pay.example.test/')));
await deliver({update_id:6,message:{text:'/buy pack-1',chat:{id:10,type:'private'},from:{id:10}}});
assert.equal(orders.size,1,'replayed update does not create duplicate order');
await deliver({update_id:7,message:{text:'/newticket ورود | مشکل ورود به سایت',chat:{id:10,type:'private'},from:{id:10}}});
assert.equal(tickets.size,1,'ticket command creates ticket');
assert.equal((await bot.notifyUser('user-1','test notification')),true);
assert.ok(outbound.some(x=>x.url.endsWith('/sendMessage')&&x.body.text==='test notification'));
console.log('Telegram bot tests passed: webhook secret, private-chat enforcement, commands, one-time account linking, idempotent order creation, ticket creation, and notifications.');
