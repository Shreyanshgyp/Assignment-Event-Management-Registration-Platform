require('dotenv').config();
const express=require('express'),Database=require('better-sqlite3'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),
cookie=require('cookie-parser'),multer=require('multer'),fs=require('fs'),crypto=require('crypto'),nodemailer=require('nodemailer'),QRCode=require('qrcode');
const SECRET=process.env.JWT_SECRET;if(!SECRET){console.error('Set JWT_SECRET in .env');process.exit(1)}
fs.mkdirSync('uploads',{recursive:true});
const db=new Database(process.env.DB_FILE||'data.db');db.pragma('foreign_keys=ON');
db.exec(`
create table if not exists orgs(id integer primary key,name text not null,email text unique not null,phone text,password_hash text not null,logo text,description text,active integer default 1,created_at text default current_timestamp);
create table if not exists events(id integer primary key,org_id integer not null references orgs(id) on delete cascade,slug text unique not null,name text not null,description text,category text,date text,start_time text,end_time text,venue text,mode text default 'offline',organizer text,contact text,banner text,logo text,status text default 'draft',theme text default '{}',sections text default '[]',form_fields text default '[]',reg_start text,reg_end text,max_regs integer,created_at text default current_timestamp);
create table if not exists tickets(id integer primary key,event_id integer not null references events(id) on delete cascade,name text not null,quantity integer not null);
create table if not exists registrations(id integer primary key,reg_code text unique not null,event_id integer not null references events(id) on delete cascade,ticket_id integer not null references tickets(id),full_name text not null,email text not null,phone text,data text not null,created_at text default current_timestamp,unique(event_id,email));
create index if not exists idx_events_org on events(org_id);create index if not exists idx_reg_event on registrations(event_id);`);

const app=express();app.use(express.json({limit:'1mb'}));app.use(cookie());
app.use('/uploads',express.static('uploads'));app.use(express.static('public',{index:false}));
const EXT={'image/png':'.png','image/jpeg':'.jpg','image/gif':'.gif','image/webp':'.webp'};
const up=multer({storage:multer.diskStorage({destination:'uploads',filename:(r,f,cb)=>cb(null,crypto.randomBytes(12).toString('hex')+EXT[f.mimetype])}),limits:{fileSize:2e6},fileFilter:(r,f,cb)=>cb(null,!!EXT[f.mimetype])});
const bad=(m,s=400)=>{const e=new Error(m);e.status=s;throw e};
const todayStr=()=>new Date().toLocaleDateString('en-CA',{timeZone:process.env.APP_TZ||'Asia/Kolkata'});
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/,PHONE=/^\+?[\d\s-]{7,15}$/,DATE=/^\d{4}-\d{2}-\d{2}$/;
const J=(s,d)=>{try{return JSON.parse(s)}catch{return d}};
const str=(v,max=2000)=>String(v??'').trim().slice(0,max);
const vidOk=v=>{v=str(v,200);return v===''||/^https:\/\/((www\.)?youtube\.com\/watch\?v=[\w-]{11}|youtu\.be\/[\w-]{11}|(www\.)?vimeo\.com\/\d+)/.test(v)?v:bad('Promo video must be a YouTube or Vimeo link')};
const img=v=>{v=str(v,200);return v===''||v.startsWith('/uploads/')?v:bad('Invalid image')};

// ---- auth
const setC=(res,o)=>res.cookie('t',jwt.sign({id:o.id},SECRET,{expiresIn:'7d'}),{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:6048e5});
const loadOrg=req=>{try{const{id}=jwt.verify(req.cookies.t,SECRET);return db.prepare('select * from orgs where id=? and active=1').get(id)}catch{return null}};
const auth=(req,res,next)=>{req.org=loadOrg(req);req.org?next():res.status(401).json({error:'Please log in'})};
// tenant isolation: every event lookup is scoped to the logged-in org
const own=req=>db.prepare('select * from events where id=? and org_id=?').get(req.params.id,req.org.id)||bad('Event not found',404);
const pubOrg=o=>({id:o.id,name:o.name,email:o.email,phone:o.phone,logo:o.logo,description:o.description});

app.post('/api/auth/signup',up.single('logo'),(req,res)=>{
  const b=req.body,name=str(b.name,100),email=str(b.email,120).toLowerCase(),phone=str(b.phone,20);
  if(!name)bad('Organization name is required');if(!EMAIL.test(email))bad('Valid email required');
  if(!PHONE.test(phone))bad('Valid phone required');if(String(b.password||'').length<8)bad('Password must be at least 8 characters');
  if(db.prepare('select 1 from orgs where email=?').get(email))bad('Email already registered',409);
  const r=db.prepare('insert into orgs(name,email,phone,password_hash,logo,description) values(?,?,?,?,?,?)')
    .run(name,email,phone,bcrypt.hashSync(b.password,10),req.file?'/uploads/'+req.file.filename:'',str(b.description,1000));
  const o=db.prepare('select * from orgs where id=?').get(r.lastInsertRowid);setC(res,o);res.json(pubOrg(o));
});
app.post('/api/auth/login',(req,res)=>{
  const o=db.prepare('select * from orgs where email=?').get(str(req.body.email).toLowerCase());
  if(!o||!bcrypt.compareSync(String(req.body.password||''),o.password_hash))bad('Invalid email or password',401);
  if(!o.active)bad('Account deactivated',403);setC(res,o);res.json(pubOrg(o));
});
app.post('/api/auth/logout',(req,res)=>{res.clearCookie('t');res.json({ok:true})});
app.get('/api/me',auth,(req,res)=>res.json(pubOrg(req.org)));
app.post('/api/upload',auth,up.single('file'),(req,res)=>req.file?res.json({url:'/uploads/'+req.file.filename}):bad('Upload a png/jpg/gif/webp under 2MB'));

// ---- dashboard
app.get('/api/dashboard',auth,(req,res)=>{
  const o=req.org.id,today=todayStr(),q=(s,...a)=>db.prepare(s).all(...a);
  res.json({
    totalEvents:db.prepare('select count(*) c from events where org_id=?').get(o).c,
    activeEvents:db.prepare("select count(*) c from events where org_id=? and status='published' and (date is null or date='' or date>=?)").get(o,today).c,
    totalRegistrations:db.prepare('select count(*) c from registrations r join events e on e.id=r.event_id where e.org_id=?').get(o).c,
    upcoming:q("select id,name,date,status from events where org_id=? and (date>=? or date is null or date='') and status!='cancelled' order by date",o,today),
    past:q('select id,name,date,status from events where org_id=? and date<? order by date desc',o,today),
    recent:q('select r.reg_code,r.full_name,r.email,r.created_at,e.name event from registrations r join events e on e.id=r.event_id where e.org_id=? order by r.id desc limit 8',o)});
});

// ---- events
const slugify=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,50)||'event';
const uniqSlug=n=>{const b=slugify(n);let s=b;while(db.prepare('select 1 from events where slug=?').get(s))s=b+'-'+crypto.randomBytes(2).toString('hex');return s};
const TYPES=['text','textarea','email','phone','number','select','radio','checkbox','date'];
const SEC=['about','schedule','speakers','sponsors','venue','faqs','contact'];
const view=e=>({...e,theme:J(e.theme,{}),sections:J(e.sections,[]),form_fields:J(e.form_fields,[]),
  tickets:db.prepare('select t.id,t.name,t.quantity,(select count(*) from registrations r where r.ticket_id=t.id) taken from tickets t where event_id=?').all(e.id)});
function clean(b){
  const name=str(b.name,150);if(!name)bad('Event name is required');
  for(const k of['date','reg_start','reg_end'])if(b[k]&&!DATE.test(b[k]))bad(k+' must be YYYY-MM-DD');
  if(b.reg_start&&b.reg_end&&b.reg_start>b.reg_end)bad('Registration end must be after start');
  if(b.start_time&&b.end_time&&b.start_time>=b.end_time)bad('End time must be after start time');
  if(b.reg_end&&b.date&&b.reg_end>b.date)bad('Registration must close on or before the event date');
  const max=b.max_regs===''||b.max_regs==null?null:parseInt(b.max_regs);if(max!==null&&!(max>0))bad('Max registrations must be a positive number');
  const th=b.theme||{},theme={color:/^#[0-9a-f]{6}$/i.test(th.color)?th.color:'#4f46e5',layout:th.layout==='minimal'?'minimal':'classic',font:['system-ui','Georgia, serif','ui-monospace, monospace'].includes(th.font)?th.font:'system-ui',headline:str(th.headline,150),highlights:str(th.highlights,1000),gallery:(Array.isArray(th.gallery)?th.gallery:[]).slice(0,6).map(img).filter(Boolean),video:vidOk(th.video)};
  const sections=(Array.isArray(b.sections)?b.sections:[]).slice(0,20).map(s=>({type:SEC.includes(s.type)?s.type:'about',title:str(s.title,100),body:str(s.body,4000),image:img(s.image)}));
  const used=new Set(),form_fields=(Array.isArray(b.form_fields)?b.form_fields:[]).slice(0,30).map((f,i)=>{
    if(!TYPES.includes(f.type))bad('Bad field type');const label=str(f.label,100);if(!label)bad('Every form field needs a label');
    const options=Array.isArray(f.options)?f.options.map(o=>str(o,80)).filter(Boolean).slice(0,30):[];
    if(['select','radio','checkbox'].includes(f.type)&&!options.length)bad(`"${label}" needs at least one option`);
    return{key:'f'+(i+1),label,type:f.type,required:!!f.required,options,min:f.min===''||f.min==null?null:Number(f.min),max:f.max===''||f.max==null?null:Number(f.max)}});
  return{name,description:str(b.description,4000),category:str(b.category,60),date:b.date||'',start_time:str(b.start_time,5),end_time:str(b.end_time,5),
    venue:str(b.venue,200),mode:b.mode==='online'?'online':'offline',organizer:str(b.organizer,100),contact:str(b.contact,150),banner:img(b.banner),logo:img(b.logo),
    reg_start:b.reg_start||'',reg_end:b.reg_end||'',max_regs:max,theme:JSON.stringify(theme),sections:JSON.stringify(sections),form_fields:JSON.stringify(form_fields)};
}
function syncTickets(eid,list){
  list=Array.isArray(list)?list:[];const keep=[];
  const names=list.map(t=>str(t.name,60).toLowerCase());if(new Set(names).size!==names.length)bad('Ticket category names must be unique');
  for(const t of list){const name=str(t.name,60),q=parseInt(t.quantity);if(!name||!(q>=0))bad('Each ticket needs a name and a quantity');
    if(t.id){const row=db.prepare('select id from tickets where id=? and event_id=?').get(t.id,eid);if(!row)bad('Bad ticket');
      const taken=db.prepare('select count(*) c from registrations where ticket_id=?').get(t.id).c;if(q<taken)bad(`"${name}" already has ${taken} registrations; quantity cannot go below that`);db.prepare('update tickets set name=?,quantity=? where id=?').run(name,q,t.id);keep.push(+t.id)}
    else keep.push(db.prepare('insert into tickets(event_id,name,quantity) values(?,?,?)').run(eid,name,q).lastInsertRowid)}
  for(const t of db.prepare('select id from tickets where event_id=?').all(eid))
    if(!keep.includes(t.id)){if(db.prepare('select 1 from registrations where ticket_id=?').get(t.id))bad('Cannot delete a ticket category that already has registrations');db.prepare('delete from tickets where id=?').run(t.id)}
}
app.get('/api/events',auth,(req,res)=>res.json(db.prepare('select e.id,e.name,e.slug,e.date,e.status,(select count(*) from registrations where event_id=e.id) regs from events e where org_id=? order by e.id desc').all(req.org.id)));
app.post('/api/events',auth,(req,res)=>{const c=clean(req.body);
  const id=db.transaction(()=>{const r=db.prepare(`insert into events(org_id,slug,name,description,category,date,start_time,end_time,venue,mode,organizer,contact,banner,logo,theme,sections,form_fields,reg_start,reg_end,max_regs) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.org.id,uniqSlug(c.name),c.name,c.description,c.category,c.date,c.start_time,c.end_time,c.venue,c.mode,c.organizer,c.contact,c.banner,c.logo,c.theme,c.sections,c.form_fields,c.reg_start,c.reg_end,c.max_regs);
    syncTickets(r.lastInsertRowid,req.body.tickets);return r.lastInsertRowid})();
  res.json(view(db.prepare('select * from events where id=?').get(id)))});
app.get('/api/events/:id',auth,(req,res)=>res.json(view(own(req))));
app.put('/api/events/:id',auth,(req,res)=>{const e=own(req),c=clean(req.body);
  const have=db.prepare('select count(*) c from registrations where event_id=?').get(e.id).c;if(c.max_regs&&c.max_regs<have)bad(`Max registrations cannot be below the ${have} already registered`);
  db.transaction(()=>{db.prepare(`update events set name=?,description=?,category=?,date=?,start_time=?,end_time=?,venue=?,mode=?,organizer=?,contact=?,banner=?,logo=?,theme=?,sections=?,form_fields=?,reg_start=?,reg_end=?,max_regs=? where id=?`)
    .run(c.name,c.description,c.category,c.date,c.start_time,c.end_time,c.venue,c.mode,c.organizer,c.contact,c.banner,c.logo,c.theme,c.sections,c.form_fields,c.reg_start,c.reg_end,c.max_regs,e.id);syncTickets(e.id,req.body.tickets)})();
  res.json(view(db.prepare('select * from events where id=?').get(e.id)))});
app.post('/api/events/:id/status',auth,(req,res)=>{const e=own(req),s=req.body.status;if(e.status==='taken_down')bad('This event was taken down by the platform admin',403);
  if(!['draft','published','closed','cancelled'].includes(s))bad('Bad status');
  if(s==='published'&&!db.prepare('select 1 from tickets where event_id=?').get(e.id))bad('Add at least one ticket category before publishing');
  db.prepare('update events set status=? where id=?').run(s,e.id);res.json({status:s})});
app.delete('/api/events/:id',auth,(req,res)=>{const e=own(req);db.prepare('delete from events where id=?').run(e.id);res.json({ok:true})});

// ---- participants
function regQuery(req,e){
  let sql='select r.*,t.name ticket from registrations r join tickets t on t.id=r.ticket_id where r.event_id=?',a=[e.id];const q=req.query;
  if(q.q){sql+=' and (r.full_name like ? or r.email like ? or r.phone like ?)';const l='%'+q.q+'%';a.push(l,l,l)}
  if(q.ticket){sql+=' and r.ticket_id=?';a.push(+q.ticket)}
  if(q.from){sql+=' and date(r.created_at)>=?';a.push(q.from)}if(q.to){sql+=' and date(r.created_at)<=?';a.push(q.to)}
  return db.prepare(sql+' order by r.id desc').all(...a).map(r=>({...r,data:J(r.data,{})}));
}
app.get('/api/events/:id/registrations',auth,(req,res)=>{const e=own(req),v=view(e);
  res.json({event:{id:e.id,name:e.name,max_regs:e.max_regs,form_fields:v.form_fields},tickets:v.tickets,
    daily:db.prepare('select date(created_at) d,count(*) c from registrations where event_id=? group by d order by d').all(e.id),total:db.prepare('select count(*) c from registrations where event_id=?').get(e.id).c,rows:regQuery(req,e)})});
app.get('/api/events/:id/export.csv',auth,(req,res)=>{const e=own(req),ff=J(e.form_fields,[]),rows=regQuery(req,e);
  const cell=v=>{v=Array.isArray(v)?v.join('; '):String(v??'');if(/^[=+\-@\t\r]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
  const head=['Registration ID','Name','Email','Phone','Ticket','Registered at',...ff.map(f=>f.label)];
  const out=[head,...rows.map(r=>[r.reg_code,r.full_name,r.email,r.phone,r.ticket,r.created_at,...ff.map(f=>r.data[f.key])])].map(r=>r.map(cell).join(',')).join('\n');
  res.set({'Content-Type':'text/csv','Content-Disposition':`attachment; filename="${e.slug}-participants.csv"`}).send(out)});

// ---- public
function pubState(e,v,total){const today=todayStr();
  if(e.status!=='published')return e.status==='closed'?'Registrations are closed':'Registration unavailable';
  if(e.reg_start&&today<e.reg_start)return 'Registration opens on '+e.reg_start;
  if(e.reg_end&&today>e.reg_end)return 'Registration has ended';
  if(e.max_regs&&total>=e.max_regs||!v.tickets.some(t=>t.quantity-t.taken>0))return 'Sold out';return null}
app.get('/event/:slug',(req,res)=>res.sendFile(require('path').join(__dirname,'public/event.html')));
app.get('/api/public/events/:slug',(req,res)=>{
  const e=db.prepare('select * from events where slug=?').get(req.params.slug);if(!e)bad('Event not found',404);
  const o=loadOrg(req),preview=!!(o&&o.id===e.org_id&&req.query.preview);
  if(!preview&&!['published','closed'].includes(e.status))bad('Event not found',404);
  const v=view(e),total=v.tickets.reduce((s,t)=>s+t.taken,0),capLeft=e.max_regs?Math.max(0,e.max_regs-total):Infinity,
    seats=Math.min(capLeft,v.tickets.reduce((s,t)=>s+Math.max(0,t.quantity-t.taken),0)),org=db.prepare('select name,logo from orgs where id=?').get(e.org_id);
  res.json({name:e.name,description:e.description,category:e.category,date:e.date,start_time:e.start_time,end_time:e.end_time,venue:e.venue,mode:e.mode,organizer:e.organizer,contact:e.contact,
    banner:e.banner,logo:e.logo,theme:v.theme,sections:v.sections,form_fields:v.form_fields,org,preview,
    seatsLeft:seats,reg_start:e.reg_start,reg_end:e.reg_end,
    closedReason:preview&&e.status!=='published'?'Preview only: event is '+e.status:pubState(e,v,total),
    tickets:v.tickets.map(t=>({id:t.id,name:t.name,left:Math.min(capLeft,Math.max(0,t.quantity-t.taken))}))})});
const mailer=process.env.SMTP_HOST?nodemailer.createTransport({host:process.env.SMTP_HOST,port:+process.env.SMTP_PORT||587,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}}):null;
const sendMail=async m=>{m.from=process.env.MAIL_FROM||'events@example.com';try{mailer?await mailer.sendMail(m):console.log('[email not configured]',m.to,m.subject)}catch(x){console.error('Mail failed',x.message)}};
app.post('/api/public/events/:slug/register',(req,res)=>{
  const out=db.transaction(()=>{
    const e=db.prepare('select * from events where slug=?').get(req.params.slug);if(!e)bad('Event not found',404);
    const v=view(e),total=v.tickets.reduce((s,t)=>s+t.taken,0),why=pubState(e,v,total);if(why)bad(why,409);
    const b=req.body,t=v.tickets.find(t=>t.id===+b.ticket_id);if(!t)bad('Choose a ticket category');if(t.quantity-t.taken<=0)bad('This ticket category is sold out',409);
    const name=str(b.full_name,100),email=str(b.email,120).toLowerCase();if(!name)bad('Full name is required');if(!EMAIL.test(email))bad('Valid email required');
    if(db.prepare('select 1 from registrations where event_id=? and email=?').get(e.id,email))bad('This email is already registered',409);
    const ans=b.answers||{},data={};let phone='';
    for(const f of v.form_fields){let x=ans[f.key];const empty=x==null||x===''||(Array.isArray(x)&&!x.length);
      if(empty){if(f.required)bad(`"${f.label}" is required`);continue}
      if(f.type==='checkbox'){if(!Array.isArray(x)||x.some(i=>!f.options.includes(i)))bad(`Invalid choice for "${f.label}"`)}
      else{x=str(x,2000);
        if(f.type==='email'&&!EMAIL.test(x))bad(`"${f.label}" must be a valid email`);
        if(f.type==='phone'){if(!PHONE.test(x))bad(`"${f.label}" must be a valid phone number`);phone=phone||x}
        if(f.type==='number'){const n=Number(x);if(!isFinite(n))bad(`"${f.label}" must be a number`);if(f.min!=null&&n<f.min||f.max!=null&&n>f.max)bad(`"${f.label}" must be between ${f.min??'-∞'} and ${f.max??'∞'}`)}
        if(['text','textarea'].includes(f.type)&&(f.min!=null&&x.length<f.min||f.max!=null&&x.length>f.max))bad(`"${f.label}" must be ${f.min??0} to ${f.max??2000} characters`);
        if(f.type==='date'&&!DATE.test(x))bad(`"${f.label}" must be a date`);
        if(['select','radio'].includes(f.type)&&!f.options.includes(x))bad(`Invalid choice for "${f.label}"`)}
      data[f.key]=x}
    const code='REG-'+crypto.randomBytes(4).toString('hex').toUpperCase();
    db.prepare('insert into registrations(reg_code,event_id,ticket_id,full_name,email,phone,data) values(?,?,?,?,?,?,?)').run(code,e.id,t.id,name,email,phone,JSON.stringify(data));
    return{code,name,email,ticket:t.name,event:e.name,date:e.date,venue:e.venue}})();
  sendMail({to:out.email,subject:`Registration confirmed: ${out.event}`,text:`Hi ${out.name},\n\nYou're registered for ${out.event} (${out.ticket}).\nRegistration ID: ${out.code}\nDate: ${out.date||'TBA'}\nVenue: ${out.venue||'TBA'}\n`});
  QRCode.toDataURL(out.code,{margin:1,width:220}).then(qr=>res.json({...out,qr}),()=>res.json(out))});

// ---- admin (bonus): credentials come from ADMIN_EMAIL / ADMIN_PASSWORD in .env
const adm=(req,res,next)=>{try{if(jwt.verify(req.cookies.a,SECRET).admin)return next()}catch{}res.status(401).json({error:'Admin login required'})};
app.post('/api/admin/login',(req,res)=>{const{ADMIN_EMAIL:E,ADMIN_PASSWORD:P}=process.env;
  const ok=E&&P&&str(req.body.email).toLowerCase()===E.toLowerCase()&&crypto.timingSafeEqual(crypto.createHash('sha256').update(String(req.body.password||'')).digest(),crypto.createHash('sha256').update(P).digest());
  if(!ok)bad('Invalid admin credentials',401);res.cookie('a',jwt.sign({admin:true},SECRET,{expiresIn:'1d'}),{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production'});res.json({ok:true})});
app.post('/api/admin/logout',(req,res)=>{res.clearCookie('a');res.json({ok:true})});
app.get('/api/admin/overview',adm,(req,res)=>res.json({
  totalRegistrations:db.prepare('select count(*) c from registrations').get().c,
  orgs:db.prepare('select o.id,o.name,o.email,o.active,(select count(*) from events where org_id=o.id) events from orgs o order by o.id desc').all(),
  events:db.prepare('select e.id,e.name,e.slug,e.status,o.name org,(select count(*) from registrations where event_id=e.id) regs from events e join orgs o on o.id=e.org_id order by e.id desc').all()}));
app.post('/api/admin/orgs/:id/active',adm,(req,res)=>{db.prepare('update orgs set active=? where id=?').run(req.body.active?1:0,req.params.id);res.json({ok:true})});
app.post('/api/admin/events/:id/takedown',adm,(req,res)=>{db.prepare("update events set status='taken_down' where id=?").run(req.params.id);res.json({ok:true})});
app.get('/admin',(req,res)=>res.sendFile(require('path').join(__dirname,'public/admin.html')));

app.get('/',(req,res)=>res.sendFile(require('path').join(__dirname,'public/app.html')));
app.use('/api',(req,res)=>res.status(404).json({error:'Not found'}));
app.use((e,req,res,n)=>{if(!e.status)console.error(e);res.status(e.status||(e.code?400:500)).json({error:e.status||e.code?e.message:'Server error'})});
app.listen(process.env.PORT||3000,()=>console.log('Running on port '+(process.env.PORT||3000)));
