import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { neon } from '@neondatabase/serverless';

type Env = {
  DATABASE_URL: string;
  JWT_SECRET: string;
  BOOTSTRAP_SECRET: string;
  APP_ORIGIN: string;
  TOKEN_TTL_SECONDS?: string;
  CC_LOOKUP_SECRET: string;
  QR_TOKEN_SECRET: string;
};
type Claims = { sub: string; school: string; role: 'admin'|'gate'|'guardian'; exp: number };
type Vars = { claims: Claims };
const app = new Hono<{ Bindings: Env; Variables: Vars }>();

const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
const json = (c:any, body:any, status=200) => c.json(body,status);
const db = (env:Env) => neon(env.DATABASE_URL);
const hashPassword = async (password:string, salt?:Uint8Array) => {
  const actualSalt=salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:actualSalt.buffer as ArrayBuffer,iterations:100000,hash:'SHA-256'},key,256);
  return {salt:b64u(actualSalt),hash:b64u(new Uint8Array(bits))};
};
const verifyPassword = async (password:string,salt:string,expected:string) => {
  const got=await hashPassword(password,unb64u(salt));
  const a=enc.encode(got.hash),b=enc.encode(expected);
  if(a.length!==b.length)return false;
  let diff=0; for(let i=0;i<a.length;i++) diff|=a[i]^b[i];
  return diff===0;
};
const sign = async (claims:Claims, secret:string) => {
  const head=b64u(enc.encode(JSON.stringify({alg:'HS256',typ:'JWT'})));
  const body=b64u(enc.encode(JSON.stringify(claims)));
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
};
const verify = async (token:string,secret:string):Promise<Claims|null> => {
  try {
    const [h,p,s]=token.split('.');
    const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    const signature=unb64u(s);
    const ok=await crypto.subtle.verify('HMAC',key,signature.buffer as ArrayBuffer,enc.encode(`${h}.${p}`));
    if(!ok)return null;
    const c=JSON.parse(new TextDecoder().decode(unb64u(p))) as Claims;
    return c.exp>Date.now()/1000?c:null;
  } catch { return null; }
};
// Re-check active membership on every request so deactivated accounts lose access immediately.
const auth = async (c:any,next:any) => {
  const token=(c.req.header('authorization')||'').replace(/^Bearer\s+/i,'');
  const claims=await verify(token,c.env.JWT_SECRET);
  if(!claims)return json(c,{error:'Sessão inválida ou expirada.'},401);
  const sql=db(c.env);
  const membership=await sql.query(`SELECT 1 FROM school_pickup.app_users u
    JOIN school_pickup.school_memberships m ON m.user_id=u.id
    WHERE u.id=$1 AND u.active=true AND m.school_id=$2 AND u.role=$3 LIMIT 1`,[claims.sub,claims.school,claims.role]);
  if(!membership.length)return json(c,{error:'Acesso desativado ou sem associação à escola.'},401);
  c.set('claims',claims); return next();
};
const role = (...roles:Claims['role'][]) => async (c:any,next:any) => {
  if(!roles.includes(c.get('claims').role))return json(c,{error:'Sem permissões para esta operação.'},403);
  return next();
};
const audit = async (sql:any,school:string,actor:string|null,action:string,entity:string,id:string|null,metadata={}) => {
  await sql.query('INSERT INTO school_pickup.audit_logs (school_id,actor_user_id,action,entity_type,entity_id,metadata) VALUES ($1,$2,$3,$4,$5,$6::jsonb)',[school,actor,action,entity,id,JSON.stringify(metadata)]);
};
app.use('*',async(c,next)=>{
  const origin=c.env.APP_ORIGIN;
  return cors({origin:origin==='*'?'*':origin,allowMethods:['GET','POST','PATCH','DELETE','OPTIONS'],allowHeaders:['Content-Type','Authorization'],maxAge:86400})(c,next);
});

app.get('/health',c=>json(c,{ok:true,service:'school-pickup-api'}));
// Public, read-only display: expose only the minimum student information needed at the school entrance.
app.get('/v1/public/calls',async c=>{
  const sql=db(c.env);
  const schoolRows=await sql.query("SELECT timezone FROM school_pickup.schools WHERE id='9fe4610b-bd6c-4749-aaff-0afa4f15a521' AND active=true");
  const timezone=schoolRows[0]?.timezone||'Europe/Lisbon';
  const rows=await sql.query(`SELECT
      pr.id,
      CASE
        WHEN array_length(regexp_split_to_array(trim(s.full_name),'\\s+'),1)>1
          THEN split_part(trim(s.full_name),' ',1)||' '||left(split_part(trim(s.full_name),' ',array_length(regexp_split_to_array(trim(s.full_name),'\\s+'),1)),1)||'.'
        ELSE split_part(trim(s.full_name),' ',1)
      END AS display_name,
      s.school_year,s.class_name,pr.status,pr.requested_at,pr.at_gate_at
    FROM school_pickup.pickup_requests pr
    JOIN school_pickup.students s ON s.id=pr.student_id
    JOIN school_pickup.schools sc ON sc.id=pr.school_id
    WHERE sc.id='9fe4610b-bd6c-4749-aaff-0afa4f15a521' AND sc.active=true AND pr.status IN ('announced','at_gate')
      AND s.active=true
    ORDER BY CASE WHEN pr.status='at_gate' THEN 0 ELSE 1 END,pr.requested_at ASC
    LIMIT 50`);
  const waitAverages=await sql.query(`SELECT s.school_year,
      ROUND(AVG(EXTRACT(EPOCH FROM (pr.at_gate_at-pr.requested_at))))::int AS average_seconds,
      COUNT(*)::int AS sample_count
    FROM school_pickup.pickup_requests pr
    JOIN school_pickup.students s ON s.id=pr.student_id
    WHERE pr.school_id='9fe4610b-bd6c-4749-aaff-0afa4f15a521'
      AND s.active=true
      -- Include the full day's completed pickup history, not just requests still visible in the live queue.
      -- A wait interval is measurable once the student reaches the gate; completed requests remain part of the day's average.
      AND pr.status IN ('at_gate','completed')
      AND pr.at_gate_at IS NOT NULL
      AND pr.requested_at >= ((now() AT TIME ZONE $1)::date::timestamp AT TIME ZONE $1)
      AND pr.requested_at < (((now() AT TIME ZONE $1)::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)
      AND pr.at_gate_at >= ((now() AT TIME ZONE $1)::date::timestamp AT TIME ZONE $1)
      AND pr.at_gate_at < (((now() AT TIME ZONE $1)::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)
    GROUP BY s.school_year
    ORDER BY s.school_year`,[timezone]);
  return json(c,{calls:rows,waitAverages});
});


app.post('/v1/auth/register-guardian',async c=>{
  const body=await c.req.json<any>();
  const fullName=String(body.fullName??'').trim();
  const email=String(body.email??'').trim().toLowerCase();
  const password=String(body.password??'');
  const cc=String(body.cc??'').trim();
  const phone=normalizePhone(String(body.phone??''));
  if(!fullName||!email||!password||!cc||!phone)return json(c,{error:'Nome, email, telemóvel, password e Cartão de Cidadão são obrigatórios.'},400);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(c,{error:'Indica um endereço de email válido.'},400);
  if(password.length<12)return json(c,{error:'A password deve ter pelo menos 12 caracteres.'},400);
  if(!c.env.CC_LOOKUP_SECRET||c.env.CC_LOOKUP_SECRET.length<32)return json(c,{error:'O registo ainda não está configurado.'},503);
  const sql=db(c.env),hash=await ccDigest(cc,c.env.CC_LOOKUP_SECRET);
  const guardianMatches=await sql.query('SELECT id,school_id,phone FROM school_pickup.guardians WHERE cc_lookup_hmac=$1 AND active=true',[hash]);
  const authorizedMatches=await sql.query('SELECT id,school_id,phone FROM school_pickup.authorized_pickup_people WHERE cc_lookup_hmac=$1 AND active=true',[hash]);
  const matches=[...guardianMatches,...authorizedMatches];
  if(!matches.length)return json(c,{error:'Não foi possível criar a conta. Contacta a secretaria.'},400);
  const schoolIds=[...new Set(matches.map((m:any)=>m.school_id))];
  if(schoolIds.length!==1)return json(c,{error:'Não foi possível criar a conta. Contacta a secretaria.'},400);
  const schoolId=schoolIds[0];
  const phoneMatches=matches.some((person:any)=>person.school_id===schoolId&&normalizePhone(String(person.phone??''))===phone);
  if(!phoneMatches)return json(c,{error:'Não foi possível criar a conta. Contacta a secretaria.'},400);
  const duplicate=await sql.query('SELECT id FROM school_pickup.app_users WHERE lower(email)=lower($1) OR phone=$2 LIMIT 1',[email,phone]);
  if(duplicate.length)return json(c,{error:'Não foi possível criar a conta. Contacta a secretaria.'},400);
  const credentials=await hashPassword(password);
  try{
    const created=await sql.query(`INSERT INTO school_pickup.app_users(auth_subject,email,phone,full_name,role)
      VALUES($1,$1,$2,$3,'guardian') RETURNING id,full_name,email,phone,role`,[email,phone,fullName]);
    const user=created[0];
    await sql.query('INSERT INTO school_pickup.password_credentials(user_id,password_salt,password_hash) VALUES($1,$2,$3)',[user.id,credentials.salt,credentials.hash]);
    await sql.query('INSERT INTO school_pickup.school_memberships(school_id,user_id) VALUES($1,$2)',[schoolId,user.id]);
    await sql.query('UPDATE school_pickup.guardians SET user_id=$1,phone=$4,active=true WHERE cc_lookup_hmac=$2 AND school_id=$3',[user.id,hash,schoolId,phone]);
    await sql.query('UPDATE school_pickup.authorized_pickup_people SET user_id=$1,phone=$4 WHERE cc_lookup_hmac=$2 AND school_id=$3 AND active=true',[user.id,hash,schoolId,phone]);
    await audit(sql,schoolId,user.id,'guardian.self_registered','app_user',user.id,{email,matchedGuardianRecords:guardianMatches.length,matchedAuthorizedRecords:authorizedMatches.length});
    const ttl=Math.min(Math.max(Number(c.env.TOKEN_TTL_SECONDS||43200),300),86400);
    const claims:Claims={sub:user.id,school:schoolId,role:'guardian',exp:Math.floor(Date.now()/1000)+ttl};
    return json(c,{token:await sign(claims,c.env.JWT_SECRET),expiresIn:ttl,user:{id:user.id,name:user.full_name,role:user.role,schoolId,email:user.email,phone:user.phone}},201);
  }catch(e:any){
    if(e?.code==='23505')return json(c,{error:'Não foi possível criar a conta. Contacta a secretaria.'},400);
    throw e;
  }
});
app.post('/v1/auth/login',async c=>{
  const {identifier,password,rememberMe}=await c.req.json<any>();
  const login=String(identifier??'').trim();
  if(!login||!password)return json(c,{error:'Email ou telemóvel e password obrigatórios.'},400);
  const phone=normalizePhone(login);
  const sql=db(c.env);
  const rows=await sql.query(`SELECT u.id,u.full_name,u.role,u.email,u.phone,m.school_id,pc.password_salt,pc.password_hash
    FROM school_pickup.app_users u
    JOIN school_pickup.password_credentials pc ON pc.user_id=u.id
    JOIN school_pickup.school_memberships m ON m.user_id=u.id
    WHERE (lower(u.email)=lower($1) OR ($2::text IS NOT NULL AND u.phone=$2)) AND u.active=true LIMIT 1`,[login,phone]);
  if(!rows.length||!await verifyPassword(password,rows[0].password_salt,rows[0].password_hash))return json(c,{error:'Credenciais inválidas.'},401);
  // Guardian sessions may persist for 30 days when explicitly requested on a trusted device.
  const ttl=rows[0].role==='guardian'&&rememberMe===true
    ? 30*24*60*60
    : Math.min(Math.max(Number(c.env.TOKEN_TTL_SECONDS||43200),300),86400);
  const claims:Claims={sub:rows[0].id,school:rows[0].school_id,role:rows[0].role,exp:Math.floor(Date.now()/1000)+ttl};
  return json(c,{token:await sign(claims,c.env.JWT_SECRET),expiresIn:ttl,user:{id:rows[0].id,name:rows[0].full_name,role:rows[0].role,schoolId:rows[0].school_id,email:rows[0].email,phone:rows[0].phone||''}});
});
app.get('/v1/me',auth,async c=>{const cl=c.get('claims'),sql=db(c.env);const rows=await sql.query('SELECT id,full_name,role,email,phone FROM school_pickup.app_users WHERE id=$1 AND active=true',[cl.sub]);return json(c,{user:{...cl,id:rows[0]?.id,name:rows[0]?.full_name||'Utilizador',email:rows[0]?.email,phone:rows[0]?.phone||''}});});
app.patch('/v1/me',auth,async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env);
  const phone=normalizePhone(String(b.phone??''));
  if(!phone)return json(c,{error:'Indica um número de telemóvel válido.'},400);
  try{
    const rows=await sql.query('UPDATE school_pickup.app_users SET phone=$2 WHERE id=$1 AND active=true RETURNING id,full_name,role,email,phone',[cl.sub,phone]);
    if(!rows.length)return json(c,{error:'Conta não encontrada.'},404);
    await sql.query('UPDATE school_pickup.guardians SET phone=$2 WHERE user_id=$1',[cl.sub,phone]);
    await sql.query('UPDATE school_pickup.authorized_pickup_people SET phone=$2 WHERE user_id=$1',[cl.sub,phone]);
    await audit(sql,cl.school,cl.sub,'profile.phone_updated','app_user',cl.sub);
    return json(c,{user:rows[0]});
  }catch(e:any){if(e?.code==='23505')return json(c,{error:'Este número de telemóvel já está associado a outra conta.'},409);throw e;}
});

app.get('/v1/contacts',auth,role('admin'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const rows=await sql.query(`WITH contact_rows AS (
    SELECT g.cc_lookup_hmac,g.cc_encrypted,g.full_name,g.phone,'guardian'::text AS person_role,s.id::text AS student_id,
      s.student_number,s.full_name AS student_name,s.school_year,s.class_name
    FROM school_pickup.guardians g
    JOIN school_pickup.student_guardians sg ON sg.guardian_id=g.id
    JOIN school_pickup.students s ON s.id=sg.student_id
    WHERE g.school_id=$1 AND g.cc_lookup_hmac IS NOT NULL AND g.active=true
    UNION ALL
    SELECT ap.cc_lookup_hmac,ap.cc_encrypted,ap.full_name,ap.phone,'authorized'::text,s.id::text,
      s.student_number,s.full_name,s.school_year,s.class_name
    FROM school_pickup.authorized_pickup_people ap
    JOIN school_pickup.students s ON s.id=ap.student_id
    WHERE ap.school_id=$1 AND ap.cc_lookup_hmac IS NOT NULL AND ap.active=true
  )
  SELECT encode(cc_lookup_hmac,'hex') AS id,max(full_name) AS full_name,max(phone) AS phone,bool_or(cc_encrypted IS NOT NULL) AS cc_available,
    string_agg(DISTINCT CASE person_role WHEN 'guardian' THEN 'Encarregado' ELSE 'Autorizado' END,', ') AS roles,
    string_agg(DISTINCT student_number,', ' ORDER BY student_number) AS students,
    jsonb_agg(DISTINCT jsonb_build_object('student_id',student_id,'student_number',student_number,
      'student_name',student_name,'school_year',school_year,'class_name',class_name,'role',person_role)) AS associations
  FROM contact_rows GROUP BY cc_lookup_hmac ORDER BY max(full_name)`,[cl.school]);
  return json(c,{contacts:rows});
});
app.get('/v1/contact-students',auth,role('admin'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const rows=await sql.query(`SELECT s.id,s.student_number,s.full_name,s.school_year,s.class_name,
    (SELECT count(DISTINCT sg.guardian_id)::int FROM school_pickup.student_guardians sg
      JOIN school_pickup.guardians g ON g.id=sg.guardian_id
      WHERE sg.student_id=s.id AND g.active=true) AS guardian_count
    FROM school_pickup.students s WHERE s.school_id=$1 AND s.active=true ORDER BY s.full_name`,[cl.school]);
  return json(c,{students:rows});
});
app.post('/v1/contacts',auth,role('admin'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env);
  const fullName=String(b.fullName??'').trim(),cc=String(b.cc??'').trim();
  const phone=String(b.phone??'').trim()?normalizePhone(String(b.phone)):null;
  const associations=Array.isArray(b.associations)?b.associations:[];
  const valid=associations.every((x:any)=>x&&typeof x.studentId==='string'&&['guardian','authorized'].includes(x.role));
  const uniqueStudents=new Set(associations.map((x:any)=>x.studentId));
  if(!fullName||!cc||!associations.length||!valid||uniqueStudents.size!==associations.length)return json(c,{error:'Indica nome, Cartão de Cidadão e uma associação válida por aluno.'},400);
  if(String(b.phone??'').trim()&&!phone)return json(c,{error:'Indica um número de telemóvel válido.'},400);
  if(!c.env.CC_LOOKUP_SECRET||c.env.CC_LOOKUP_SECRET.length<32)return json(c,{error:'Configuração de identificação em falta.'},503);
  const hash=await ccDigest(cc,c.env.CC_LOOKUP_SECRET);
  if(!hash)return json(c,{error:'Cartão de Cidadão inválido.'},400);
  const studentIds=[...uniqueStudents];
  const students=await sql.query('SELECT id FROM school_pickup.students WHERE school_id=$1 AND id=ANY($2::uuid[])',[cl.school,studentIds]);
  if(students.length!==studentIds.length)return json(c,{error:'Um ou mais alunos selecionados não foram encontrados.'},400);
  const existing=await sql.query(`SELECT 1 FROM school_pickup.guardians WHERE school_id=$1 AND cc_lookup_hmac=$2 AND active=true
    UNION ALL SELECT 1 FROM school_pickup.authorized_pickup_people WHERE school_id=$1 AND cc_lookup_hmac=$2 AND active=true LIMIT 1`,[cl.school,hash]);
  if(existing.length)return json(c,{error:'Já existe uma pessoa com este Cartão de Cidadão. Atualiza o registo existente.'},409);
  try{
    const guardianAssociations=associations.filter((x:any)=>x.role==='guardian').map((x:any)=>x.studentId);
    const authorizedAssociations=associations.filter((x:any)=>x.role==='authorized').map((x:any)=>x.studentId);
    for(const studentId of guardianAssociations){
      const count=await sql.query(`SELECT count(DISTINCT sg.guardian_id)::int AS total FROM school_pickup.student_guardians sg
        JOIN school_pickup.guardians g ON g.id=sg.guardian_id
        WHERE sg.student_id=$1 AND g.active=true`,[studentId]);
      if(Number(count[0]?.total||0)>=2)return json(c,{error:'Este aluno já tem dois encarregados de educação. Só podes associar pessoas autorizadas.'},409);
    }
    if(guardianAssociations.length){
      const g=await sql.query('INSERT INTO school_pickup.guardians(school_id,full_name,cc_lookup_hmac,phone,active) VALUES($1,$2,$3,$4,true) RETURNING id',[cl.school,fullName,hash,phone]);
      await sql.query("INSERT INTO school_pickup.student_guardians(student_id,guardian_id,relationship_label) SELECT unnest($1::uuid[]),$2,'encarregado' ON CONFLICT DO NOTHING",[guardianAssociations,g[0].id]);
    }
    for(const studentId of authorizedAssociations)await sql.query('INSERT INTO school_pickup.authorized_pickup_people(school_id,student_id,full_name,cc_lookup_hmac,phone) VALUES($1,$2,$3,$4,$5)',[cl.school,studentId,fullName,hash,phone]);
    await audit(sql,cl.school,cl.sub,'contact.created','person',null,{associationCount:associations.length});
    return json(c,{created:true},201);
  }catch(e:any){if(e?.code==='23505')return json(c,{error:'Já existe uma pessoa ou conta com estes dados.'},409);throw e;}
});
app.patch('/v1/contacts/:id',auth,role('admin'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env),id=c.req.param('id');
  if(!/^[0-9a-f]{64}$/i.test(id))return json(c,{error:'Contacto inválido.'},400);
  const currentHash=Uint8Array.from((id.match(/.{1,2}/g)||[]).map((x:string)=>parseInt(x,16)));
  const matches=await sql.query(`SELECT cc_encrypted FROM school_pickup.guardians WHERE school_id=$1 AND cc_lookup_hmac=$2
    UNION ALL SELECT cc_encrypted FROM school_pickup.authorized_pickup_people WHERE school_id=$1 AND cc_lookup_hmac=$2`,[cl.school,currentHash]);
  if(!matches.length)return json(c,{error:'Contacto não encontrado.'},404);
  if(!matches.some((row:any)=>row.cc_encrypted)&&!String(b.cc??'').trim())return json(c,{error:'Este contacto ainda não tem o CC guardado de forma segura. Introduz o Cartão de Cidadão para o disponibilizar à Portaria.'},400);
  const fullName=String(b.fullName??'').trim(),phone=String(b.phone??'').trim()?normalizePhone(String(b.phone)):null;
  const associations=Array.isArray(b.associations)?b.associations:[];
  const valid=associations.every((x:any)=>x&&typeof x.studentId==='string'&&['guardian','authorized'].includes(x.role));
  const uniqueStudents=new Set(associations.map((x:any)=>x.studentId));
  if(!fullName||!associations.length||!valid||uniqueStudents.size!==associations.length)return json(c,{error:'Cada aluno deve ter exatamente um perfil: encarregado ou autorizado.'},400);
  if(String(b.phone??'').trim()&&!phone)return json(c,{error:'Indica um número de telemóvel válido.'},400);
  const studentIds=[...uniqueStudents];
  const students=await sql.query('SELECT id FROM school_pickup.students WHERE school_id=$1 AND id=ANY($2::uuid[])',[cl.school,studentIds]);
  if(students.length!==studentIds.length)return json(c,{error:'Um ou mais alunos selecionados não foram encontrados.'},400);
  let newHash=currentHash;
  let newEncrypted:Uint8Array|null=null;
  if(String(b.cc??'').trim()){
    if(!c.env.CC_LOOKUP_SECRET||c.env.CC_LOOKUP_SECRET.length<32)return json(c,{error:'Configuração de identificação em falta.'},503);
    const changedHash=await ccDigest(String(b.cc).trim(),c.env.CC_LOOKUP_SECRET);
    if(!changedHash)return json(c,{error:'Cartão de Cidadão inválido.'},400);
    newHash=Uint8Array.from(changedHash);
    newEncrypted=await encryptCC(String(b.cc).trim(),c.env.CC_LOOKUP_SECRET);
  }
  try{
    const guardianRows=await sql.query('SELECT id,user_id FROM school_pickup.guardians WHERE school_id=$1 AND cc_lookup_hmac=$2',[cl.school,currentHash]);
    const authorizedRows=await sql.query('SELECT id,student_id,user_id FROM school_pickup.authorized_pickup_people WHERE school_id=$1 AND cc_lookup_hmac=$2',[cl.school,currentHash]);
    const linkedUserId=guardianRows[0]?.user_id||authorizedRows[0]?.user_id||null;
    const guardianAssociations=associations.filter((x:any)=>x.role==='guardian').map((x:any)=>x.studentId);
    const authorizedAssociations=associations.filter((x:any)=>x.role==='authorized').map((x:any)=>x.studentId);
    const currentGuardianIds=guardianRows.map((x:any)=>x.id);
    for(const studentId of guardianAssociations){
      const count=await sql.query(`SELECT count(DISTINCT sg.guardian_id)::int AS total FROM school_pickup.student_guardians sg
        JOIN school_pickup.guardians g ON g.id=sg.guardian_id
        WHERE sg.student_id=$1 AND g.active=true AND NOT (sg.guardian_id=ANY($2::uuid[]))`,[studentId,currentGuardianIds]);
      if(Number(count[0]?.total||0)>=2)return json(c,{error:'Este aluno já tem dois encarregados de educação. Só podes associar pessoas autorizadas.'},409);
    }
    if(guardianAssociations.length){
      let guardianId=guardianRows[0]?.id;
      if(guardianId)await sql.query('UPDATE school_pickup.guardians SET full_name=$3,phone=$4,cc_lookup_hmac=$5,cc_encrypted=COALESCE($6,cc_encrypted),active=true WHERE school_id=$1 AND cc_lookup_hmac=$2',[cl.school,currentHash,fullName,phone,newHash,newEncrypted]);
      else {const g=await sql.query('INSERT INTO school_pickup.guardians(school_id,full_name,phone,cc_lookup_hmac,cc_encrypted,user_id,active) VALUES($1,$2,$3,$4,$5,$6,true) RETURNING id',[cl.school,fullName,phone,newHash,newEncrypted,linkedUserId]);guardianId=g[0].id;}
      await sql.query('DELETE FROM school_pickup.student_guardians WHERE guardian_id=$1',[guardianId]);
      await sql.query("INSERT INTO school_pickup.student_guardians(student_id,guardian_id,relationship_label) SELECT unnest($1::uuid[]),$2,'encarregado' ON CONFLICT DO NOTHING",[guardianAssociations,guardianId]);
    }else if(guardianRows.length){
      await sql.query('DELETE FROM school_pickup.student_guardians WHERE guardian_id=ANY($1::uuid[])',[guardianRows.map((x:any)=>x.id)]);
      await sql.query('UPDATE school_pickup.guardians SET active=false,cc_lookup_hmac=$3,cc_encrypted=COALESCE($4,cc_encrypted),full_name=$5,phone=$6 WHERE school_id=$1 AND cc_lookup_hmac=$2',[cl.school,currentHash,newHash,newEncrypted,fullName,phone]);
    }
    if(authorizedRows.length)await sql.query('UPDATE school_pickup.authorized_pickup_people SET active=false,cc_lookup_hmac=$3,cc_encrypted=COALESCE($4,cc_encrypted),full_name=$5,phone=$6 WHERE school_id=$1 AND cc_lookup_hmac=$2',[cl.school,currentHash,newHash,newEncrypted,fullName,phone]);
    for(const studentId of authorizedAssociations){
      const existing=authorizedRows.find((x:any)=>x.student_id===studentId);
      if(existing)await sql.query('UPDATE school_pickup.authorized_pickup_people SET active=true,full_name=$2,phone=$3,cc_lookup_hmac=$4,cc_encrypted=COALESCE($5,cc_encrypted),user_id=$6 WHERE id=$1',[existing.id,fullName,phone,newHash,newEncrypted,linkedUserId]);
      else await sql.query('INSERT INTO school_pickup.authorized_pickup_people(school_id,student_id,full_name,phone,cc_lookup_hmac,cc_encrypted,user_id,active) VALUES($1,$2,$3,$4,$5,$6,$7,true)',[cl.school,studentId,fullName,phone,newHash,newEncrypted,linkedUserId]);
    }
    const linkedUsers=[...guardianRows.map((x:any)=>x.user_id),...authorizedRows.map((x:any)=>x.user_id)].filter(Boolean);
    if(linkedUsers.length)await sql.query('UPDATE school_pickup.app_users SET full_name=$2,phone=$3 WHERE id=ANY($1::uuid[])',[linkedUsers,fullName,phone]);
    await audit(sql,cl.school,cl.sub,'contact.updated','person',null,{associationCount:associations.length});
    return json(c,{updated:true});
  }catch(e:any){if(e?.code==='23505')return json(c,{error:'O Cartão de Cidadão ou telemóvel já está associado a outra pessoa.'},409);throw e;}
});
app.get('/v1/users',auth,role('admin'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const rows=await sql.query(`SELECT u.id,u.full_name,u.email,u.phone,u.active,u.created_at
    FROM school_pickup.app_users u
    JOIN school_pickup.school_memberships m ON m.user_id=u.id
    WHERE m.school_id=$1 AND u.role='gate'
    ORDER BY u.active DESC,u.full_name`,[cl.school]);
  return json(c,{users:rows});
});
app.post('/v1/users',auth,role('admin'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>();
  const fullName=String(b.fullName??'').trim(),email=String(b.email??'').trim().toLowerCase(),phone=normalizePhone(String(b.phone??'')),password=String(b.password??'');
  if(!fullName||!email||!phone||!password)return json(c,{error:'Nome, email, telemóvel e password são obrigatórios.'},400);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(c,{error:'Indica um endereço de email válido.'},400);
  if(password.length<12)return json(c,{error:'A password deve ter pelo menos 12 caracteres.'},400);
  const sql=db(c.env);
  const duplicate=await sql.query('SELECT id FROM school_pickup.app_users WHERE lower(email)=lower($1) OR phone=$2 LIMIT 1',[email,phone]);
  if(duplicate.length)return json(c,{error:'Já existe um utilizador com este email.'},409);
  const credentials=await hashPassword(password);
  try{
    const created=await sql.query(`INSERT INTO school_pickup.app_users(auth_subject,email,phone,full_name,role)
      VALUES($1,$1,$2,$3,'gate') RETURNING id,full_name,email,phone,active,created_at`,[email,phone,fullName]);
    const user=created[0];
    await sql.query('INSERT INTO school_pickup.password_credentials(user_id,password_salt,password_hash) VALUES($1,$2,$3)',[user.id,credentials.salt,credentials.hash]);
    await sql.query('INSERT INTO school_pickup.school_memberships(school_id,user_id) VALUES($1,$2)',[cl.school,user.id]);
    await audit(sql,cl.school,cl.sub,'gate_user.created','app_user',user.id,{email});
    return json(c,{user},201);
  }catch(e:any){
    if(e?.code==='23505')return json(c,{error:'Já existe um utilizador com este email.'},409);
    throw e;
  }
});
app.patch('/v1/users/:id',auth,role('admin'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env),id=c.req.param('id');
  const active=Boolean(b.active);
  const phone=b.phone===undefined?null:normalizePhone(String(b.phone));
  if(b.phone!==undefined&&!phone)return json(c,{error:'Indica um número de telemóvel válido.'},400);
  const rows=await sql.query(`UPDATE school_pickup.app_users u SET active=COALESCE($3,u.active),phone=COALESCE($4,u.phone)
    WHERE u.id=$1 AND u.role='gate' AND EXISTS(
      SELECT 1 FROM school_pickup.school_memberships m WHERE m.user_id=u.id AND m.school_id=$2
    ) RETURNING u.id,u.full_name,u.email,u.phone,u.active,u.created_at`,[id,cl.school,b.active===undefined?null:active,phone]);
  if(!rows.length)return json(c,{error:'Utilizador de Portaria não encontrado.'},404);
  const action=b.active===undefined?'gate_user.updated':active?'gate_user.activated':'gate_user.deactivated';
  await audit(sql,cl.school,cl.sub,action,'app_user',id,{email:rows[0].email});
  return json(c,{user:rows[0]});
});





app.get('/v1/guardian/authorized-people',auth,role('guardian'),async c=>{
 const cl=c.get('claims'),sql=db(c.env);
 const rows=await sql.query(`SELECT min(ap.id::text) AS id,ap.full_name,encode(ap.cc_lookup_hmac,'hex') AS person_key,
   json_agg(json_build_object('id',s.id,'full_name',s.full_name,'school_year',s.school_year,'class_name',s.class_name) ORDER BY s.full_name) AS students
   FROM school_pickup.authorized_pickup_people ap
   JOIN school_pickup.students s ON s.id=ap.student_id
   JOIN school_pickup.student_guardians sg ON sg.student_id=s.id
   JOIN school_pickup.guardians g ON g.id=sg.guardian_id
   WHERE ap.school_id=$1 AND ap.active=true AND s.active=true AND g.user_id=$2 AND g.school_id=$1 AND g.active=true
   GROUP BY ap.full_name,ap.cc_lookup_hmac ORDER BY ap.full_name`,[cl.school,cl.sub]);
 return json(c,{people:rows});
});
app.post('/v1/guardian/authorized-people',auth,role('guardian'),async c=>{
 const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env);
 const fullName=String(b.fullName??'').trim(),cc=String(b.cc??'').trim(),phone=normalizePhone(String(b.phone??'')),studentIds=Array.isArray(b.studentIds)?[...new Set(b.studentIds.map((x:any)=>String(x)))]:[];
 if(!fullName||!cc||!phone||!studentIds.length)return json(c,{error:'Nome, Cartão de Cidadão, telemóvel e pelo menos um aluno são obrigatórios.'},400);
 if(!c.env.CC_LOOKUP_SECRET||c.env.CC_LOOKUP_SECRET.length<32)return json(c,{error:'A gestão de autorizações ainda não está configurada.'},503);
 const own=await sql.query(`SELECT count(DISTINCT s.id)::int AS count FROM school_pickup.guardians g JOIN school_pickup.student_guardians sg ON sg.guardian_id=g.id JOIN school_pickup.students s ON s.id=sg.student_id WHERE g.user_id=$1 AND g.school_id=$2 AND g.active=true AND s.active=true AND s.id=ANY($3::uuid[])`,[cl.sub,cl.school,studentIds]);
 if(!own.length||own[0].count!==studentIds.length)return json(c,{error:'Um ou mais alunos não estão associados à tua conta.'},403);
 const encrypted=await encryptCC(cc,c.env.CC_LOOKUP_SECRET),digest=await ccDigest(cc,c.env.CC_LOOKUP_SECRET);
 for(const studentId of studentIds){
  const found=await sql.query('SELECT id FROM school_pickup.authorized_pickup_people WHERE school_id=$1 AND student_id=$2 AND cc_lookup_hmac=$3 LIMIT 1',[cl.school,studentId,digest]);
  if(found.length)await sql.query('UPDATE school_pickup.authorized_pickup_people SET full_name=$1,phone=$2,cc_encrypted=$3,active=true WHERE id=$4',[fullName,phone,encrypted,found[0].id]);
  else await sql.query('INSERT INTO school_pickup.authorized_pickup_people(school_id,student_id,full_name,phone,cc_encrypted,cc_lookup_hmac,active) VALUES($1,$2,$3,$4,$5,$6,true)',[cl.school,studentId,fullName,phone,encrypted,digest]);
 }
 await audit(sql,cl.school,cl.sub,'guardian.authorized_person.created','authorized_pickup_person',null,{studentCount:studentIds.length});
 return json(c,{ok:true},201);
});
app.patch('/v1/guardian/authorized-people/:id',auth,role('guardian'),async c=>{
 const cl=c.get('claims'),id=c.req.param('id'),sql=db(c.env);
 const rows=await sql.query(`SELECT ap.cc_lookup_hmac FROM school_pickup.authorized_pickup_people ap
 JOIN school_pickup.students s ON s.id=ap.student_id JOIN school_pickup.student_guardians sg ON sg.student_id=s.id
 JOIN school_pickup.guardians g ON g.id=sg.guardian_id
 WHERE ap.id=$1 AND ap.school_id=$2 AND g.user_id=$3 AND g.active=true LIMIT 1`,[id,cl.school,cl.sub]);
 if(!rows.length)return json(c,{error:'Autorizado não encontrado ou sem permissões.'},404);
 await sql.query(`UPDATE school_pickup.authorized_pickup_people ap SET active=false WHERE ap.school_id=$1 AND ap.cc_lookup_hmac=$2
 AND EXISTS(SELECT 1 FROM school_pickup.student_guardians sg JOIN school_pickup.guardians g ON g.id=sg.guardian_id WHERE sg.student_id=ap.student_id AND g.user_id=$3 AND g.school_id=$1 AND g.active=true)`,[cl.school,rows[0].cc_lookup_hmac,cl.sub]);
 await audit(sql,cl.school,cl.sub,'guardian.authorized_person.removed','authorized_pickup_person',id,{});
 return json(c,{ok:true});
});
app.get('/v1/guardian/temporary-authorizations',auth,role('guardian'),async c=>{
 const cl=c.get('claims'),sql=db(c.env);
 const rows=await sql.query(`SELECT a.id,a.third_party_name AS full_name,a.phone,TO_CHAR(a.valid_on,'YYYY-MM-DD') AS valid_on,a.used_at,a.revoked_at,a.created_at,a.token_encrypted,
  json_agg(json_build_object('id',s.id,'full_name',s.full_name,'school_year',s.school_year,'class_name',s.class_name) ORDER BY s.full_name) AS students
  FROM school_pickup.pickup_authorizations a
  JOIN school_pickup.guardians g ON g.id=a.created_by_guardian_id
  LEFT JOIN school_pickup.pickup_authorization_students x ON x.authorization_id=a.id
  JOIN school_pickup.students s ON s.id=COALESCE(x.student_id,a.student_id)
  WHERE a.school_id=$1 AND g.user_id=$2 AND g.active=true
  GROUP BY a.id ORDER BY a.valid_on DESC,a.created_at DESC`,[cl.school,cl.sub]);
 const today=await sql.query("SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date::text AS today");
 const origin=String(c.env.APP_ORIGIN||'').replace(/\/$/,'');
 if(!origin)return json(c,{error:'A origem pública da aplicação não está configurada.'},503);
 const authorizations=await Promise.all(rows.map(async(r:any)=>{
  const validOn=String(r.valid_on).slice(0,10),notExpired=validOn>=today[0].today;
  let encrypted=r.token_encrypted;
  // Registos criados antes da gravação cifrada do token não permitem reconstruir o URL original.
  // Para autorizações ainda válidas e não utilizadas/revogadas, emitir um novo token e guardar a versão cifrada.
  if(!encrypted&&notExpired&&!r.used_at&&!r.revoked_at){
   const token=b64u(crypto.getRandomValues(new Uint8Array(32)));
   encrypted=b64u(await encryptQrToken(token,c.env.QR_TOKEN_SECRET));
   const hash=await qrTokenHash(token);
   const updated=await sql.query(`UPDATE school_pickup.pickup_authorizations SET token_hash=$1,token_encrypted=$2
    WHERE id=$3 AND school_id=$4 AND token_encrypted IS NULL AND used_at IS NULL AND revoked_at IS NULL
    AND valid_on >= (now() AT TIME ZONE 'Europe/Lisbon')::date RETURNING id`,[hash,encrypted,r.id,cl.school]);
   if(updated.length)r.__newToken=token;
   else encrypted=null;
  }
  let token=typeof r.__newToken==='string'?r.__newToken:null;
  if(!token&&encrypted){
   try{token=await decryptQrToken(unb64u(encrypted),c.env.QR_TOKEN_SECRET)||null;}catch{token=null;}
  }
  return {...r,token_encrypted:undefined,url:token?origin+'/autorizacao-temporaria/'+token:null,status:r.revoked_at?'revogada':r.used_at?'utilizada':!notExpired?'expirada':'válida'};
 }));
 return json(c,{authorizations});
});
app.patch('/v1/guardian/temporary-authorizations/:id',auth,role('guardian'),async c=>{
 const cl=c.get('claims'),id=c.req.param('id'),sql=db(c.env);
 const rows=await sql.query(`UPDATE school_pickup.pickup_authorizations a SET revoked_at=now()
 FROM school_pickup.guardians g WHERE a.id=$1 AND a.school_id=$2 AND a.created_by_guardian_id=g.id AND g.user_id=$3 AND g.active=true AND a.used_at IS NULL AND a.revoked_at IS NULL
 RETURNING a.id`,[id,cl.school,cl.sub]);
 if(!rows.length)return json(c,{error:'A autorização não pode ser revogada (pode já ter sido utilizada ou não pertencer à tua conta).'},409);
 await audit(sql,cl.school,cl.sub,'temporary_pickup_authorization.revoked','pickup_authorization',id,{});
 return json(c,{ok:true});
});
app.post('/v1/temporary-authorizations',auth,role('guardian'),async c=>{
 const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env);
 const fullName=String(b.fullName??'').trim(),phone=normalizePhone(String(b.phone??'')),cc=String(b.cc??'').trim(),authorizedDate=String(b.authorizedDate??'').trim();
 const studentIds=Array.isArray(b.studentIds)?[...new Set(b.studentIds.map((id:any)=>String(id)))]:[];
 if(!fullName||!phone||!cc||!/^\d{4}-\d{2}-\d{2}$/.test(authorizedDate)||!studentIds.length)return json(c,{error:'Nome, telemóvel, Cartão de Cidadão, data e pelo menos um aluno são obrigatórios.'},400);
 const dateCheck=await sql.query("SELECT $1::date >= (now() AT TIME ZONE 'Europe/Lisbon')::date AS valid",[authorizedDate]);
 if(!dateCheck[0]?.valid)return json(c,{error:'A data de autorização não pode ser anterior a hoje.'},400);
 const guardian=await sql.query(`SELECT (array_agg(DISTINCT g.id))[1] AS id,count(DISTINCT s.id)::int AS student_count FROM school_pickup.guardians g JOIN school_pickup.student_guardians sg ON sg.guardian_id=g.id JOIN school_pickup.students s ON s.id=sg.student_id WHERE g.user_id=$1 AND g.school_id=$2 AND g.active=true AND s.active=true AND s.id=ANY($3::uuid[])`,[cl.sub,cl.school,studentIds]);
 if(!guardian.length||guardian[0].student_count!==studentIds.length)return json(c,{error:'Um ou mais alunos não estão associados à tua conta como Encarregado de Educação.'},403);
 if(!c.env.QR_TOKEN_SECRET||c.env.QR_TOKEN_SECRET.length<32||!c.env.CC_LOOKUP_SECRET||c.env.CC_LOOKUP_SECRET.length<32)return json(c,{error:'A geração de autorizações temporárias ainda não está configurada.'},503);
 const token=b64u(crypto.getRandomValues(new Uint8Array(32))),tokenHash=await qrTokenHash(token),ccEncrypted=await encryptCC(cc,c.env.CC_LOOKUP_SECRET),ccHmac=await ccDigest(cc,c.env.CC_LOOKUP_SECRET);
 const created=await sql.query(`INSERT INTO school_pickup.pickup_authorizations(school_id,student_id,created_by_guardian_id,third_party_name,third_party_cc_encrypted,third_party_cc_lookup_hmac,valid_on,token_hash,token_encrypted,expires_at,phone) VALUES($1,$2,$3,$4,$5,$6,$7::date,$8,$9,($7::date + interval '1 day') AT TIME ZONE 'Europe/Lisbon',$10) RETURNING id,valid_on`,[cl.school,studentIds[0],guardian[0].id,fullName,ccEncrypted,ccHmac,authorizedDate,tokenHash,b64u(await encryptQrToken(token,c.env.QR_TOKEN_SECRET)),phone]);
 await sql.query(`INSERT INTO school_pickup.pickup_authorization_students(authorization_id,student_id) SELECT $1,unnest($2::uuid[])`,[created[0].id,studentIds]);
 await audit(sql,cl.school,cl.sub,'temporary_pickup_authorization.created','pickup_authorization',created[0].id,{studentCount:studentIds.length,authorizedDate});
 return json(c,{authorization:{id:created[0].id,authorizedDate:created[0].valid_on},url:c.env.APP_ORIGIN.replace(/\/$/,'')+'/autorizacao-temporaria/'+token},201);
});
app.get('/v1/temporary-authorizations/public/:token',async c=>{
 const token=String(c.req.param('token')||'');if(token.length<30)return json(c,{error:'Link de autorização inválido.'},400);
 const sql=db(c.env),hash=await qrTokenHash(token);
 const rows=await sql.query(`SELECT a.id,a.third_party_name AS full_name,TO_CHAR(a.valid_on,'YYYY-MM-DD') AS valid_on,a.revoked_at,a.used_at,a.expires_at,s.id AS student_id,s.full_name AS student_name,s.school_year,s.class_name FROM school_pickup.pickup_authorizations a LEFT JOIN school_pickup.pickup_authorization_students x ON x.authorization_id=a.id JOIN school_pickup.students s ON s.id=COALESCE(x.student_id,a.student_id) WHERE a.token_hash=$1 AND s.active=true AND (a.expires_at IS NULL OR a.expires_at>now()) ORDER BY s.full_name`,[hash]);
 if(!rows.length||rows[0].revoked_at)return json(c,{error:'Esta autorização não existe ou foi revogada.'},404);
 if(rows[0].used_at)return json(c,{error:'Esta autorização já foi utilizada.'},410);
 const authorizedDate=String(rows[0].valid_on),todayResult=await sql.query("SELECT TO_CHAR((now() AT TIME ZONE 'Europe/Lisbon')::date,'YYYY-MM-DD') AS today"),today=String(todayResult[0].today);
 if(authorizedDate<today)return json(c,{error:'Esta autorização já expirou.'},410);
 return json(c,{authorization:{fullName:rows[0].full_name,authorizedDate,students:rows.map((r:any)=>({id:r.student_id,full_name:r.student_name,school_year:r.school_year,class_name:r.class_name}))},qrPayload:'TP1.'+token});
});
app.post('/v1/attendance/temporary-qr-call',auth,role('admin','gate'),async c=>{
 const cl=c.get('claims'),body=await c.req.json<any>(),payload=String(body.qrPayload??'').trim(),sql=db(c.env);
 if(!payload.startsWith('TP1.')||payload.length<35)return json(c,{error:'QR Code de autorização temporária inválido.'},400);
 const hash=await qrTokenHash(payload.slice(4));
 const rows=await sql.query(`SELECT a.id,a.third_party_name AS full_name,a.third_party_cc_encrypted AS cc_encrypted,TO_CHAR(a.valid_on,'YYYY-MM-DD') AS valid_on,a.revoked_at,a.used_at,s.id AS student_id,s.full_name AS student_name,s.student_number,s.school_year,s.class_name FROM school_pickup.pickup_authorizations a LEFT JOIN school_pickup.pickup_authorization_students x ON x.authorization_id=a.id JOIN school_pickup.students s ON s.id=COALESCE(x.student_id,a.student_id) WHERE a.token_hash=$1 AND a.school_id=$2 AND s.active=true AND (a.expires_at IS NULL OR a.expires_at>now()) ORDER BY s.full_name`,[hash,cl.school]);
 if(!rows.length||rows[0].revoked_at)return json(c,{error:'Autorização temporária inválida, revogada ou pertencente a outro estabelecimento.'},404);
 if(rows[0].used_at)return json(c,{error:'Esta autorização já foi utilizada.'},410);
 const authorizedDate=String(rows[0].valid_on).slice(0,10),today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Lisbon'});
 if(authorizedDate!==today)return json(c,{error:'Esta autorização não é válida hoje. Data autorizada: '+authorizedDate+'.'},410);
 const studentIds=[...new Set(rows.map((r:any)=>r.student_id))];
 const presence=await sql.query('SELECT student_id FROM school_pickup.student_presence WHERE school_id=$1 AND student_id=ANY($2::uuid[]) AND is_inside=true',[cl.school,studentIds]);
 const presentIds=new Set(presence.map((r:any)=>r.student_id)),missing=rows.filter((r:any)=>!presentIds.has(r.student_id));
 if(missing.length)return json(c,{error:'Não é possível chamar todos os alunos desta autorização. Ainda não estão registados na escola: '+missing.map((r:any)=>r.student_name).join(', ')+'.'},409);
 const existing=await sql.query(`SELECT s.full_name FROM school_pickup.pickup_requests pr JOIN school_pickup.students s ON s.id=pr.student_id WHERE pr.school_id=$1 AND pr.student_id=ANY($2::uuid[]) AND pr.status IN ('pending','announced','at_gate')`,[cl.school,studentIds]);
 if(existing.length)return json(c,{error:'Já existe uma chamada ativa para: '+existing.map((r:any)=>r.full_name).join(', ')+'.'},409);
 const claimed=await sql.query('UPDATE school_pickup.pickup_authorizations SET used_at=now() WHERE id=$1 AND used_at IS NULL AND revoked_at IS NULL RETURNING id',[rows[0].id]);
 if(!claimed.length)return json(c,{error:'Esta autorização já foi utilizada.'},410);
 const calls=[];
 for(const studentId of studentIds){
  const student=rows.find((r:any)=>r.student_id===studentId);
  if(!student)throw new Error('Aluno não encontrado na autorização temporária.');
  const created=await sql.query(`INSERT INTO school_pickup.pickup_requests(school_id,student_id,requested_by_user_id,source,status,pickup_authorization_id,pickup_person_name,pickup_person_cc_encrypted,pickup_person_role,announced_count,last_announced_at) VALUES($1,$2,$3,'third_party_qr','announced',$4,$5,$6,'authorized',1,now()) RETURNING id`,[cl.school,studentId,cl.sub,rows[0].id,rows[0].full_name,rows[0].cc_encrypted]);
  await audit(sql,cl.school,cl.sub,'pickup.announced_by_temporary_qr','pickup_request',created[0].id,{authorizationId:rows[0].id,studentId});
  calls.push({id:created[0].id,student:{id:studentId,full_name:student.student_name,student_number:student.student_number,school_year:student.school_year,class_name:student.class_name}});
 }
 return json(c,{called:true,authorizedPerson:rows[0].full_name,calls});
});

app.get('/v1/students',auth,role('admin','gate','guardian'),async c=>{
  const cl=c.get('claims'),sql=db(c.env),q=c.req.query('q')||'',normalizedQ=q.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-PT'),year=c.req.query('year')||'',className=c.req.query('class')||'';
  const includeInactive=cl.role==='admin' && c.req.query('includeInactive')==='true';
  let rows;
  if(cl.role==='guardian'){
    rows=await sql.query(`SELECT DISTINCT s.id,s.student_number,s.full_name,s.school_year,s.class_name,
      EXISTS(SELECT 1 FROM school_pickup.pickup_requests pr
        WHERE pr.student_id=s.id AND pr.school_id=s.school_id AND pr.status IN ('pending','announced','at_gate')
          AND (
            (pr.source='guardian_app' AND pr.requested_by_user_id=$2)
            OR EXISTS(SELECT 1 FROM school_pickup.student_guardians selected_sg
              JOIN school_pickup.guardians selected_g ON selected_g.id=selected_sg.guardian_id
              WHERE selected_sg.student_id=s.id AND selected_g.user_id=$2 AND selected_g.active=true
                AND selected_g.cc_encrypted=pr.pickup_person_cc_encrypted)
            OR EXISTS(SELECT 1 FROM school_pickup.authorized_pickup_people selected_ap
              WHERE selected_ap.student_id=s.id AND selected_ap.user_id=$2 AND selected_ap.active=true
                AND selected_ap.cc_encrypted=pr.pickup_person_cc_encrypted)
          )) AS pickup_pending,
       (SELECT pr.status FROM school_pickup.pickup_requests pr WHERE pr.student_id=s.id AND pr.school_id=s.school_id AND pr.status IN ('pending','announced','at_gate')
          AND (
            (pr.source='guardian_app' AND pr.requested_by_user_id=$2)
            OR EXISTS(SELECT 1 FROM school_pickup.student_guardians selected_sg
              JOIN school_pickup.guardians selected_g ON selected_g.id=selected_sg.guardian_id
              WHERE selected_sg.student_id=s.id AND selected_g.user_id=$2 AND selected_g.active=true
                AND selected_g.cc_encrypted=pr.pickup_person_cc_encrypted)
            OR EXISTS(SELECT 1 FROM school_pickup.authorized_pickup_people selected_ap
              WHERE selected_ap.student_id=s.id AND selected_ap.user_id=$2 AND selected_ap.active=true
                AND selected_ap.cc_encrypted=pr.pickup_person_cc_encrypted)
          ) ORDER BY pr.requested_at DESC LIMIT 1) AS pickup_status
      FROM school_pickup.students s
      LEFT JOIN school_pickup.student_guardians sg ON sg.student_id=s.id
      LEFT JOIN school_pickup.guardians g ON g.id=sg.guardian_id AND g.user_id=$2
      LEFT JOIN school_pickup.authorized_pickup_people ap ON ap.student_id=s.id AND ap.user_id=$2 AND ap.active=true
      WHERE s.school_id=$1 AND s.active=true AND (g.id IS NOT NULL OR ap.id IS NOT NULL)
        AND translate(lower(s.full_name),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc') LIKE '%' || lower($3) || '%' ORDER BY s.full_name`,[cl.school,cl.sub,normalizedQ]);
  } else {
    rows=await sql.query(`SELECT s.id,s.student_number,s.full_name,s.school_year,s.class_name,s.active,
      COALESCE(p.is_inside,false) AS is_inside,
      EXISTS(SELECT 1 FROM school_pickup.pickup_requests active_pr WHERE active_pr.student_id=s.id AND active_pr.school_id=s.school_id
        AND active_pr.status IN ('pending','announced','at_gate')) AS pickup_pending,
      (SELECT active_pr.status FROM school_pickup.pickup_requests active_pr WHERE active_pr.student_id=s.id AND active_pr.school_id=s.school_id
        AND active_pr.status IN ('pending','announced','at_gate') ORDER BY active_pr.requested_at DESC LIMIT 1) AS pickup_status,
      (SELECT active_pr.id FROM school_pickup.pickup_requests active_pr WHERE active_pr.student_id=s.id AND active_pr.school_id=s.school_id
        AND active_pr.status IN ('pending','announced','at_gate') ORDER BY active_pr.requested_at DESC LIMIT 1) AS pickup_request_id,
      (NOT EXISTS(SELECT 1 FROM school_pickup.attendance_events ae WHERE ae.student_id=s.id)
       AND NOT EXISTS(SELECT 1 FROM school_pickup.pickup_requests pr WHERE pr.student_id=s.id)) AS deletable
      FROM school_pickup.students s LEFT JOIN school_pickup.student_presence p ON p.student_id=s.id
      WHERE s.school_id=$1 AND (s.active=true OR $5=true) AND (translate(lower(s.full_name),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc') LIKE '%' || lower($2) || '%' OR s.student_number ILIKE $2)
      AND ($3='' OR s.school_year=$3) AND ($4='' OR s.class_name=$4)
      ORDER BY s.active DESC,s.full_name`,[cl.school,normalizedQ,year,className,includeInactive]);
  }
  return json(c,{students:rows});
});
app.post('/v1/students',auth,role('admin'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>();
  if(!b.studentNumber||!b.name||!b.year||!b.className)return json(c,{error:'Número, nome, ano e turma são obrigatórios.'},400);
  const sql=db(c.env);
  const existing=await sql.query('SELECT id FROM school_pickup.students WHERE school_id=$1 AND student_number=$2 LIMIT 1',[cl.school,String(b.studentNumber).trim()]);
  if(existing.length)return json(c,{error:`Já existe um aluno com o número ${String(b.studentNumber).trim()}.`},409);
  try {
    if(!c.env.QR_TOKEN_SECRET||c.env.QR_TOKEN_SECRET.length<32)return json(c,{error:'Configuração do QR Code em falta.'},503);
    const r=await sql.query(`INSERT INTO school_pickup.students(school_id,student_number,full_name,school_year,class_name)
      VALUES($1,$2,$3,$4,$5) RETURNING id,student_number,full_name,school_year,class_name,active`,[cl.school,String(b.studentNumber).trim(),b.name,b.year,b.className]);
    await createStudentQr(sql,cl.school,r[0].id,cl.sub,c.env.QR_TOKEN_SECRET);
    await audit(sql,cl.school,cl.sub,'student.created','student',r[0].id);
    return json(c,{student:r[0],qrCreated:true},201);
  } catch(e:any) {
    if(e?.code==='23505')return json(c,{error:`Já existe um aluno com o número ${String(b.studentNumber).trim()}.`},409);
    throw e;
  }
});
app.patch('/v1/students/:id',auth,role('admin'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env);
  const r=await sql.query(`UPDATE school_pickup.students SET full_name=COALESCE($3,full_name),school_year=COALESCE($4,school_year),class_name=COALESCE($5,class_name),active=COALESCE($6,active),updated_at=now()
    WHERE id=$1 AND school_id=$2 RETURNING id,student_number,full_name,school_year,class_name,active`,[c.req.param('id'),cl.school,b.name??null,b.year??null,b.className??null,b.active??null]);
  if(!r.length)return json(c,{error:'Aluno não encontrado.'},404);
  await audit(sql,cl.school,cl.sub,'student.updated','student',r[0].id);
  return json(c,{student:r[0]});
});
app.delete('/v1/students/:id',auth,role('admin'),async c=>{
  const cl=c.get('claims'),sql=db(c.env),id=c.req.param('id');
  const found=await sql.query('SELECT id,student_number,full_name FROM school_pickup.students WHERE id=$1 AND school_id=$2',[id,cl.school]);
  if(!found.length)return json(c,{error:'Aluno não encontrado.'},404);
  const history=await sql.query(`SELECT
    EXISTS(SELECT 1 FROM school_pickup.attendance_events WHERE student_id=$1) AS has_attendance,
    EXISTS(SELECT 1 FROM school_pickup.pickup_requests WHERE student_id=$1) AS has_pickups`,[id]);
  if(history[0].has_attendance || history[0].has_pickups)
    return json(c,{error:'Não é possível apagar este aluno porque já existem registos de entradas/saídas ou pedidos de recolha. Desativa o aluno para preservar o histórico.'},409);
  await sql.query('DELETE FROM school_pickup.students WHERE id=$1 AND school_id=$2',[id,cl.school]);
  await audit(sql,cl.school,cl.sub,'student.deleted','student',id,{studentNumber:found[0].student_number});
  return json(c,{deleted:true});
});

const normalizePhone = (value:string) => { let digits=value.replace(/[^0-9]/g,''); if(digits.startsWith('00'))digits=digits.slice(2); if(digits.length===9&&digits.startsWith('9'))digits='351'+digits; return digits.length>=8&&digits.length<=15?'+'+digits:null; };
const ccDigest = async (value:string, secret:string) => {
  const normalized=value.replace(/[^0-9A-Za-z]/g,'').toUpperCase();
  if(!normalized) return null;
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',key,enc.encode(normalized));
  return new Uint8Array(digest);
};
const ccEncryptionKey = async (secret:string) => {
  const material=await crypto.subtle.digest('SHA-256',enc.encode('school-pickup-cc-encryption-v1:'+secret));
  return crypto.subtle.importKey('raw',material,{name:'AES-GCM'},false,['encrypt','decrypt']);
};
const encryptCC = async (value:string,secret:string):Promise<Uint8Array|null> => {
  const normalized=value.trim();
  if(!normalized)return null;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await ccEncryptionKey(secret);
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(normalized)));
  const result=new Uint8Array(iv.length+cipher.length);result.set(iv);result.set(cipher,iv.length);return result;
};
const decryptCC = async (value:Uint8Array|string|null,secret:string):Promise<string|null> => {
  if(!value)return null;
  const bytes=value instanceof Uint8Array?value:(typeof value==='string'&&value.startsWith('\\x')?Uint8Array.from((value.slice(2).match(/.{1,2}/g)||[]).map(part=>parseInt(part,16))):null);
  if(!bytes||bytes.length<29)return null;
  try {const key=await ccEncryptionKey(secret);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12));return new TextDecoder().decode(plain);} catch {return null;}
};
const qrTokenHash = async (token:string) => new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(token)));
const qrEncryptionKey = async (secret:string) => {
  const material=await crypto.subtle.digest('SHA-256',enc.encode('school-pickup-student-qr-v1:'+secret));
  return crypto.subtle.importKey('raw',material,{name:'AES-GCM'},false,['encrypt','decrypt']);
};
const encryptQrToken = async (token:string,secret:string):Promise<Uint8Array> => {
  const iv=crypto.getRandomValues(new Uint8Array(12)),key=await qrEncryptionKey(secret);
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(token)));
  const result=new Uint8Array(iv.length+cipher.length);result.set(iv);result.set(cipher,iv.length);return result;
};
const decryptQrToken = async (value:Uint8Array|string,secret:string):Promise<string|null> => {
  const bytes=value instanceof Uint8Array?value:(typeof value==='string'&&value.startsWith('\\x')?Uint8Array.from((value.slice(2).match(/.{1,2}/g)||[]).map(part=>parseInt(part,16))):null);
  if(!bytes||bytes.length<29)return null;
  try {const key=await qrEncryptionKey(secret);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12)},key,bytes.slice(12));return new TextDecoder().decode(plain);} catch {return null;}
};
const createStudentQr = async (sql:any,schoolId:string,studentId:string,actorId:string,secret:string) => {
  const token=b64u(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash=await qrTokenHash(token),encrypted=await encryptQrToken(token,secret);
  const rows=await sql.query(`INSERT INTO school_pickup.student_qr_codes(school_id,student_id,token_hash,token_encrypted,created_by_user_id)
    VALUES($1,$2,$3,$4,$5) RETURNING created_at`,[schoolId,studentId,tokenHash,encrypted,actorId]);
  await audit(sql,schoolId,actorId,'student.qr_issued','student',studentId);
  return {qrPayload:'SP1.'+token,createdAt:rows[0].created_at};
};
app.post('/v1/students/import',auth,role('admin'),async c=>{
  const cl=c.get('claims'),body=await c.req.json<any>(),items=body.students;
  if(!Array.isArray(items)||items.length>2000)return json(c,{error:'Envie uma lista de até 2000 alunos.'},400);
  if(!c.env.CC_LOOKUP_SECRET || c.env.CC_LOOKUP_SECRET.length<32)return json(c,{error:'Configuração de correspondência de CC em falta.'},503);
  if(!c.env.QR_TOKEN_SECRET||c.env.QR_TOKEN_SECRET.length<32)return json(c,{error:'Configuração do QR Code em falta.'},503);
  const sql=db(c.env);let imported=0,updated=0,errors:any[]=[];
  const toHex=(value:Uint8Array|null)=>value?Array.from(value).map(x=>x.toString(16).padStart(2,'0')).join(''):null;
  for(let i=0;i<items.length;i++){
    const s=items[i];
    const studentNumber=String(s.studentNumber??'').trim();
    try{
      if(!studentNumber||!s.name||!s.year||!s.className)throw new Error('Campos obrigatórios em falta');
      const studentCcHash=toHex(await ccDigest(String(s.studentCc??''),c.env.CC_LOOKUP_SECRET));
      const guardianRecords=[];
      for(const person of (Array.isArray(s.guardians)?s.guardians:[])){
        if(!person.cc||!person.name)continue;
        const hash=await ccDigest(String(person.cc),c.env.CC_LOOKUP_SECRET);
        if(hash)guardianRecords.push({full_name:String(person.name).trim(),cc_hash:toHex(hash),cc_encrypted:toHex(await encryptCC(String(person.cc),c.env.CC_LOOKUP_SECRET)),phone:normalizePhone(String(person.phone??''))});
      }
      const authorizedRecords=[];
      for(const person of (Array.isArray(s.authorizedPeople)?s.authorizedPeople:[])){
        if(!person.cc||!person.name)continue;
        const hash=await ccDigest(String(person.cc),c.env.CC_LOOKUP_SECRET);
        if(hash)authorizedRecords.push({full_name:String(person.name).trim(),cc_hash:toHex(hash),cc_encrypted:toHex(await encryptCC(String(person.cc),c.env.CC_LOOKUP_SECRET)),phone:normalizePhone(String(person.phone??''))});
      }
      // One Neon HTTP query per student: upsert student, guardians, links and authorized people.
      // This avoids exhausting the Cloudflare Worker subrequest budget with per-record SQL calls.
      const result=await sql.query(`
        WITH student_upsert AS (
          INSERT INTO school_pickup.students(school_id,student_number,full_name,school_year,class_name,cc_lookup_hmac)
          VALUES($1,$2,$3,$4,$5,CASE WHEN $6::text IS NULL THEN NULL ELSE decode($6,'hex') END)
          ON CONFLICT(school_id,student_number) DO UPDATE SET
            full_name=EXCLUDED.full_name,school_year=EXCLUDED.school_year,class_name=EXCLUDED.class_name,
            cc_lookup_hmac=COALESCE(EXCLUDED.cc_lookup_hmac,school_pickup.students.cc_lookup_hmac),updated_at=now()
          RETURNING id,(xmax=0) AS inserted
        ), guardian_input AS (
          SELECT * FROM jsonb_to_recordset($7::jsonb) AS x(full_name text,cc_hash text,cc_encrypted text,phone text)
        ), guardian_upsert AS (
          INSERT INTO school_pickup.guardians(school_id,full_name,cc_lookup_hmac,cc_encrypted,phone)
          SELECT $1,g.full_name,decode(g.cc_hash,'hex'),decode(g.cc_encrypted,'hex'),g.phone FROM guardian_input g
          ON CONFLICT(school_id,cc_lookup_hmac) DO UPDATE SET full_name=EXCLUDED.full_name,cc_encrypted=EXCLUDED.cc_encrypted,phone=COALESCE(EXCLUDED.phone,school_pickup.guardians.phone),active=true
          RETURNING id,cc_lookup_hmac
        ), guardian_links AS (
          INSERT INTO school_pickup.student_guardians(student_id,guardian_id,relationship_label)
          SELECT st.id,gu.id,'encarregado'
          FROM student_upsert st CROSS JOIN guardian_upsert gu
          ON CONFLICT DO NOTHING
          RETURNING 1
        ), authorized_input AS (
          SELECT * FROM jsonb_to_recordset($8::jsonb) AS x(full_name text,cc_hash text,cc_encrypted text,phone text)
        ), authorized_upsert AS (
          INSERT INTO school_pickup.authorized_pickup_people(school_id,student_id,full_name,cc_lookup_hmac,cc_encrypted,phone)
          SELECT $1,st.id,a.full_name,decode(a.cc_hash,'hex'),decode(a.cc_encrypted,'hex'),a.phone
          FROM student_upsert st CROSS JOIN authorized_input a
          ON CONFLICT (school_id,student_id,cc_lookup_hmac) WHERE cc_lookup_hmac IS NOT NULL
          DO UPDATE SET full_name=EXCLUDED.full_name,cc_encrypted=EXCLUDED.cc_encrypted,
            phone=COALESCE(EXCLUDED.phone,school_pickup.authorized_pickup_people.phone),active=true
          RETURNING 1
        )
        SELECT st.id,st.inserted,
          (SELECT count(*) FROM guardian_links) AS guardians_linked,
          (SELECT count(*) FROM authorized_upsert) AS authorized_added
        FROM student_upsert st
      `,[
        cl.school,studentNumber,String(s.name).trim(),String(s.year).trim(),String(s.className).trim(),
        studentCcHash,JSON.stringify(guardianRecords),JSON.stringify(authorizedRecords)
      ]);
      const activeQr=await sql.query('SELECT 1 FROM school_pickup.student_qr_codes WHERE student_id=$1 AND school_id=$2 AND revoked_at IS NULL LIMIT 1',[result[0].id,cl.school]);
      if(!activeQr.length)await createStudentQr(sql,cl.school,result[0].id,cl.sub,c.env.QR_TOKEN_SECRET);
      if(result[0].inserted)imported++;else updated++;
    }catch(e:any){
      errors.push({row:i+2,studentNumber:studentNumber||null,message:e instanceof Error?e.message:'Erro ao importar o registo.'});
    }
  }
  await audit(sql,cl.school,cl.sub,'students.imported','student',null,{imported,updated,errors:errors.length});
  return json(c,{imported,updated,errors});
});
app.post('/v1/pickups',auth,role('admin','gate','guardian'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env);
  const s=await sql.query('SELECT id FROM school_pickup.students WHERE id=$1 AND school_id=$2 AND active=true',[b.studentId,cl.school]);
  if(!s.length)return json(c,{error:'Aluno não encontrado.'},404);
  let pickupPerson:any=null;
  if(cl.role==='guardian'){
    const rel=await sql.query(`SELECT g.full_name,g.cc_encrypted,'guardian'::text AS person_role FROM school_pickup.student_guardians sg
      JOIN school_pickup.guardians g ON g.id=sg.guardian_id
      WHERE sg.student_id=$1 AND g.user_id=$2 AND g.active=true
      UNION ALL
      SELECT ap.full_name,ap.cc_encrypted,'authorized'::text FROM school_pickup.authorized_pickup_people ap
      WHERE ap.student_id=$1 AND ap.user_id=$2 AND ap.active=true LIMIT 1`,[b.studentId,cl.sub]);
    if(!rel.length)return json(c,{error:'Não tem autorização para este aluno.'},403);
    pickupPerson=rel[0];
  }else{
    if(!b.personId||!['guardian','authorized'].includes(b.personType))return json(c,{error:'Seleciona o Encarregado ou autorizado responsável pela recolha.'},400);
    const rel=b.personType==='guardian'
      ?await sql.query(`SELECT g.full_name,g.cc_encrypted,'guardian'::text AS person_role FROM school_pickup.guardians g
          JOIN school_pickup.student_guardians sg ON sg.guardian_id=g.id
          WHERE g.id=$1 AND sg.student_id=$2 AND g.school_id=$3 AND g.active=true`,[b.personId,b.studentId,cl.school])
      :await sql.query(`SELECT full_name,cc_encrypted,'authorized'::text AS person_role FROM school_pickup.authorized_pickup_people
          WHERE id=$1 AND student_id=$2 AND school_id=$3 AND active=true`,[b.personId,b.studentId,cl.school]);
    if(!rel.length)return json(c,{error:'A pessoa selecionada não está autorizada a recolher este aluno.'},403);
    pickupPerson=rel[0];
  }
  const inside=await sql.query('SELECT is_inside FROM school_pickup.student_presence WHERE student_id=$1',[b.studentId]);
  if(!inside.length||!inside[0].is_inside)return json(c,{error:'O aluno não está registado como estando na escola.'},409);
  if(cl.role==='guardian'||cl.role==='gate'||cl.role==='admin'){
    const activeRequest=await sql.query(`SELECT id,status,requested_at FROM school_pickup.pickup_requests
      WHERE school_id=$1 AND student_id=$2 AND status IN ('pending','announced','at_gate')
      ORDER BY requested_at DESC LIMIT 1`,[cl.school,b.studentId]);
    if(activeRequest.length)return json(c,{request:activeRequest[0],alreadyPending:true});
  }
  const source=cl.role==='guardian'?'guardian_app':'gate';
  const r=await sql.query(`INSERT INTO school_pickup.pickup_requests(school_id,student_id,requested_by_user_id,source,pickup_person_name,pickup_person_cc_encrypted,pickup_person_role)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,status,requested_at`,[cl.school,b.studentId,cl.sub,source,pickupPerson?.full_name||null,pickupPerson?.cc_encrypted||null,pickupPerson?.person_role||null]);
  await audit(sql,cl.school,cl.sub,'pickup.requested','pickup_request',r[0].id,{source,pickupPersonRole:pickupPerson?.person_role||null});
  return json(c,{request:r[0]},201);
});
app.get('/v1/pickups',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const rows=await sql.query(`SELECT pr.id,pr.student_id,pr.status,pr.source,pr.requested_at,pr.announced_count,
      pr.pickup_person_name,pr.pickup_person_cc_encrypted,pr.pickup_person_role,
      s.student_number,s.full_name,s.school_year,s.class_name,
      COALESCE(pr.pickup_person_name,legacy_person.full_name,u.full_name) AS requester_name,
      COALESCE(pr.pickup_person_cc_encrypted,legacy_person.cc_encrypted) AS resolved_person_cc
    FROM school_pickup.pickup_requests pr JOIN school_pickup.students s ON s.id=pr.student_id
    LEFT JOIN school_pickup.app_users u ON u.id=pr.requested_by_user_id
    LEFT JOIN LATERAL (
      SELECT g.full_name,g.cc_encrypted FROM school_pickup.student_guardians sg
      JOIN school_pickup.guardians g ON g.id=sg.guardian_id
      WHERE sg.student_id=pr.student_id AND g.user_id=pr.requested_by_user_id AND g.active=true
      UNION ALL
      SELECT ap.full_name,ap.cc_encrypted FROM school_pickup.authorized_pickup_people ap
      WHERE ap.student_id=pr.student_id AND ap.user_id=pr.requested_by_user_id AND ap.active=true
      LIMIT 1
    ) legacy_person ON pr.source='guardian_app'
    WHERE pr.school_id=$1 AND pr.status IN ('pending','announced','at_gate') ORDER BY pr.requested_at`,[cl.school]);
  const queue=await Promise.all(rows.map(async(row:any)=>({
    ...row,
    pickup_person_name:row.requester_name||null,
    pickup_person_cc:await decryptCC(row.resolved_person_cc,c.env.CC_LOOKUP_SECRET),
    pickup_person_cc_encrypted:undefined
  })));
  return json(c,{queue});
});
app.get('/v1/students/:id/pickup-people',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),sql=db(c.env),studentId=c.req.param('id');
  const student=await sql.query('SELECT id FROM school_pickup.students WHERE id=$1 AND school_id=$2 AND active=true',[studentId,cl.school]);
  if(!student.length)return json(c,{error:'Aluno não encontrado.'},404);
  const rows=await sql.query(`SELECT * FROM (
      SELECT g.id AS person_id,'guardian'::text AS person_type,g.full_name,g.cc_encrypted
      FROM school_pickup.student_guardians sg JOIN school_pickup.guardians g ON g.id=sg.guardian_id
      WHERE sg.student_id=$1 AND g.school_id=$2 AND g.active=true
      UNION ALL
      SELECT ap.id,'authorized'::text,ap.full_name,ap.cc_encrypted
      FROM school_pickup.authorized_pickup_people ap
      WHERE ap.student_id=$1 AND ap.school_id=$2 AND ap.active=true
    ) AS pickup_people
    ORDER BY CASE WHEN person_type='guardian' THEN 0 ELSE 1 END, full_name ASC`,[studentId,cl.school]);
  const people=await Promise.all(rows.map(async(row:any)=>({id:row.person_id,type:row.person_type,full_name:row.full_name,cc:await decryptCC(row.cc_encrypted,c.env.CC_LOOKUP_SECRET)})));
  return json(c,{people});
});
app.post('/v1/pickups/:id/announce',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const r=await sql.query(`UPDATE school_pickup.pickup_requests SET status='announced',announced_count=announced_count+1,last_announced_at=now()
    WHERE id=$1 AND school_id=$2 AND status IN ('pending','announced') RETURNING id,student_id,announced_count`,[c.req.param('id'),cl.school]);
  if(!r.length)return json(c,{error:'Chamada não encontrada ou já concluída.'},404);
  await audit(sql,cl.school,cl.sub,'pickup.announced','pickup_request',r[0].id,{count:r[0].announced_count});
  return json(c,{request:r[0]});
});
app.post('/v1/pickups/:id/at-gate',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const r=await sql.query(`UPDATE school_pickup.pickup_requests SET status='at_gate',at_gate_at=now()
    WHERE id=$1 AND school_id=$2 AND status='announced' RETURNING id,student_id`,[c.req.param('id'),cl.school]);
  if(!r.length)return json(c,{error:'Só é possível confirmar "Na Portaria" depois de chamar o aluno.'},409);
  await audit(sql,cl.school,cl.sub,'pickup.at_gate','pickup_request',r[0].id);
  return json(c,{atGate:true});
});
app.post('/v1/pickups/:id/cancel',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const r=await sql.query(`UPDATE school_pickup.pickup_requests SET status='cancelled'
    WHERE id=$1 AND school_id=$2 AND status IN ('pending','announced','at_gate') RETURNING id,student_id`,[c.req.param('id'),cl.school]);
  if(!r.length)return json(c,{error:'Chamada não encontrada ou já concluída.'},404);
  await audit(sql,cl.school,cl.sub,'pickup.cancelled','pickup_request',r[0].id);
  return json(c,{cancelled:true});
});
app.post('/v1/pickups/:id/complete',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>().catch(()=>({})),sql=db(c.env),id=c.req.param('id');
  const requestRows=await sql.query(`SELECT id,student_id,source,pickup_person_name,pickup_person_cc_encrypted
    FROM school_pickup.pickup_requests WHERE id=$1 AND school_id=$2 AND status IN ('pending','announced','at_gate')`,[id,cl.school]);
  if(!requestRows.length)return json(c,{error:'Chamada não encontrada.'},404);
  const pickup=requestRows[0];
  if(!pickup.pickup_person_name){
    return json(c,{error:'A pessoa responsável pela recolha não está identificada. Cancela este pedido e cria uma nova chamada selecionando o Encarregado/Autorizado.'},409);
  }
  const r=await sql.query(`UPDATE school_pickup.pickup_requests SET status='completed',completed_at=now()
    WHERE id=$1 AND school_id=$2 AND status IN ('pending','announced','at_gate') RETURNING id,student_id,pickup_person_name,pickup_person_role`,[id,cl.school]);
  if(!r.length)return json(c,{error:'A chamada já foi concluída.'},409);
  await sql.query(`INSERT INTO school_pickup.attendance_events(school_id,student_id,event_type,recorded_by_user_id)
    VALUES($1,$2,'check_out',$3)`,[cl.school,r[0].student_id,cl.sub]);
  await audit(sql,cl.school,cl.sub,'student.checked_out','student',r[0].student_id,{pickupRequestId:r[0].id,pickupPersonName:r[0].pickup_person_name,pickupPersonRole:r[0].pickup_person_role});
  return json(c,{completed:true,pickupPersonName:r[0].pickup_person_name});
});
// Student QR codes are for display and entry check-in only. They are never accepted by check-out.
app.get('/v1/students/:id/qr',auth,role('admin','guardian'),async c=>{
  const cl=c.get('claims'),studentId=c.req.param('id'),sql=db(c.env);
  if(!c.env.QR_TOKEN_SECRET||c.env.QR_TOKEN_SECRET.length<32)return json(c,{error:'QR de aluno ainda não configurado.'},503);
  const access=await sql.query(`SELECT s.id,s.student_number,s.full_name,s.school_year,s.class_name
    FROM school_pickup.students s
    WHERE s.id=$1 AND s.school_id=$2 AND s.active=true
      AND ($3='admin' OR EXISTS(
        SELECT 1 FROM school_pickup.student_guardians sg JOIN school_pickup.guardians g ON g.id=sg.guardian_id
        WHERE sg.student_id=s.id AND g.user_id=$4 AND g.active=true
      ) OR EXISTS(
        SELECT 1 FROM school_pickup.authorized_pickup_people ap
        WHERE ap.student_id=s.id AND ap.user_id=$4 AND ap.active=true
      )) LIMIT 1`,[studentId,cl.school,cl.role,cl.sub]);
  if(!access.length)return json(c,{error:'Aluno não encontrado ou sem permissões para consultar o QR Code.'},404);
  let rows=await sql.query(`SELECT token_encrypted,created_at FROM school_pickup.student_qr_codes
    WHERE student_id=$1 AND school_id=$2 AND revoked_at IS NULL LIMIT 1`,[studentId,cl.school]);
  if(!rows.length){
    try{
      const created=await createStudentQr(sql,cl.school,studentId,cl.sub,c.env.QR_TOKEN_SECRET);
      rows=[{token_encrypted:null,created_at:created.createdAt,qrPayload:created.qrPayload}];
    }catch(e:any){
      if(e?.code!=='23505')throw e;
      rows=await sql.query(`SELECT token_encrypted,created_at FROM school_pickup.student_qr_codes
        WHERE student_id=$1 AND school_id=$2 AND revoked_at IS NULL LIMIT 1`,[studentId,cl.school]);
    }
  }
  let qrPayload=rows[0].qrPayload;
  if(!qrPayload){
    const token=await decryptQrToken(rows[0].token_encrypted,c.env.QR_TOKEN_SECRET);
    if(!token)return json(c,{error:'Não foi possível recuperar o QR Code. Revoga-o e gera um novo.'},500);
    qrPayload='SP1.'+token;
  }
  return json(c,{qrPayload,createdAt:rows[0].created_at,student:access[0],purpose:'entry_only'});
});
app.post('/v1/students/:id/qr/renew',auth,role('admin'),async c=>{
  const cl=c.get('claims'),studentId=c.req.param('id'),sql=db(c.env);
  if(!c.env.QR_TOKEN_SECRET||c.env.QR_TOKEN_SECRET.length<32)return json(c,{error:'Configuração do QR Code em falta.'},503);
  const student=await sql.query('SELECT id FROM school_pickup.students WHERE id=$1 AND school_id=$2 AND active=true',[studentId,cl.school]);
  if(!student.length)return json(c,{error:'Aluno não encontrado ou inativo.'},404);
  await sql.query(`UPDATE school_pickup.student_qr_codes SET revoked_at=now()
    WHERE student_id=$1 AND school_id=$2 AND revoked_at IS NULL`,[studentId,cl.school]);
  const created=await createStudentQr(sql,cl.school,studentId,cl.sub,c.env.QR_TOKEN_SECRET);
  await audit(sql,cl.school,cl.sub,'student.qr_replaced','student',studentId);
  return json(c,{revoked:true,qrPayload:created.qrPayload,createdAt:created.createdAt,purpose:'entry_only'});
});
app.post('/v1/attendance/check-in',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),{studentId}=await c.req.json<any>(),sql=db(c.env);
  const s=await sql.query('SELECT id FROM school_pickup.students WHERE id=$1 AND school_id=$2 AND active=true',[studentId,cl.school]);
  if(!s.length)return json(c,{error:'Aluno não encontrado.'},404);
  const p=await sql.query('SELECT is_inside FROM school_pickup.student_presence WHERE student_id=$1',[studentId]);
  if(p[0]?.is_inside)return json(c,{error:'Aluno já está na escola.'},409);
  await sql.query(`INSERT INTO school_pickup.attendance_events(school_id,student_id,event_type,recorded_by_user_id) VALUES($1,$2,'check_in',$3)`,[cl.school,studentId,cl.sub]);
  await audit(sql,cl.school,cl.sub,'student.checked_in','student',studentId);
  return json(c,{checkedIn:true});
});
app.post('/v1/attendance/qr-check-in',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),body=await c.req.json<any>(),payload=String(body.qrPayload??'').trim(),sql=db(c.env);
  if(!payload.startsWith('SP1.')||payload.length<30)return json(c,{error:'QR Code de aluno inválido.'},400);
  if(!c.env.QR_TOKEN_SECRET||c.env.QR_TOKEN_SECRET.length<32)return json(c,{error:'Leitura de QR Code ainda não configurada.'},503);
  const token=payload.slice(4),hash=await qrTokenHash(token);
  const matches=await sql.query(`SELECT s.id,s.student_number,s.full_name,s.school_year,s.class_name
    FROM school_pickup.student_qr_codes q
    JOIN school_pickup.students s ON s.id=q.student_id
    WHERE q.token_hash=$1 AND q.school_id=$2 AND q.revoked_at IS NULL AND s.active=true
      AND s.school_id=$2 LIMIT 1`,[hash,cl.school]);
  if(!matches.length)return json(c,{error:'QR Code inválido, revogado ou pertencente a outro estabelecimento.'},404);
  const student=matches[0];
  // If the student has already been called, scanning the QR confirms arrival at the gate
  // instead of recording a second school entry.
  const arrived=await sql.query(`UPDATE school_pickup.pickup_requests
    SET status='at_gate',at_gate_at=now()
    WHERE id=(
      SELECT id FROM school_pickup.pickup_requests
      WHERE student_id=$1 AND school_id=$2 AND status='announced'
      ORDER BY requested_at DESC LIMIT 1
    )
    AND status='announced'
    RETURNING id`,[student.id,cl.school]);
  if(arrived.length){
    await audit(sql,cl.school,cl.sub,'pickup.at_gate_via_qr','pickup_request',arrived[0].id,{studentId:student.id});
    return json(c,{checkedIn:false,atGate:true,student,occurredAt:new Date().toISOString(),purpose:'pickup_at_gate'});
  }
  // A second scan while the student is already waiting at the gate starts the exit confirmation flow.
  const alreadyAtGate=await sql.query(`SELECT id FROM school_pickup.pickup_requests
    WHERE student_id=$1 AND school_id=$2 AND status='at_gate'
    ORDER BY at_gate_at DESC NULLS LAST, requested_at DESC LIMIT 1`,[student.id,cl.school]);
  if(alreadyAtGate.length){
    return json(c,{checkedIn:false,atGate:true,alreadyAtGate:true,student,occurredAt:new Date().toISOString(),purpose:'pickup_exit_confirmation'});
  }
  const presence=await sql.query('SELECT is_inside FROM school_pickup.student_presence WHERE student_id=$1 AND school_id=$2',[student.id,cl.school]);
  if(presence[0]?.is_inside)return json(c,{error:'O aluno já tem uma entrada registada e encontra-se na escola.',student},409);
  await sql.query(`INSERT INTO school_pickup.attendance_events(school_id,student_id,event_type,recorded_by_user_id) VALUES($1,$2,'check_in',$3)`,[cl.school,student.id,cl.sub]);
  await audit(sql,cl.school,cl.sub,'student.checked_in_via_qr','student',student.id);
  return json(c,{checkedIn:true,atGate:false,student,occurredAt:new Date().toISOString(),purpose:'entry_only'});
});
app.post('/v1/attendance/check-out',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),b=await c.req.json<any>(),sql=db(c.env),studentId=b.studentId;
  const s=await sql.query('SELECT id FROM school_pickup.students WHERE id=$1 AND school_id=$2 AND active=true',[studentId,cl.school]);
  if(!s.length)return json(c,{error:'Aluno não encontrado.'},404);
  const p=await sql.query('SELECT is_inside FROM school_pickup.student_presence WHERE student_id=$1',[studentId]);
  if(!p[0]?.is_inside)return json(c,{error:'O aluno não está registado como estando na escola.'},409);
  if(!b.personId||!['guardian','authorized'].includes(b.personType))return json(c,{error:'É obrigatório identificar o Encarregado ou autorizado que está a recolher o aluno.'},400);
  const person=b.personType==='guardian'
    ?await sql.query(`SELECT g.full_name,g.cc_encrypted FROM school_pickup.guardians g JOIN school_pickup.student_guardians sg ON sg.guardian_id=g.id WHERE g.id=$1 AND sg.student_id=$2 AND g.school_id=$3 AND g.active=true`,[b.personId,studentId,cl.school])
    :await sql.query('SELECT full_name,cc_encrypted FROM school_pickup.authorized_pickup_people WHERE id=$1 AND student_id=$2 AND school_id=$3 AND active=true',[b.personId,studentId,cl.school]);
  if(!person.length)return json(c,{error:'A pessoa selecionada não está autorizada a recolher este aluno.'},403);
  await sql.query(`INSERT INTO school_pickup.attendance_events(school_id,student_id,event_type,recorded_by_user_id) VALUES($1,$2,'check_out',$3)`,[cl.school,studentId,cl.sub]);
  await audit(sql,cl.school,cl.sub,'student.checked_out','student',studentId,{pickupPersonName:person[0].full_name,pickupPersonRole:b.personType,directCheckout:true});
  return json(c,{checkedOut:true,pickupPersonName:person[0].full_name});
});


app.get('/v1/admin/reports/pickups',auth,role('admin'),async c=>{
 const cl=c.get('claims'),sql=db(c.env);
 const from=c.req.query('from')||'',to=c.req.query('to')||'',student=(c.req.query('student')||'').trim();
 if(from.length!==10||to.length!==10||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to))return json(c,{error:'Indica uma data inicial e final válidas.'},400);
 if(from>to)return json(c,{error:'A data inicial não pode ser posterior à data final.'},400);
 const school=await sql.query('SELECT timezone FROM school_pickup.schools WHERE id=$1',[cl.school]);
 const timezone=school[0]?.timezone||'Europe/Lisbon';
 const rows=await sql.query(`
   SELECT pr.id,pr.student_id,pr.status,pr.source,pr.requested_at,pr.at_gate_at,pr.completed_at,
     pr.announced_count,pr.pickup_person_name,pr.pickup_person_role,
     s.student_number,s.full_name,s.school_year,s.class_name,
     (SELECT MIN(al.occurred_at) FROM school_pickup.audit_logs al
       WHERE al.school_id=pr.school_id AND al.entity_type='pickup_request' AND al.entity_id=pr.id
       AND al.action IN ('pickup.announced','pickup.announced_by_temporary_qr')) AS called_at,
     EXISTS(SELECT 1 FROM school_pickup.audit_logs al
       WHERE al.school_id=pr.school_id AND al.entity_type='pickup_request' AND al.entity_id=pr.id
       AND al.action='pickup.at_gate_via_qr') AS arrival_via_qr,
     (SELECT MAX(ae.occurred_at) FROM school_pickup.attendance_events ae
       WHERE ae.school_id=pr.school_id AND ae.student_id=pr.student_id AND ae.event_type='check_in'
         AND ae.occurred_at<=pr.requested_at
         AND (ae.occurred_at AT TIME ZONE $4)::date=(pr.requested_at AT TIME ZONE $4)::date) AS entry_at,
     (SELECT MIN(ae.occurred_at) FROM school_pickup.attendance_events ae
       WHERE ae.school_id=pr.school_id AND ae.student_id=pr.student_id AND ae.event_type='check_out'
         AND ae.occurred_at>=COALESCE(pr.completed_at,pr.at_gate_at,pr.requested_at)
         AND (ae.occurred_at AT TIME ZONE $4)::date=(pr.requested_at AT TIME ZONE $4)::date) AS exit_at
   FROM school_pickup.pickup_requests pr
   JOIN school_pickup.students s ON s.id=pr.student_id
   WHERE pr.school_id=$1
     AND (pr.requested_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date
     AND ($5='' OR s.student_number ILIKE '%'||$5||'%' OR
       translate(lower(s.full_name),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')
       LIKE '%'||translate(lower($5),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')||'%')
   ORDER BY pr.requested_at DESC,s.full_name
   LIMIT 1000
 `,[cl.school,from,to,timezone,student]);
 return json(c,{from,to,timezone,records:rows});
});

app.get('/v1/attendance/reports',auth,role('admin','gate'),async c=>{
 const cl=c.get('claims'),sql=db(c.env);
 const school=await sql.query('SELECT timezone FROM school_pickup.schools WHERE id=$1',[cl.school]);
 const timezone=school[0]?.timezone||'Europe/Lisbon',requestedDate=c.req.query('date');
 if(requestedDate&&!/^\\d{4}-\\d{2}-\\d{2}$/.test(requestedDate))return json(c,{error:'Data inválida.'},400);
 const dateRows=requestedDate?[{report_date:requestedDate}]:await sql.query('SELECT (now() AT TIME ZONE $1)::date::text AS report_date',[timezone]);
 const reportDate=String(dateRows[0].report_date);
  const rows=await sql.query("SELECT s.id,s.student_number,s.full_name,s.school_year,s.class_name,last_event.occurred_at AS entry_at,last_event.event_type AS last_event_type FROM school_pickup.students s LEFT JOIN LATERAL (SELECT ae.event_type,ae.occurred_at FROM school_pickup.attendance_events ae WHERE ae.student_id=s.id AND ae.school_id=s.school_id AND ae.occurred_at >= ($2::date::timestamp AT TIME ZONE $3) AND ae.occurred_at < (($2::date + INTERVAL '1 day')::timestamp AT TIME ZONE $3) ORDER BY ae.occurred_at DESC,ae.id DESC LIMIT 1) last_event ON TRUE WHERE s.school_id=$1 AND s.active=true ORDER BY s.full_name,s.student_number",[cl.school,reportDate,timezone]);
  const withEntry=rows.filter((row:any)=>row.last_event_type==='check_in'),withoutEntry=rows.filter((row:any)=>row.last_event_type!=='check_in');
 return json(c,{reportDate,timezone,withEntry,withoutEntry,totals:{active:rows.length,withEntry:withEntry.length,withoutEntry:withoutEntry.length}});
});
app.get('/v1/attendance/inside',auth,role('admin','gate'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const rows=await sql.query('SELECT student_id,student_number,full_name,school_year,class_name,last_attendance_at FROM school_pickup.student_presence WHERE school_id=$1 AND is_inside=true ORDER BY full_name',[cl.school]);
  return json(c,{students:rows});
});
app.get('/v1/admin/settings',auth,role('admin','gate'),async c=>{
 const cl=c.get('claims'),sql=db(c.env);
 const rows=await sql.query('SELECT recall_interval_minutes FROM school_pickup.school_settings WHERE school_id=$1',[cl.school]);
 return json(c,{recallIntervalMinutes:Number(rows[0]?.recall_interval_minutes??1)});
});
app.patch('/v1/admin/settings',auth,role('admin'),async c=>{
 const cl=c.get('claims'),b=await c.req.json<any>(),minutes=Number(b.recallIntervalMinutes);
 if(!Number.isInteger(minutes)||minutes<1||minutes>60)return json(c,{error:'O tempo de re-chamada deve ser um número inteiro entre 1 e 60 minutos.'},400);
 const sql=db(c.env);
 await sql.query('INSERT INTO school_pickup.school_settings(school_id,recall_interval_minutes,updated_at) VALUES($1,$2,now()) ON CONFLICT(school_id) DO UPDATE SET recall_interval_minutes=EXCLUDED.recall_interval_minutes,updated_at=now()',[cl.school,minutes]);
 await audit(sql,cl.school,cl.sub,'school.settings.updated','school_settings',cl.school,{recallIntervalMinutes:minutes});
 return json(c,{recallIntervalMinutes:minutes});
});
app.get('/v1/audit',auth,role('admin'),async c=>{
  const cl=c.get('claims'),sql=db(c.env);
  const rows=await sql.query('SELECT action,entity_type,entity_id,metadata,occurred_at FROM school_pickup.audit_logs WHERE school_id=$1 ORDER BY occurred_at DESC LIMIT 200',[cl.school]);
  return json(c,{events:rows});
});
app.notFound(c=>json(c,{error:'Endpoint não encontrado.'},404));
app.onError((err,c)=>{console.error('API error',err.message);return json(c,{error:'Erro interno. Consulte os logs do serviço.'},500)});
export default app;
