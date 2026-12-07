#!/usr/bin/env node
/** TWLEX Travel Desk HTTP API and static server. Runtime: Node 22.5+ with node:sqlite. */
import { createServer } from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, join, basename, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID, createHash, pbkdf2Sync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { uuid, encryptText, decryptText, encryptBytes, decryptBytes, sha256 } from './security.mjs';
import { itinerarySchema, validateItinerary, createManualDraft } from './itinerary.mjs';
import { itineraryText, makePdf, makeDocx } from './export-documents.mjs';
import { keyFlightStatus, decodePnr, makeProTicket } from './keyflight.mjs';
import { createTravelService } from './travel-service.mjs';

const ROOT=dirname(fileURLToPath(import.meta.url)), WEB=join(ROOT,'web'), DBPATH=resolve(process.env.TWLEX_DB||join(ROOT,'twlex.sqlite3'));
const PORT=Number(process.env.PORT||8000), SESSION_DAYS=Number(process.env.SESSION_DAYS||7);
const db=new DatabaseSync(DBPATH); db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
db.exec(await readFile(join(ROOT,'schema.sql'),'utf8'));
db.exec(await readFile(join(ROOT,'migrations','001_travel_requests.sql'),'utf8'));
if(!db.prepare('PRAGMA table_info(passengers)').all().some(c=>c.name==='passport_ciphertext'))db.exec('ALTER TABLE passengers ADD COLUMN passport_ciphertext TEXT');
const STORAGE=resolve(process.env.TWLEX_STORAGE_DIR||join(ROOT,'storage')),UPLOADS=join(STORAGE,'uploads'),GENERATED=join(STORAGE,'generated');
await Promise.all([mkdir(UPLOADS,{recursive:true}),mkdir(GENERATED,{recursive:true})]);
const travelService=createTravelService({db,dirs:{uploads:UPLOADS,generated:GENERATED,web:WEB}});
const legacyPassports=db.prepare("SELECT id,passport_number,passport_country,passport_expiry,date_of_birth FROM passengers WHERE passport_number IS NOT NULL OR passport_country IS NOT NULL OR passport_expiry IS NOT NULL").all();
if(legacyPassports.length){for(const p of legacyPassports){const secure=encryptText(JSON.stringify({passport_number:p.passport_number,passport_country:p.passport_country,passport_expiry:p.passport_expiry,date_of_birth:p.date_of_birth}));db.prepare('UPDATE passengers SET passport_ciphertext=?,passport_number=NULL,passport_country=NULL,passport_expiry=NULL,date_of_birth=NULL WHERE id=?').run(secure,p.id)}}
const q=(sql,...args)=>db.prepare(sql).all(...args), one=(sql,...args)=>db.prepare(sql).get(...args), run=(sql,...args)=>db.prepare(sql).run(...args);
if(!one('SELECT id FROM tenants LIMIT 1'))run("INSERT INTO tenants(name,slug) VALUES('TWLEX Travel Desk','twlex')");
if(!one('SELECT id FROM branches LIMIT 1'))run("INSERT INTO branches(tenant_id,name,code) VALUES((SELECT id FROM tenants LIMIT 1),'TWLEX Baghdad','BGW')");
if(!one('SELECT id FROM users LIMIT 1')){
  const b=one('SELECT id FROM branches LIMIT 1').id;
  run('INSERT INTO users(branch_id,full_name,email,password_hash,role) VALUES(?,?,?,?,?)',b,'TWLEX Administrator',(process.env.TWLEX_ADMIN_EMAIL||'admin@twlex.local').toLowerCase(),pwHash(process.env.TWLEX_ADMIN_PASSWORD||'ChangeMe123!'),'admin');
}
function dirname(p){return resolve(p,'..')}
function pwHash(password,salt=randomBytes(16)){return salt.toString('hex')+':'+pbkdf2Sync(password,salt,240000,32,'sha256').toString('hex')}
function pwCheck(password,stored){try{const [salt,digest]=stored.split(':');return timingSafeEqual(Buffer.from(pwHash(password,Buffer.from(salt,'hex')).split(':')[1],'hex'),Buffer.from(digest,'hex'))}catch{return false}}
function json(res,status,data,headers={}){const body=JSON.stringify(data);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store',...headers});res.end(body)}
function cookie(req,name){return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||''}
function currentUser(req){const token=cookie(req,'twlex_session');if(!token)return null;return one('SELECT u.*,b.name branch_name FROM sessions s JOIN users u ON u.id=s.user_id JOIN branches b ON b.id=u.branch_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1',createHash('sha256').update(token).digest('hex'),new Date().toISOString())||null}
async function readBody(req){let s='';for await(const chunk of req){s+=chunk;if(s.length>1_000_000)throw Error('Request too large')}return JSON.parse(s||'{}')}
function total(fare,taxes){const f=Number(fare||0),t=Number(taxes||0);if(!Number.isFinite(f)||!Number.isFinite(t)||f<0||t<0)throw Error('Fare and taxes must be zero or greater');return Math.round((f+t+Number.EPSILON)*100)/100}
const error=(res,e,status=400)=>json(res,status,{error:e.message||String(e)});
async function api(req,res,url){const p=url.pathname;
  if(p.startsWith('/api/public/')){try{const handled=await travelService(req,res,url,null);if(handled)return}catch(e){json(res,e.httpStatus||400,{error:e.code||'request_failed',message:e.message});return}}
  if(req.method==='POST'&&p==='/api/login'){
    const d=await readBody(req),u=one('SELECT * FROM users WHERE email=? AND active=1',String(d.email||'').trim().toLowerCase());
    if(!u||!pwCheck(String(d.password||''),u.password_hash))return json(res,401,{error:'Incorrect email or password'});
    const token=randomBytes(36).toString('base64url'),expires=new Date(Date.now()+SESSION_DAYS*86400000).toISOString();run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',createHash('sha256').update(token).digest('hex'),u.id,expires);
    return json(res,200,{ok:true},{'Set-Cookie':`twlex_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS*86400}${process.env.COOKIE_SECURE==='1'?'; Secure':''}`});
  }
  if(req.method==='DELETE'&&p==='/api/logout'){
    const token=cookie(req,'twlex_session');if(token)run('DELETE FROM sessions WHERE token_hash=?',createHash('sha256').update(token).digest('hex'));
    return json(res,200,{ok:true},{'Set-Cookie':'twlex_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});
  }
  const u=currentUser(req);if(!u)return json(res,401,{error:'Authentication required'});const branch=u.branch_id;
  try{const handled=await travelService(req,res,url,u);if(handled)return}catch(e){json(res,e.httpStatus||e.status||400,{error:e.code||e.message||'request_failed',message:e.message});return}
  if(req.method==='GET'&&p==='/api/session')return json(res,200,{user:{id:u.id,full_name:u.full_name,email:u.email,role:u.role,branch_name:u.branch_name}});
  if(req.method==='GET'&&p==='/api/dashboard'){
    const today=new Date(),months=[];for(let i=5;i>=0;i--){const d=new Date(today.getFullYear(),today.getMonth()-i,1);months.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`)}
    const grouped=q("SELECT strftime('%Y-%m',created_at) month,COALESCE(SUM(total),0) amount FROM bookings WHERE branch_id=? AND status!='cancelled' AND created_at>=date('now','start of month','-5 months') GROUP BY month",branch);
    const lookup=Object.fromEntries(grouped.map(x=>[x.month,x.amount]));
    return json(res,200,{bookings:one('SELECT COUNT(*) n FROM bookings WHERE branch_id=?',branch).n,customers:one('SELECT COUNT(*) n FROM customers WHERE branch_id=?',branch).n,revenue:one("SELECT COALESCE(SUM(total),0) n FROM bookings WHERE branch_id=? AND status!='cancelled'",branch).n,pending:one("SELECT COUNT(*) n FROM bookings WHERE branch_id=? AND status='pending'",branch).n,monthly:months.map(month=>({month,amount:lookup[month]||0})),recent:q('SELECT b.id,b.booking_ref,b.status,b.total,b.created_at,c.full_name customer,f.origin_iata,f.destination_iata FROM bookings b JOIN customers c ON c.id=b.customer_id LEFT JOIN flights f ON f.booking_id=b.id WHERE b.branch_id=? ORDER BY b.id DESC LIMIT 8',branch)});
  }
  if(req.method==='GET'&&p==='/api/bookings')return json(res,200,{items:q('SELECT b.*,c.full_name customer,f.origin_iata,f.destination_iata,f.departure_at,h.hotel_name,h.city,t.program_name,i.provider FROM bookings b JOIN customers c ON c.id=b.customer_id LEFT JOIN flights f ON f.booking_id=b.id LEFT JOIN hotel_bookings h ON h.booking_id=b.id LEFT JOIN tours t ON t.booking_id=b.id LEFT JOIN insurance i ON i.booking_id=b.id WHERE b.branch_id=? ORDER BY b.id DESC',branch)});
  if(req.method==='GET'&&p==='/api/customers')return json(res,200,{items:q(`SELECT c.*,COUNT(b.id) booking_count,COALESCE(SUM(CASE WHEN b.status<>'cancelled' THEN b.total ELSE 0 END),0) lifetime_value FROM customers c LEFT JOIN bookings b ON b.customer_id=c.id WHERE c.branch_id=? GROUP BY c.id ORDER BY c.id DESC`,branch)});
  const doc=p.match(/^\/api\/bookings\/(\d+)\/document$/);
  if(req.method==='GET'&&doc){const b=one('SELECT b.*,c.full_name customer,c.email,c.phone,f.* FROM bookings b JOIN customers c ON c.id=b.customer_id LEFT JOIN flights f ON f.booking_id=b.id WHERE b.id=? AND b.branch_id=?',Number(doc[1]),branch);if(!b)return json(res,404,{error:'Booking not found'});const optional=(table)=>one(`SELECT * FROM ${table} WHERE booking_id=?`,b.id)||null;return json(res,200,{booking:{...b,passengers:q('SELECT * FROM passengers WHERE booking_id=?',b.id),hotel:optional('hotel_bookings'),tour:optional('tours'),insurance:optional('insurance')}})}
  if(req.method==='POST'&&u.role!=='admin'&&u.role!=='agent')return json(res,403,{error:'Permission denied'});
  if(req.method==='POST'&&p==='/api/customers'){
    const d=await readBody(req),name=String(d.full_name||'').trim();if(!name)throw Error('Customer name is required');const result=run('INSERT INTO customers(branch_id,full_name,email,phone,nationality,notes) VALUES(?,?,?,?,?,?)',branch,name,d.email||null,d.phone||null,d.nationality||null,d.notes||null);return json(res,201,{ok:true,id:Number(result.lastInsertRowid)});
  }
  if(req.method==='POST'&&p==='/api/bookings'){
    const d=await readBody(req),trip=d.trip_type||'round_trip',fare=Number(d.fare||0),taxes=Number(d.taxes||0),calc=total(fare,taxes);
    if(!['one_way','round_trip'].includes(trip))throw Error('Invalid trip type');if(trip==='round_trip'&&!String(d.return_at||'').trim())throw Error('Return date is required for a round trip');
    for(const k of ['customer_name','origin_iata','origin_airport','destination_iata','destination_airport','airline','flight_number','departure_at'])if(!String(d[k]||'').trim())throw Error('Complete all required customer and flight fields');
    if(!Array.isArray(d.passengers)||!d.passengers.length)throw Error('Add at least one passenger');
    for(const pax of d.passengers)for(const k of ['full_name','passport_number','passport_country','passport_expiry'])if(!String(pax[k]||'').trim())throw Error('Complete each passenger’s name and passport details');
    if(!['confirmed','pending'].includes(d.status||'confirmed'))throw Error('Invalid booking status');
    const ref=`TWX-${new Date().toISOString().slice(2,10).replaceAll('-','')}-${randomBytes(3).toString('hex').toUpperCase()}`;
    db.exec('BEGIN');try{
      let cust=one('SELECT id FROM customers WHERE branch_id=? AND lower(full_name)=lower(?) ORDER BY id DESC LIMIT 1',branch,d.customer_name.trim()),cid=cust?.id;
      if(!cid)cid=Number(run('INSERT INTO customers(branch_id,full_name,email,phone,nationality) VALUES(?,?,?,?,?)',branch,d.customer_name.trim(),d.email||null,d.phone||null,d.nationality||null).lastInsertRowid);
      const bid=Number(run('INSERT INTO bookings(branch_id,customer_id,booking_ref,status,trip_type,fare,taxes,total) VALUES(?,?,?,?,?,?,?,?)',branch,cid,ref,d.status||'confirmed',trip,fare,taxes,calc).lastInsertRowid);
      run('INSERT INTO flights(booking_id,origin_iata,origin_airport,destination_iata,destination_airport,airline,flight_number,aircraft_name,aircraft_code,departure_at,return_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',bid,d.origin_iata.toUpperCase(),d.origin_airport,d.destination_iata.toUpperCase(),d.destination_airport,d.airline,d.flight_number,d.aircraft_name||null,d.aircraft_code||null,d.departure_at,trip==='round_trip'?d.return_at:null);
      for(const pax of (d.passengers||[]))if(pax.full_name)run('INSERT INTO passengers(booking_id,full_name,passport_number,passport_country,passport_expiry,date_of_birth) VALUES(?,?,?,?,?,?)',bid,pax.full_name,pax.passport_number||null,pax.passport_country||null,pax.passport_expiry||null,pax.date_of_birth||null);
      const h=d.hotel||{};if(h.hotel_name)run('INSERT INTO hotel_bookings(booking_id,hotel_name,city,check_in,check_out,room_type,confirmation_code) VALUES(?,?,?,?,?,?,?)',bid,h.hotel_name,h.city||null,h.check_in||null,h.check_out||null,h.room_type||null,h.confirmation_code||null);
      const t=d.tour||{};if(t.program_name)run('INSERT INTO tours(booking_id,program_name,destination,start_date,end_date,details) VALUES(?,?,?,?,?,?)',bid,t.program_name,t.destination||null,t.start_date||null,t.end_date||null,t.details||null);
      const ins=d.insurance||{};if(ins.provider)run('INSERT INTO insurance(booking_id,provider,policy_number,start_date,end_date,coverage_amount) VALUES(?,?,?,?,?,?)',bid,ins.provider,ins.policy_number||null,ins.start_date||null,ins.end_date||null,Number(ins.coverage_amount||0));
      db.exec('COMMIT');return json(res,201,{ok:true,id:bid,booking_ref:ref,total:calc});
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  return json(res,404,{error:'Not found'});
}
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon'};
createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/'))return await api(req,res,url);if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'Method not allowed'});let path=decodeURIComponent(url.pathname);if(path==='/')path='/index.html';const file=resolve(WEB,'.'+path);if(file!==WEB&&!file.startsWith(WEB+sep))return json(res,403,{error:'Forbidden'});if(!(await stat(file).catch(()=>null))?.isFile())return json(res,404,{error:'Not found'});const body=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Content-Length':body.length,'X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:body)}catch(e){if(res.headersSent)res.destroy();else error(res,e,400)}}).listen(PORT,'0.0.0.0',()=>console.log(`TWLEX Travel Desk listening on http://127.0.0.1:${PORT} (database: ${basename(DBPATH)})`));
