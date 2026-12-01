const express=require('express'),crypto=require('crypto'),path=require('path'),fs=require('fs');
const Database=require('better-sqlite3'),multer=require('multer'),nodemailer=require('nodemailer');
const E=process.env,PORT=E.PORT||3000,SITE=E.SITE_URL||'http://localhost:'+PORT,TO=E.ORDER_EMAIL||'Dilwerrekani3@gmail.com';
if(!E.ADMIN_PASSWORD||!E.SESSION_SECRET){console.error('Set ADMIN_PASSWORD and SESSION_SECRET in .env');process.exit(1)}
const DATA=E.DATA_DIR||path.join(__dirname,'data'),UP=path.join(DATA,'uploads');fs.mkdirSync(UP,{recursive:true});
const db=new Database(path.join(DATA,'shop.db'));db.pragma('journal_mode=WAL');
db.exec(`CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT,category TEXT DEFAULT 'clothing',description TEXT DEFAULT '',price REAL DEFAULT 0,sizes TEXT DEFAULT '[]',colors TEXT DEFAULT '[]',images TEXT DEFAULT '[]',available INT DEFAULT 1,featured INT DEFAULT 0,popular INT DEFAULT 0,is_new INT DEFAULT 1,collection_id INT,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS collections(id INTEGER PRIMARY KEY,name TEXT,description TEXT DEFAULT '',image TEXT DEFAULT '',sort INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS banners(id INTEGER PRIMARY KEY,title TEXT,subtitle TEXT DEFAULT '',image TEXT DEFAULT '',link TEXT DEFAULT '#/shop/all',active INT DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,number TEXT UNIQUE,idem TEXT UNIQUE,name TEXT,phone TEXT,address TEXT,city TEXT,items TEXT,total REAL,status TEXT DEFAULT 'New',email_sent INT DEFAULT 0,created TEXT DEFAULT CURRENT_TIMESTAMP)`);
for(const c of['garment_type TEXT DEFAULT ""','size_chart TEXT DEFAULT ""','model_url TEXT DEFAULT ""','tex_front TEXT DEFAULT ""','tex_back TEXT DEFAULT ""','tex_side TEXT DEFAULT ""'])try{db.exec('ALTER TABLE products ADD COLUMN '+c)}catch{}
if(!db.prepare('SELECT 1 FROM products').get()){const i=db.prepare('INSERT INTO products(name,category,description,price,sizes,colors,featured,popular) VALUES(?,?,?,?,?,?,1,1)');
i.run('Oversized Tee','clothing','Heavyweight cotton, relaxed fit.',49,'["S","M","L","XL"]','["White","Black"]');
i.run('Wide Denim','clothing','Washed wide-leg denim.',89,'["30","32","34","36"]','["Washed Blue"]');
db.prepare("UPDATE products SET garment_type='top',size_chart=? WHERE name='Oversized Tee'").run('Size,Chest (cm),Length (cm)\nS,112,68\nM,116,70\nL,120,72\nXL,124,74');
i.run('Court Low','shoes','Minimal leather sneaker.',149,'["40","41","42","43","44","45"]','["Black","White"]');
db.prepare("INSERT INTO products(name,category,description,price,sizes,colors,images,garment_type,size_chart,tex_front,tex_back,tex_side,featured,popular) VALUES('Gauze Camp Shirt','clothing','Sample product: replace the size chart with your real measurements.',79,?,?,?,'top',?,'/demo/tex-front.png','/demo/tex-back.png','/demo/tex-side.png',1,1)").run('["S","M","L","XL"]','["Cream"]','["/demo/gauze-front.jpg","/demo/gauze-back.jpg","/demo/gauze-side.jpg"]','Size,Chest (cm),Length (cm)\nS,112,68\nM,116,70\nL,120,72\nXL,124,74');
db.prepare("INSERT INTO banners(title,subtitle) VALUES('NEW SEASON','Upload your first banner image in the admin')").run()}
const J=r=>r&&{...r,sizes:JSON.parse(r.sizes),colors:JSON.parse(r.colors),images:JSON.parse(r.images)};
const app=express();app.disable('x-powered-by');app.use(express.json({limit:'200kb'}));
app.use((q,s,n)=>{s.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin'});n()});
app.use('/uploads',express.static(UP,{maxAge:'30d'}));app.use(express.static(path.join(__dirname,'public')));
// ---- auth (signed, httpOnly cookie)
const sig=v=>crypto.createHmac('sha256',E.SESSION_SECRET).update(v).digest('hex');
const sha=s=>crypto.createHash('sha256').update(String(s)).digest();
const cookie=q=>Object.fromEntries((q.headers.cookie||'').split(';').map(c=>c.trim().split('=')).filter(c=>c[0]));
const admin=(q,s,n)=>{const[v,g]=(cookie(q).adm||'').split('.');if(v&&g&&+v>Date.now()&&sig(v)===g)return n();s.status(401).json({error:'Unauthorized'})};
const tries={};
app.post('/api/admin/login',(q,s)=>{const t=tries[q.ip]=(tries[q.ip]||[]).filter(x=>x>Date.now()-9e5);if(t.length>=8)return s.status(429).json({error:'Too many attempts, try later'});
if(!crypto.timingSafeEqual(sha(q.body.password),sha(E.ADMIN_PASSWORD))){t.push(Date.now());return s.status(401).json({error:'Wrong password'})}
const v=String(Date.now()+12*36e5);s.cookie('adm',v+'.'+sig(v),{httpOnly:true,sameSite:'strict',secure:q.secure,maxAge:12*36e5});s.json({ok:1})});
app.post('/api/admin/logout',(q,s)=>{s.clearCookie('adm');s.json({ok:1})});
app.get('/api/admin/me',admin,(q,s)=>s.json({ok:1}));
// ---- public API
app.get('/api/home',(q,s)=>{const P=w=>db.prepare(`SELECT * FROM products WHERE ${w} ORDER BY id DESC LIMIT 8`).all().map(J);
s.json({banners:db.prepare('SELECT * FROM banners WHERE active=1').all(),collections:db.prepare('SELECT * FROM collections ORDER BY sort,id DESC').all(),featured:P('featured=1'),newArrivals:P('is_new=1'),popular:P('popular=1')})});
app.get('/api/collections',(q,s)=>s.json(db.prepare('SELECT * FROM collections ORDER BY sort,id DESC').all()));
app.get('/api/products',(q,s)=>{const w=[],a=[],{category,q:t,collection,isnew}=q.query;
if(category&&category!=='all'){w.push('category=?');a.push(category)}if(collection){w.push('collection_id=?');a.push(+collection)}if(isnew)w.push('is_new=1');
if(t){w.push('(name LIKE ? OR description LIKE ?)');a.push(`%${t}%`,`%${t}%`)}
s.json(db.prepare(`SELECT * FROM products ${w.length?'WHERE '+w.join(' AND '):''} ORDER BY id DESC`).all(...a).map(J))});
app.get('/api/products/:id',(q,s)=>{const p=J(db.prepare('SELECT * FROM products WHERE id=?').get(+q.params.id));p?s.json(p):s.status(404).json({error:'Not found'})});
// ---- orders
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mailer=E.SMTP_HOST&&nodemailer.createTransport({host:E.SMTP_HOST,port:+E.SMTP_PORT||465,secure:(+E.SMTP_PORT||465)===465,auth:{user:E.SMTP_USER,pass:E.SMTP_PASS}});
async function sendMail(o){if(!mailer)throw new Error('SMTP not configured');const items=JSON.parse(o.items);
const rows=items.map(i=>`<tr><td>${i.image?`<img src="${esc(SITE+i.image)}" width="70">`:''}</td><td><a href="${esc(SITE)}/#/p/${i.id}">${esc(i.name)}</a></td><td>${esc(i.size)}</td><td>${esc(i.color)}</td><td>${i.qty}</td><td>$${i.price.toFixed(2)}</td></tr>`).join('');
await mailer.sendMail({from:`"mlionershow" <${E.SMTP_USER}>`,to:TO,subject:'NEW ORDER — MLIONERSHOW',html:`<h2>Order ${esc(o.number)}</h2><p>${esc(o.created)} (UTC)</p>
<p><b>${esc(o.name)}</b><br>Phone: ${esc(o.phone)}<br>${esc(o.address)}, ${esc(o.city)}</p>
<table cellpadding="6" border="1" style="border-collapse:collapse"><tr><th></th><th>Product</th><th>Size</th><th>Color</th><th>Qty</th><th>Price</th></tr>${rows}</table><h3>Total: $${o.total.toFixed(2)}</h3>`});
db.prepare('UPDATE orders SET email_sent=1 WHERE id=?').run(o.id)}
app.post('/api/orders',async(q,s)=>{try{const b=q.body||{},c=k=>String(b[k]||'').trim().slice(0,300);
if(!c('name')||!c('phone')||!c('address')||!c('city')||!b.key||!Array.isArray(b.items)||!b.items.length||b.items.length>50)return s.status(400).json({error:'Please fill in all fields.'});
const dup=db.prepare('SELECT number FROM orders WHERE idem=?').get(String(b.key));if(dup)return s.json({ok:1,number:dup.number});
const items=[];for(const i of b.items){const p=J(db.prepare('SELECT * FROM products WHERE id=?').get(+i.id)),qty=Math.min(20,Math.max(1,+i.qty|0));
if(!p||!p.available)return s.status(400).json({error:`"${p?p.name:'An item'}" is no longer available.`});
if(!p.sizes.includes(i.size)||!p.colors.includes(i.color))return s.status(400).json({error:`Choose a valid size and color for ${p.name}.`});
items.push({id:p.id,name:p.name,size:i.size,color:i.color,qty,price:p.price,image:p.images[0]||''})}
const total=items.reduce((t,i)=>t+i.price*i.qty,0),number='ML-'+new Date().toISOString().slice(2,10).replace(/-/g,'')+'-'+crypto.randomInt(1000,9999);
const r=db.prepare('INSERT INTO orders(number,idem,name,phone,address,city,items,total) VALUES(?,?,?,?,?,?,?,?)').run(number,String(b.key),c('name'),c('phone'),c('address'),c('city'),JSON.stringify(items),total);
const o=db.prepare('SELECT * FROM orders WHERE id=?').get(r.lastInsertRowid);
sendMail(o).catch(e=>console.error('Order email failed (use Resend in admin):',e.message));
s.json({ok:1,number})}catch(e){console.error(e);s.status(500).json({error:'Something went wrong. Please try again.'})}});
// ---- admin API
const T={products:['name','category','description','price','sizes','colors','images','available','featured','popular','is_new','collection_id','garment_type','size_chart','model_url','tex_front','tex_back','tex_side'],collections:['name','description','image','sort'],banners:['title','subtitle','image','link','active']};
const val=(k,v)=>['sizes','colors','images'].includes(k)?JSON.stringify(v||[]):(v===''?null:v);
for(const t in T){app.get(`/api/admin/${t}`,admin,(q,s)=>s.json(db.prepare(`SELECT * FROM ${t} ORDER BY id DESC`).all().map(t==='products'?J:x=>x)));
app.post(`/api/admin/${t}`,admin,(q,s)=>{const f=T[t].filter(k=>k in q.body);const r=db.prepare(`INSERT INTO ${t}(${f.join()}) VALUES(${f.map(()=>'?').join()})`).run(...f.map(k=>val(k,q.body[k])));s.json({id:r.lastInsertRowid})});
app.put(`/api/admin/${t}/:id`,admin,(q,s)=>{const f=T[t].filter(k=>k in q.body);if(f.length)db.prepare(`UPDATE ${t} SET ${f.map(k=>k+'=?').join()} WHERE id=?`).run(...f.map(k=>val(k,q.body[k])),+q.params.id);s.json({ok:1})});
app.delete(`/api/admin/${t}/:id`,admin,(q,s)=>{db.prepare(`DELETE FROM ${t} WHERE id=?`).run(+q.params.id);s.json({ok:1})})}
app.get('/api/admin/orders',admin,(q,s)=>s.json(db.prepare('SELECT * FROM orders ORDER BY id DESC').all().map(o=>({...o,items:JSON.parse(o.items)}))));
app.put('/api/admin/orders/:id',admin,(q,s)=>{if(!['New','Confirmed','Preparing','Shipped','Delivered','Cancelled'].includes(q.body.status))return s.status(400).json({error:'Bad status'});db.prepare('UPDATE orders SET status=? WHERE id=?').run(q.body.status,+q.params.id);s.json({ok:1})});
app.post('/api/admin/orders/:id/resend',admin,async(q,s)=>{try{await sendMail(db.prepare('SELECT * FROM orders WHERE id=?').get(+q.params.id));s.json({ok:1})}catch(e){s.status(500).json({error:e.message})}});
const up=multer({storage:multer.diskStorage({destination:UP,filename:(q,f,cb)=>cb(null,crypto.randomBytes(8).toString('hex')+path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g,''))}),limits:{fileSize:25e6},fileFilter:(q,f,cb)=>cb(null,/^image\/(jpeg|png|webp|gif)$/.test(f.mimetype)||/\.glb$/i.test(f.originalname))});
app.post('/api/admin/upload',admin,up.single('file'),(q,s)=>q.file?s.json({url:'/uploads/'+q.file.filename}):s.status(400).json({error:'Upload a JPG, PNG, WebP or GLB under 25MB'}));
app.listen(PORT,()=>console.log('mlionershow on '+SITE));
