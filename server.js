const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
// Render runs behind a trusted reverse proxy; use its client IP for rate limiting.
app.set('trust proxy', 1);
const port = Number(process.env.PORT || 3000);
const dataDir = process.env.DATA_DIR || (process.env.NODE_ENV === 'production' ? '/tmp/robby-son-data' : path.join(__dirname, 'data'));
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
);
CREATE TABLE IF NOT EXISTS admin_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 order_id INTEGER NOT NULL,
 action TEXT NOT NULL,
 details TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);`);
function addColumn(name, definition) {
 const columns = db.prepare('PRAGMA table_info(orders)').all();
 if (!columns.some(column => column.name === name)) db.exec('ALTER TABLE orders ADD COLUMN ' + name + ' ' + definition);
}
addColumn('payment_verified', 'INTEGER NOT NULL DEFAULT 0');
addColumn('payment_verified_at', 'TEXT');
addColumn('suspicious', 'INTEGER NOT NULL DEFAULT 0');
addColumn('suspicious_reason', "TEXT NOT NULL DEFAULT ''");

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
app.get('/api/config', (_req,res) => {
 const paymentNumber = String(process.env.POCHI_PAYMENT_NUMBER || '').trim();
 res.set('Cache-Control','no-store');
 res.json({ configured: Boolean(paymentNumber), paymentNumber: paymentNumber || null, pricePer100: 50, currency: 'KSh' });
});
app.post('/api/orders', (req,res) => {
 const {name,email,platform,service,profile,quantity,paymentCode=''} = req.body || {};
 if (![name,email,platform,service,profile].every(v => typeof v === 'string' && v.trim()) ||
     typeof paymentCode !== 'string' || !/^[A-Za-z0-9]{6,30}$/.test(paymentCode.trim()) || !/^\S+@\S+\.\S+$/.test(email) || !services[platform]?.includes(service) ||
     !Number.isInteger(quantity) || quantity < 100 || quantity > 100000 ||
     name.length > 80 || email.length > 120 || profile.length > 300 || paymentCode.length > 30) {
   return res.status(400).json({error:'Please check your details. Minimum quantity is 100.'});
 }
 const cleanEmail = email.trim().toLowerCase();
 const cleanProfile = profile.trim();
 const cleanCode = paymentCode.trim().toUpperCase();
 let profileUrl;
 try { profileUrl = new URL(cleanProfile); } catch (_) {
   return res.status(400).json({error:'Enter a valid public profile or post URL beginning with https:// or http://.'});
 }
 if (!['https:','http:'].includes(profileUrl.protocol) || !profileUrl.hostname || profileUrl.username || profileUrl.password) {
   return res.status(400).json({error:'Enter a valid public profile or post URL beginning with https:// or http://.'});
 }
 const amount = Math.ceil(quantity / 100) * 50;
 const duplicate = db.prepare("SELECT id FROM orders WHERE email=? AND profile=? AND created_at >= datetime('now','-1 day') LIMIT 1").get(cleanEmail,cleanProfile);
 const repeatedCode = cleanCode ? db.prepare('SELECT id FROM orders WHERE UPPER(payment_code)=? LIMIT 1').get(cleanCode) : null;
 const reasons = [];
 if (quantity >= 50000) reasons.push('High quantity requires manual review');
 if (duplicate) reasons.push('Similar order from this email and profile within 24 hours');
 if (repeatedCode) reasons.push('M-Pesa transaction code has already been used');
 const result = db.prepare('INSERT INTO orders (name,email,platform,service,profile,quantity,amount,payment_code,suspicious,suspicious_reason) VALUES (?,?,?,?,?,?,?,?,?,?)')
   .run(name.trim(),cleanEmail,platform,service,cleanProfile,quantity,amount,cleanCode,reasons.length ? 1 : 0,reasons.join('; '));
 res.status(201).json({ok:true,orderId:result.lastInsertRowid,amount,status:'Payment submitted — awaiting manual verification'});
});

// Public order tracking requires both the order number and the checkout email.
app.get('/api/track', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false }), (req,res) => {
 const orderId = Number(req.query.order);
 const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
 if (!Number.isSafeInteger(orderId) || orderId < 1 || !/^\S+@\S+\.\S+$/.test(email)) {
   return res.status(400).json({error:'Enter a valid order number and checkout email.'});
 }
 const order = db.prepare('SELECT id,email,platform,service,quantity,amount,status,created_at FROM orders WHERE id=? AND email=?').get(orderId,email);
 if (!order) return res.status(404).json({error:'We could not find an order matching those details. Check the order number and email.'});
 res.set('Cache-Control','no-store');
 res.json({orderNumber:order.id,platform:order.platform,service:order.service,quantity:order.quantity,amount:order.amount,status:order.status,createdAt:order.created_at});
});

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
function sessionSignature(password, key, issuedAt) {
 return crypto.createHmac('sha256', key).update(password + ':' + issuedAt).digest('hex');
}
function adminValid(req) {
 const password = process.env.ADMIN_PASSWORD;
 const key = process.env.ADMIN_SESSION_SECRET;
 if (!password || !key) return false;
 const parts = String(req.get('x-admin-token') || '').split('.');
 if (parts.length !== 2 || !/^\d{13}$/.test(parts[0]) || !/^[a-f0-9]{64}$/.test(parts[1])) return false;
 const age = Date.now() - Number(parts[0]);
 if (!Number.isFinite(age) || age < 0 || age > SESSION_TTL_MS) return false;
 const expected = sessionSignature(password,key,parts[0]);
 const actualBuffer = Buffer.from(parts[1], 'hex');
 const expectedBuffer = Buffer.from(expected, 'hex');
 return actualBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(actualBuffer,expectedBuffer);
}
const adminApiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api/admin', adminApiLimiter);
app.post('/api/admin/login', rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-7',legacyHeaders:false}), (req,res) => {
 const supplied = Buffer.from(String(req.body?.password || ''));
 const configured = process.env.ADMIN_PASSWORD;
 const key = process.env.ADMIN_SESSION_SECRET;
 if (!configured || !key) return res.status(503).json({error:'Admin access is not configured yet.'});
 const expected = Buffer.from(configured);
 if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied,expected)) return res.status(401).json({error:'Incorrect password.'});
 const issuedAt = String(Date.now());
 res.json({token:issuedAt + '.' + sessionSignature(configured,key,issuedAt),expiresIn:SESSION_TTL_MS});
});
function requireAdmin(req,res,next) {
 if (!adminValid(req)) return res.status(401).json({error:'Unauthorized or session expired. Please sign in again.'});
 next();
}
app.get('/api/admin/orders',requireAdmin,(req,res) => {
 const limit = Math.min(500,Math.max(1,Number(req.query.limit) || 300));
 res.json(db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT ?').all(limit));
});
app.get('/api/admin/summary',requireAdmin,(_req,res) => {
 const totals = db.prepare(`SELECT COUNT(*) AS total,
 SUM(CASE WHEN status='Pending payment' THEN 1 ELSE 0 END) AS pending,
 SUM(CASE WHEN status='In progress' THEN 1 ELSE 0 END) AS in_progress,
 SUM(CASE WHEN status='Completed' THEN 1 ELSE 0 END) AS completed,
 SUM(CASE WHEN suspicious=1 THEN 1 ELSE 0 END) AS flagged,
 SUM(CASE WHEN payment_verified=1 THEN amount ELSE 0 END) AS verified_revenue,
 SUM(CASE WHEN payment_verified=1 AND date(created_at,'+3 hours')=date('now','+3 hours') THEN amount ELSE 0 END) AS today_revenue,
 SUM(CASE WHEN payment_verified=1 AND strftime('%Y-%m',created_at,'+3 hours')=strftime('%Y-%m','now','+3 hours') THEN amount ELSE 0 END) AS month_revenue
 FROM orders`).get();
 const latest = db.prepare('SELECT COALESCE(MAX(id),0) AS latest_order_id FROM orders').get();
 res.json({...totals,...latest});
});
app.get('/api/admin/customers',requireAdmin,(_req,res) => {
 const customers = db.prepare(`SELECT email, MAX(name) AS name, COUNT(*) AS orders,
 SUM(CASE WHEN payment_verified=1 THEN amount ELSE 0 END) AS verified_spend,
 MAX(created_at) AS last_order
 FROM orders GROUP BY email ORDER BY last_order DESC LIMIT 300`).all();
 res.json(customers);
});
app.patch('/api/admin/orders/:id',requireAdmin,(req,res) => {
 const allowed=['Pending payment','Payment received','In progress','Completed','Rejected'];
 const id=Number(req.params.id);
 if (!Number.isSafeInteger(id) || id<1) return res.status(400).json({error:'Invalid order ID.'});
 if (!allowed.includes(req.body?.status)) return res.status(400).json({error:'Invalid status.'});
 const order=db.prepare('SELECT id,payment_verified,status FROM orders WHERE id=?').get(id);
 if (!order) return res.status(404).json({error:'Order not found.'});
 if (['Payment received','In progress','Completed'].includes(req.body.status) && !order.payment_verified) return res.status(409).json({error:'Verify the M-Pesa payment first before marking this order as received, in progress, or completed.'});
 db.prepare('UPDATE orders SET status=? WHERE id=?').run(req.body.status,id);
 db.prepare('INSERT INTO admin_audit (order_id,action,details) VALUES (?,?,?)').run(id,'status_changed',req.body.status);
 res.json({ok:true});
});
app.post('/api/admin/orders/:id/verify-payment',requireAdmin,(req,res) => {
 const id=Number(req.params.id);
 if (!Number.isSafeInteger(id) || id<1) return res.status(400).json({error:'Invalid order ID.'});
 const order=db.prepare('SELECT id,payment_code FROM orders WHERE id=?').get(id);
 if (!order) return res.status(404).json({error:'Order not found.'});
 if (!order.payment_code) return res.status(409).json({error:'This order has no M-Pesa transaction code. Confirm payment directly before verifying.'});
 const duplicateCode = db.prepare('SELECT id FROM orders WHERE UPPER(payment_code)=UPPER(?) AND id<>? LIMIT 1').get(order.payment_code,id);
 if (duplicateCode) return res.status(409).json({error:'This M-Pesa transaction code is also attached to another order. Review both orders and confirm the correct payment before proceeding.'});
 db.prepare("UPDATE orders SET payment_verified=1,payment_verified_at=CURRENT_TIMESTAMP,status='Payment received' WHERE id=?").run(id);
 db.prepare('INSERT INTO admin_audit (order_id,action,details) VALUES (?,?,?)').run(id,'payment_verified','Admin manually verified the M-Pesa transaction.');
 res.json({ok:true});
});
app.get('/api/admin/orders/:id/audit',requireAdmin,(req,res) => {
 const id=Number(req.params.id);
 if (!Number.isSafeInteger(id) || id<1) return res.status(400).json({error:'Invalid order ID.'});
 res.json(db.prepare('SELECT action,details,created_at FROM admin_audit WHERE order_id=? ORDER BY id DESC LIMIT 30').all(id));
});
app.get('/health',(_req,res)=>res.json({ok:true}));
app.listen(port,()=>console.log('Robby Son site listening on '+port));
