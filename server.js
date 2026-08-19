const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const url = require('url');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const UPLOADS = path.join(PUBLIC, 'uploads');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const ADMIN_USER = process.env.ADMIN_USER || 'TM_dark7';
const ADMIN_PASS = process.env.ADMIN_PASS || 'HASTED12345@';
const ORDER_STATUSES = ['تم استلام الطلب','قيد التنفيذ','جاري التوصيل','تم التنفيذ'];

for (const d of [PUBLIC, DATA_DIR, UPLOADS]) fs.mkdirSync(d, { recursive: true });
for (const f of [PRODUCTS_FILE, ORDERS_FILE]) if (!fs.existsSync(f)) fs.writeFileSync(f, '[]', 'utf8');

function readJson(file, fallback=[]) { try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return fallback; } }
function writeJson(file, data) { fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8'); }
function send(res, code, body, type='application/json; charset=utf-8') { res.writeHead(code, {'Content-Type':type,'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}); res.end(type.startsWith('application/json') ? JSON.stringify(body) : body); }
function parseBody(req) { return new Promise((resolve,reject)=>{ let b=''; req.on('data',c=>{b+=c; if(b.length>15e6) req.destroy();}); req.on('end',()=>{ try{resolve(b?JSON.parse(b):{});}catch(e){reject(e);} }); req.on('error',reject); }); }
function safeName(name){ return String(name||'file').replace(/[^a-zA-Z0-9._-]/g,'_'); }
function auth(req){ return req.headers['x-admin-user']===ADMIN_USER && req.headers['x-admin-pass']===ADMIN_PASS; }
function mime(file){ const ext=path.extname(file).toLowerCase(); return ({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon'})[ext] || 'application/octet-stream'; }

function serveStatic(req,res,pathname){
  let p = pathname === '/' ? '/index.html' : pathname;
  if (p === '/admin') p='/admin.html';
  const file = path.normalize(path.join(PUBLIC,p));
  if (!file.startsWith(PUBLIC)) return send(res,403,{error:'forbidden'});
  fs.readFile(file,(err,data)=>{ if(err) return send(res,404,{error:'not found'}); res.writeHead(200,{'Content-Type':mime(file)}); res.end(data); });
}

const server=http.createServer(async (req,res)=>{
  const parsed=url.parse(req.url,true); const pathname=parsed.pathname;
  try{
    if(req.method==='GET' && pathname==='/api/products') return send(res,200,readJson(PRODUCTS_FILE));
    if(req.method==='GET' && pathname==='/api/orders') { if(!auth(req)) return send(res,401,{error:'unauthorized'}); return send(res,200,readJson(ORDERS_FILE)); }
    if(req.method==='GET' && pathname.startsWith('/api/orders/track/')) {
      const code=decodeURIComponent(pathname.split('/').pop()).toUpperCase();
      const order=readJson(ORDERS_FILE).find(o=>String(o.trackingCode||'').toUpperCase()===code);
      if(!order) return send(res,404,{error:'رقم التتبع غير صحيح'});
      return send(res,200,{id:String(order.id).slice(-6),trackingCode:order.trackingCode,status:order.status||'تم استلام الطلب',createdAt:order.createdAt,total:Number(order.total||0)});
    }
    if(req.method==='POST' && pathname==='/api/login') { const b=await parseBody(req); if(b.username===ADMIN_USER && b.password===ADMIN_PASS) return send(res,200,{ok:true}); return send(res,401,{ok:false,error:'بيانات الدخول غير صحيحة'}); }
    if(req.method==='POST' && pathname==='/api/orders') { const b=await parseBody(req); const orders=readJson(ORDERS_FILE); const order={id:Date.now(),trackingCode:'NSQ-'+crypto.randomBytes(3).toString('hex').toUpperCase(),createdAt:new Date().toISOString(),customer:b.customer||{},items:b.items||[],total:Number(b.total||0),status:'تم استلام الطلب'}; orders.unshift(order); writeJson(ORDERS_FILE,orders); return send(res,201,order); }
    if(req.method==='PUT' && pathname.startsWith('/api/orders/') && pathname.endsWith('/status')) {
      if(!auth(req)) return send(res,401,{error:'unauthorized'});
      const id=Number(pathname.split('/').slice(-2,-1)[0]); const b=await parseBody(req);
      if(!ORDER_STATUSES.includes(b.status)) return send(res,400,{error:'حالة الطلب غير صحيحة'});
      const orders=readJson(ORDERS_FILE); const order=orders.find(x=>x.id===id); if(!order) return send(res,404,{error:'الطلب غير موجود'});
      order.status=b.status; order.updatedAt=new Date().toISOString(); writeJson(ORDERS_FILE,orders); return send(res,200,order);
    }
    if(req.method==='POST' && pathname==='/api/upload') {
      if(!auth(req)) return send(res,401,{error:'unauthorized'});
      const b=await parseBody(req); if(!Array.isArray(b.files)) return send(res,400,{error:'files required'});
      const out=[];
      for(const item of b.files.slice(0,8)){
        if(!item.data || !String(item.data).startsWith('data:image/')) continue;
        const m=String(item.data).match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i); if(!m) continue;
        const ext=m[1].toLowerCase()==='jpeg'?'jpg':m[1].toLowerCase(); const name=Date.now()+'-'+crypto.randomBytes(4).toString('hex')+'.'+ext; fs.writeFileSync(path.join(UPLOADS,name),Buffer.from(m[2],'base64')); out.push('/uploads/'+name);
      }
      return send(res,200,{files:out});
    }
    if(req.method==='POST' && pathname==='/api/products') {
      if(!auth(req)) return send(res,401,{error:'unauthorized'}); const b=await parseBody(req); const products=readJson(PRODUCTS_FILE);
      const p={id:Date.now(),name:String(b.name||'منتج جديد'),description:String(b.description||''),price:Number(b.price||0),stock:Number(b.stock||0),images:Array.isArray(b.images)?b.images.slice(0,8):[]}; p.image=p.images[0]||''; products.unshift(p); writeJson(PRODUCTS_FILE,products); return send(res,201,p);
    }
    if(req.method==='PUT' && pathname.startsWith('/api/products/')) {
      if(!auth(req)) return send(res,401,{error:'unauthorized'}); const id=Number(pathname.split('/').pop()); const b=await parseBody(req); const products=readJson(PRODUCTS_FILE); const p=products.find(x=>x.id===id); if(!p) return send(res,404,{error:'not found'});
      Object.assign(p,{name:String(b.name??p.name),description:String(b.description??p.description),price:Number(b.price??p.price),stock:Number(b.stock??p.stock)}); if(Array.isArray(b.images)) p.images=b.images.slice(0,8); p.image=p.images?.[0]||p.image||''; writeJson(PRODUCTS_FILE,products); return send(res,200,p);
    }
    if(req.method==='DELETE' && pathname.startsWith('/api/products/')) { if(!auth(req)) return send(res,401,{error:'unauthorized'}); const id=Number(pathname.split('/').pop()); let products=readJson(PRODUCTS_FILE); products=products.filter(x=>x.id!==id); writeJson(PRODUCTS_FILE,products); return send(res,200,{ok:true}); }
    if(req.method==='GET') return serveStatic(req,res,pathname);
    send(res,405,{error:'method not allowed'});
  }catch(e){ console.error(e); send(res,500,{error:'server error'}); }
});

server.listen(PORT,()=>console.log(`نسق يعمل على http://localhost:${PORT} | الإدارة: http://localhost:${PORT}/admin`));
