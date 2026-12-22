const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
const port = Number(process.env.PORT || 3000);
const dataDir = process.env.DATA_DIR || (process.env.NODE_ENV === 'production' ? '/var/data' : path.join(__dirname, 'data'));
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'orders.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL, email TEXT NOT NULL, platform TEXT NOT NULL,
 service TEXT NOT NULL, profile TEXT NOT NULL, quantity INTEGER NOT NULL,
 amount INTEGER NOT NULL, payment_code TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'Pending payment',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`);

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"], fontSrc: ["'self'", "https://fonts.gstatic.com"], imgSrc: ["'self'", "data:"], scriptSrc: ["'self'"] } } }));
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api/orders', rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false }));

const services = {
 'TikTok': ['Followers','Video views','Likes'],
 'Instagram': ['Followers','Reel views','Likes'],
 'Facebook': ['Page followers','Post reach','Post engagement']
};
app.get('/api/config', (_req,res) => res.json({ paymentNumber: process.env.POCHI_PAYMENT_NUMBER || '', paymentName: process.env.POCHI_ACCOUNT_NAME || 'Pochi la Biashara', configured: Boolean(process.env.POCHI_PAYMENT_NUMBER) }));
app.post('/api/orders', (req,res) => {
 const {name,email,platform,service,profile,quantity,paymentCode=''} = req.body || {};
 if (![name,email,platform,service,profile].every(v => typeof v === 'string' && v.trim()) ||
     !/^\S+@\S+\.\S+$/.test(email) || !services[platform]?.includes(service) ||
     !Number.isInteger(quantity) || quantity < 100 || quantity > 100000 ||
     name.length > 80 || email.length > 120 || profile.length > 300 || paymentCode.length > 30) {
   return res.status(400).json({error:'Please check your details. Minimum quantity is 100.'});
 }
 const amount = Math.ceil(quantity / 100) * 50;
 const result = db.prepare('INSERT INTO orders (name,email,platform,service,profile,quantity,amount,payment_code) VALUES (?,?,?,?,?,?,?,?)')
   .run(name.trim(),email.trim().toLowerCase(),platform,service,profile.trim(),quantity,amount,paymentCode.trim());
 res.status(201).json({ok:true,orderId:result.lastInsertRowid,amount,status:'Pending payment review'});
});

function adminValid(req) {
 const secret = process.env.ADMIN_PASSWORD;
 const key = process.env.ADMIN_SESSION_SECRET;
 if (!secret || !key) return false;
 const token = req.get('x-admin-token') || '';
 const expected = crypto.createHmac('sha256', key).update(secret).digest('hex');
 return token.length === expected.length && crypto.timingSafeEqual(Buffer.from(token),Buffer.from(expected));
}
app.post('/api/admin/login', rateLimit({windowMs:15*60*1000,limit:5}), (req,res) => {
 const password = String(req.body?.password || '');
 const secret = process.env.ADMIN_PASSWORD;
 const key = process.env.ADMIN_SESSION_SECRET;
 if (!secret || !key) return res.status(503).json({error:'Admin access is not configured yet.'});
 const a=Buffer.from(password), b=Buffer.from(secret);
 if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) return res.status(401).json({error:'Incorrect password.'});
 res.json({token:crypto.createHmac('sha256',key).update(secret).digest('hex')});
});
app.get('/api/admin/orders',(req,res) => {
 if (!adminValid(req)) return res.status(401).json({error:'Unauthorized'});
 res.json(db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 200').all());
});
app.patch('/api/admin/orders/:id',(req,res) => {
 if (!adminValid(req)) return res.status(401).json({error:'Unauthorized'});
 const allowed=['Payment received','In progress','Completed','Rejected'];
 if (!allowed.includes(req.body?.status)) return res.status(400).json({error:'Invalid status'});
 const result=db.prepare('UPDATE orders SET status=? WHERE id=?').run(req.body.status,Number(req.params.id));
 if (!result.changes) return res.status(404).json({error:'Order not found'});
 res.json({ok:true});
});
app.get('/health',(_req,res)=>res.json({ok:true}));
app.listen(port,()=>console.log(`Robby Son site listening on ${port}`));