import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Bell, Menu, Check, ChevronDown, CircleAlert, Copy, Download, GraduationCap, ScanLine, LogIn, LogOut, Megaphone, Pencil, Plus, RefreshCw, Search, FileText, Trash2, UserX, ShieldCheck, Upload, Users, Volume2, QrCode, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';

const API = (import.meta.env.VITE_API_URL || 'https://schoolpickup.renato-tavares.workers.dev').replace(/\/$/, '');
type User = { id: string; name: string; role: string; schoolId: string; email?: string; phone?: string };
type Student = { id: string; student_number: string; full_name: string; school_year: string; class_name: string; is_inside?: boolean; pickup_pending?: boolean; pickup_status?: string|null; pickup_request_id?: string|null; active?: boolean; deletable?: boolean };
type Notice = { kind: 'success' | 'error'; text: string };
type GateUser = { id: string; full_name: string; email: string; phone?: string; active: boolean; created_at: string };
type ContactAssociation = {student_id:string;student_number:string;student_name:string;school_year:string;class_name:string;role:'guardian'|'authorized'};
type Contact = { id:string; full_name:string; phone?:string|null; cc_available?:boolean; roles:string; students:string|null; associations:ContactAssociation[] };
type ContactStudent = {id:string;student_number:string;full_name:string;school_year:string;class_name:string;guardian_count:number};


function StudentQrPanel({token,student}:{token:string;student:Student}) {
  const [image,setImage]=useState('');
  const [busy,setBusy]=useState(true);
  const [renewing,setRenewing]=useState(false);
  const [error,setError]=useState('');
  const load=useCallback(async()=>{
    setBusy(true);setError('');
    try {
      const result=await request<{qrPayload:string}>('/v1/students/'+student.id+'/qr',token);
      setImage(await QRCode.toDataURL(result.qrPayload,{width:240,margin:1,errorCorrectionLevel:'H'}));
    } catch(err) {setError(err instanceof Error?err.message:'Não foi possível carregar o QR Code.');}
    finally {setBusy(false);}
  },[token,student.id]);
  useEffect(()=>{void load();const timer=window.setInterval(()=>{void load();},60000);return()=>window.clearInterval(timer);},[load]);
  async function renew(){
    if(!window.confirm('O QR Code atual deixará imediatamente de funcionar. Queres apagar e criar um novo?'))return;
    setRenewing(true);setError('');
    try {
      const result=await request<{qrPayload:string}>('/v1/students/'+student.id+'/qr/renew',token,{method:'POST',body:JSON.stringify({})});
      setImage(await QRCode.toDataURL(result.qrPayload,{width:240,margin:1,errorCorrectionLevel:'H'}));
    } catch(err) {setError(err instanceof Error?err.message:'Não foi possível renovar o QR Code.');}
    finally {setRenewing(false);}
  }
  function print(){
    if(!image)return;
    const w=window.open('','_blank');
    if(!w)return;
    w.document.write('<html><head><title>QR Code - School Pickup</title></head><body style="font-family:Arial;text-align:center;padding:24px"><h2>'+student.full_name.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!))+'</h2><p>N.º '+student.student_number+' · '+student.school_year+' · Turma '+student.class_name+'</p><img width="240" src="'+image+'"/><p>QR Code exclusivo para registo de entrada.</p></body></html>');
    w.document.close();w.focus();w.print();
  }
  return <section className="student-related-contacts" style={{marginTop:18}}>
    <h3>QR Code de entrada</h3>
    <p className="muted">Gerado automaticamente para este aluno. Só permite registar a entrada na escola.</p>
    {busy?<p className="muted">A carregar QR Code…</p>:image?<div style={{display:'flex',alignItems:'center',gap:16,flexWrap:'wrap'}}><img src={image} alt={'QR Code de entrada de '+student.full_name} width={180} height={180}/><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button type="button" className="secondary" onClick={print}>Imprimir QR Code</button><button type="button" className="secondary" onClick={()=>void renew()} disabled={renewing}>{renewing?'A criar…':'Apagar e criar novo'}</button></div></div>:<button type="button" className="secondary" onClick={()=>void load()}>Tentar novamente</button>}
    {error&&<p className="notice error" role="alert">{error}</p>}
  </section>;
}


function GateQrScanner({onDetected,onClose}:{onDetected:(payload:string)=>void;onClose:()=>void}) {
  const [cameraError,setCameraError]=useState('');
  const [starting,setStarting]=useState(true);
  const [detected,setDetected]=useState(false);
  const onDetectedRef=useRef(onDetected);
  onDetectedRef.current=onDetected;
  const handledRef=useRef(false);
  useEffect(()=>{
    let cancelled=false;
    const scanner=new Html5Qrcode('gate-qr-reader');
    void scanner.start({facingMode:'environment'},{fps:10,qrbox:{width:240,height:240},aspectRatio:1},
      async decodedText=>{
        if(handledRef.current)return;
        handledRef.current=true;
        setDetected(true);
        try{if(scanner.isScanning)await scanner.stop();}catch{}
        if(!cancelled)onDetectedRef.current(decodedText);
      },()=>{}).then(()=>{if(!cancelled)setStarting(false);}).catch(err=>{
        if(!cancelled){setStarting(false);setCameraError(err instanceof Error?err.message:'Não foi possível iniciar a câmara.');}
      });
    return ()=>{
      cancelled=true;
      void (async()=>{try{if(scanner.isScanning)await scanner.stop();}catch{}try{scanner.clear();}catch{}})();
    };
  },[]);
  return <div className="modal-backdrop"><section className="modal qr-scanner-modal">
    <div className="modal-head"><div><p className="eyebrow">REGISTO DE ENTRADA</p><h2>Ler QR Code</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19}/></button></div>
    <p className="muted">Aponta a câmara traseira ao QR Code do aluno ou da autorização temporária.</p>
    <div id="gate-qr-reader" className="gate-qr-reader"/>
    {starting&&!cameraError&&!detected&&<p className="muted">A iniciar câmara…</p>}
    {detected&&<p className="notice success"><Check size={16}/> QR Code lido. A validar e a registar a entrada…</p>}
    {cameraError&&<div className="notice error"><CircleAlert size={16}/><span>{cameraError} Confirma que autorizaste o acesso à câmara e que estás a utilizar HTTPS.</span></div>}
    <div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>Fechar leitor</button></div>
  </section></div>;
}

function playQrFeedback(success:boolean){
  try{
    const AudioContextClass=window.AudioContext;
    if(!AudioContextClass)return;
    const context=new AudioContextClass();
    const notes=success?[880,1174.66]:[220,165];
    notes.forEach((frequency,index)=>{
      const oscillator=context.createOscillator();
      const gain=context.createGain();
      oscillator.type=success?'sine':'square';
      oscillator.frequency.value=frequency;
      gain.gain.setValueAtTime(0.0001,context.currentTime+index*0.16);
      gain.gain.exponentialRampToValueAtTime(success?0.16:0.11,context.currentTime+index*0.16+0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001,context.currentTime+index*0.16+0.13);
      oscillator.connect(gain);gain.connect(context.destination);
      oscillator.start(context.currentTime+index*0.16);
      oscillator.stop(context.currentTime+index*0.16+0.14);
    });
    window.setTimeout(()=>void context.close().catch(()=>{}),650);
  }catch{}
}

function formatPhoneDisplay(value?: string | null) { return value ? value.replace(/^\+351/, '').replace(/^\+/, '') : '—'; }

async function request<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(API + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Erro ${response.status}`);
  return payload as T;
}


type PublicCall = {id:string;display_name:string;school_year:string;class_name:string;status:'announced'|'at_gate';requested_at:string;at_gate_at:string|null};
type DailyWaitAverage = {school_year:string;average_seconds:number;sample_count:number};
function PublicCallsDisplay(){
  const [calls,setCalls]=useState<PublicCall[]>([]);
  const [waitAverages,setWaitAverages]=useState<DailyWaitAverage[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [updatedAt,setUpdatedAt]=useState<Date|null>(null);
  const refresh=useCallback(async()=>{
    try{
      const response=await fetch(API+'/v1/public/calls',{cache:'no-store'});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||'Não foi possível carregar as chamadas.');
      setCalls(data.calls||[]);setWaitAverages(data.waitAverages||[]);setError('');setUpdatedAt(new Date());
    }catch(err){setError(err instanceof Error?err.message:'Falha de comunicação com o servidor.');}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>void refresh(),10000);return()=>window.clearInterval(timer);},[refresh]);
  const waitingCalls=calls.filter(call=>call.status==='announced');
  const atGateCalls=calls.filter(call=>call.status==='at_gate');
  const formatWait=(seconds:number)=>{
    const minutes=Math.floor(seconds/60),remainingSeconds=Math.round(seconds%60);
    if(minutes<1)return '<1 min';
    if(minutes<60)return minutes+' min';
    const hours=Math.floor(minutes/60),remainingMinutes=minutes%60;
    return hours+' h'+(remainingMinutes?' '+remainingMinutes+' min':'');
  };
  const formatYear=(year:string)=>Number.isFinite(Number(year))?year+'º ano':year;
  const renderCalls=(items:PublicCall[],emptyText:string)=><div className="public-calls-column-list">{items.length===0?<div className="public-calls-column-empty">{emptyText}</div>:items.map(call=><article className="public-call-card" key={call.id}>
    <div className="public-call-student"><strong>{call.display_name}</strong><span>{call.school_year} ano · Turma {call.class_name}</span></div>
  </article>)}</div>;
  return <main className="public-calls-page">
    <header className="public-calls-header">
      <div className="public-calls-brand"><div className="public-calls-mark"><GraduationCap size={30}/></div><div><span>COLÉGIO DO SARDÃO</span><h1>Chamadas de alunos</h1></div></div>
      <aside className="public-wait-average" aria-label="Tempo médio de espera por ano de escolaridade">
        <div className="public-wait-average-heading">Tempo médio de espera · Hoje</div>
        {waitAverages.length===0?<span className="public-wait-average-empty">Sem chegadas registadas hoje</span>:<div className="public-wait-average-items">{waitAverages.map(item=><div className="public-wait-average-item" key={item.school_year}><span>{formatYear(item.school_year)}</span><strong>{formatWait(item.average_seconds)}</strong></div>)}</div>}
      </aside>
      <div className="public-calls-live"><span className="public-live-dot"/><span>Atualização automática</span></div>
    </header>
    <section className="public-calls-content">
      <div className="public-calls-summary-bar">
        <div className="public-calls-count">{calls.length===0?'':calls.length===1?'1 aluno chamado':calls.length+' alunos chamados'}</div>
      </div>
      {error?<div className="public-calls-empty"><strong>Não foi possível atualizar o ecrã.</strong><span>{error}</span></div>:loading?<div className="public-calls-empty"><span className="public-calls-loader"/>A carregar chamadas…</div>:<div className="public-calls-columns">
        <section className="public-calls-column waiting"><header><h2>Em espera</h2><span>{waitingCalls.length}</span></header>{renderCalls(waitingCalls,'Não existem alunos em espera.')}</section>
        <section className="public-calls-column at-gate"><header><h2>Na Portaria</h2><span>{atGateCalls.length}</span></header>{renderCalls(atGateCalls,'Ainda não chegaram alunos à Portaria.')}</section>
      </div>}
    </section>
    <footer className="public-calls-footer"><span>School Pickup · Colégio do Sardão</span><span>{updatedAt?'Atualizado às '+updatedAt.toLocaleTimeString('pt-PT',{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'A aguardar atualização'}</span></footer>
  </main>;
}

function Login({ onLogin }: { onLogin: (token: string, user: User, rememberMe: boolean) => void }) {
  const [identifier, setIdentifier] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [cc, setCc] = useState('');
  const [registerMode, setRegisterMode] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const result = await fetch(API + (registerMode ? '/v1/auth/register-guardian' : '/v1/auth/login'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(registerMode ? { fullName, email: identifier, phone, password, cc } : { identifier, password, rememberMe })
      });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error || 'Não foi possível iniciar sessão.');
      onLogin(data.token, data.user, !registerMode && rememberMe);
    } catch (err) { setError(err instanceof Error ? err.message : 'Erro inesperado.'); }
    finally { setBusy(false); setPassword(''); }
  }
  return <main className="login-page">
    <section className="login-card">
      <div className="brand-mark"><GraduationCap size={27} /></div>
      <p className="eyebrow">COLÉGIO DO SARDÃO</p>
      <h1>School Pickup</h1>
      <p className="muted">Gestão segura da recolha de alunos.</p>
      <form onSubmit={submit} className="login-form">
        {registerMode && <><label>Nome completo<input autoComplete="name" value={fullName} onChange={e=>setFullName(e.target.value)} required /></label><label>Número do Cartão de Cidadão<input autoComplete="off" value={cc} onChange={e=>setCc(e.target.value)} required /></label></>}
        {registerMode && <label>Telemóvel<input type="tel" autoComplete="tel" value={phone.replace(/^\+?351/, '').replace(/\D/g, '')} onChange={e=>setPhone(e.target.value.replace(/\D/g, '').slice(0,9))} placeholder="9xx xxx xxx" required /></label>}<label>{registerMode?'Email':'Email ou telemóvel'}<input type={registerMode?'email':'text'} autoComplete="username" value={identifier} onChange={e=>setIdentifier(e.target.value)} placeholder={registerMode?'nome@exemplo.pt':'nome@escola.pt ou 9xx xxx xxx'} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required /></label>
        {!registerMode && <label className="remember-login-option"><input type="checkbox" checked={rememberMe} onChange={e=>setRememberMe(e.target.checked)}/> Manter sessão iniciada neste dispositivo</label>}
        {error && <div className="notice error"><CircleAlert size={16}/>{error}</div>}
        <button className="primary full" disabled={busy}>{busy ? 'A validar…' : registerMode ? 'Criar conta' : 'Iniciar sessão'}</button>
      </form>
      <button type="button" className="secondary full" style={{marginTop:10}} onClick={()=>{setRegisterMode(!registerMode);setError('');}}>{registerMode ? 'Já tenho conta — iniciar sessão' : 'Criar conta de encarregado / autorizado'}</button>
      <div className="secure-note"><ShieldCheck size={15}/> Acesso reservado a pessoas identificadas nos registos da escola</div>
    </section>
  </main>;
}


function ProfileSettings({token,user,onUpdated}:{token:string;user:User;onUpdated:(phone:string)=>void}) {
  const [open,setOpen]=useState(false),[phone,setPhone]=useState(user.phone||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{setPhone(user.phone||'');},[user.phone]);
  async function save(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{const result=await request<{user:{phone:string}}>('/v1/me',token,{method:'PATCH',body:JSON.stringify({phone})});onUpdated(result.user.phone);setOpen(false);}catch(err){setError(err instanceof Error?err.message:'Não foi possível guardar o telemóvel.');}finally{setBusy(false);}}
  return <><button type="button" className="secondary profile-settings-button" aria-label="Os meus dados" title="Os meus dados" onClick={()=>setOpen(true)}><Pencil size={18}/> <span>Os meus dados</span></button>{open&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">A MINHA CONTA</p><h2>Dados de acesso</h2></div><button className="icon-button" onClick={()=>setOpen(false)}><X size={19}/></button></div><form className="student-form" onSubmit={save}><label>Nome<input value={user.name} disabled/></label><label>Email<input value={user.email||'—'} disabled/></label><label>Telemóvel<input type="tel" autoComplete="tel" value={phone.replace(/^\+?351/, '').replace(/\D/g, '')} onChange={e=>setPhone(e.target.value.replace(/\D/g, '').slice(0,9))} placeholder="9xx xxx xxx" required/></label><p className="muted">O telemóvel também pode ser utilizado para iniciar sessão, juntamente com a tua password.</p>{error&&<div className="notice error">{error}</div>}<div className="modal-actions"><button type="button" className="secondary" onClick={()=>setOpen(false)}>Cancelar</button><button className="primary" disabled={busy}><Check size={16}/>{busy?'A guardar…':'Guardar'}</button></div></form></section></div>}</>;
}

function TemporaryAuthorizationPage(){
 const token=window.location.pathname.split('/').filter(Boolean).pop()||'';
 const [data,setData]=useState<any>(null),[qr,setQr]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let active=true;void (async()=>{try{const response=await fetch(API+'/v1/temporary-authorizations/public/'+encodeURIComponent(token));const result=await response.json();if(!response.ok)throw new Error(result.error||'Não foi possível abrir a autorização.');const image=await QRCode.toDataURL(result.qrPayload,{width:320,margin:2,errorCorrectionLevel:'H'});if(active){setData(result.authorization);setQr(image);}}catch(err){if(active)setError(err instanceof Error?err.message:'Não foi possível abrir a autorização.');}finally{if(active)setLoading(false);}})();return()=>{active=false;};},[token]);
 return <main className="login-page"><section className="login-card" style={{maxWidth:480,textAlign:'center'}}><div className="brand-mark"><GraduationCap size={27}/></div><p className="eyebrow">COLÉGIO DO SARDÃO</p><h1>Autorização temporária</h1>{loading?<p className="muted">A validar autorização…</p>:error?<div className="notice error">{error}</div>:data&&<><p>Autorizado: <strong>{data.fullName}</strong></p><p className="muted">Válido exclusivamente em {/^\d{4}-\d{2}-\d{2}$/.test(String(data.authorizedDate||''))?new Intl.DateTimeFormat('pt-PT',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(new Date(String(data.authorizedDate)+'T00:00:00Z')):'data não disponível'}.</p><img src={qr} alt="QR Code de autorização temporária" width="280" height="280"/><h3>Alunos autorizados</h3>{data.students.map((student:any)=><p key={student.id}><strong>{student.full_name}</strong><br/><span className="muted">{student.school_year} ano · Turma {student.class_name}</span></p>)}<p className="muted">Apresenta este QR Code na Portaria. A autorização é válida apenas na data indicada.</p></>}</section></main>;
}

type GuardianStudent = {id:string;student_number:string;full_name:string;school_year:string;class_name:string;pickup_pending?:boolean;pickup_status?:string|null};
function GuardianDashboard({token,user,logout}:{token:string;user:User;logout:()=>void}) {
  const [students,setStudents]=useState<GuardianStudent[]>([]);
  const [busyId,setBusyId]=useState('');
  const [notice,setNotice]=useState<Notice|null>(null);
  const [loading,setLoading]=useState(true);
  const [showTemporaryAuth,setShowTemporaryAuth]=useState(false);
  const [temporaryForm,setTemporaryForm]=useState({fullName:'',phone:'',cc:'',authorizedDate:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10),studentIds:[] as string[]});
  const [temporaryLink,setTemporaryLink]=useState('');
  const [temporaryBusy,setTemporaryBusy]=useState(false);
  const [guardianSection,setGuardianSection]=useState<'students'|'authorizations'>('students');
  const [mobileMenuOpen,setMobileMenuOpen]=useState(false);
  const [fixedPeople,setFixedPeople]=useState<any[]>([]);
  const [temporaryAuthorizations,setTemporaryAuthorizations]=useState<any[]>([]);
  const [authorizationLoading,setAuthorizationLoading]=useState(false);
  const [fixedForm,setFixedForm]=useState({fullName:'',cc:'',phone:'',studentIds:[] as string[]});
  const [fixedBusy,setFixedBusy]=useState(false);
  const [studentQr,setStudentQr]=useState<{student:GuardianStudent;image:string}|null>(null);
  const [studentQrLoading,setStudentQrLoading]=useState('');
  const [studentQrError,setStudentQrError]=useState('');


  const previousPickupStatus=useRef<Record<string,string|null>>({});
  const initialGuardianLoad=useRef(true);
  const [notificationPermission,setNotificationPermission]=useState<NotificationPermission>(()=>typeof Notification==='undefined'?'denied':Notification.permission);
  const refresh=useCallback(async(silent=false)=>{
    if(!silent)setLoading(true);
    try {
      const data=await request<{students:GuardianStudent[]}>('/v1/students',token);
      const nextStudents=data.students||[];
      if(!initialGuardianLoad.current){
        for(const student of nextStudents){
          if(student.pickup_status==='at_gate'&&previousPickupStatus.current[student.id]&&previousPickupStatus.current[student.id]!=='at_gate'&&typeof Notification!=='undefined'&&Notification.permission==='granted'){
            const notification=new Notification('Aluno na Portaria',{body:student.full_name+' está pronto para ser recolhido.',tag:'pickup-at-gate-'+student.id});
            notification.onclick=()=>window.focus();
          }
        }
      }
      previousPickupStatus.current=Object.fromEntries(nextStudents.map(student=>[student.id,student.pickup_status||null]));
      initialGuardianLoad.current=false;
      setStudents(nextStudents);
    } catch(err) {
      const message=err instanceof Error?err.message:'Não foi possível carregar os alunos.';
      setNotice({kind:'error',text:message});
      if(/sessão inválida|expirada/i.test(message))logout();
    } finally {setLoading(false);}
  },[token,logout]);
  useEffect(()=>{void refresh();const timer=window.setInterval(()=>{void refresh(true);},15000);return ()=>window.clearInterval(timer);},[refresh]);
  const refreshAuthorizations=useCallback(async()=>{
    setAuthorizationLoading(true);
    try{
      const [fixed,temp]=await Promise.all([
        request<{people:any[]}>('/v1/guardian/authorized-people',token),
        request<{authorizations:any[]}>('/v1/guardian/temporary-authorizations',token)
      ]);
      setFixedPeople(fixed.people||[]);setTemporaryAuthorizations(temp.authorizations||[]);
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível carregar as autorizações.'});}
    finally{setAuthorizationLoading(false);}
  },[token]);
  useEffect(()=>{if(guardianSection==='authorizations')void refreshAuthorizations();},[guardianSection,refreshAuthorizations]);
  async function addFixedPerson(e:FormEvent){
    e.preventDefault();setFixedBusy(true);
    try{
      await request('/v1/guardian/authorized-people',token,{method:'POST',body:JSON.stringify(fixedForm)});
      setFixedForm({fullName:'',cc:'',phone:'',studentIds:[]});setNotice({kind:'success',text:'Autorizado fixo adicionado.'});await refreshAuthorizations();
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível adicionar o autorizado.'});}
    finally{setFixedBusy(false);}
  }
  async function removeFixedPerson(id:string){
    if(!window.confirm('Queres remover este autorizado fixo? Deixará de poder levantar os alunos associados.'))return;
    try{await request('/v1/guardian/authorized-people/'+id,token,{method:'PATCH',body:JSON.stringify({active:false})});setNotice({kind:'success',text:'Autorizado fixo removido.'});await refreshAuthorizations();}
    catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível remover o autorizado.'});}
  }
  async function revokeTemporary(id:string){
    if(!window.confirm('Queres revogar esta autorização temporária?'))return;
    try{await request('/v1/guardian/temporary-authorizations/'+id,token,{method:'PATCH',body:JSON.stringify({})});setNotice({kind:'success',text:'Autorização temporária revogada.'});await refreshAuthorizations();}
    catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível revogar a autorização.'});}
  }

  async function createTemporaryAuthorization(e:FormEvent){
    e.preventDefault();setTemporaryBusy(true);setNotice(null);
    try{
      const result=await request<{url:string}>('/v1/temporary-authorizations',token,{method:'POST',body:JSON.stringify(temporaryForm)});
      setTemporaryLink(result.url);
      await refreshAuthorizations();
      setNotice({kind:'success',text:'Autorização temporária criada. Partilha o link com a pessoa autorizada.'});
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível criar a autorização temporária.'});}
    finally{setTemporaryBusy(false);}
  }
  async function enableNotifications(){
    if(typeof Notification==='undefined'){setNotice({kind:'error',text:'Este navegador não suporta notificações. Podes continuar a consultar o estado na aplicação.'});return;}
    const permission=await Notification.requestPermission();
    setNotificationPermission(permission);
    setNotice({kind:permission==='granted'?'success':'error',text:permission==='granted'?'Notificações ativadas neste dispositivo.':'As notificações não foram autorizadas neste dispositivo.'});
  }
  async function openStudentQr(student:GuardianStudent) {
    setStudentQrLoading(student.id);setStudentQrError('');setStudentQr(null);
    try{
      const result=await request<{qrPayload:string}>('/v1/students/'+student.id+'/qr',token);
      const image=await QRCode.toDataURL(result.qrPayload,{width:320,margin:2,errorCorrectionLevel:'H'});
      setStudentQr({student,image});
    }catch(err){setStudentQrError(err instanceof Error?err.message:'Não foi possível carregar o QR Code do aluno.');}
    finally{setStudentQrLoading('');}
  }

  async function pickup(student:GuardianStudent) {
    setBusyId(student.id);
    setNotice(null);
    try {
      const result=await request<{alreadyPending?:boolean}>('/v1/pickups',token,{method:'POST',body:JSON.stringify({studentId:student.id})});
      setStudents(current=>current.map(item=>item.id===student.id?{...item,pickup_pending:true}:item));
      setNotice({kind:'success',text:result.alreadyPending?'Já existe um pedido de recolha para '+student.full_name+'.':'Pedido de recolha de '+student.full_name+' enviado à Portaria.'});
    } catch(err) {setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível pedir a recolha.'});}
    finally {setBusyId('');}
  }
  return <div className={`app-shell guardian-app ${mobileMenuOpen?'mobile-menu-open':''}`}>
    <button type="button" className="mobile-menu-backdrop" aria-label="Fechar menu" onClick={()=>setMobileMenuOpen(false)}/>
    <aside className="sidebar guardian-sidebar">
      <div className="sidebar-brand"><div className="brand-mark small"><GraduationCap size={22}/></div><div><strong>School Pickup</strong><span>Colégio do Sardão</span></div></div>
      <div className="nav-label">FAMÍLIA</div><button type="button" className={guardianSection==='students'?'nav-item active':'nav-item'} onClick={()=>{setGuardianSection('students');setMobileMenuOpen(false);}}><Users size={18}/> Os meus alunos</button><button type="button" className={guardianSection==='authorizations'?'nav-item active':'nav-item'} onClick={()=>{setGuardianSection('authorizations');setMobileMenuOpen(false);}}><ShieldCheck size={18}/> Gestão de autorizações</button>
      <div className="sidebar-bottom"><div className="avatar">{(user.name||'E').slice(0,1).toUpperCase()}</div><div className="user-meta"><strong>{user.name}</strong><span>Encarregado / autorizado</span></div><button className="icon-button" title="Terminar sessão" onClick={logout}><LogOut size={18}/></button></div>
    </aside>
    <main className="main-area guardian-main">
      <header className="topbar guardian-topbar"><button type="button" className="mobile-menu-toggle" aria-label="Abrir menu" aria-expanded={mobileMenuOpen} onClick={()=>setMobileMenuOpen(!mobileMenuOpen)}><Menu size={21}/></button><div><p className="eyebrow">ÁREA DA FAMÍLIA</p><h1>Olá, {(user.name||'').trim().split(/\s+/)[0]||'bem-vindo(a)'}</h1><p className="guardian-subtitle">Escolhe o aluno para quem pretendes pedir a recolha.</p></div><div className="top-actions"><div className="school-pill"><ShieldCheck size={15}/> Colégio do Sardão</div>{notificationPermission!=="granted"&&<button type="button" className="secondary guardian-notification-button" onClick={()=>void enableNotifications()}><Bell size={15}/> Ativar notificações</button>}<ProfileSettings token={token} user={user} onUpdated={phone=>{user.phone=phone;}}/></div></header>
      <section className="content guardian-content">
        {notice&&<div className={`notice ${notice.kind}`} role="status">{notice.kind==='success'?<Check size={17}/>:<CircleAlert size={17}/>}<span>{notice.text}</span><button className="notice-close" aria-label="Fechar mensagem" onClick={()=>setNotice(null)}><X size={15}/></button></div>}
        {guardianSection==='students'?<><section className="guardian-section">
          <div className="guardian-section-heading">
            <div><p className="eyebrow">A TUA FAMÍLIA</p><h2>Os meus alunos</h2><p>{loading?'A consultar as associações…':students.length===1?'Tens 1 aluno associado à tua conta.':'Tens '+students.length+' alunos associados à tua conta.'}</p></div>
            <button className="secondary guardian-refresh" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/><span>{loading?'A atualizar…':'Atualizar'}</span></button>
          </div>
          {loading?<div className="guardian-loading"><span className="loading-dot"/><span>A carregar os teus alunos…</span></div>:students.length?<div className="guardian-student-grid">{students.map(student=><article className="guardian-student-card" key={student.id}>
            <div className="guardian-student-top"><div className="guardian-student-icon"><GraduationCap size={23}/></div><div className="guardian-student-identity"><h3>{student.full_name}</h3><p>N.º {student.student_number}</p></div></div>
            <div className="guardian-student-meta"><span><small>Ano</small><strong>{student.school_year}</strong></span><span><small>Turma</small><strong>{student.class_name}</strong></span></div>
            <button className={student.pickup_status==="at_gate"?"secondary guardian-pickup-button guardian-at-gate guardian-at-gate-pulse":student.pickup_pending?"secondary guardian-pickup-button guardian-pickup-pending":"primary guardian-pickup-button"} disabled={busyId!==''||!!student.pickup_pending} onClick={()=>void pickup(student)}>{student.pickup_status==='at_gate'?<Check size={19}/>:student.pickup_pending?<Check size={19}/>:<Megaphone size={19}/>}{busyId===student.id?'A enviar pedido…':student.pickup_status==='at_gate'?'Aluno na Portaria — pronto a recolher':student.pickup_pending?'Pedido realizado — em espera':'Pedir recolha deste aluno'}</button><button type="button" className="secondary guardian-student-qr-button" disabled={studentQrLoading!==''} onClick={()=>void openStudentQr(student)}><QrCode size={17}/>{studentQrLoading===student.id?'A carregar QR Code…':'Mostrar QR Code do aluno'}</button>{student.pickup_status==='at_gate'?<p className="guardian-pickup-status guardian-at-gate-message">O aluno já está na Portaria e está pronto para ser recolhido.</p>:student.pickup_pending&&<p className="guardian-pickup-status">A Portaria já recebeu o pedido. O botão ficará disponível novamente após a conclusão da recolha.</p>}
          </article>)}</div>:<div className="guardian-empty"><Users size={28}/><h3>Não existem alunos associados</h3><p>Não encontrámos alunos associados à tua identificação. Contacta a secretaria do Colégio do Sardão para confirmar os teus dados.</p></div>}
        </section><div className="guardian-help"><ShieldCheck size={17}/><p>Seleciona o botão do aluno que pretendes que a Portaria prepare para recolha. Se tiveres vários alunos, cada pedido é feito individualmente.</p></div></>:<section className="guardian-section">
          <div className="guardian-section-heading"><div><p className="eyebrow">GESTÃO FAMILIAR</p><h2>Gestão de autorizações</h2><p>Gere as pessoas autorizadas a levantar os teus alunos.</p></div><button className="secondary" onClick={()=>{setTemporaryForm({fullName:'',phone:'',cc:'',authorizedDate:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10),studentIds:[]});setTemporaryLink('');setShowTemporaryAuth(true);}}><Plus size={16}/> Nova autorização temporária</button></div>
          {authorizationLoading?<div className="guardian-loading"><span className="loading-dot"/>A carregar autorizações…</div>:<>
            <article className="guardian-student-card" style={{marginBottom:20}}><div className="guardian-section-heading"><div><h3>Autorizados fixos</h3><p>Pessoas que podem levantar os alunos de forma permanente.</p></div></div>
              <form className="student-form" onSubmit={addFixedPerson}><label>Nome completo<input value={fixedForm.fullName} onChange={e=>setFixedForm({...fixedForm,fullName:e.target.value})} required/></label><label>Cartão de Cidadão<input value={fixedForm.cc} onChange={e=>setFixedForm({...fixedForm,cc:e.target.value})} required/></label><label>Telemóvel<input type="tel" value={fixedForm.phone} onChange={e=>setFixedForm({...fixedForm,phone:e.target.value})} required/></label><div className="association-list"><h3>Alunos autorizados</h3>{students.map(st=><label key={st.id} style={{display:'flex',gap:10,alignItems:'center'}}><input type="checkbox" checked={fixedForm.studentIds.includes(st.id)} onChange={e=>setFixedForm({...fixedForm,studentIds:e.target.checked?[...fixedForm.studentIds,st.id]:fixedForm.studentIds.filter(id=>id!==st.id)})}/>{st.full_name}</label>)}</div><div className="modal-actions"><button className="primary" disabled={fixedBusy||!fixedForm.studentIds.length}>{fixedBusy?'A guardar…':'Adicionar autorizado fixo'}</button></div></form>
              <div className="guardian-student-grid">{fixedPeople.map(person=><article className="guardian-student-card" key={person.id}><h3>{person.full_name}</h3><p>{(person.students||[]).map((st:any)=>st.full_name).join(', ')}</p><button className="secondary" onClick={()=>void removeFixedPerson(person.id)}><Trash2 size={15}/> Remover</button></article>)}</div>{!fixedPeople.length&&<p className="muted">Ainda não existem autorizados fixos.</p>}
            </article>
            <article className="guardian-student-card"><div className="guardian-section-heading"><div><h3>Autorizações temporárias</h3><p>Consulta as autorizações atuais e o respetivo histórico.</p></div></div>
              {temporaryAuthorizations.length?[...temporaryAuthorizations].sort((a,b)=>{const aEnded=a.status==='revogada'||a.status==='expirada'?1:0,bEnded=b.status==='revogada'||b.status==='expirada'?1:0;return aEnded-bEnded||String(b.valid_on).localeCompare(String(a.valid_on));}).map(auth=><div key={auth.id} style={{padding:'14px 0',borderBottom:'1px solid var(--border,#e5e7eb)'}}><div style={{display:'flex',justifyContent:'space-between',gap:16,alignItems:'flex-start',flexWrap:'wrap'}}><div><strong>{auth.full_name}</strong><p>{(auth.students||[]).map((st:any)=>st.full_name).join(', ')}</p><small>Data: {auth.valid_on} · Estado: <strong>{auth.status}</strong></small></div>{auth.status==='válida'&&<button className="secondary" onClick={()=>void revokeTemporary(auth.id)}>Revogar</button>}</div>{auth.status==='válida'&&auth.url?<div className="temporary-auth-link"><input aria-label="Link do QR Code" readOnly value={auth.url}/><button type="button" className="secondary" onClick={()=>{void navigator.clipboard.writeText(auth.url).then(()=>setNotice({kind:'success',text:'Link da autorização copiado.'})).catch(()=>setNotice({kind:'error',text:'Não foi possível copiar automaticamente. Seleciona e copia o link.'}));}}><Copy size={16}/> Copiar link</button><button type="button" className="secondary" onClick={()=>window.open(auth.url,'_blank','noopener,noreferrer')}>Abrir QR Code</button></div>:null}</div>):<p className="muted">Ainda não existem autorizações temporárias.</p>}
            </article>
          </>}
        </section>}
        <div className="guardian-help"><ShieldCheck size={17}/><p>Seleciona o botão do aluno que pretendes que a Portaria prepare para recolha. Se tiveres vários alunos, cada pedido é feito individualmente.</p></div>
      </section>
      {studentQr&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setStudentQr(null);}}><section className="modal student-qr-display-modal"><div className="modal-head"><div><p className="eyebrow">QR CODE DO ALUNO</p><h2>{studentQr.student.full_name}</h2></div><button type="button" className="icon-button" aria-label="Fechar" onClick={()=>setStudentQr(null)}><X size={19}/></button></div><p className="muted">Apresenta este QR Code na Portaria para registar a entrada do aluno.</p><div className="student-qr-display"><img src={studentQr.image} alt={'QR Code de entrada de '+studentQr.student.full_name}/><strong>{studentQr.student.full_name}</strong><span>N.º {studentQr.student.student_number} · {studentQr.student.school_year} ano · Turma {studentQr.student.class_name}</span></div><div className="modal-actions"><button type="button" className="primary" onClick={()=>setStudentQr(null)}>Fechar</button></div></section></div>}
      {studentQrError&&<div className="notice error" role="alert"><span>{studentQrError}</span><button className="notice-close" onClick={()=>setStudentQrError('')}><X size={15}/></button></div>}
      {showTemporaryAuth&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowTemporaryAuth(false);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">AUTORIZAÇÃO DE RECOLHA</p><h2>Autorizar pessoa temporária</h2></div><button className="icon-button" onClick={()=>setShowTemporaryAuth(false)}><X size={19}/></button></div>{temporaryLink?<div className="student-form"><p>Autorização criada com sucesso. Envia este link à pessoa que vai recolher o(s) aluno(s):</p><div style={{display:"flex",gap:8,alignItems:"center"}}><input readOnly value={temporaryLink} style={{flex:1,minWidth:0}}/><button type="button" className="secondary" style={{whiteSpace:"nowrap"}} onClick={()=>void navigator.clipboard.writeText(temporaryLink)}><Copy size={16}/> Copiar</button></div><div className="modal-actions"><button type="button" className="primary" onClick={()=>window.open(temporaryLink,'_blank','noopener,noreferrer')}>Abrir QR Code</button></div></div>:<form className="student-form" onSubmit={createTemporaryAuthorization}><label>Nome completo<input value={temporaryForm.fullName} onChange={e=>setTemporaryForm({...temporaryForm,fullName:e.target.value})} required/></label><label>Telemóvel<input type="tel" value={temporaryForm.phone} onChange={e=>setTemporaryForm({...temporaryForm,phone:e.target.value.replace(/\D/g,'').slice(0,9)})} placeholder="9xx xxx xxx" required/></label><label>Cartão de Cidadão<input value={temporaryForm.cc} onChange={e=>setTemporaryForm({...temporaryForm,cc:e.target.value})} required/></label><label>Data autorizada para levantamento<input type="date" min={new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Lisbon'})} value={temporaryForm.authorizedDate} onChange={e=>setTemporaryForm({...temporaryForm,authorizedDate:e.target.value})} required/></label><div className="association-list"><h3>Alunos abrangidos</h3><p className="muted">Seleciona os alunos que esta pessoa está autorizada a recolher.</p>{students.map(student=><label key={student.id} style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={temporaryForm.studentIds.includes(student.id)} onChange={e=>setTemporaryForm({...temporaryForm,studentIds:e.target.checked?[...temporaryForm.studentIds,student.id]:temporaryForm.studentIds.filter(id=>id!==student.id)})}/><span><strong>{student.full_name}</strong><small>{student.school_year} ano · Turma {student.class_name}</small></span></label>)}</div><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setShowTemporaryAuth(false)}>Cancelar</button><button className="primary" disabled={temporaryBusy||!temporaryForm.studentIds.length}>{temporaryBusy?'A criar…':'Gerar link e QR Code'}</button></div></form>}</section></div>}
      <footer className="guardian-mobile-footer"><div className="avatar">{(user.name||'E').slice(0,1).toUpperCase()}</div><div><strong>{user.name}</strong><span>Encarregado / autorizado</span></div><button className="icon-button" aria-label="Terminar sessão" title="Terminar sessão" onClick={logout}><LogOut size={19}/></button></footer>
    </main>
  </div>;
}

type PickupPerson = { id: string; type: 'guardian'|'authorized'; full_name: string; cc: string|null };
type GateQueueItem = { id: string; student_id:string; status: string; source: string; requested_at: string; announced_count: number; student_number: string; full_name: string; school_year: string; class_name: string; pickup_person_name?: string|null; pickup_person_cc?: string|null; pickup_person_role?: string|null };
type AttendanceReportStudent={id:string;student_number:string;full_name:string;school_year:string;class_name:string;entry_at?:string|null};
function GateReports({token}:{token:string}){
 const [report,setReport]=useState<{reportDate:string;withEntry:AttendanceReportStudent[];withoutEntry:AttendanceReportStudent[]}|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState('');
 const load=useCallback(async()=>{setLoading(true);setError('');try{const data=await request<{reportDate:string;withEntry:AttendanceReportStudent[];withoutEntry:AttendanceReportStudent[]}>('/v1/attendance/reports',token);setReport(data);}catch(e){setError(e instanceof Error?e.message:'Erro ao carregar relatórios.');}finally{setLoading(false);}},[token]);
 useEffect(()=>{void load();},[load]);
 function exportPdf(rows:AttendanceReportStudent[],title:string){if(!report)return;const w=window.open('','_blank');if(!w){setError('Permite janelas de pop-up para exportar o PDF.');return;}const esc=(v:string)=>String(v??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]!));const date=new Intl.DateTimeFormat('pt-PT',{dateStyle:'long',timeZone:'UTC'}).format(new Date(report.reportDate+'T00:00:00Z'));const body=rows.map((s,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(s.student_number)+'</td><td>'+esc(s.full_name)+'</td><td>'+esc(s.school_year)+'</td><td>'+esc(s.class_name)+'</td></tr>').join('');w.document.write('<html><head><meta charset="utf-8"><title>'+esc(title)+'</title><style>body{font-family:Arial;padding:28px;color:#17324b}h1{font-size:21px}p{font-size:12px;color:#60758a}table{width:100%;border-collapse:collapse;font-size:11px}th,td{text-align:left;padding:9px;border-bottom:1px solid #dfe7ef}th{background:#edf3f8}@media print{body{padding:0}}</style></head><body><h1>'+esc(title)+'</h1><p>Colégio do Sardão · '+esc(date)+' · Total: '+rows.length+' alunos</p><table><thead><tr><th>#</th><th>N.º aluno</th><th>Nome</th><th>Ano</th><th>Turma</th></tr></thead><tbody>'+body+'</tbody></table><p>School Pickup · Relatório gerado em '+esc(new Date().toLocaleString('pt-PT'))+'</p></body></html>');w.document.close();w.focus();w.print();}
 const dateLabel=report?new Intl.DateTimeFormat('pt-PT',{dateStyle:'long',timeZone:'UTC'}).format(new Date(report.reportDate+'T00:00:00Z')):'';
 const sections=[{key:'withEntry' as const,title:'Alunos dentro do colégio',description:'Alunos ativos cuja última movimentação de hoje foi uma entrada e que ainda não têm saída registada.',rows:report?.withEntry||[]},{key:'withoutEntry' as const,title:'Alunos sem entrada ativa',description:'Inclui alunos que ainda não entraram e alunos que já registaram a saída.',rows:report?.withoutEntry||[]}];
 return <div className="gate-reports"><div className="gate-reports-intro"><div><p className="eyebrow">PORTARIA · RELATÓRIOS</p><h2>Relatórios de entradas</h2><p>{dateLabel||'A carregar data…'} · Atualização automática a cada minuto</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Atualizar</button></div>{error&&<div className="notice error">{error}</div>}{loading&&!report?<div className="panel">A carregar relatórios…</div>:sections.map(section=><section className="panel gate-report-panel" key={section.key}><div className="panel-heading"><div><h2>{section.title}</h2><p>{section.description}</p></div><button className="primary" onClick={()=>exportPdf(section.rows,section.title)}><FileText size={16}/> Exportar PDF</button></div><div className="gate-report-total"><strong>{section.rows.length}</strong><span>alunos</span></div><div className="table-wrap"><table><thead><tr><th>N.º aluno</th><th>Nome</th><th>Ano</th><th>Turma</th>{section.key==='withEntry'&&<th>Hora</th>}</tr></thead><tbody>{section.rows.length?section.rows.map(s=><tr key={s.id}><td>{s.student_number}</td><td className="student-name">{s.full_name}</td><td>{s.school_year}</td><td>{s.class_name}</td>{section.key==='withEntry'&&<td>{s.entry_at?new Date(s.entry_at).toLocaleTimeString('pt-PT',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Lisbon'}):'—'}</td>}</tr>):<tr><td colSpan={section.key==='withEntry'?5:4} className="empty">Não existem alunos nesta listagem.</td></tr>}</tbody></table></div></section>)}</div>;
}
function GateDashboard({ token, user, logout }: { token: string; user: User; logout: () => void }) {
  const [mobileMenuOpen,setMobileMenuOpen]=useState(false);
  const [activeSection,setActiveSection]=useState<'operations'|'quick-entry'|'reports'>('quick-entry');
  const [recallIntervalMinutes,setRecallIntervalMinutes]=useState(1);
  const [quickEntryYear,setQuickEntryYear]=useState('');
  const [quickEntryClass,setQuickEntryClass]=useState('');
  const [quickEntryStudents,setQuickEntryStudents]=useState<Student[]>([]);
  const [quickEntryLoading,setQuickEntryLoading]=useState(false);
  const [query, setQuery] = useState('');
  const [students, setStudents] = useState<Student[]>([]);
  const [studentPage, setStudentPage] = useState(1);
  const studentsPerPage = 10;
  const studentPageCount = Math.max(1, Math.ceil(students.length / studentsPerPage));
  const visibleStudents = students.slice((studentPage - 1) * studentsPerPage, studentPage * studentsPerPage);
  const [queue, setQueue] = useState<GateQueueItem[]>([]);
  const [insideCount, setInsideCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(()=>{
    if(notice?.kind!=='success'||!/(entrada registada|entradas registadas)/i.test(notice.text))return;
    const timer=window.setTimeout(()=>setNotice(current=>current===notice?null:current),3000);
    return ()=>window.clearTimeout(timer);
  },[notice]);

  const [quickStudent, setQuickStudent] = useState<Student | null>(null);
  const [confirmExit, setConfirmExit] = useState<GateQueueItem | null>(null);
  const [pickupPeople,setPickupPeople]=useState<PickupPerson[]>([]);
  const [selectedPickupPerson,setSelectedPickupPerson]=useState('');
  const [pendingGateCall,setPendingGateCall]=useState<Student|null>(null);
  const [confirmQuickExit, setConfirmQuickExit] = useState<Student | null>(null);
  const [quickExitPersonId,setQuickExitPersonId]=useState('');
  const [confirmCancel, setConfirmCancel] = useState<GateQueueItem | null>(null);
  const [showQrScanner,setShowQrScanner]=useState(false);
  const studentSearchRef = useRef<HTMLInputElement>(null);
  const focusStudentSearch = useCallback(() => {
    window.setTimeout(() => studentSearchRef.current?.focus(), 0);
  }, []);
  const queueRef = useRef<GateQueueItem[]>([]);
  const refreshSequenceRef = useRef(0);
  const repeatBusyRef = useRef(false);
  queueRef.current = queue;

  const refresh = useCallback(async (searchTerm = query) => {
    const refreshSequence = ++refreshSequenceRef.current;
    try {
      const [studentData, queueData, insideData] = await Promise.all([
        request<{students: Student[]}>(`/v1/students?q=${encodeURIComponent(searchTerm.trim())}`, token),
        request<{queue: GateQueueItem[]}>('/v1/pickups', token),
        request<{students: Student[]}>('/v1/attendance/inside', token)
      ]);
      if (refreshSequence !== refreshSequenceRef.current) return;
      setStudents(studentData.students || []);
      setQueue(queueData.queue || []);
      setInsideCount((insideData.students || []).length);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao atualizar a portaria.';
      setNotice({ kind: 'error', text: message });
      if (/sessão inválida|expirada/i.test(message)) logout();
    } finally { setLoading(false); }
  }, [token, query, logout]);

  useEffect(() => { setLoading(true); setStudentPage(1); void refresh(); }, [refresh]);
  useEffect(() => {
    focusStudentSearch();
  }, [focusStudentSearch]);
  useEffect(() => {
    const timer = window.setInterval(() => { void refresh(); }, 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(()=>{void request<{recallIntervalMinutes:number}>('/v1/admin/settings',token).then(v=>setRecallIntervalMinutes(v.recallIntervalMinutes||1)).catch(()=>{});},[token]);
  useEffect(() => {
    const timer = window.setInterval(async () => {
      const activeQueue = queueRef.current.filter(item=>item.status!=='at_gate');
      if (!activeQueue.length || repeatBusyRef.current) return;
      repeatBusyRef.current = true;
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      try {
        for (const item of activeQueue) {
          try {
            await request(`/v1/pickups/${item.id}/announce`, token, { method: 'POST' });
            speakStudentCall(item, false);
          } catch (err) {}
        }
      } finally { repeatBusyRef.current = false; }
    }, recallIntervalMinutes*60000);
    return () => window.clearInterval(timer);
  }, [token,recallIntervalMinutes]);

  function speakStudentCall(student: Pick<Student, 'full_name'|'school_year'|'class_name'>, cancelCurrent = true) {
    if (!('speechSynthesis' in window)) return;
    if (cancelCurrent) window.speechSynthesis.cancel();
    const rawYear = student.school_year.trim();
    const ordinalYears: Record<string, string> = {
      '1': 'Primeiro', '2': 'Segundo', '3': 'Terceiro', '4': 'Quarto',
      '5': 'Quinto', '6': 'Sexto', '7': 'Sétimo', '8': 'Oitavo',
      '9': 'Nono', '10': 'Décimo', '11': 'Décimo primeiro', '12': 'Décimo segundo',
    };
    const yearMatch = rawYear.match(/^(\d+)[ºª.]?(?:\s*ano)?$/i);
    const yearLabel = yearMatch && ordinalYears[yearMatch[1]]
      ? `${ordinalYears[yearMatch[1]]} ano`
      : rawYear;
    const speech = new SpeechSynthesisUtterance(`${student.full_name}, ${yearLabel}, turma ${student.class_name}.`);
    speech.lang = 'pt-PT';
    const voices = window.speechSynthesis.getVoices();
    const portugueseVoice = voices.find(voice => /^pt[-_]PT$/i.test(voice.lang))
      || voices.find(voice => /portugu[eê]s.*portugal|portuguese.*portugal/i.test(voice.name));
    if (portugueseVoice) speech.voice = portugueseVoice;
    window.speechSynthesis.speak(speech);
  }

  async function openQuickExit(student:Student){
    setBusyId(student.id);
    try{
      const data=await request<{people:PickupPerson[]}>(`/v1/students/${student.id}/pickup-people`,token);
      if(!data.people?.length){setNotice({kind:'error',text:'Este aluno não tem Encarregados ou pessoas autorizadas associados. Não é possível registar a saída sem identificar quem o recolhe.'});return;}
      setPickupPeople(data.people);setQuickExitPersonId('');setConfirmQuickExit(student);
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível carregar os responsáveis autorizados.'});}
    finally{setBusyId('');}
  }

  async function quickCheckOut(student: Student) {
    setBusyId(student.id);
    try {
      // If this student has an active pickup request, complete that request
      // (which also records checkout) instead of only recording attendance.
      const activePickup = queue.find(item => item.student_number === student.student_number);
      if (activePickup) {
        setConfirmQuickExit(null);
        setQuickStudent(null);
        await openConfirmExit(activePickup);
        return;
      } else {
        const person=pickupPeople.find(p=>p.id===quickExitPersonId);
        if(!person)throw new Error('Seleciona quem está a recolher o aluno.');
        await request('/v1/attendance/check-out', token, { method: 'POST', body: JSON.stringify({ studentId: student.id,personId:person.id,personType:person.type }) });
      }
      setNotice({ kind: 'success', text: `Saída de ${student.full_name} registada.` });
      setConfirmQuickExit(null);setPickupPeople([]);setQuickExitPersonId('');
      setQuickStudent(null);
      setQuery('');
      focusStudentSearch();
      await Promise.all([refresh(''),refreshQuickEntryStudents()]);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível registar a saída.' }); }
    finally { setBusyId(''); }
  }

  async function loadQuickEntryYear(year:string) {
    setQuickEntryYear(year);setQuickEntryClass('');setQuickEntryStudents([]);setQuickEntryLoading(true);
    try {const data=await request<{students:Student[]}>('/v1/students?year='+encodeURIComponent(year),token);setQuickEntryStudents(data.students||[]);}
    catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível carregar os alunos deste ano.'});}
    finally{setQuickEntryLoading(false);}
  }

  async function refreshQuickEntryStudents() {
    if(!quickEntryYear)return;
    try {
      const data=await request<{students:Student[]}>('/v1/students?year='+encodeURIComponent(quickEntryYear),token);
      setQuickEntryStudents(data.students||[]);
    } catch(err) {
      setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível atualizar a lista de entradas rápidas.'});
    }
  }

  async function checkIn(student: Student) {
    setQuickStudent(null);
    setQuery('');
    window.setTimeout(() => studentSearchRef.current?.focus(), 0);
    setBusyId(student.id);
    try {
      await request('/v1/attendance/check-in', token, { method: 'POST', body: JSON.stringify({ studentId: student.id }) });
      setNotice({ kind: 'success', text: `${student.full_name}: entrada registada.` });
      await Promise.all([refresh(''),refreshQuickEntryStudents()]);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível registar a entrada.' }); }
    finally { setBusyId(''); }
  }


  const handleQrDetected=useCallback(async(qrPayload:string)=>{
    setBusyId('qr-scan');
    try{
      if(qrPayload.startsWith('TP1.')){
        const result=await request<{authorizedPerson:string;calls:{student:Student}[]}>('/v1/attendance/temporary-qr-call',token,{method:'POST',body:JSON.stringify({qrPayload})});
        result.calls.forEach(call=>speakStudentCall(call.student));
        setQuery('');
        await refresh('');
        setNotice({kind:'success',text:result.authorizedPerson+' — chamada automática criada para: '+result.calls.map(call=>call.student.full_name).join(', ')+'.'});
        playQrFeedback(true);
      }else{
        const result=await request<{checkedIn:boolean;atGate?:boolean;alreadyAtGate?:boolean;purpose?:string;student:Student}>('/v1/attendance/qr-check-in',token,{method:'POST',body:JSON.stringify({qrPayload})});
        setQuery('');
        if(result.alreadyAtGate){
          const latest=await request<{queue:GateQueueItem[]}>('/v1/pickups',token);
          const activePickup=latest.queue.find(item=>item.student_id===result.student.id&&item.status==='at_gate');
          if(!activePickup)throw new Error('O aluno está Na Portaria, mas não foi possível localizar o pedido de recolha para confirmar a saída.');
          setQueue(latest.queue);
          setConfirmExit(activePickup);
          setNotice({kind:'success',text:result.student.full_name+' — QR Code reconhecido. Confirma a saída no popup.'});
        }else{
          await refresh('');
          setNotice({kind:'success',text:result.atGate
            ? result.student.full_name+' — chegada à Portaria confirmada. Estado atualizado para «Na Portaria».'
            : result.student.full_name+' — entrada registada com sucesso através do QR Code.'});
        }
        playQrFeedback(true);
      }
    }catch(err){
      setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível validar o QR Code.'});
      playQrFeedback(false);
    }finally{
      setShowQrScanner(false);
      setBusyId('');
      // Keep the search field focused after QR scans only on desktop.
      // On phones this opens the virtual keyboard and gets in the way of the next scan.
      if(window.matchMedia('(min-width: 651px)').matches){
        window.setTimeout(()=>studentSearchRef.current?.focus(),100);
      }
    }
  },[token,refresh]);

  async function requestPickup(student: Student) {
    setQuickStudent(null);setQuery('');setSelectedPickupPerson('');setPickupPeople([]);setBusyId(student.id);
    try {
      const data=await request<{people:PickupPerson[]}>(`/v1/students/${student.id}/pickup-people`,token);
      if(!data.people?.length){setNotice({kind:'error',text:'Este aluno não tem Encarregados ou pessoas autorizadas associados.'});return;}
      setPickupPeople(data.people);setPendingGateCall(student);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível carregar os Encarregados e autorizados.' }); }
    finally { setBusyId(''); }
  }

  async function createGatePickup(){
    if(!pendingGateCall||!selectedPickupPerson)return;
    const person=pickupPeople.find(p=>p.id===selectedPickupPerson);if(!person)return;
    setBusyId(pendingGateCall.id);
    try{
      const created=await request<{request:{id:string}}>('/v1/pickups',token,{method:'POST',body:JSON.stringify({studentId:pendingGateCall.id,personId:person.id,personType:person.type})});
      await request(`/v1/pickups/${created.request.id}/announce`,token,{method:'POST'});
      speakStudentCall(pendingGateCall);
      setNotice({kind:'success',text:`${pendingGateCall.full_name} chamado. Responsável pela recolha: ${person.full_name}.`});
      setPendingGateCall(null);setSelectedPickupPerson('');setPickupPeople([]);setQuery('');focusStudentSearch();await Promise.all([refresh(''),refreshQuickEntryStudents()]);
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível criar a chamada.'});}
    finally{setBusyId('');}
  }

  async function announce(item: GateQueueItem) {
    setBusyId(item.id);
    try {
      await request(`/v1/pickups/${item.id}/announce`, token, { method: 'POST' });
      speakStudentCall(item);
      setNotice({ kind: 'success', text: `Chamada anunciada: ${item.full_name}.` });
      await refresh();
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível anunciar a chamada.' }); }
    finally { setBusyId(''); }
  }

  async function confirmAtGate(item:GateQueueItem){
    setBusyId(item.id);
    try{
      await request(`/v1/pickups/${item.id}/at-gate`,token,{method:'POST'});
      setNotice({kind:'success',text:`${item.full_name} confirmado(a) Na Portaria.`});
      await refresh();
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível confirmar a presença na Portaria.'});}
    finally{setBusyId('');}
  }

  async function cancelPickup(item: GateQueueItem) {
    setBusyId(item.id);
    try {
      await request(`/v1/pickups/${item.id}/cancel`, token, { method: 'POST' });
      setNotice({ kind: 'success', text: `Chamada de ${item.full_name} cancelada.` });
      setConfirmCancel(null);
      await refresh();
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível cancelar a chamada.' }); }
    finally { setBusyId(''); }
  }

  async function openConfirmExit(item:GateQueueItem){setConfirmExit(item);}

  async function confirmQuickEntryAtGate(student:Student) {
    if(!student.pickup_request_id)return;
    setBusyId(student.id);
    try {
      await request(`/v1/pickups/${student.pickup_request_id}/at-gate`,token,{method:'POST'});
      setNotice({kind:'success',text:`${student.full_name} confirmado(a) Na Portaria.`});
      await Promise.all([refresh(''),refreshQuickEntryStudents()]);
    } catch(err) {
      setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível confirmar a presença na Portaria.'});
    } finally {setBusyId('');}
  }

  function renderQuickEntryPickupActions(student:Student) {
    const activePickup=queue.find(item=>item.id===student.pickup_request_id)
      || queue.find(item=>item.student_id===student.id);
    if(!student.is_inside)return <button className="secondary small-action" disabled={busyId===student.id} onClick={()=>void checkIn(student)}><LogIn size={14}/> Registar entrada</button>;
    if(!activePickup) {
      return <div className="gate-actions">
        <button className="primary small-action" disabled={busyId===student.id||!!student.pickup_pending} onClick={()=>void requestPickup(student)}><Megaphone size={14}/> Pedir chamada</button>
        <button className="secondary small-action" disabled={busyId===student.id} onClick={()=>void openQuickExit(student)}><LogOut size={14}/> Saída direta</button>
      </div>;
    }
    return <div className="gate-actions">
      {activePickup.status==='pending'&&<button className="secondary small-action" disabled={busyId===activePickup.id} onClick={()=>void announce(activePickup)}><Volume2 size={14}/> Chamar</button>}
      {activePickup.status==='announced'&&<button className="secondary small-action" disabled={busyId===activePickup.id} onClick={()=>void confirmAtGate(activePickup)}><Check size={14}/> Na Portaria</button>}
      <button className="primary small-action" disabled={busyId===activePickup.id} onClick={()=>void openConfirmExit(activePickup)}><Check size={14}/> Confirmar saída</button>
      <button className="secondary small-action cancel-pickup" disabled={busyId===activePickup.id} onClick={()=>setConfirmCancel(activePickup)}><X size={14}/> Cancelar chamada</button>
    </div>;
  }

  async function complete(item: GateQueueItem) {
    setBusyId(item.id);
    try {
      await request(`/v1/pickups/${item.id}/complete`, token, { method: 'POST' });
      setNotice({ kind: 'success', text: `Saída de ${item.full_name} confirmada.` });
      setConfirmExit(null);
      setQueue(current => current.filter(queueItem => queueItem.id !== item.id));
      setQuery('');
      await Promise.all([refresh(''),refreshQuickEntryStudents()]);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível confirmar a saída.' }); }
    finally { setBusyId(''); }
  }

  return <div className={`app-shell ${activeSection==='quick-entry'?'quick-entry-collapsed ':''}${mobileMenuOpen?'mobile-menu-open':''}`}>
    <button type="button" className="mobile-menu-backdrop" aria-label="Fechar menu" onClick={()=>setMobileMenuOpen(false)}/>
    <aside className="sidebar">
      <div className="sidebar-brand"><div className="brand-mark small"><GraduationCap size={22}/></div><div><strong>School Pickup</strong><span>Colégio do Sardão</span></div></div>
      <div className="nav-label">PORTARIA</div><button type="button" className={"nav-item "+(activeSection==="operations"?"active":"")} onClick={()=>{setActiveSection("operations");setMobileMenuOpen(false);}}><Users size={18}/> Operações</button><button type="button" className={"nav-item "+(activeSection==="quick-entry"?"active":"")} onClick={()=>{setActiveSection("quick-entry");setQuickEntryYear("");setQuickEntryClass("");setQuickEntryStudents([]);setMobileMenuOpen(false);}}><ScanLine size={18}/> Entradas rápidas</button><button type="button" className={"nav-item "+(activeSection==="reports"?"active":"")} onClick={()=>{setActiveSection("reports");setMobileMenuOpen(false);}}><FileText size={18}/> Relatórios</button>
      <div className="sidebar-bottom"><div className="avatar">{(user.name || 'P').slice(0,1).toUpperCase()}</div><div className="user-meta"><strong>{user.name || 'Portaria'}</strong><span>Portaria</span></div><button className="icon-button" title="Terminar sessão" onClick={logout}><LogOut size={18}/></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button type="button" className="mobile-menu-toggle" aria-label="Abrir menu" aria-expanded={mobileMenuOpen} onClick={()=>setMobileMenuOpen(!mobileMenuOpen)}><Menu size={21}/></button><div className="gate-topbar-title"><p className="eyebrow">PAINEL DA PORTARIA</p><h1>{activeSection==="quick-entry"?"Entradas rápidas":activeSection==="reports"?"Relatórios de entradas":"Recolha de alunos"}</h1></div><div className="top-actions"><span className="school-pill"><ShieldCheck size={15}/> Colégio do Sardão</span><ProfileSettings token={token} user={user} onUpdated={phone=>{user.phone=phone;}}/><button type="button" className="gate-refresh-dot gate-refresh-dot-inline" title="Atualização automática a cada 15 segundos" aria-label="Atualização automática a cada 15 segundos"><i/></button></div>
</header>
      <section className="content">
        {notice && <div className={`notice ${notice.kind}`}><span>{notice.text}</span><button className="notice-close" onClick={()=>setNotice(null)}><X size={15}/></button></div>}
        {activeSection==="reports"?<GateReports token={token}/>:activeSection==="quick-entry"?<>
        <div className="quick-entry-page">
          <div className="gate-qr-top"><button type="button" className="primary gate-qr-button" onClick={()=>setShowQrScanner(true)} disabled={busyId==='qr-scan'}><ScanLine size={17}/> Ler QR Code</button></div>
          {quickEntryYear===''?<section className="panel quick-entry-panel">
            <div className="quick-entry-tile-grid">{['1','2','3','4'].map(year=><button type="button" className="quick-entry-tile" key={year} onClick={()=>void loadQuickEntryYear(year)}><span className="quick-entry-tile-icon"><GraduationCap size={25}/></span><strong>{year}.º Ano</strong><small>Ver turmas</small><span className="quick-entry-tile-arrow">›</span></button>)}</div>
          </section>:quickEntryClass===''?<section className="panel quick-entry-panel">
            <div className="quick-entry-breadcrumb"><button type="button" className="secondary small-action" onClick={()=>{setQuickEntryYear('');setQuickEntryClass('');setQuickEntryStudents([]);}}>‹ Anos</button><span>{quickEntryYear}.º Ano</span></div>
                        {quickEntryLoading?<div className="gate-mobile-empty">A carregar turmas…</div>:<div className="quick-entry-tile-grid">{Array.from(new Set(quickEntryStudents.map(student=>student.class_name))).sort((a,b)=>a.localeCompare(b,'pt-PT',{numeric:true})).map(className=><button type="button" className="quick-entry-tile quick-entry-class-tile" key={className} onClick={()=>setQuickEntryClass(className)}><span className="quick-entry-tile-icon"><Users size={24}/></span><strong>Turma {className}</strong><small>{quickEntryStudents.filter(student=>student.class_name===className).length} alunos</small><span className="quick-entry-tile-arrow">›</span></button>)}</div>}
            {!quickEntryLoading&&!quickEntryStudents.length&&<div className="gate-mobile-empty">Não existem alunos ativos neste ano.</div>}
          </section>:<section className="panel quick-entry-panel">
            <div className="quick-entry-breadcrumb"><button type="button" className="secondary small-action" onClick={()=>setQuickEntryClass('')}>‹ Turmas</button><span>{quickEntryYear}.º Ano · Turma {quickEntryClass}<button type="button" className="secondary small-action quick-entry-home" onClick={()=>{setQuickEntryYear('');setQuickEntryClass('');setQuickEntryStudents([]);}}>Início</button></span></div>
                        <div className="table-wrap"><table><thead><tr><th>Nome</th><th>Estado</th><th>Ações</th></tr></thead><tbody>{quickEntryStudents.filter(student=>student.class_name===quickEntryClass).length?quickEntryStudents.filter(student=>student.class_name===quickEntryClass).map(student=><tr key={student.id}><td className="student-name">{student.full_name}</td><td><span className={`status ${student.is_inside?'present':'absent'}`}>{student.is_inside?'Na escola':'Fora'}</span></td><td>{renderQuickEntryPickupActions(student)}</td></tr>):<tr><td colSpan={4} className="empty">Não existem alunos nesta turma.</td></tr>}</tbody></table></div>
          </section>}
        </div>
        </>:<>
        <div className="stats-grid gate-stats">
          <div className="stat-card"><span>Alunos dentro da escola</span><strong>{insideCount}</strong><small>Presenças registadas</small></div>
          <div className="stat-card"><span>À espera de recolha</span><strong>{queue.length}</strong><small>Pedidos pendentes ou anunciados</small></div>
        </div>
<div className="gate-qr-top"><button type="button" className="primary gate-qr-button" onClick={()=>setShowQrScanner(true)} disabled={busyId==='qr-scan'}><ScanLine size={17}/> Ler QR Code</button></div>
        <section className="panel gate-panel queue-panel">
          <div className="panel-heading"><div><h2>Fila de recolhas</h2><p>Chama os alunos e confirma a entrega à pessoa autorizada.</p></div></div>
          <div className="gate-mobile-queue">{queue.map(item=><article className="gate-mobile-card" key={item.id}>
  <div className="gate-mobile-card-head"><strong>{item.full_name}</strong><span className={'queue-status-'+(item.status==='at_gate'?'at-gate':item.status==='announced'?'announced':'pending')}>{item.status==='at_gate'?'Na Portaria':item.status==='announced'?'Chamado':'Pendente'}</span></div>
  <p>{item.school_year} ano · Turma {item.class_name} · N.º {item.student_number}</p>
  <small>Pedido às {new Date(item.requested_at).toLocaleTimeString('pt-PT',{hour:'2-digit',minute:'2-digit'})}</small>
  <div className="gate-mobile-actions">{item.status==='pending'&&<button className="secondary" disabled={busyId===item.id} onClick={()=>void announce(item)}><Volume2 size={17}/> Chamar</button>}{item.status==='announced'&&<button className="secondary" disabled={busyId===item.id} onClick={()=>void confirmAtGate(item)}><Check size={17}/> Na Portaria</button>}<button className="primary" disabled={busyId===item.id} onClick={()=>void openConfirmExit(item)}><Check size={17}/> Confirmar saída</button><button className="secondary cancel-pickup" disabled={busyId===item.id} onClick={()=>setConfirmCancel(item)}><X size={17}/> Cancelar</button></div>
</article>)}{!queue.length&&<div className="gate-mobile-empty">Não existem pedidos de recolha pendentes.</div>}</div>
<div className="table-wrap"><table><thead><tr><th>Pedido</th><th>Aluno</th><th>Ano / Turma</th><th>Estado</th><th>Ações</th></tr></thead><tbody>
            {queue.length ? queue.map(item=><tr key={item.id}><td>{new Date(item.requested_at).toLocaleTimeString('pt-PT',{hour:'2-digit',minute:'2-digit'})}</td><td className="student-name">{item.full_name}<small className="queue-number">N.º {item.student_number}</small></td><td>{item.school_year} / {item.class_name}</td><td><span className={`status queue-status-${item.status==='at_gate'?'at-gate':item.status==='announced'?'announced':'pending'}`}>{item.status==='at_gate'?'Na Portaria':item.status==='announced'?'Chamado':'Pendente'}</span></td><td><div className="gate-actions">{item.status==='announced'&&<button className="secondary small-action" disabled={busyId===item.id} onClick={()=>void confirmAtGate(item)}><Check size={14}/> Na Portaria</button>}{item.status==='pending'&&<button className="secondary small-action" disabled={busyId===item.id} onClick={()=>void announce(item)}><Volume2 size={14}/> Chamar</button>}<button className="primary small-action" disabled={busyId===item.id} onClick={()=>void openConfirmExit(item)}><Check size={14}/> Confirmar saída</button><button className="secondary small-action cancel-pickup" disabled={busyId===item.id} onClick={()=>setConfirmCancel(item)}><X size={14}/> Cancelar chamada</button></div></td></tr>) : <tr><td colSpan={5} className="empty">Não existem pedidos de recolha pendentes.</td></tr>}
          </tbody></table></div>
        </section>
        <section className="panel gate-panel">
          <div className="panel-heading"><div><h2>Pesquisar aluno</h2><p>Regista a entrada ou solicita a chamada para recolha.</p></div></div>
          <div className="gate-search"><div className="search-box"><Search size={17}/><input ref={studentSearchRef} placeholder="Número ou nome do aluno…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key === 'Enter' && students.length === 1){e.preventDefault();setQuickStudent(students[0]);}}}/></div><button className="secondary" onClick={()=>{setQuery('');}} disabled={!query}><X size={15}/> Limpar</button><button className="secondary" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={15}/> Atualizar</button></div>
          <div className="gate-mobile-students">{visibleStudents.map(student=><article className="gate-mobile-card" key={student.id}>
  <div className="gate-mobile-card-head"><strong>{student.full_name}</strong><span className={student.is_inside?'present':'absent'}>{student.is_inside?'Na escola':'Fora'}</span></div>
  <p>N.º {student.student_number} · {student.school_year} ano · Turma {student.class_name}</p>
  <div className="gate-mobile-actions">{student.is_inside?<><button className="primary" disabled={busyId===student.id||!!student.pickup_pending} onClick={()=>void requestPickup(student)}>{student.pickup_pending?<Check size={17}/>:<Megaphone size={17}/>} {student.pickup_pending?'Pedido já efetuado':'Chamar aluno'}</button><button className="secondary" disabled={busyId===student.id} onClick={()=>void openQuickExit(student)}><LogOut size={17}/> Saída direta</button></>:<button className="primary" disabled={busyId===student.id} onClick={()=>void checkIn(student)}><LogIn size={17}/> Registar entrada</button>}</div>
</article>)}{!visibleStudents.length&&<div className="gate-mobile-empty">{loading?'A carregar alunos…':'Não foram encontrados alunos.'}</div>}</div>
<div className="table-wrap"><table><thead><tr><th>N.º aluno</th><th>Nome</th><th>Ano / Turma</th><th>Estado</th><th>Ação</th></tr></thead><tbody>
            {visibleStudents.length ? visibleStudents.map(student=><tr key={student.id}><td className="number-cell">{student.student_number}</td><td className="student-name">{student.full_name}</td><td>{student.school_year} / {student.class_name}</td><td><span className={`status ${student.is_inside?'present':'absent'}`}>{student.is_inside?'Na escola':'Fora'}</span></td><td>{student.is_inside ? <div className="gate-actions"><button className="primary small-action" disabled={busyId===student.id||!!student.pickup_pending} onClick={()=>void requestPickup(student)}>{student.pickup_pending?<Check size={14}/>:<Megaphone size={14}/>} {student.pickup_pending?'Pedido já efetuado':'Pedir chamada'}</button><button className="secondary small-action" disabled={busyId===student.id} onClick={()=>void openQuickExit(student)}><LogOut size={14}/> Saída direta</button></div> : <button className="secondary small-action" disabled={busyId===student.id} onClick={()=>void checkIn(student)}><LogIn size={14}/> Registar entrada</button>}</td></tr>) : <tr><td colSpan={5} className="empty">{loading?'A carregar…':'Não foram encontrados alunos.'}</td></tr>}
          </tbody></table></div>
          {students.length > studentsPerPage && <div className="gate-pagination">
            <span>A mostrar {(studentPage - 1) * studentsPerPage + 1}–{Math.min(studentPage * studentsPerPage, students.length)} de {students.length} alunos</span>
            <div className="gate-pagination-controls">
              <button className="secondary" disabled={studentPage===1} onClick={()=>setStudentPage(page=>Math.max(1,page-1))}>Anterior</button>
              <strong>Página {studentPage} de {studentPageCount}</strong>
              <button className="secondary" disabled={studentPage===studentPageCount} onClick={()=>setStudentPage(page=>Math.min(studentPageCount,page+1))}>Seguinte</button>
            </div>
          </div>}
        </section>
        </>}
      </section>
    </main>
    {confirmCancel && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setConfirmCancel(null);}}><section className="modal exit-confirm-modal"><div className="modal-head"><div><p className="eyebrow">CANCELAR CHAMADA</p><h2>Cancelar pedido de recolha</h2></div><button className="icon-button" onClick={()=>setConfirmCancel(null)}><X size={19}/></button></div><p>Queres cancelar a chamada de <strong>{confirmCancel.full_name}</strong>? O aluno será retirado da fila de recolhas.</p><div className="modal-actions"><button className="secondary" onClick={()=>setConfirmCancel(null)}>Voltar</button><button className="primary" disabled={busyId===confirmCancel.id} onClick={()=>void cancelPickup(confirmCancel)}><X size={16}/> Confirmar cancelamento</button></div></section></div>}
    {confirmQuickExit && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget){setConfirmQuickExit(null);setQuery('');focusStudentSearch();}}}><section className="modal exit-confirm-modal"><div className="modal-head"><div><p className="eyebrow">CONFIRMAR SAÍDA</p><h2>Registar saída do aluno</h2></div><button className="icon-button" onClick={()=>{setConfirmQuickExit(null);setPickupPeople([]);setQuickExitPersonId('');setQuery('');focusStudentSearch();}}><X size={19}/></button></div><p>Confirmas a saída de <strong>{confirmQuickExit.full_name}</strong>? Identifica obrigatoriamente a pessoa que está a levantar o aluno.</p><div className="pickup-person-select"><label htmlFor="quick-exit-person">Quem está a recolher?</label><select id="quick-exit-person" value={quickExitPersonId} onChange={e=>setQuickExitPersonId(e.target.value)}><option value="">Seleciona uma pessoa…</option>{pickupPeople.map(person=><option key={person.id} value={person.id}>{person.full_name} — {person.type==='guardian'?'Encarregado':'Autorizado'} — CC: {person.cc||'não registado'}</option>)}</select></div><div className="modal-actions"><button className="secondary" onClick={()=>{setConfirmQuickExit(null);setPickupPeople([]);setQuickExitPersonId('');setQuery('');focusStudentSearch();}}>Voltar</button><button className="primary" disabled={busyId===confirmQuickExit.id||!quickExitPersonId} onClick={()=>void quickCheckOut(confirmQuickExit)}><Check size={16}/> Confirmar saída</button></div></section></div>}
    {pendingGateCall && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget){setPendingGateCall(null);setPickupPeople([]);setSelectedPickupPerson('');}}}><section className="modal exit-confirm-modal pickup-person-modal"><div className="modal-head"><div><p className="eyebrow">IDENTIFICAR RESPONSÁVEL</p><h2>Quem vem buscar o aluno?</h2></div><button className="icon-button" onClick={()=>{setPendingGateCall(null);setPickupPeople([]);setSelectedPickupPerson('');}}><X size={19}/></button></div><p>Antes de chamar <strong>{pendingGateCall.full_name}</strong>, seleciona o Encarregado de Educação ou autorizado que ficará associado à recolha.</p><div className="pickup-person-select"><label htmlFor="pickup-person-select">Encarregado / Autorizado</label><select id="pickup-person-select" value={selectedPickupPerson} onChange={e=>setSelectedPickupPerson(e.target.value)}><option value="">Seleciona uma pessoa…</option>{pickupPeople.map(person=><option key={person.id} value={person.id}>{person.full_name} — {person.type==='guardian'?'Encarregado':'Autorizado'} — CC: {person.cc||'não registado'}</option>)}</select></div><div className="modal-actions"><button className="secondary" onClick={()=>{setPendingGateCall(null);setPickupPeople([]);setSelectedPickupPerson('');}}>Cancelar</button><button className="primary" disabled={!selectedPickupPerson||busyId===pendingGateCall.id} onClick={()=>void createGatePickup()}><Megaphone size={16}/> Confirmar e chamar</button></div></section></div>}
    {confirmExit && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setConfirmExit(null);}}><section className="modal exit-confirm-modal"><div className="modal-head"><div><p className="eyebrow">CONFIRMAR SAÍDA</p><h2>Confirmar entrega do aluno</h2></div><button className="icon-button" onClick={()=>setConfirmExit(null)}><X size={19}/></button></div><p>Confirma a saída de <strong>{confirmExit.full_name}</strong>?</p><div className="pickup-person-confirm"><strong>{confirmExit.source==='guardian_app'?'Pedido efetuado por':'Responsável pela recolha'}</strong><span>{confirmExit.pickup_person_name||'Nome não disponível'}</span><small>CC: {confirmExit.pickup_person_cc||'Não registado — confirmar com a secretaria'}</small><p>Valida visualmente que a pessoa presente corresponde à identificação acima.</p></div><div className="modal-actions"><button className="secondary" onClick={()=>setConfirmExit(null)}>Voltar</button><button className="primary" disabled={busyId===confirmExit.id} onClick={()=>void complete(confirmExit)}><Check size={16}/> Confirmar saída</button></div></section></div>}
    {quickStudent && !confirmQuickExit && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget){setQuickStudent(null);setQuery('');focusStudentSearch();}}}><section className="modal quick-student-modal"><div className="modal-head"><div><p className="eyebrow">ALUNO SELECIONADO</p><h2>Dados do aluno</h2></div><button className="icon-button" onClick={()=>{setQuickStudent(null);setQuery('');focusStudentSearch();}} aria-label="Fechar"><X size={19}/></button></div><div className="quick-student-details"><div><span>Número</span><strong>{quickStudent.student_number}</strong></div><div><span>Nome completo</span><strong>{quickStudent.full_name}</strong></div><div><span>Ano / Turma</span><strong>{quickStudent.school_year} / {quickStudent.class_name}</strong></div><div><span>Estado</span><strong><span className={`status ${quickStudent.is_inside?'present':'absent'}`}>{quickStudent.is_inside?'Dentro da escola':'Fora da escola'}</span></strong></div></div><div className="quick-student-actions"><button className="primary" disabled={busyId===quickStudent.id || !!quickStudent.is_inside} onClick={()=>void checkIn(quickStudent)}><LogIn size={16}/> Registar Entrada</button><button className="secondary" disabled={busyId===quickStudent.id || !quickStudent.is_inside || !!quickStudent.pickup_pending} onClick={async()=>{await requestPickup(quickStudent);}}>{quickStudent.pickup_pending?<Check size={16}/>:<Megaphone size={16}/>} {quickStudent.pickup_pending?'Pedido já efetuado':'Chamar'}</button><button className="secondary" disabled={busyId===quickStudent.id || !quickStudent.is_inside} onClick={()=>{setQuickStudent(null);setQuery('');void openQuickExit(quickStudent);}}><LogOut size={16}/> Registar Saída</button></div></section></div>}
    {showQrScanner&&<GateQrScanner onDetected={handleQrDetected} onClose={()=>setShowQrScanner(false)}/>}
  </div>;
}


type AdminPickupRecord={id:string;student_id:string;status:string;source:string;requested_at:string;called_at:string|null;at_gate_at:string|null;completed_at:string|null;exit_at:string|null;entry_at:string|null;arrival_via_qr:boolean;announced_count:number;pickup_person_name:string|null;pickup_person_role:string|null;student_number:string;full_name:string;school_year:string;class_name:string};
function AdminReports({token}:{token:string}){
 const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Lisbon'});
 const [from,setFrom]=useState(today),[to,setTo]=useState(today),[student,setStudent]=useState('');
 const [records,setRecords]=useState<AdminPickupRecord[]>([]),[selected,setSelected]=useState<AdminPickupRecord|null>(null);
 const [loading,setLoading]=useState(false),[searched,setSearched]=useState(false),[error,setError]=useState('');
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{const p=new URLSearchParams({from,to,student:student.trim()});const data=await request<{records:AdminPickupRecord[]}>('/v1/admin/reports/pickups?'+p.toString(),token);setRecords(data.records||[]);setSearched(true);}
  catch(e){setError(e instanceof Error?e.message:'Não foi possível carregar o histórico.');}
  finally{setLoading(false);}
 },[token,from,to,student]);
 const dateTime=(value:string|null|undefined)=>value?new Date(value).toLocaleString('pt-PT',{timeZone:'Europe/Lisbon',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
 const time=(value:string|null|undefined)=>value?new Date(value).toLocaleTimeString('pt-PT',{timeZone:'Europe/Lisbon',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
 const duration=(start:string|null|undefined,end:string|null|undefined)=>{if(!start||!end)return '—';const seconds=Math.max(0,Math.round((new Date(end).getTime()-new Date(start).getTime())/1000));const m=Math.floor(seconds/60),s=seconds%60;return m?m+' min '+s+' s':s+' s';};
 const origin=(r:AdminPickupRecord)=>r.source==='guardian_app'?'Perfil do Encarregado':r.source==='third_party_qr'?'QR Code de autorização temporária':'Verbalmente na Portaria';
 const status=(s:string)=>s==='completed'?'Concluída':s==='cancelled'?'Cancelada':s==='at_gate'?'Na Portaria':s==='announced'?'Chamada':s==='pending'?'Pendente':s;
 return <div className="admin-reports">
  <GateReports token={token}/>
  <div className="gate-reports-intro"><div><p className="eyebrow">ADMINISTRAÇÃO · RELATÓRIOS</p><h2>Histórico de recolhas</h2><p>Pesquisa movimentos por data, intervalo de datas e aluno. Seleciona um registo para consultar a cronologia completa.</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Atualizar</button></div>
  <section className="panel admin-report-filters"><div className="filters">
   <label>Data inicial<input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
   <label>Data final<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
   <div className="search-box"><Search size={17}/><input value={student} onChange={e=>setStudent(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void load();}} placeholder="Nome ou número do aluno"/></div>
   <button className="primary" onClick={()=>void load()} disabled={loading||!from||!to}><Search size={16}/>{loading?'A pesquisar…':'Pesquisar'}</button>
  </div></section>
  {error&&<div className="notice error">{error}</div>}
  <section className="panel admin-report-results"><div className="panel-heading"><div><h2>Registos encontrados</h2><p>{searched?records.length+' registo(s)':'Define os filtros e seleciona Pesquisar.'}</p></div></div>
   <div className="table-wrap"><table><thead><tr><th>Data</th><th>N.º aluno</th><th>Aluno</th><th>Ano / Turma</th><th>Entrada</th><th>Chamada</th><th>Saída</th><th>Origem</th><th>Estado</th></tr></thead><tbody>
    {loading?<tr><td colSpan={9} className="empty">A consultar histórico…</td></tr>:records.length?records.map(r=><tr key={r.id} className="admin-report-row" tabIndex={0} role="button" onClick={()=>setSelected(r)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(r);}}}><td>{dateTime(r.requested_at).slice(0,10)}</td><td>{r.student_number}</td><td className="student-name">{r.full_name}</td><td>{r.school_year} · {r.class_name}</td><td>{time(r.entry_at)}</td><td>{time(r.called_at)}</td><td>{time(r.exit_at||r.completed_at)}</td><td>{origin(r)}</td><td><span className={'status '+(r.status==='completed'?'present':r.status==='cancelled'?'absent':'')}>{status(r.status)}</span></td></tr>):<tr><td colSpan={9} className="empty">{searched?'Não foram encontrados registos para os filtros selecionados.':'Sem resultados para apresentar.'}</td></tr>}
   </tbody></table></div>
   {records.length===1000&&<p className="muted" style={{padding:'0 18px 14px'}}>Foram apresentados os primeiros 1.000 registos. Reduz o intervalo ou filtra por aluno.</p>}
  </section>
  {selected&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSelected(null);}}><section className="modal admin-report-detail">
   <div className="modal-head"><div><p className="eyebrow">DETALHE DO MOVIMENTO</p><h2>{selected.full_name}</h2><p className="muted">N.º {selected.student_number} · {selected.school_year} ano · Turma {selected.class_name}</p></div><button className="icon-button" onClick={()=>setSelected(null)} aria-label="Fechar"><X size={19}/></button></div>
   <div className="admin-report-detail-summary"><span><small>Data</small><strong>{dateTime(selected.requested_at).slice(0,10)}</strong></span><span><small>Estado</small><strong>{status(selected.status)}</strong></span><span><small>Origem</small><strong>{origin(selected)}</strong></span></div>
   <div className="admin-report-timeline">
    <div><i/><section><strong>Entrada no colégio</strong><time>{dateTime(selected.entry_at)}</time></section></div>
    <div><i/><section><strong>Pedido de recolha</strong><time>{dateTime(selected.requested_at)}</time><small>Responsável: {selected.pickup_person_name||'Não identificado'}</small></section></div>
    <div><i/><section><strong>Chamada do aluno</strong><time>{dateTime(selected.called_at)}</time><small>{selected.announced_count>1?'Número de anúncios: '+selected.announced_count:'Primeira chamada registada'}</small></section></div>
    <div><i/><section><strong>Chegada à Portaria</strong><time>{dateTime(selected.at_gate_at)}</time><small>{selected.arrival_via_qr?'Chegada confirmada através de QR Code':'Confirmação manual na Portaria'}</small><small>Tempo desde o pedido: {duration(selected.requested_at,selected.at_gate_at)}</small></section></div>
    <div><i/><section><strong>Confirmação da saída</strong><time>{dateTime(selected.exit_at||selected.completed_at)}</time><small>Tempo na Portaria: {duration(selected.at_gate_at,selected.exit_at||selected.completed_at)}</small></section></div>
   </div>
   <div className="modal-actions"><button className="secondary" onClick={()=>setSelected(null)}>Fechar</button></div>
  </section></div>}
 </div>;
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem('sp_guardian_token') || sessionStorage.getItem('sp_token') || '');
  const [user, setUser] = useState<User | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('');
  const [className, setClassName] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [adminStudentPage,setAdminStudentPage]=useState(1);
  const [adminStudentsPerPage,setAdminStudentsPerPage]=useState(10);
  const [form, setForm] = useState({ studentNumber: '', name: '', year: '', className: '' });
  const fileRef = useRef<HTMLInputElement>(null);
  const [gateUsers, setGateUsers] = useState<GateUser[]>([]);
  const [showGateUser, setShowGateUser] = useState(false);
  const [gateUserForm, setGateUserForm] = useState({ fullName: '', email: '', phone: '', password: '' });
  const [gateUserBusy, setGateUserBusy] = useState(false);
  const [editingGateUser, setEditingGateUser] = useState<GateUser|null>(null);
  const [contacts,setContacts]=useState<Contact[]>([]);
  const [contactListQuery,setContactListQuery]=useState('');
  const [contactPage,setContactPage]=useState(1);
  const [contactsPerPage,setContactsPerPage]=useState(10);
  const [contactStudents,setContactStudents]=useState<ContactStudent[]>([]);
  const [editingContact,setEditingContact]=useState<Contact|null>(null);
  const [showContactForm,setShowContactForm]=useState(false);
  const [activeSection,setActiveSection]=useState<'students'|'gate'|'contacts'|'reports'|'settings'>('students');
  const [mobileMenuOpen,setMobileMenuOpen]=useState(false);
  const [recallIntervalMinutes,setRecallIntervalMinutes]=useState('1');
  const [settingsBusy,setSettingsBusy]=useState(false);

  useEffect(()=>{if(activeSection==='settings'){void request<{recallIntervalMinutes:number}>('/v1/admin/settings',token).then(v=>setRecallIntervalMinutes(String(v.recallIntervalMinutes))).catch(err=>setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível carregar as configurações.'}));}},[activeSection,token]);
  async function saveAdminSettings(e:FormEvent){
    e.preventDefault();setSettingsBusy(true);
    try{const result=await request<{recallIntervalMinutes:number}>('/v1/admin/settings',token,{method:'PATCH',body:JSON.stringify({recallIntervalMinutes:Number(recallIntervalMinutes)})});setRecallIntervalMinutes(String(result.recallIntervalMinutes));setNotice({kind:'success',text:'Configurações guardadas.'});}
    catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível guardar as configurações.'});}
    finally{setSettingsBusy(false);}
  }
  const [contactForm,setContactForm]=useState({fullName:'',cc:'',phone:'',associations:[] as {studentId:string;role:'guardian'|'authorized'}[]});
  const [contactSearch,setContactSearch]=useState('');
  const [newContactStudent,setNewContactStudent]=useState('');
  const [newContactRole,setNewContactRole]=useState<'guardian'|'authorized'>('guardian');

  const logout = useCallback(() => {
    sessionStorage.removeItem('sp_token'); localStorage.removeItem('sp_guardian_token'); setToken(''); setUser(null); setStudents([]);
  }, []);

  const loadStudents = useCallback(async (activeToken: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (year) params.set('year', year);
      if (className.trim()) params.set('class', className.trim());
      if (showInactive) params.set('includeInactive', 'true');
      const data = await request<{students: Student[]}>(`/v1/students?${params}`, activeToken);
      setStudents(data.students || []);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao carregar alunos.';
      if (/sessão inválida|expirada/i.test(message)) logout();
      else setNotice({ kind: 'error', text: message });
    } finally { setLoading(false); }
  }, [query, year, className, showInactive, logout]);

  useEffect(() => {
    if (!token) return;
    request<{user: User}>('/v1/me', token).then(data => setUser({ ...data.user, name: (data.user as any).name || 'Administrador' }))
      .catch(() => logout());
  }, [token, logout]);

  useEffect(() => { if (token && user) void loadStudents(token); }, [token, user, loadStudents]);
  const loadGateUsers = useCallback(async (activeToken: string) => {
    try {
      const data = await request<{users: GateUser[]}>('/v1/users', activeToken);
      setGateUsers(data.users || []);
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível carregar os utilizadores da Portaria.' });
    }
  }, []);
  useEffect(() => { if (token && user?.role === 'admin') void loadGateUsers(token); }, [token, user, loadGateUsers]);


  const loadContacts = useCallback(async(activeToken:string)=>{
    try{const [data,studentData]=await Promise.all([request<{contacts:Contact[]}>('/v1/contacts',activeToken),request<{students:ContactStudent[]}>('/v1/contact-students',activeToken)]);setContacts(data.contacts||[]);setContactStudents(studentData.students||[]);}
    catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível carregar os contactos.'});}
  },[]);
  useEffect(()=>{if(token&&user?.role==='admin')void loadContacts(token);},[token,user,loadContacts]);
  async function saveContact(e:FormEvent){
    e.preventDefault();if(!token||!editingContact)return;
    try{await request('/v1/contacts/'+editingContact.id,token,{method:'PATCH',body:JSON.stringify({fullName:editingContact.full_name,phone:editingContact.phone||'',cc:(editingContact as any).cc||'',associations:editingContact.associations.map(a=>({studentId:a.student_id,role:a.role}))})});
      setNotice({kind:'success',text:'Dados e associações de '+editingContact.full_name+' atualizados.'});setEditingContact(null);await loadContacts(token);
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível atualizar a pessoa.'});}
  }
  async function createContact(e:FormEvent){
    e.preventDefault();if(!token)return;
    try{await request('/v1/contacts',token,{method:'POST',body:JSON.stringify(contactForm)});
      setNotice({kind:'success',text:'Pessoa criada e associada aos alunos selecionados.'});setShowContactForm(false);setContactForm({fullName:'',cc:'',phone:'',associations:[]});await loadContacts(token);
    }catch(err){setNotice({kind:'error',text:err instanceof Error?err.message:'Não foi possível criar a pessoa.'});}
  }

  const filteredContacts=contacts.filter(contact=>{const q=contactListQuery.trim().toLocaleLowerCase('pt-PT').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');if(!q)return true;const name=contact.full_name.toLocaleLowerCase('pt-PT').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');const phone=(contact.phone||'').replace(/\\D/g,'');const phoneQuery=q.replace(/\\D/g,'');return name.includes(q)||(phoneQuery.length>0&&phone.includes(phoneQuery));});
  const contactPageCount=Math.max(1,Math.ceil(filteredContacts.length/contactsPerPage));
  const visibleContacts=filteredContacts.slice((contactPage-1)*contactsPerPage,contactPage*contactsPerPage);
  useEffect(()=>{setContactPage(1);},[contactListQuery,contactsPerPage]);
  useEffect(()=>{if(contactPage>contactPageCount)setContactPage(contactPageCount);},[contactPage,contactPageCount]);

  const filteredCount = students.length;
  const adminStudentPageCount=Math.max(1,Math.ceil(students.length/adminStudentsPerPage));
  const visibleAdminStudents=students.slice((adminStudentPage-1)*adminStudentsPerPage,adminStudentPage*adminStudentsPerPage);
  useEffect(()=>{setAdminStudentPage(1);},[query,year,className,showInactive,adminStudentsPerPage]);
  useEffect(()=>{if(adminStudentPage>adminStudentPageCount)setAdminStudentPage(adminStudentPageCount);},[adminStudentPage,adminStudentPageCount]);
  const insideCount = useMemo(() => students.filter(s => s.is_inside).length, [students]);

  function handleLogin(newToken: string, newUser: User, rememberMe = false) {
    sessionStorage.removeItem('sp_token'); localStorage.removeItem('sp_guardian_token');
    if (newUser.role === 'guardian' && rememberMe) localStorage.setItem('sp_guardian_token', newToken);
    else sessionStorage.setItem('sp_token', newToken);
    setToken(newToken); setUser(newUser);
  }


  async function createGateUser(e: FormEvent) {
    e.preventDefault(); if (!token) return; setGateUserBusy(true);
    try {
      await request('/v1/users', token, { method: 'POST', body: JSON.stringify(gateUserForm) });
      setGateUserForm({ fullName: '', email: '', phone: '', password: '' }); setShowGateUser(false);
      setNotice({ kind: 'success', text: 'Utilizador da Portaria criado com sucesso.' }); await loadGateUsers(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível criar o utilizador.' }); }
    finally { setGateUserBusy(false); }
  }
  async function saveGateUserPhone(e: FormEvent) {
    e.preventDefault(); if (!token || !editingGateUser) return;
    try {
      await request('/v1/users/' + editingGateUser.id, token, { method: 'PATCH', body: JSON.stringify({ phone: editingGateUser.phone || '' }) });
      setEditingGateUser(null); setNotice({ kind: 'success', text: 'Telemóvel atualizado.' }); await loadGateUsers(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível atualizar o telemóvel.' }); }
  }
  async function toggleGateUser(gateUser: GateUser) {
    if (!token) return;
    const action = gateUser.active ? 'desativar' : 'reativar';
    if (!window.confirm('Queres ' + action + ' o acesso de ' + gateUser.full_name + '?')) return;
    try {
      await request('/v1/users/' + gateUser.id, token, { method: 'PATCH', body: JSON.stringify({ active: !gateUser.active }) });
      setNotice({ kind: 'success', text: 'Acesso de ' + gateUser.full_name + (gateUser.active ? ' desativado.' : ' reativado.') }); await loadGateUsers(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível alterar o acesso.' }); }
  }
  async function saveEdit(e: FormEvent) {
    e.preventDefault(); if (!token || !editing) return;
    try {
      await request('/v1/students/' + editing.id, token, { method: 'PATCH', body: JSON.stringify({ name: editing.full_name, year: editing.school_year, className: editing.class_name }) });
      setEditing(null); setNotice({ kind: 'success', text: 'Dados do aluno atualizados.' }); await loadStudents(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível atualizar o aluno.' }); }
  }

  async function deactivateStudent(student: Student) {
    if (!token || !window.confirm('Queres desativar o registo de ' + student.full_name + '? O histórico será preservado.')) return;
    try {
      await request('/v1/students/' + student.id, token, { method: 'PATCH', body: JSON.stringify({ active: false }) });
      setNotice({ kind: 'success', text: 'Aluno desativado. O histórico foi preservado.' }); await loadStudents(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível desativar o aluno.' }); }
  }
  async function deleteStudent(student: Student) {
    if (!token || !window.confirm('Apagar definitivamente o registo de ' + student.full_name + '? Esta operação só é permitida sem histórico de entradas, saídas ou pedidos de recolha.')) return;
    try {
      await request('/v1/students/' + student.id, token, { method: 'DELETE' });
      setNotice({ kind: 'success', text: 'Aluno apagado definitivamente.' });
      await loadStudents(token);
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível apagar o aluno.' });
    }
  }

  async function reactivateStudent(student: Student) {
    if (!token || !window.confirm('Queres reativar ' + student.full_name + '?')) return;
    try {
      await request('/v1/students/' + student.id, token, { method: 'PATCH', body: JSON.stringify({ active: true }) });
      setNotice({ kind: 'success', text: 'Aluno reativado com sucesso.' });
      await loadStudents(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível reativar o aluno.' }); }
  }

  async function addStudent(e: FormEvent) {
    e.preventDefault(); if (!token) return;
    try {
      await request('/v1/students', token, { method: 'POST', body: JSON.stringify(form) });
      setForm({ studentNumber: '', name: '', year: '', className: '' });
      setShowAdd(false); setNotice({ kind: 'success', text: 'Aluno adicionado com sucesso.' });
      await loadStudents(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Não foi possível adicionar o aluno.' }); }
  }

  function parseCsv(text: string): Array<Record<string, string>> {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
    if (lines.length < 2) throw new Error('O ficheiro não contém linhas de alunos.');
    const delimiter = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ',';
    const split = (line: string) => {
      const cells: string[] = []; let value = ''; let quoted = false;
      for (let i=0;i<line.length;i++) {
        const ch=line[i];
        if (ch === '"' && line[i+1] === '"' && quoted) { value+='"'; i++; }
        else if (ch === '"') quoted=!quoted;
        else if (ch === delimiter && !quoted) { cells.push(value.trim()); value=''; }
        else value+=ch;
      }
      cells.push(value.trim()); return cells;
    };
    const headers = split(lines[0]);
    return lines.slice(1).map(line => split(line)).filter(cells=>cells.some(Boolean)).map(cells =>
      Object.fromEntries(headers.map((header,index)=>[header,cells[index] || '']))
    );
  }

  function downloadStudentTemplate() {
    const headers = [
      'Número do Aluno', 'CC Aluno', 'Nome', 'Ano', 'Turma',
      'CC Encarregado 1', 'Nome Encarregado 1', 'Telemóvel Encarregado 1',
      'CC Encarregado 2', 'Nome Encarregado 2', 'Telemóvel Encarregado 2',
      'CC Autorizado 1', 'autorizado 1', 'Telemóvel Autorizado 1', 'CC Autorizado 2', 'autorizado 2', 'Telemóvel Autorizado 2',
      'CC Autorizado 3', 'autorizado 3', 'Telemóvel Autorizado 3', 'CC Autorizado 4', 'autorizado 4', 'Telemóvel Autorizado 4',
      'CC Autorizado 5', 'autorizado 5', 'Telemóvel Autorizado 5', 'CC Autorizado 6', 'autorizado 6', 'Telemóvel Autorizado 6'
    ];
    const studentsSheet = XLSX.utils.aoa_to_sheet([headers]);
    studentsSheet['!cols'] = [
      { wch: 18 }, { wch: 16 }, { wch: 32 }, { wch: 12 }, { wch: 14 },
      { wch: 20 }, { wch: 30 }, { wch: 20 }, { wch: 30 },
      { wch: 20 }, { wch: 30 }, { wch: 20 }, { wch: 30 },
      { wch: 20 }, { wch: 30 }, { wch: 20 }, { wch: 30 },
      { wch: 20 }, { wch: 30 }, { wch: 20 }, { wch: 30 }
    ];
    studentsSheet['!autofilter'] = { ref: 'A1:AC1' };
    studentsSheet['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };

    const instructions = [
      ['TEMPLATE DE IMPORTAÇÃO DE ALUNOS'],
      ['Preencha uma linha por aluno na folha "Alunos".'],
      ['Campos obrigatórios: Número do Aluno, Nome, Ano e Turma.'],
      ['Preencha os Cartões de Cidadão do aluno, dos encarregados e dos autorizados permanentes quando disponíveis.'],
      ['Para cada encarregado e autorizado, preencha também o respetivo telemóvel. Este número poderá ser utilizado como alternativa ao email no login.'],
      ['Para cada autorizado, preencha CC Autorizado N, autorizado N e Telemóvel Autorizado N.'],
      ['Não altere os nomes das colunas da primeira linha.'],
      ['O número do aluno tem de ser único. Registos com números já existentes serão ignorados e reportados como duplicados.'],
      ['Guarde o ficheiro em formato .xlsx antes de o carregar na aplicação.'],
      ['Os números de CC são utilizados apenas para correspondência segura; não são disponibilizados na interface.']
    ];
    const instructionsSheet = XLSX.utils.aoa_to_sheet(instructions);
    instructionsSheet['!cols'] = [{ wch: 115 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, studentsSheet, 'Alunos');
    XLSX.utils.book_append_sheet(workbook, instructionsSheet, 'Instruções');
    XLSX.writeFile(workbook, 'Template_Importacao_Alunos_Colégio_do_Sardão.xlsx');
  }

  async function importCsv(file?: File) {
    if (!file || !token) return;
    try {
      const normalize = (value: unknown) => String(value ?? '').trim();
      const normalizeHeader = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      let rows: Record<string, unknown>[];
      if (/\.csv$/i.test(file.name)) {
        rows = parseCsv(await file.text());
      } else {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      }
      if (!rows.length) throw new Error('O ficheiro não contém linhas de alunos.');
      const headers = Object.keys(rows[0]);
      const find = (aliases: string[]) => headers.find(header => aliases.includes(normalizeHeader(header)));
      const get = (row: Record<string, unknown>, aliases: string[]) => {
        const key = find(aliases);
        return key ? normalize(row[key]) : '';
      };
      const numberKey = find(['numero do aluno','numero','studentnumber']);
      const nameKey = find(['nome','name']);
      const yearKey = find(['ano','year']);
      const classKey = find(['turma','class','class_name']);
      if (!numberKey || !nameKey || !yearKey || !classKey) throw new Error('Cabeçalhos necessários: Número do Aluno, Nome, Ano e Turma.');
      const records = rows.map(row => ({
        studentNumber: normalize(row[numberKey]),
        name: normalize(row[nameKey]),
        year: normalize(row[yearKey]),
        className: normalize(row[classKey]),
        studentCc: get(row, ['cc aluno','cartao de cidadao aluno']),
        guardians: [1,2].map(n => ({
          cc: get(row, [`cc encarregado ${n}`]),
          name: get(row, [`nome encarregado ${n}`]),
          phone: get(row, [`telemovel encarregado ${n}`, `telefone encarregado ${n}`])
        })).filter(person => person.cc && person.name),
        authorizedPeople: [1,2,3,4,5,6].map(n => ({
          cc: get(row, [`cc autorizado ${n}`]),
          name: get(row, [`autorizado ${n}`, `nome autorizado ${n}`]),
          phone: get(row, [`telemovel autorizado ${n}`, `telefone autorizado ${n}`])
        })).filter(person => person.cc && person.name)
      })).filter(row => row.studentNumber && row.name && row.year && row.className);
      const result = await request<{imported:number;errors:Array<{row:number;message:string}>}>('/v1/students/import', token, {
        method: 'POST', body: JSON.stringify({ students: records })
      });
      const errorDetails = result.errors.slice(0, 3).map(error => `Linha ${error.row}: ${error.message}`).join(' | ');
      const remainingErrors = result.errors.length > 3 ? ` E mais ${result.errors.length - 3} erro(s).` : '';
      setNotice({
        kind: result.errors.length ? 'error' : 'success',
        text: `Processados ${result.imported} alunos e respetivas associações. ${result.errors.length ? result.errors.length + ' linha(s) com problemas. ' + errorDetails + remainingErrors : 'Importação concluída sem erros.'}`
      });
      await loadStudents(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Falha na importação.' }); }
    finally { if (fileRef.current) fileRef.current.value=''; }
  }

  if (window.location.pathname.replace(/\/$/,'') === '/chamadas') return <PublicCallsDisplay />;
  if (window.location.pathname.startsWith('/autorizacao-temporaria/')) return <TemporaryAuthorizationPage />;
  if (!token || !user) return <Login onLogin={handleLogin} />;
  if (user.role === 'gate') return <GateDashboard token={token} user={user} logout={logout} />;
  if (user.role === 'guardian') return <GuardianDashboard token={token} user={user} logout={logout} />;

  return <div className={`app-shell ${mobileMenuOpen?'mobile-menu-open':''}`}>
    <button type="button" className="mobile-menu-backdrop" aria-label="Fechar menu" onClick={()=>setMobileMenuOpen(false)}/>
    <aside className="sidebar">
      <div className="sidebar-brand"><div className="brand-mark small"><GraduationCap size={22}/></div><div><strong>School Pickup</strong><span>Colégio do Sardão</span></div></div>
      <div className="nav-label">GESTÃO</div>
      <button type="button" className={"nav-item "+(activeSection==="students"?"active":"")} onClick={()=>{setActiveSection("students");setMobileMenuOpen(false);}}><GraduationCap size={18}/> Gestão de alunos</button>
      <button type="button" className={"nav-item "+(activeSection==="gate"?"active":"")} onClick={()=>{setActiveSection("gate");setMobileMenuOpen(false);}}><LogIn size={18}/> Utilizadores de Portaria</button>
      <button type="button" className={"nav-item "+(activeSection==="contacts"?"active":"")} onClick={()=>{setActiveSection("contacts");setMobileMenuOpen(false);}}><Users size={18}/> Encarregados e autorizados</button>
      <button type="button" className={"nav-item "+(activeSection==="reports"?"active":"")} onClick={()=>{setActiveSection("reports");setMobileMenuOpen(false);}}><FileText size={18}/> Relatórios</button>
      <button type="button" className={"nav-item "+(activeSection==="settings"?"active":"")} onClick={()=>{setActiveSection("settings");setMobileMenuOpen(false);}}><BookOpen size={18}/> Configurações</button>
      <div className="sidebar-bottom"><div className="avatar">{(user.name || 'R').slice(0,1).toUpperCase()}</div><div className="user-meta"><strong>{user.name || 'Administrador'}</strong><span>Administrador</span></div><button className="icon-button" title="Terminar sessão" onClick={logout}><LogOut size={18}/></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><button type="button" className="mobile-menu-toggle" aria-label="Abrir menu" aria-expanded={mobileMenuOpen} onClick={()=>setMobileMenuOpen(!mobileMenuOpen)}><Menu size={21}/></button><div><p className="eyebrow">PAINEL DE ADMINISTRAÇÃO</p><h1>{activeSection==='students'?'Gestão de alunos':activeSection==='gate'?'Gestão de utilizadores da Portaria':activeSection==='contacts'?'Gestão de encarregados e autorizados':activeSection==='reports'?'Relatórios':'Configurações'}</h1></div><div className="top-actions"><span className="school-pill"><ShieldCheck size={15}/> Colégio do Sardão</span><ProfileSettings token={token} user={user} onUpdated={phone=>{user.phone=phone;}}/><button className="avatar top-avatar">{(user.name || 'R').slice(0,1).toUpperCase()}</button></div></header>
      <section className="content">
        {notice && <div className={`notice ${notice.kind}`}>{notice.kind==='success'?<Check size={17}/>:<CircleAlert size={17}/>}<span>{notice.text}</span><button className="notice-close" onClick={()=>setNotice(null)}><X size={15}/></button></div>}
        {activeSection==='students'&&<><div className="stats-grid">
          <div className="stat-card"><span>Total de alunos</span><strong>{filteredCount}</strong><small>Resultados da pesquisa atual</small></div>
          <div className="stat-card"><span>Dentro da escola</span><strong>{insideCount}</strong><small>Entre os resultados apresentados</small></div>
          <div className="stat-card"><span>Estado do serviço</span><strong className="service-state"><i/> Ligado</strong><small>API autenticada</small></div>
        </div>
        <section className="panel">
          <div className="panel-heading"><div><h2>Alunos registados</h2><p>Consulta, pesquisa e mantém os registos escolares.</p></div><div className="panel-actions"><input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={e=>void importCsv(e.target.files?.[0])}/><button className="secondary" onClick={downloadStudentTemplate}><Download size={16}/> Template Excel</button><button className="secondary" onClick={()=>fileRef.current?.click()}><Upload size={16}/> Importar Excel / CSV</button><button className="primary" onClick={()=>setShowAdd(true)}><Plus size={17}/> Adicionar aluno</button></div></div>
          <div className="filters"><div className="search-box"><Search size={17}/><input placeholder="Pesquisar por nome…" value={query} onChange={e=>setQuery(e.target.value)}/></div><input className="filter-input" placeholder="Ano" value={year} onChange={e=>setYear(e.target.value)}/><input className="filter-input" placeholder="Turma" value={className} onChange={e=>setClassName(e.target.value)}/><label className="inactive-toggle"><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/> Mostrar alunos inativos</label><button className="secondary refresh" onClick={()=>void loadStudents(token)}><ChevronDown size={16}/> Atualizar</button></div>
          <div className="table-wrap">
            <table><thead><tr><th>N.º aluno</th><th>Nome</th><th>Ano</th><th>Turma</th><th>Presença</th><th>Ações</th></tr></thead><tbody>
              {loading ? <tr><td colSpan={6} className="empty">A carregar alunos…</td></tr> :
                students.length ? visibleAdminStudents.map(s=><tr key={s.id}><td className="number-cell">{s.student_number}</td><td className="student-name">{s.full_name}{s.active === false && <span className="inactive-label"> Inativo</span>}</td><td>{s.school_year}</td><td>{s.class_name}</td><td><span className={`status ${s.is_inside?'present':'absent'}`}>{s.is_inside?'Na escola':'Fora'}</span></td><td><div className="row-actions"><button className="icon-button" title="Editar aluno" onClick={()=>{setEditing(s);if(token)void loadContacts(token);}}><Pencil size={15}/></button>{s.active === false ? <button className="icon-button" title="Reativar aluno" onClick={()=>void reactivateStudent(s)}><Check size={15}/></button> : <button className="icon-button" title="Desativar aluno" onClick={()=>void deactivateStudent(s)}><UserX size={15}/></button>}{s.deletable && <button className="icon-button delete-action" title="Apagar aluno" onClick={()=>void deleteStudent(s)}><Trash2 size={15}/></button>}</div></td></tr>) :
                <tr><td colSpan={6} className="empty"><Users size={22}/><strong>Sem alunos registados</strong><span>Adiciona o primeiro aluno ou importa um ficheiro CSV.</span></td></tr>}
            </tbody></table>
          </div>
          <div className="table-footer admin-student-pagination"><span>{students.length?((adminStudentPage-1)*adminStudentsPerPage+1):0}–{Math.min(adminStudentPage*adminStudentsPerPage,students.length)} de {students.length} alunos</span><div className="pagination-controls"><label>Mostrar <select value={adminStudentsPerPage} onChange={e=>setAdminStudentsPerPage(Number(e.target.value))}><option value={10}>10</option><option value={50}>50</option><option value={100}>100</option></select> linhas</label><button type="button" className="secondary small-action" disabled={adminStudentPage<=1} onClick={()=>setAdminStudentPage(p=>p-1)}>Anterior</button><span>Página {adminStudentPage} de {adminStudentPageCount}</span><button type="button" className="secondary small-action" disabled={adminStudentPage>=adminStudentPageCount} onClick={()=>setAdminStudentPage(p=>p+1)}>Seguinte</button></div></div>
        </section></>}

        {user.role === 'admin' && activeSection==='gate' && <section className="panel gate-users-panel">
          <div className="panel-heading"><div><h2>Utilizadores da Portaria</h2><p>Cria e gere os acessos das funcionárias da portaria.</p></div><button className="primary" onClick={()=>setShowGateUser(true)}><Plus size={16}/> Novo utilizador</button></div>
          <div className="table-wrap"><table><thead><tr><th>Nome</th><th>Email</th><th>Telemóvel</th><th>Estado</th><th>Ação</th></tr></thead><tbody>
            {gateUsers.length ? gateUsers.map(gateUser=><tr key={gateUser.id}><td className="student-name">{gateUser.full_name}</td><td>{gateUser.email}</td><td>{formatPhoneDisplay(gateUser.phone)}</td><td><span className={gateUser.active ? "status present" : "status absent"}>{gateUser.active ? "Ativo" : "Inativo"}</span></td><td><button className="secondary small-action" onClick={()=>setEditingGateUser(gateUser)}>Editar</button><button className="secondary small-action" onClick={()=>void toggleGateUser(gateUser)}>{gateUser.active ? "Desativar" : "Reativar"}</button></td></tr>) : <tr><td colSpan={5} className="empty">Ainda não existem utilizadores da Portaria.</td></tr>}
          </tbody></table></div>
        </section>}
        {user.role==='admin'&&activeSection==='contacts'&&<section className="panel gate-users-panel">
          <div className="panel-heading"><div><h2>Encarregados de educação e autorizados</h2><p>Gere os dados pessoais, perfis e associação de cada pessoa aos alunos.</p></div><button className="primary" onClick={()=>{setShowContactForm(true);setContactSearch('');setNewContactStudent('');setNewContactRole('guardian');}}><Plus size={16}/> Nova pessoa</button></div>
          <div className="contact-list-search"><input type="search" value={contactListQuery} onChange={e=>setContactListQuery(e.target.value)} placeholder="Pesquisar por nome ou telemóvel..." aria-label="Pesquisar encarregados e pessoas autorizadas por nome ou telemóvel"/></div>
          <div className="table-wrap"><table><thead><tr><th>Nome</th><th>Perfil</th><th>Alunos associados</th><th>Telemóvel</th><th>Ação</th></tr></thead><tbody>
            {visibleContacts.length?visibleContacts.map(contact=><tr key={contact.id}><td className="student-name">{contact.full_name}</td><td>{contact.roles}</td><td>{contact.students||'—'}</td><td>{formatPhoneDisplay(contact.phone)}</td><td><button className="secondary small-action" onClick={()=>{setEditingContact({...contact,cc:''} as any);setContactSearch('');setNewContactStudent('');setNewContactRole('guardian');}}>Editar dados</button></td></tr>):<tr><td colSpan={5} className="empty">{contacts.length?'Não foram encontradas pessoas para esta pesquisa.':'Ainda não existem pessoas registadas.'}</td></tr>}</tbody></table></div>
          <div className="table-footer admin-student-pagination"><span>{filteredContacts.length?((contactPage-1)*contactsPerPage+1):0}–{Math.min(contactPage*contactsPerPage,filteredContacts.length)} de {filteredContacts.length} pessoas</span><div className="pagination-controls"><label>Mostrar <select value={contactsPerPage} onChange={e=>setContactsPerPage(Number(e.target.value))}><option value={10}>10</option><option value={50}>50</option><option value={100}>100</option></select> linhas</label><button type="button" className="secondary small-action" disabled={contactPage<=1} onClick={()=>setContactPage(p=>p-1)}>Anterior</button><span>Página {contactPage} de {contactPageCount}</span><button type="button" className="secondary small-action" disabled={contactPage>=contactPageCount} onClick={()=>setContactPage(p=>p+1)}>Seguinte</button></div></div>
        </section>}
        {user.role==='admin'&&activeSection==='reports'&&<AdminReports token={token}/>}
        {user.role==='admin'&&activeSection==='settings'&&<section className="panel"><div className="panel-heading"><div><h2>Configurações</h2><p>Define os parâmetros de funcionamento da aplicação.</p></div></div><form className="student-form" onSubmit={saveAdminSettings}><label>Tempo de re-chamada (minutos)<input type="number" min="1" max="60" step="1" value={recallIntervalMinutes} onChange={e=>setRecallIntervalMinutes(e.target.value)} required/><small>Intervalo entre chamadas automáticas dos alunos que continuam à espera.</small></label><div className="modal-actions"><button className="primary" disabled={settingsBusy||!/^\\d+$/.test(recallIntervalMinutes)||Number(recallIntervalMinutes)<1||Number(recallIntervalMinutes)>60}>{settingsBusy?'A guardar…':'Guardar configurações'}</button></div></form></section>}
        <p className="footnote"><ShieldCheck size={14}/> Os dados de identificação são utilizados no backend para correspondência segura e não são apresentados na interface.</p>
      </section>
    </main>

    {editingContact&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setEditingContact(null);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">CONTACTO</p><h2>Editar pessoa</h2></div><button className="icon-button" onClick={()=>setEditingContact(null)}><X size={19}/></button></div><form onSubmit={saveContact} className="student-form"><label>Nome completo<input value={editingContact.full_name} onChange={e=>setEditingContact({...editingContact,full_name:e.target.value})} required/></label><label>Cartão de Cidadão {editingContact.cc_available?'(opcional para alteração)':'(necessário para disponibilizar à Portaria)'}<input value={(editingContact as any).cc||''} onChange={e=>setEditingContact({...editingContact,cc:e.target.value} as any)} placeholder={editingContact.cc_available?'Deixar vazio para manter o atual':'Introduz o CC desta pessoa'} required={!editingContact.cc_available}/></label><label>Telemóvel<input type="tel" value={(editingContact.phone||'').replace(/^\+?351/, '').replace(/\D/g, '')} onChange={e=>setEditingContact({...editingContact,phone:e.target.value.replace(/\D/g, '').slice(0,9)})} placeholder="9xx xxx xxx"/></label><div className="association-list"><h3>Alunos associados</h3>{editingContact.associations.map(a=><div className="association-row" key={a.student_id}><div><strong>{a.student_number} — {a.student_name}</strong><small>{a.school_year} {a.class_name}</small></div><select aria-label="Perfil da associação" value={a.role} onChange={e=>setEditingContact({...editingContact,associations:editingContact.associations.map(x=>x.student_id===a.student_id?{...x,role:e.target.value as 'guardian'|'authorized'}:x)})}>{(()=>{const st=contactStudents.find(x=>x.id===a.student_id);const otherGuardians=(st?.guardian_count||0)-(a.role==='guardian'?1:0);return <>{otherGuardians<2&&<option value="guardian">Encarregado de educação</option>}<option value="authorized">Pessoa autorizada</option></>;})()}</select><button type="button" className="secondary small-action" onClick={()=>setEditingContact({...editingContact,associations:editingContact.associations.filter(x=>x.student_id!==a.student_id)})}>Remover</button></div>)}{!editingContact.associations.length&&<p className="muted">Sem alunos associados.</p>}<div className="association-add"><div className="student-autocomplete"><input value={contactSearch} onChange={e=>{setContactSearch(e.target.value);setNewContactStudent('');}} placeholder="Escreve o nome ou número do aluno..." autoComplete="off"/>{contactSearch.trim()&&!newContactStudent&&<div className="student-suggestions">{contactStudents.filter(st=>!editingContact.associations.some(a=>a.student_id===st.id)&&[st.student_number,st.full_name,st.school_year,st.class_name].some(v=>v.toLowerCase().includes(contactSearch.toLowerCase()))).slice(0,8).map(st=><button type="button" key={st.id} className="student-suggestion" onClick={()=>{setNewContactStudent(st.id);setNewContactRole(st.guardian_count>=2?'authorized':'guardian');setContactSearch(st.student_number+' — '+st.full_name+' ('+st.school_year+' '+st.class_name+')');}}><strong>{st.student_number}</strong><span>{st.full_name}</span><small>{st.school_year} · Turma {st.class_name}</small></button>)}{!contactStudents.some(st=>!editingContact.associations.some(a=>a.student_id===st.id)&&[st.student_number,st.full_name,st.school_year,st.class_name].some(v=>v.toLowerCase().includes(contactSearch.toLowerCase())))&&<p className="student-no-suggestions">Não foram encontrados alunos.</p>}</div>}</div><select value={newContactRole} onChange={e=>setNewContactRole(e.target.value as 'guardian'|'authorized')}><option value="authorized">Autorizado</option>{(contactStudents.find(x=>x.id===newContactStudent)?.guardian_count||0)<2&&<option value="guardian">Encarregado</option>}</select><button type="button" className="secondary" disabled={!newContactStudent} onClick={()=>{const st=contactStudents.find(x=>x.id===newContactStudent);if(st)setEditingContact({...editingContact,associations:[...editingContact.associations,{student_id:st.id,student_number:st.student_number,student_name:st.full_name,school_year:st.school_year,class_name:st.class_name,role:newContactRole}]});setNewContactStudent('');setContactSearch('');}}>Adicionar aluno</button></div></div><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setEditingContact(null)}>Cancelar</button><button className="primary"><Check size={16}/> Guardar alterações</button></div></form></section></div>}
    {showContactForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowContactForm(false);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">NOVO REGISTO</p><h2>Adicionar encarregado / autorizado</h2></div><button className="icon-button" onClick={()=>setShowContactForm(false)}><X size={19}/></button></div><form onSubmit={createContact} className="student-form"><label>Nome completo<input value={contactForm.fullName} onChange={e=>setContactForm({...contactForm,fullName:e.target.value})} required/></label><label>Cartão de Cidadão<input value={contactForm.cc} onChange={e=>setContactForm({...contactForm,cc:e.target.value})} required/></label><label>Telemóvel<input type="tel" value={contactForm.phone.replace(/^\+?351/, '').replace(/\D/g, '')} onChange={e=>setContactForm({...contactForm,phone:e.target.value.replace(/\D/g, '').slice(0,9)})} placeholder="9xx xxx xxx"/></label><div className="association-list"><h3>Alunos associados</h3>{contactForm.associations.map(a=>{const st=contactStudents.find(x=>x.id===a.studentId);return <div className="association-row" key={a.studentId}><div><strong>{st?.student_number} — {st?.full_name}</strong><small>{st?.school_year} {st?.class_name}</small></div><select value={a.role} onChange={e=>setContactForm({...contactForm,associations:contactForm.associations.map(x=>x.studentId===a.studentId?{...x,role:e.target.value as 'guardian'|'authorized'}:x)})}><option value="guardian">Encarregado de educação</option><option value="authorized">Pessoa autorizada</option></select><button type="button" className="secondary small-action" onClick={()=>setContactForm({...contactForm,associations:contactForm.associations.filter(x=>x.studentId!==a.studentId)})}>Remover</button></div>})}<div className="association-add"><div className="student-autocomplete"><input value={contactSearch} onChange={e=>{setContactSearch(e.target.value);setNewContactStudent('');}} placeholder="Escreve o nome ou número do aluno..." autoComplete="off"/>{contactSearch.trim()&&!newContactStudent&&<div className="student-suggestions">{contactStudents.filter(st=>!contactForm.associations.some(a=>a.studentId===st.id)&&[st.student_number,st.full_name,st.school_year,st.class_name].some(v=>v.toLowerCase().includes(contactSearch.toLowerCase()))).slice(0,8).map(st=><button type="button" key={st.id} className="student-suggestion" onClick={()=>{setNewContactStudent(st.id);setContactSearch(st.student_number+' — '+st.full_name+' ('+st.school_year+' '+st.class_name+')');}}><strong>{st.student_number}</strong><span>{st.full_name}</span><small>{st.school_year} · Turma {st.class_name}</small></button>)}{!contactStudents.some(st=>!contactForm.associations.some(a=>a.studentId===st.id)&&[st.student_number,st.full_name,st.school_year,st.class_name].some(v=>v.toLowerCase().includes(contactSearch.toLowerCase())))&&<p className="student-no-suggestions">Não foram encontrados alunos.</p>}</div>}</div><select value={newContactRole} onChange={e=>setNewContactRole(e.target.value as 'guardian'|'authorized')}><option value="authorized">Autorizado</option>{(contactStudents.find(x=>x.id===newContactStudent)?.guardian_count||0)<2&&<option value="guardian">Encarregado</option>}</select><button type="button" className="secondary" disabled={!newContactStudent} onClick={()=>{setContactForm({...contactForm,associations:[...contactForm.associations,{studentId:newContactStudent,role:newContactRole}]});setNewContactStudent('');setContactSearch('');}}>Adicionar aluno</button></div></div><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setShowContactForm(false)}>Cancelar</button><button className="primary"><Plus size={16}/> Criar pessoa</button></div></form></section></div>}
    {showGateUser && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowGateUser(false);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">NOVO ACESSO</p><h2>Criar utilizador da Portaria</h2></div><button className="icon-button" onClick={()=>setShowGateUser(false)}><X size={19}/></button></div><form onSubmit={createGateUser} className="student-form">
      <label>Nome completo<input value={gateUserForm.fullName} onChange={e=>setGateUserForm({...gateUserForm,fullName:e.target.value})} required /></label>
      <label>Email<input type="email" autoComplete="off" value={gateUserForm.email} onChange={e=>setGateUserForm({...gateUserForm,email:e.target.value})} required /></label>
      <label>Telemóvel<input type="tel" autoComplete="tel" value={gateUserForm.phone.replace(/^\+?351/, '').replace(/\D/g, '')} onChange={e=>setGateUserForm({...gateUserForm,phone:e.target.value.replace(/\D/g, '').slice(0,9)})} placeholder="9xx xxx xxx" required /></label>
      <label>Password inicial<input type="password" autoComplete="new-password" minLength={12} value={gateUserForm.password} onChange={e=>setGateUserForm({...gateUserForm,password:e.target.value})} required /><small className="field-hint">Mínimo de 12 caracteres. Comunica a password à funcionária por um canal seguro.</small></label>
      <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setShowGateUser(false)}>Cancelar</button><button className="primary" disabled={gateUserBusy}><Plus size={16}/> {gateUserBusy ? "A criar…" : "Criar utilizador"}</button></div>
    </form></section></div>}
    {editingGateUser && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setEditingGateUser(null);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">DADOS DE ACESSO</p><h2>Editar utilizador da Portaria</h2></div><button className="icon-button" onClick={()=>setEditingGateUser(null)}><X size={19}/></button></div><form onSubmit={saveGateUserPhone} className="student-form"><label>Nome completo<input value={editingGateUser.full_name} disabled /></label><label>Email<input value={editingGateUser.email} disabled /></label><label>Telemóvel<input type="tel" value={(editingGateUser.phone||'').replace(/^\+?351/, '').replace(/\D/g, '')} onChange={e=>setEditingGateUser({...editingGateUser,phone:e.target.value.replace(/\D/g, '').slice(0,9)})} placeholder="9xx xxx xxx" required /></label><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setEditingGateUser(null)}>Cancelar</button><button className="primary"><Check size={16}/> Guardar alterações</button></div></form></section></div>}
    {editing && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setEditing(null);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">EDITAR REGISTO</p><h2>Editar aluno</h2></div><button className="icon-button" onClick={()=>setEditing(null)}><X size={19}/></button></div><form onSubmit={saveEdit} className="student-form"><label>Número do aluno<input value={editing.student_number} disabled /></label><label>Nome completo<input value={editing.full_name} onChange={e=>setEditing({...editing,full_name:e.target.value})} required /></label><div className="form-row"><label>Ano<input value={editing.school_year} onChange={e=>setEditing({...editing,school_year:e.target.value})} required /></label><label>Turma<input value={editing.class_name} onChange={e=>setEditing({...editing,class_name:e.target.value})} required /></label></div><section className="student-related-contacts"><h3>Encarregados e pessoas autorizadas</h3>{(()=>{const linked=contacts.flatMap(contact=>contact.associations.filter(a=>a.student_id===editing.id).map(a=>({contact,association:a})));return linked.length?<div className="student-related-list">{linked.map(({contact,association})=><div className="student-related-row" key={contact.id}><div><strong>{contact.full_name}</strong><small>{formatPhoneDisplay(contact.phone)}</small></div><span className={association.role==='guardian'?'contact-role guardian-role':'contact-role authorized-role'}>{association.role==='guardian'?'Encarregado de educação':'Pessoa autorizada'}</span></div>)}</div>:<p className="muted">Não existem encarregados ou pessoas autorizadas associados a este aluno.</p>})()}</section>{editing.active!==false&&token&&<StudentQrPanel token={token} student={editing}/>}<div className="modal-actions"><button type="button" className="secondary" onClick={()=>setEditing(null)}>Cancelar</button><button className="primary"><Check size={16}/> Guardar alterações</button></div></form></section></div>}
    {showAdd && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdd(false);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">NOVO REGISTO</p><h2>Adicionar aluno</h2></div><button className="icon-button" onClick={()=>setShowAdd(false)}><X size={19}/></button></div><form onSubmit={addStudent} className="student-form">
      <label>Número do aluno<input value={form.studentNumber} onChange={e=>setForm({...form,studentNumber:e.target.value})} required/></label>
      <label>Nome completo<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/></label>
      <div className="form-row"><label>Ano<input value={form.year} onChange={e=>setForm({...form,year:e.target.value})} placeholder="Ex.: 5.º" required/></label><label>Turma<input value={form.className} onChange={e=>setForm({...form,className:e.target.value})} placeholder="Ex.: A" required/></label></div>
      <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setShowAdd(false)}>Cancelar</button><button className="primary"><Plus size={16}/> Guardar aluno</button></div>
    </form></section></div>}
  </div>;
}

export default App;