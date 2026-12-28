const express = require('express');
const helmet = require('helmet');
const { Pool } = require('pg');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.set('trust proxy', 1);
const port = Number(process.env.PORT || 3000);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required; refusing to start without persistent PostgreSQL storage.');
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
const query = (text, values = []) => pool.query(text, values);
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
function rateLimit({windowMs,limit}) {
 return asyncRoute(async(req,res,next)=>{
  const key=String(req.baseUrl||'')+String(req.path||'')+':'+String(req.ip||req.socket?.remoteAddress||'unknown');
  const r=await query(`INSERT INTO api_rate_limits (rate_key,window_started_at,hits,blocked_until) VALUES ($1,CURRENT_TIMESTAMP,1,NULL)
   ON CONFLICT(rate_key) DO UPDATE SET hits=CASE WHEN api_rate_limits.window_started_at<=CURRENT_TIMESTAMP-($2*INTERVAL '1 millisecond') THEN 1 ELSE api_rate_limits.hits+1 END,
   window_started_at=CASE WHEN api_rate_limits.window_started_at<=CURRENT_TIMESTAMP-($2*INTERVAL '1 millisecond') THEN CURRENT_TIMESTAMP ELSE api_rate_limits.window_started_at END,
   blocked_until=CASE WHEN (CASE WHEN api_rate_limits.window_started_at<=CURRENT_TIMESTAMP-($2*INTERVAL '1 millisecond') THEN 1 ELSE api_rate_limits.hits+1 END)>$3 THEN CURRENT_TIMESTAMP+($2*INTERVAL '1 millisecond') ELSE NULL END RETURNING hits,blocked_until`,[key,windowMs,limit]);
  if(Number(r.rows[0].hits)>limit){res.set('Retry-After',String(Math.max(1,Math.ceil((new Date(r.rows[0].blocked_until||Date.now()+windowMs).getTime()-Date.now())/1000))));return res.status(429).json({error:'Too many requests. Please wait before trying again.'});}
  next();
 });
}
function trackingTokenHash(token){return crypto.createHash('sha256').update(token).digest('hex');}
function newTrackingToken(){return crypto.randomBytes(32).toString('hex');}
function safeTokenMatches(hash,token){return /^[a-f0-9]{64}$/.test(String(token||'')) && crypto.timingSafeEqual(Buffer.from(hash),Buffer.from(trackingTokenHash(token)));}
function base32Decode(value){const a='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,buf=0,out=[];for(const ch of String(value||'').replace(/=+$/,'').toUpperCase()){const v=a.indexOf(ch);if(v<0)throw new Error('Invalid TOTP secret');buf=(buf<<5)|v;bits+=5;if(bits>=8){out.push((buf>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
function validTotp(code){
 const secret=String(process.env.ADMIN_TOTP_SECRET||'').trim();if(!secret||!/^[0-9]{6}$/.test(String(code||'')))return false;
 const key=base32Decode(secret),now=Math.floor(Date.now()/30000);
 for(let d=-1;d<=1;d++){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(now+d));const h=crypto.createHmac('sha1',key).update(b).digest(),o=h[h.length-1]&15;const n=((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3];const expected=String(n%1000000).padStart(6,'0');const x=Buffer.from(expected),y=Buffer.from(String(code));if(x.length===y.length&&crypto.timingSafeEqual(x,y))return true;}
 return false;
}

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"], fontSrc: ["'self'", "https://fonts.gstatic.com"], imgSrc: ["'self'", "data:"], scriptSrc: ["'self'"] } } }));
app.use(express.json({ limit: '20kb' }));
// Prevent browsers and intermediaries from caching API responses containing order or admin data.
app.use('/api', (_req,res,next) => { res.set('Cache-Control','no-store, max-age=0'); next(); });

// Maintenance mode is stored in PostgreSQL so it survives restarts and deploys.
const maintenanceCache = { enabled: false, checkedAt: 0 };
async function readMaintenanceMode(force = false) {
 if (force || Date.now() - maintenanceCache.checkedAt > 1500) {
  const result = await query("SELECT value FROM site_settings WHERE key='maintenance_mode' LIMIT 1");
  maintenanceCache.enabled = result.rows[0]?.value === 'true';
  maintenanceCache.checkedAt = Date.now();
 }
 return maintenanceCache.enabled;
}
async function initializeSiteSettings() {
 // The table is provisioned by the database migration; runtime only needs row-level access.
 await query("INSERT INTO site_settings (key,value) VALUES ('maintenance_mode','false') ON CONFLICT (key) DO NOTHING");
}
app.use(asyncRoute(async (req, res, next) => {
 const pathName = req.path;
 const allowed = pathName === '/admin' || pathName === '/admin/' ||
  pathName === '/admin.js' || pathName === '/admin-install.js' ||
  pathName === '/admin.webmanifest' || pathName === '/styles.css' ||
  pathName.startsWith('/icons/') || pathName === '/health' ||
  pathName.startsWith('/api/admin/') || pathName === '/api/mpesa/callback';
 if (allowed || !(await readMaintenanceMode())) return next();
 res.set('Cache-Control', 'no-store, max-age=0');
 res.set('Retry-After', '300');
 if (pathName.startsWith('/api/')) {
  return res.status(503).json({ maintenance: true, error: 'EFoot KING is temporarily undergoing maintenance. Please try again shortly.' });
 }
 const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#10152a"><title>Maintenance underway | EFoot KING</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#10152a;color:#f5f7ff;font:16px Arial,sans-serif}.panel{max-width:560px;padding:42px 30px;text-align:center;background:#1a2340;border:1px solid #ffffff24;border-radius:22px;box-shadow:0 24px 70px #0005}.mark{display:inline-grid;place-items:center;width:64px;height:64px;border-radius:18px;background:#b8f36b;color:#10152a;font-weight:900;font-size:24px}.eyebrow{margin:25px 0 10px;color:#b8f36b;font-size:12px;font-weight:800;letter-spacing:2px}h1{margin:0 0 14px;font-size:clamp(30px,7vw,42px)}p{color:#c2cbe0;line-height:1.7;margin:0}.dot{display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:#b8f36b}</style></head><body><main class="panel"><div class="mark">EK</div><div class="eyebrow"><span class="dot"></span>MAINTENANCE UNDERWAY</div><h1>We’ll be back shortly.</h1><p>EFoot KING is being updated with improvements and new features. Please check back soon. Thank you for your patience.</p></main></body></html>';
 return res.status(503).type('html').send(html);
}));
app.get(['/admin', '/admin/'], (_req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'public', 'admin.html')); });
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api/orders', rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false }));
// Allow legitimate customers sharing a mobile-carrier or public Wi-Fi IP to place orders.
app.use('/api/preorders', rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: 'draft-7', legacyHeaders: false }));

const services = {
 'TikTok': ['Likes','Followers','Views'],
 'Instagram': ['Likes','Followers','Views'],
 'Facebook': ['Likes','Followers','Views']
};
function validPublicUrl(value) {
 try {
  const parsed = new URL(value);
  return ['https:','http:'].includes(parsed.protocol) && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
 } catch (_) { return false; }
}

app.post('/api/preorders', asyncRoute(async (req,res) => {
 const {name,email,phone,platform,service,profile} = req.body || {};
 const quantity=Number(req.body?.quantity);
 const amount=quantity*50;
 const cleanPhone = typeof phone === 'string' ? phone.trim().replace(/[\s()-]/g,'') : '';
 const phoneDigits = cleanPhone.replace(/^\+?254/, '0');
 if (![name,email,phone,platform,service,profile].every(v => typeof v === 'string' && v.trim()) ||
     !/^0[17][0-9]{8}$/.test(phoneDigits) ||
     !/^\S+@\S+\.\S+$/.test(email.trim()) || !services[platform]?.includes(service) || !Number.isSafeInteger(quantity) || quantity<1 || quantity>200000 || !Number.isSafeInteger(amount) || amount>10000000 ||
     name.trim().length > 80 || email.trim().length > 120 || profile.trim().length > 300 || !validPublicUrl(profile.trim())) {
  return res.status(400).json({error:'Please enter your name, valid email, Kenyan mobile number, platform, service and public post or video link.'});
 }
 const cleanEmail=email.trim().toLowerCase(),trackingToken=newTrackingToken();
 const result=await query("INSERT INTO orders (name,email,phone,platform,service,profile,quantity,amount,payment_code,status,suspicious,suspicious_reason,request_details,details_complete,tracking_token_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'','Awaiting payment',0,'','',TRUE,$9) RETURNING id",[name.trim(),cleanEmail,phoneDigits,platform,service,profile.trim(),quantity,amount,trackingTokenHash(trackingToken)]);
 res.status(201).json({ok:true,orderId:Number(result.rows[0].id),trackingToken,quantity,amount,status:'Awaiting payment'});
}));


function mpesaSettings() {
 const required=['MPESA_CONSUMER_KEY','MPESA_CONSUMER_SECRET','MPESA_PASSKEY','MPESA_BUSINESS_SHORTCODE','MPESA_TILL_NUMBER'];
 const missing=required.filter(key=>!String(process.env[key]||'').trim());
 const base=String(process.env.PUBLIC_BASE_URL||process.env.RENDER_EXTERNAL_URL||'').trim().replace(/\/$/,'');
 if(!base.startsWith('https://')) missing.push('PUBLIC_BASE_URL (HTTPS)');
 return {missing,base,configured:missing.length===0};
}
function normalizeMpesaPhone(value) {
 const digits=String(value||'').replace(/[^0-9]/g,'');
 if(/^0[17][0-9]{8}$/.test(digits)) return '254'+digits.slice(1);
 if(/^254[17][0-9]{8}$/.test(digits)) return digits;
 return '';
}
function mpesaTimestamp() {
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
 return parts.year+parts.month+parts.day+parts.hour+parts.minute+parts.second;
}
async function mpesaQueryStatus(checkoutRequestId) {
 const shortcode=String(process.env.MPESA_BUSINESS_SHORTCODE||'').trim();
 const passkey=String(process.env.MPESA_PASSKEY||'').trim();
 const timestamp=mpesaTimestamp();
 const password=Buffer.from(shortcode+passkey+timestamp).toString('base64');
 const token=await mpesaAccessToken();
 const response=await fetch('https://api.safaricom.co.ke/mpesa/stkpushquery/v1/query',{
  method:'POST',
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({BusinessShortCode:shortcode,Password:password,Timestamp:timestamp,CheckoutRequestID:checkoutRequestId})
 });
 const data=await response.json().catch(()=>({}));
 return {confirmed:response.ok&&String(data.ResponseCode)==='0'&&String(data.ResultCode)==='0',responseCode:String(data.ResponseCode??''),resultCode:String(data.ResultCode??''),description:String(data.ResultDesc||data.ResponseDescription||'Safaricom did not confirm the completed payment.')};
}
async function mpesaAccessToken() {
 const key=String(process.env.MPESA_CONSUMER_KEY||'').trim();
 const secret=String(process.env.MPESA_CONSUMER_SECRET||'').trim();
 const auth=Buffer.from(key+':'+secret).toString('base64');
 const response=await fetch('https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials',{headers:{Authorization:'Basic '+auth}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.access_token) throw new Error('Safaricom authentication failed. Check production Consumer Key and Consumer Secret.');
 return data.access_token;
}
app.get('/api/payment-config',(_req,res)=>{
 const cfg=mpesaSettings();
 res.set('Cache-Control','no-store');
 res.json({mpesaReady:cfg.configured});
});
app.post('/api/orders/:id/stk-push',rateLimit({windowMs:15*60*1000,limit:4,standardHeaders:'draft-7',legacyHeaders:false}),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id),email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'',access=typeof req.body?.accessToken==='string'?req.body.accessToken.trim():'';
 if(!Number.isSafeInteger(id)||id<1||!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({error:'Enter a valid order number and checkout email.'});
 const cfg=mpesaSettings();
 if(!cfg.configured) return res.status(503).json({error:'Automatic M-Pesa is not ready. The business must finish Safaricom Go Live and configure the required Daraja settings.'});
 const found=await query('SELECT id,email,phone,amount,status,payment_verified,mpesa_checkout_request_id,tracking_token_hash FROM orders WHERE id=$1 AND email=$2',[id,email]);
 const order=found.rows[0];
 if(!order) return res.status(404).json({error:'Order not found. Check the order number and email.'});
 if(order.tracking_token_hash && !safeTokenMatches(order.tracking_token_hash,access)) return res.status(403).json({error:'A valid tracking access code is required for this order.'});
 if(Number(order.payment_verified)===1) return res.status(409).json({error:'This order is already paid.'});
 if(order.status!=='Awaiting payment'||Number(order.amount)<1) return res.status(409).json({error:'This order is not ready for payment.'});
 if(Number(order.amount)>250000) return res.status(409).json({error:'This order exceeds Safaricom’s KSh 250,000 M-Pesa Express transaction limit. Please split it into smaller orders.'});
 if(order.mpesa_checkout_request_id) return res.status(409).json({error:'A payment prompt has already been sent for this order. Check your phone or refresh the order status before retrying.'});
 const phone=normalizeMpesaPhone(order.phone);
 if(!phone) return res.status(400).json({error:'The phone number saved with this order is not a valid Kenyan M-Pesa number.'});
 const reservation=await query("UPDATE orders SET mpesa_prompt_started_at=CURRENT_TIMESTAMP WHERE id=$1 AND email=$2 AND status='Awaiting payment' AND payment_verified=0 AND mpesa_checkout_request_id='' AND (mpesa_prompt_started_at IS NULL OR mpesa_prompt_started_at<CURRENT_TIMESTAMP-INTERVAL '5 minutes') RETURNING id",[id,email]);
 if(!reservation.rowCount) return res.status(409).json({error:'A payment request is already being processed. Wait a few minutes, then check your payment status before trying again.'});
 const timestamp=mpesaTimestamp();
 const shortcode=String(process.env.MPESA_BUSINESS_SHORTCODE).trim();
 const till=String(process.env.MPESA_TILL_NUMBER).trim();
 const password=Buffer.from(shortcode+String(process.env.MPESA_PASSKEY).trim()+timestamp).toString('base64');
 const token=await mpesaAccessToken();
 const payload={BusinessShortCode:shortcode,Password:password,Timestamp:timestamp,TransactionType:'CustomerBuyGoodsOnline',Amount:Number(order.amount),PartyA:phone,PartyB:till,PhoneNumber:phone,CallBackURL:cfg.base+'/api/mpesa/callback',AccountReference:'RS'+id,TransactionDesc:'Payment'};
 const response=await fetch('https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||String(data.ResponseCode)!=='0'||!data.CheckoutRequestID) {
  await query("UPDATE orders SET mpesa_prompt_started_at=NULL WHERE id=$1 AND mpesa_checkout_request_id=''",[id]);
  console.error('Daraja STK request rejected:',JSON.stringify({status:response.status,code:data.errorCode||data.ResponseCode,description:data.errorMessage||data.ResponseDescription}));
  return res.status(502).json({error:data.errorMessage||data.ResponseDescription||'Safaricom could not start the payment prompt. Please try again later.'});
 }
 const savedPrompt=await query("UPDATE orders SET mpesa_checkout_request_id=$1,mpesa_merchant_request_id=$2,mpesa_prompt_started_at=NULL,status='Awaiting payment' WHERE id=$3 AND payment_verified=0 AND mpesa_checkout_request_id='' AND mpesa_prompt_started_at IS NOT NULL",[data.CheckoutRequestID,String(data.MerchantRequestID||''),id]);
 if(!savedPrompt.rowCount) {
  console.error('Safaricom accepted an STK request but its checkout ID could not be attached to order '+id+'.');
  return res.status(409).json({error:'Safaricom accepted the payment request, but the order could not be updated. Do not request another prompt; contact support.'});
 }
 await query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[id,'mpesa_stk_sent','Safaricom accepted an STK Push request for KSh '+Number(order.amount)+'.']);
 res.json({ok:true,message:'M-Pesa prompt sent. Check your phone and enter your M-Pesa PIN to approve the payment.'});
}));
app.post('/api/mpesa/callback',asyncRoute(async(req,res)=>{
 const callback=req.body?.Body?.stkCallback;
 if(!callback?.CheckoutRequestID) return res.status(400).json({ResultCode:1,ResultDesc:'Invalid callback'});
 const checkout=String(callback.CheckoutRequestID);
 const found=await query('SELECT id,amount,phone,payment_verified FROM orders WHERE mpesa_checkout_request_id=$1',[checkout]);
 const order=found.rows[0];
 if(!order) return res.json({ResultCode:0,ResultDesc:'Callback received'});
 if(Number(order.payment_verified)===1) return res.json({ResultCode:0,ResultDesc:'Already processed'});
 const resultCode=String(callback.ResultCode);
 if(resultCode!=='0') {
  // Daraja callbacks are public; verify a failed result with Safaricom before releasing the prompt lock.
  const failureCheck=await mpesaQueryStatus(checkout).catch(error=>({responseCode:'',resultCode:'',description:error.message||'Safaricom status verification was unavailable.'}));
  if(failureCheck.responseCode!=='0'||!failureCheck.resultCode||failureCheck.resultCode==='0') {
   await query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[order.id,'mpesa_callback_unverified_failure','A failure callback was received but Safaricom status did not confirm it. The payment request remains locked for safety.']);
   return res.json({ResultCode:0,ResultDesc:'Failure callback retained for verification'});
  }
  await query("UPDATE orders SET mpesa_result_code=$1,mpesa_checkout_request_id='',mpesa_prompt_started_at=NULL WHERE id=$2 AND payment_verified=0 AND mpesa_checkout_request_id=$3",[resultCode,order.id,checkout]);
  await query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[order.id,'mpesa_payment_failed','Safaricom status query confirmed the failed payment. Result code: '+failureCheck.resultCode]);
  return res.json({ResultCode:0,ResultDesc:'Failure callback verified and recorded'});
 }
 const items=callback.CallbackMetadata?.Item||[];
 const meta={};
 for(const item of items) if(item?.Name) meta[item.Name]=item.Value;
 const amount=Number(meta.Amount),receipt=String(meta.MpesaReceiptNumber||'').trim().toUpperCase(),paidPhone=String(meta.PhoneNumber||'');
 const expectedPhone=normalizeMpesaPhone(order.phone);
 if(!receipt||!Number.isFinite(amount)||amount!==Number(order.amount)||paidPhone!==expectedPhone) {
  await query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[order.id,'mpesa_callback_mismatch','Successful callback did not match expected amount/phone. Manual review required.']);
  return res.json({ResultCode:0,ResultDesc:'Callback received for manual review'});
 }
 const statusCheck=await mpesaQueryStatus(checkout).catch(error=>({confirmed:false,responseCode:'',resultCode:'',description:error.message||'Safaricom status verification was unavailable.'}));
 if(!statusCheck.confirmed) {
  await query("UPDATE orders SET payment_code=$1,mpesa_result_code='pending_verification',status='Awaiting approval' WHERE id=$2 AND payment_verified=0 AND mpesa_checkout_request_id=$3",[receipt,order.id,checkout]);
  await query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[order.id,'mpesa_callback_pending_verification','Callback receipt '+receipt+' matched the expected amount and phone, but Safaricom STK status query was not conclusive. Result code: '+statusCheck.resultCode+'. '+statusCheck.description]);
  return res.json({ResultCode:0,ResultDesc:'Payment recorded for manual verification'});
 }
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const locked=await client.query('SELECT payment_verified FROM orders WHERE id=$1 FOR UPDATE',[order.id]);
  if(Number(locked.rows[0]?.payment_verified)!==1) {
   const duplicate=await client.query('SELECT id FROM orders WHERE mpesa_receipt=$1 AND id<>$2 LIMIT 1',[receipt,order.id]);
   if(duplicate.rowCount) throw new Error('Duplicate M-Pesa receipt detected');
   await client.query("UPDATE orders SET payment_verified=1,payment_verified_at=CURRENT_TIMESTAMP,status='Payment received',mpesa_receipt=$1,mpesa_result_code='0',payment_code=$1 WHERE id=$2",[receipt,order.id]);
   await client.query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[order.id,'mpesa_payment_verified','Safaricom callback verified receipt '+receipt+' for KSh '+amount+'.']);
  }
  await client.query('COMMIT');
 } catch(error) {
  await client.query('ROLLBACK');
  console.error('M-Pesa callback processing error:',error.message);
 } finally { client.release(); }
 res.json({ResultCode:0,ResultDesc:'Callback processed'});
}));

app.post('/api/orders', asyncRoute(async (req,res) => {
 const {name,email,platform,service,profile,goal} = req.body || {};
 if (![name,email,platform,service,profile,goal].every(v => typeof v === 'string' && v.trim()) ||
     !/^\S+@\S+\.\S+$/.test(email.trim()) || !services[platform]?.includes(service) ||
     name.trim().length > 80 || email.trim().length > 120 || profile.trim().length > 300 || goal.trim().length > 1000 ||
     !validPublicUrl(profile.trim())) {
  return res.status(400).json({error:'Please check your name, email, platform, service, growth goal and public profile link.'});
 }
 const cleanEmail=email.trim().toLowerCase(),cleanProfile=profile.trim(),trackingToken=newTrackingToken();
 const duplicate=await query("SELECT id FROM orders WHERE email=$1 AND profile=$2 AND created_at >= NOW() - INTERVAL '1 day' LIMIT 1",[cleanEmail,cleanProfile]);
 const reasons=duplicate.rowCount ? ['Similar request from this email and profile within 24 hours'] : [];
 const result=await query(
  "INSERT INTO orders (name,email,platform,service,profile,quantity,amount,payment_code,status,suspicious,suspicious_reason,request_details,tracking_token_hash) VALUES ($1,$2,$3,$4,$5,0,0,'','Awaiting review',$6,$7,$8,$9) RETURNING id",
  [name.trim(),cleanEmail,platform,service,cleanProfile,reasons.length?1:0,reasons.join('; '),goal.trim(),trackingTokenHash(trackingToken)]
 );
 res.status(201).json({ok:true,orderId:Number(result.rows[0].id),trackingToken,amount:0,status:'Awaiting review'});
}));

app.get('/api/track', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false }), asyncRoute(async (req,res) => {
 const orderId = Number(req.query.order);
 const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
 const access = typeof req.query.access === 'string' ? req.query.access.trim() : '';
 if (!Number.isSafeInteger(orderId) || orderId < 1 || !/^\S+@\S+\.\S+$/.test(email)) {
   return res.status(400).json({error:'Enter a valid order number and checkout email.'});
 }
 const result = await query('SELECT id,email,platform,service,quantity,amount,status,created_at,payment_verified_at,request_details,details_complete,payment_verified,payment_code,mpesa_checkout_request_id,tracking_token_hash FROM orders WHERE id=$1 AND email=$2',[orderId,email]);
 const order = result.rows[0];
 if (!order) return res.status(404).json({error:'We could not find an order matching those details. Check the order number and email.'});
 if(order.tracking_token_hash && !safeTokenMatches(order.tracking_token_hash,access)) return res.status(403).json({error:'Enter the tracking access code saved when you placed this order.'});
 res.set('Cache-Control','no-store');
 res.json({orderNumber:Number(order.id),platform:order.platform,service:order.service,goal:order.request_details,amount:Number(order.amount||0),status:order.status,createdAt:order.created_at,quoted:Boolean(Number(order.amount)>0),paymentVerified:Boolean(order.payment_verified),paymentVerifiedAt:order.payment_verified_at,mpesaPromptPending:Boolean(String(order.mpesa_checkout_request_id||'').trim()),detailsComplete:Boolean(order.details_complete),paymentCodeSubmitted:Boolean(String(order.payment_code||'').trim()),paymentNumber:order.status==='Awaiting payment'?String(process.env.POCHI_PAYMENT_NUMBER||'').trim()||null:null});
}));

const SESSION_TTL_MS = 4 * 60 * 60 * 1000;
function sessionTokenHash(token) {
 return crypto.createHash('sha256').update(token).digest('hex');
}
async function adminValid(req) {
 const token=String(req.get('x-admin-token')||'').trim();
 if(!/^[a-f0-9]{64}$/.test(token)) return false;
 const result=await query('SELECT id FROM admin_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>CURRENT_TIMESTAMP LIMIT 1',[sessionTokenHash(token)]);
 return result.rowCount===1;
}
const adminApiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api/admin', adminApiLimiter);
app.post('/api/admin/login', rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-7',legacyHeaders:false}),asyncRoute(async(req,res) => {
 const supplied=Buffer.from(String(req.body?.password||''));
 const configured=process.env.ADMIN_PASSWORD;
 if(!configured) return res.status(503).json({error:'Admin access is not configured yet.'});
 if(!process.env.ADMIN_TOTP_SECRET) return res.status(503).json({error:'Admin two-factor authentication is not configured.'});
 if(!validTotp(req.body?.code)) return res.status(401).json({error:'The authenticator code is invalid or expired. Check your app and try again.'});
 const expected=Buffer.from(configured);
 if(supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected)) return res.status(401).json({error:'Incorrect password.'});
 const token=crypto.randomBytes(32).toString('hex');
 await query("DELETE FROM admin_sessions WHERE expires_at<CURRENT_TIMESTAMP-INTERVAL '7 days' OR revoked_at<CURRENT_TIMESTAMP-INTERVAL '7 days'");
 await query("INSERT INTO admin_sessions (token_hash,expires_at) VALUES ($1,CURRENT_TIMESTAMP+($2 * INTERVAL '1 millisecond'))",[sessionTokenHash(token),SESSION_TTL_MS]);
 res.set('Cache-Control','no-store');
 res.json({token,expiresIn:SESSION_TTL_MS});
}));
const requireAdmin=asyncRoute(async(req,res,next) => {
 if(!await adminValid(req)) return res.status(401).json({error:'Unauthorized or session expired. Please sign in again.'});
 next();
});
app.get('/api/admin/maintenance',requireAdmin,asyncRoute(async (_req,res) => {
 const enabled = await readMaintenanceMode(true);
 res.set('Cache-Control','no-store');
 res.json({enabled});
}));
app.post('/api/admin/maintenance',requireAdmin,asyncRoute(async (req,res) => {
 if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({error:'Choose whether maintenance mode should be on or off.'});
 const enabled = req.body.enabled;
 await query("INSERT INTO site_settings (key,value,updated_at) VALUES ('maintenance_mode',$1,CURRENT_TIMESTAMP) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=CURRENT_TIMESTAMP",[String(enabled)]);
 maintenanceCache.enabled = enabled;
 maintenanceCache.checkedAt = Date.now();
 res.set('Cache-Control','no-store');
 res.json({ok:true,enabled,message:enabled?'Maintenance mode is ON. Customers will see the maintenance page.':'Maintenance mode is OFF. The customer website is open.'});
}));
app.post('/api/admin/logout',requireAdmin,asyncRoute(async(req,res) => {
 const token=String(req.get('x-admin-token')||'').trim();
 await query('UPDATE admin_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=$1 AND revoked_at IS NULL',[sessionTokenHash(token)]);
 res.set('Cache-Control','no-store');
 res.json({ok:true,message:'Admin session revoked.'});
}));
app.get('/api/admin/orders',requireAdmin,asyncRoute(async (req,res) => {
 const limit = Math.min(500,Math.max(1,Number(req.query.limit) || 300));
 const result = await query('SELECT * FROM orders ORDER BY id DESC LIMIT $1',[limit]);
 res.json(result.rows.map(row => ({...row,id:Number(row.id)})));
}));
app.get('/api/admin/summary',requireAdmin,asyncRoute(async (_req,res) => {
 const totalsResult = await query(`SELECT COUNT(*)::int AS total,
 COALESCE(SUM(CASE WHEN status IN ('Pending payment','Awaiting review','Awaiting payment','Awaiting approval') THEN 1 ELSE 0 END),0)::int AS pending,
 COALESCE(SUM(CASE WHEN status='In progress' THEN 1 ELSE 0 END),0)::int AS in_progress,
 COALESCE(SUM(CASE WHEN status='Completed' THEN 1 ELSE 0 END),0)::int AS completed,
 COALESCE(SUM(CASE WHEN suspicious=1 THEN 1 ELSE 0 END),0)::int AS flagged,
 COALESCE(SUM(CASE WHEN payment_verified=1 THEN amount ELSE 0 END),0)::int AS verified_revenue,
 COALESCE(SUM(CASE WHEN payment_verified=1 AND (created_at AT TIME ZONE 'Africa/Nairobi')::date=(NOW() AT TIME ZONE 'Africa/Nairobi')::date THEN amount ELSE 0 END),0)::int AS today_revenue,
 COALESCE(SUM(CASE WHEN payment_verified=1 AND date_trunc('month',created_at AT TIME ZONE 'Africa/Nairobi')=date_trunc('month',NOW() AT TIME ZONE 'Africa/Nairobi') THEN amount ELSE 0 END),0)::int AS month_revenue
 FROM orders`);
 const latest = await query('SELECT COALESCE(MAX(id),0)::bigint AS latest_order_id FROM orders');
 res.json({...totalsResult.rows[0],latest_order_id:Number(latest.rows[0].latest_order_id)});
}));
app.post('/api/app-installed',rateLimit({windowMs:60*60*1000,limit:12,standardHeaders:'draft-7',legacyHeaders:false}),asyncRoute(async(req,res)=>{
 const installationId=typeof req.body?.installationId==='string'?req.body.installationId.trim():'';
 if(!/^[a-zA-Z0-9-]{16,80}$/.test(installationId)) return res.status(400).json({error:'Invalid installation identifier.'});
 const ua=String(req.get('user-agent')||'').slice(0,500);
 const saved=await query('INSERT INTO app_installs (installation_id,user_agent) VALUES ($1,$2) ON CONFLICT (installation_id) DO NOTHING RETURNING id',[installationId,ua]);
 res.status(202).json({ok:true,recorded:saved.rowCount===1});
}));
app.get('/api/admin/app-installs',requireAdmin,asyncRoute(async(_req,res)=>{
 const result=await query('SELECT id,installed_at FROM app_installs ORDER BY id DESC LIMIT 100');
 const count=await query('SELECT COUNT(*)::int AS total FROM app_installs');
 res.set('Cache-Control','no-store');
 res.json({total:Number(count.rows[0].total),installs:result.rows.map(row=>({id:Number(row.id),installedAt:row.installed_at}))});
}));
app.get('/api/admin/customers',requireAdmin,asyncRoute(async (_req,res) => {
 const result = await query(`SELECT email, MAX(name) AS name, COUNT(*)::int AS orders,
 COALESCE(SUM(CASE WHEN payment_verified=1 THEN amount ELSE 0 END),0)::int AS verified_spend,
 MAX(created_at) AS last_order
 FROM orders GROUP BY email ORDER BY last_order DESC LIMIT 300`);
 res.json(result.rows);
}));
app.patch('/api/admin/orders/:id',requireAdmin,asyncRoute(async (req,res) => {
 const allowed=['Awaiting review','Awaiting payment','Awaiting approval','Pending payment','Payment received','In progress','Completed','Rejected'];
 const id=Number(req.params.id),status=req.body?.status,amount=req.body?.amount;
 if (!Number.isSafeInteger(id) || id<1) return res.status(400).json({error:'Invalid order ID.'});
 if (!allowed.includes(status)) return res.status(400).json({error:'Invalid status.'});
 if (amount !== undefined && (!Number.isInteger(amount) || amount<0 || amount>10000000)) return res.status(400).json({error:'Quote must be a whole KSh amount between 0 and 10,000,000.'});
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const result=await client.query('SELECT id,status,payment_verified,amount,details_complete FROM orders WHERE id=$1 FOR UPDATE',[id]);
  const order=result.rows[0];
  if (!order) { await client.query('ROLLBACK'); return res.status(404).json({error:'Order not found.'}); }
  if (status==='In progress' && !['Payment received','In progress'].includes(order.status)) { await client.query('ROLLBACK'); return res.status(409).json({error:'An order can only move to In progress after payment has been verified.'}); }
  if (status==='Completed' && !['In progress','Completed'].includes(order.status)) { await client.query('ROLLBACK'); return res.status(409).json({error:'Start the genuine promotion first. An order can only be marked Completed after it has been In progress.'}); }
  if (status==='Awaiting payment' && order.payment_verified) { await client.query('ROLLBACK'); return res.status(409).json({error:'This order has already been paid and verified; it cannot be moved back to Awaiting payment.'}); }
  const finalAmount=amount===undefined?Number(order.amount||0):amount;
  if (['Awaiting payment','Payment received','In progress','Completed'].includes(status) && finalAmount<1) { await client.query('ROLLBACK'); return res.status(409).json({error:'Enter and save a quote amount before requesting payment or progressing this order.'}); }
  if (['Payment received','In progress','Completed'].includes(status) && !order.payment_verified) { await client.query('ROLLBACK'); return res.status(409).json({error:'Verify the customer payment first.'}); }
  if (['In progress','Completed'].includes(status) && !order.details_complete) { await client.query('ROLLBACK'); return res.status(409).json({error:'Wait for the customer to submit the full order details after payment verification.'}); }
  const saved=await client.query('UPDATE orders SET status=$1,amount=$2 WHERE id=$3 RETURNING id,status,amount,payment_verified,details_complete',[status,finalAmount,id]);
  if (!saved.rowCount || saved.rows[0].status!==status) throw new Error('The database did not confirm the requested status change.');
  await client.query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[id,'order_updated','Status: '+status+'; quote: KSh '+finalAmount]);
  await client.query('COMMIT');
  res.set('Cache-Control','no-store');
  res.json({ok:true,order:{...saved.rows[0],id:Number(saved.rows[0].id)},message:'Order #'+id+' status saved as '+status+'.'});
 } catch(error) {
  try { await client.query('ROLLBACK'); } catch (_) {}
  throw error;
 } finally { client.release(); }
}));
app.post('/api/orders/:id/payment-code',rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-7',legacyHeaders:false}),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id),email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'',code=typeof req.body?.paymentCode==='string'?req.body.paymentCode.trim().toUpperCase():'',access=typeof req.body?.accessToken==='string'?req.body.accessToken.trim():'';
 if(!Number.isSafeInteger(id)||id<1||!/^\S+@\S+\.\S+$/.test(email)||!/^[A-Z0-9]{6,30}$/.test(code))return res.status(400).json({error:'Enter your checkout email and a valid M-Pesa transaction code.'});
 const orderResult=await query('SELECT id,status,amount,tracking_token_hash FROM orders WHERE id=$1 AND email=$2',[id,email]);
 const order=orderResult.rows[0];
 if(!order)return res.status(404).json({error:'We could not find an order matching those details.'});
 if(order.tracking_token_hash && !safeTokenMatches(order.tracking_token_hash,access)) return res.status(403).json({error:'A valid tracking access code is required for this order.'});
 if(order.status!=='Awaiting payment'||Number(order.amount)<1)return res.status(409).json({error:'Your order is not currently awaiting payment.'});
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const locked=await client.query('SELECT id,status,payment_code FROM orders WHERE id=$1 AND email=$2 FOR UPDATE',[id,email]);
  const current=locked.rows[0];
  if(!current){await client.query('ROLLBACK');return res.status(404).json({error:'We could not find an order matching those details.'});}
  if(current.status!=='Awaiting payment'){await client.query('ROLLBACK');return res.status(409).json({error:'Your order is not currently awaiting payment.'});}
  const duplicate=await client.query('SELECT id FROM orders WHERE UPPER(payment_code)=$1 AND id<>$2 LIMIT 1',[code,id]);
  if(duplicate.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'This M-Pesa transaction code has already been submitted.'});}
  await client.query("UPDATE orders SET payment_code=$1,status='Awaiting approval' WHERE id=$2",[code,id]);
  await client.query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[id,'payment_code_submitted','Customer submitted an M-Pesa code; order is awaiting admin payment verification and approval.']);
  await client.query('COMMIT');
  res.set('Cache-Control','no-store');
  res.json({ok:true,message:'Payment code submitted. Your order is now awaiting admin approval.'});
 } catch(error) {
  try { await client.query('ROLLBACK'); } catch (_) {}
  if(error.code==='23505') return res.status(409).json({error:'This M-Pesa transaction code has already been submitted.'});
  throw error;
 } finally { client.release(); }
}));

app.post('/api/orders/:id/details',rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-7',legacyHeaders:false}),asyncRoute(async(req,res)=>{
 const id=Number(req.params.id),email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
 const access=typeof req.body?.accessToken==='string'?req.body.accessToken.trim():'';
 const profile=typeof req.body?.profile==='string'?req.body.profile.trim():'';
 const goal=typeof req.body?.goal==='string'?req.body.goal.trim():'';
 if(!Number.isSafeInteger(id)||id<1||!/^\S+@\S+\.\S+$/.test(email)||!profile||profile.length>300||!validPublicUrl(profile)||!goal||goal.length>1000)
  return res.status(400).json({error:'Enter a valid public profile/page link and order details.'});
 const auth=await query('SELECT tracking_token_hash FROM orders WHERE id=$1 AND email=$2',[id,email]);
 if(!auth.rowCount)return res.status(404).json({error:'We could not find an order matching those details.'});
 if(auth.rows[0].tracking_token_hash && !safeTokenMatches(auth.rows[0].tracking_token_hash,access)) return res.status(403).json({error:'A valid tracking access code is required for this order.'});
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const saved=await client.query("UPDATE orders SET profile=$1,request_details=$2,details_complete=TRUE WHERE id=$3 AND email=$4 AND payment_verified=1 AND status='Payment received' AND details_complete=FALSE RETURNING id",[profile,goal,id,email]);
  if(!saved.rowCount) {
   const check=await client.query('SELECT payment_verified,status,details_complete FROM orders WHERE id=$1 AND email=$2',[id,email]);
   await client.query('ROLLBACK');
   if(!check.rowCount)return res.status(404).json({error:'We could not find an order matching those details.'});
   if(Number(check.rows[0].payment_verified)!==1||check.rows[0].status!=='Payment received')return res.status(409).json({error:'Your payment must be verified before submitting order details.'});
   return res.status(409).json({error:'Your order details have already been submitted.'});
  }
  await client.query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[id,'details_submitted','Customer submitted the post-payment order details.']);
  await client.query('COMMIT');
  res.set('Cache-Control','no-store');
  res.json({ok:true,message:'Your order details have been submitted. We will review them and update your order status.'});
 } catch(error) {
  try { await client.query('ROLLBACK'); } catch (_) {}
  throw error;
 } finally { client.release(); }
}));

app.post('/api/admin/orders/:id/verify-payment',requireAdmin,asyncRoute(async (req,res) => {
 const id=Number(req.params.id);
 if (!Number.isSafeInteger(id) || id<1) return res.status(400).json({error:'Invalid order ID.'});
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const found=await client.query('SELECT id,status,payment_code,payment_verified FROM orders WHERE id=$1 FOR UPDATE',[id]);
  const order=found.rows[0];
  if (!order) {
   await client.query('ROLLBACK');
   return res.status(404).json({error:'Order not found.'});
  }
  if (Number(order.payment_verified)===1) {
   await client.query('ROLLBACK');
   return res.status(409).json({error:'Payment has already been verified for this order. Refresh the dashboard.'});
  }
  if(req.body?.confirmManualPayment!==true){await client.query('ROLLBACK');return res.status(400).json({error:'Confirm that you checked the exact M-Pesa receipt and amount before approving this manual payment.'});}
  if (!String(order.payment_code||'').trim()) {
   await client.query('ROLLBACK');
   return res.status(409).json({error:'This order has no M-Pesa transaction code. Confirm payment directly before verifying.'});
  }
  if (!['Awaiting approval','Awaiting payment'].includes(order.status)) {
   await client.query('ROLLBACK');
   return res.status(409).json({error:'This order is not in a payment-verification state. Refresh the dashboard and check its status.'});
  }
  const duplicate=await client.query('SELECT id FROM orders WHERE UPPER(payment_code)=UPPER($1) AND id<>$2 LIMIT 1',[order.payment_code,id]);
  if (duplicate.rowCount) {
   await client.query('ROLLBACK');
   return res.status(409).json({error:'This M-Pesa transaction code is attached to another order. Review both orders before approving.'});
  }
  await client.query("UPDATE orders SET payment_verified=1,payment_verified_at=CURRENT_TIMESTAMP,status='Payment received' WHERE id=$1",[id]);
  await client.query('INSERT INTO admin_audit (order_id,action,details) VALUES ($1,$2,$3)',[id,'manual_payment_verified','Admin manually checked the M-Pesa receipt and amount, then approved payment.']);
  await client.query('COMMIT');
  res.json({ok:true,status:'Payment received',message:'Payment verified and order approved.'});
 } catch (error) {
  try { await client.query('ROLLBACK'); } catch (_) {}
  throw error;
 } finally {
  client.release();
 }
}));
app.get('/api/admin/orders/:id/audit',requireAdmin,asyncRoute(async (req,res) => {
 const id=Number(req.params.id);
 if (!Number.isSafeInteger(id) || id<1) return res.status(400).json({error:'Invalid order ID.'});
 const result=await query('SELECT action,details,created_at FROM admin_audit WHERE order_id=$1 ORDER BY id DESC LIMIT 30',[id]);
 res.json(result.rows);
}));
app.get('/health',asyncRoute(async (_req,res)=>{
 await query('SELECT 1');
 res.json({ok:true,database:'connected'});
}));
app.use((err,_req,res,_next) => {
 console.error('Request failed:',err.message);
 res.status(500).json({error:'A server error occurred. Please try again shortly.'});
});
initializeSiteSettings().then(() => app.listen(port,()=>console.log('EFoot KING site listening on '+port+' with PostgreSQL connected'))).catch(error => { console.error('Could not initialize site settings:',error); process.exit(1); });
