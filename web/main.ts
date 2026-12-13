import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import './style.css';

type Role = 'admin'|'gate'|'guardian';
type User = {id:string;name:string;role:Role;email?:string};
type Student = {id:string;student_number:string;full_name:string;school_year:string;class_name:string;active?:boolean;is_inside?:boolean};
type PickupPerson = {id:string;type:'guardian'|'authorized';full_name:string;cc?:string};
const DEFAULT_API = 'https://schoolpickup.renato-tavares.workers.dev';
const app = document.querySelector<HTMLDivElement>('#app')!;
let token = localStorage.getItem('sp_token') || sessionStorage.getItem('sp_token') || '';
let user:User|null = null;
let students:Student[] = [];
let scanner:Html5Qrcode|null = null;
let activeTab = 'students';

const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const apiBase=()=> (localStorage.getItem('sp_api')||DEFAULT_API).replace(/\/$/,'');
async function api<T=any>(path:string,method='GET',body?:unknown):Promise<T>{
  const res=await fetch(apiBase()+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const data=await res.json().catch(()=>({error:'Resposta inválida do servidor.'}));
  if(!res.ok)throw new Error(data.error||'Não foi possível concluir o pedido.');
  return data as T;
}
function message(text:string,type='error'){return '<div class="'+type+'">'+esc(text)+'</div>'}
function renderLogin(error=''){
 app.innerHTML=`<main class="shell"><section class="panel login stack">
  <div><div class="brand">School Pickup</div><p class="muted">Acesso seguro à aplicação escolar</p></div>
  ${error?message(error):''}
  <form id="loginForm" class="stack">
   <div class="field"><label for="apiUrl">Endereço da API</label><input id="apiUrl" value="${esc(apiBase())}" autocomplete="url"></div>
   <div class="field"><label for="identifier">Email ou telemóvel</label><input id="identifier" required autocomplete="username"></div>
   <div class="field"><label for="password">Palavra-passe</label><input id="password" type="password" required autocomplete="current-password"></div>
   <label class="check"><input id="remember" type="checkbox"> Manter sessão iniciada neste dispositivo (encarregados)</label>
   <button type="submit">Entrar</button>
  </form><p class="hint">A opção de sessão persistente só é aplicada a contas de Encarregado de Educação.</p>
 </section></main>`;
 document.querySelector<HTMLFormElement>('#loginForm')!.onsubmit=async e=>{
  e.preventDefault();const btn=(e.currentTarget as HTMLFormElement).querySelector('button')!;btn.disabled=true;btn.textContent='A entrar…';
  try{
   const base=(document.querySelector<HTMLInputElement>('#apiUrl')!.value||DEFAULT_API).trim().replace(/\/$/,'');localStorage.setItem('sp_api',base);
   const result=await fetch(base+'/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifier:(document.querySelector<HTMLInputElement>('#identifier')!.value),password:document.querySelector<HTMLInputElement>('#password')!.value,rememberMe:document.querySelector<HTMLInputElement>('#remember')!.checked})});
   const data=await result.json();if(!result.ok)throw new Error(data.error||'Credenciais inválidas.');
   token=data.token;user=data.user;
   localStorage.removeItem('sp_token');sessionStorage.removeItem('sp_token');
   if(user?.role==='guardian'&&document.querySelector<HTMLInputElement>('#remember')!.checked)localStorage.setItem('sp_token',token);else sessionStorage.setItem('sp_token',token);
   await renderApp();
  }catch(err){renderLogin((err as Error).message)}
 };
}
function header(){return `<header class="topbar"><div><div class="brand">School Pickup</div><div class="muted">${esc(user?.name)} · ${user?.role==='admin'?'Administração':user?.role==='gate'?'Portaria':'Encarregado de Educação'}</div></div><button class="secondary" id="logout">Terminar sessão</button></header>`}
async function renderApp(){
 try{const me=await api<{user:User}>('/v1/me');user={...me.user,role:me.user.role};}catch{logout();return}
 if(user.role==='gate'&&!['entry','inside'].includes(activeTab))activeTab='entry';
 if(user.role==='guardian')activeTab='students';
 if(user.role==='admin'&&!['students','entry'].includes(activeTab))activeTab='students';
 if(user.role==='admin')await loadStudents();else await loadStudents();
 const tabs=user.role==='admin'?[['students','Alunos'],['entry','Entradas na escola']]:user.role==='guardian'?[['students','Os meus educandos']]:[['entry','Registar entrada'],['inside','Alunos na escola']];
 app.innerHTML=`<main class="shell">${header()}<nav class="tabs">${tabs.map(([id,label])=>`<button data-tab="${id}" class="${activeTab===id?'active':''}">${label}</button>`).join('')}</nav><div id="content"></div></main>`;
 document.querySelector('#logout')!.addEventListener('click',logout);
 document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab!;renderApp()});
 if(user.role==='guardian'||activeTab==='students')renderStudents();
 else if(activeTab==='entry')renderGate();
 else renderInside();
}
async function loadStudents(q=''){
 const params=new URLSearchParams();if(q)params.set('q',q);if(user?.role==='admin')params.set('includeInactive','true');
 const suffix=params.toString();const data=await api<{students:Student[]}>(`/v1/students${suffix?'?'+suffix:''}`);students=data.students||[];
}
function renderStudents(){
 const content=document.querySelector<HTMLDivElement>('#content')!;
 const isAdmin=user?.role==='admin';
 const activeCount=students.filter(s=>s.active!==false).length;
 content.innerHTML=`<section class="stack">
  <div class="actions"><div><h1 class="title">${isAdmin?'Gestão de alunos':'Os meus educandos'}</h1><div class="muted">${isAdmin?'Consulte as fichas dos alunos e gira os respetivos QR Codes de entrada.':'Apresente o QR Code do aluno à Portaria para registar a entrada.'}</div></div>${isAdmin?'<button class="right" id="newStudent">Adicionar aluno</button>':''}</div>
  ${isAdmin?`<div class="grid"><div class="panel"><div class="muted">Total de alunos apresentados</div><div class="title">${students.length}</div></div><div class="panel"><div class="muted">Alunos ativos</div><div class="title">${activeCount}</div></div><div class="panel"><div class="muted">Alunos inativos</div><div class="title">${students.length-activeCount}</div></div></div>`:''}
  <section class="panel stack"><div class="field"><label for="search">Pesquisar aluno</label><input id="search" placeholder="Nome ou número de aluno"></div><div id="studentList" class="stack"></div></section>
 </section>`;
 const paint=()=>{const list=document.querySelector<HTMLDivElement>('#studentList')!;list.innerHTML=students.length?students.map(s=>`<article class="student-card"><div><div class="student-name">${esc(s.full_name)}</div><div class="student-meta">N.º ${esc(s.student_number)} · ${esc(s.school_year)} · Turma ${esc(s.class_name)} ${s.active===false?'<span class="status warn">Inativo</span>':''}</div></div><div class="actions">${isAdmin?'<button data-profile="'+s.id+'">Abrir ficha</button>':'<button data-qr="'+s.id+'">Mostrar QR de entrada</button>'}</div></article>`).join(''):'<div class="empty">Não foram encontrados alunos associados a esta conta.</div>';
 list.querySelectorAll<HTMLButtonElement>('[data-qr]').forEach(b=>b.onclick=()=>showQr(b.dataset.qr!));
 list.querySelectorAll<HTMLButtonElement>('[data-profile]').forEach(b=>b.onclick=()=>viewStudent(b.dataset.profile!));
 };
 paint();
 document.querySelector<HTMLInputElement>('#search')!.oninput=async e=>{try{await loadStudents((e.target as HTMLInputElement).value);paint()}catch(err){content.insertAdjacentHTML('beforeend',message((err as Error).message))}};
 document.querySelector('#newStudent')?.addEventListener('click',()=>studentForm());
}
function viewStudent(id:string){
 const s=students.find(x=>x.id===id);if(!s)return;
 const content=document.querySelector<HTMLDivElement>('#content')!;
 content.innerHTML=`<section class="stack">
  <div class="actions"><button class="secondary" id="backStudents">← Voltar aos alunos</button><span class="right status ${s.active===false?'warn':'ok'}">${s.active===false?'Inativo':'Ativo'}</span></div>
  <section class="panel stack">
   <div><div class="muted">Ficha do aluno</div><h1 class="title">${esc(s.full_name)}</h1><div class="muted">N.º ${esc(s.student_number)}</div></div>
   <div class="grid">
    <div><div class="muted">Ano letivo</div><strong>${esc(s.school_year)}</strong></div>
    <div><div class="muted">Turma</div><strong>${esc(s.class_name)}</strong></div>
    <div><div class="muted">Presença</div><strong>${s.is_inside?'Na escola':'Sem entrada registada'}</strong></div>
   </div>
   <div class="divider"></div>
   <div class="stack"><h2 class="section-title">Encarregados de educação e autorizados</h2><div id="pickupPeople" class="stack"><p class="hint">A carregar contactos…</p></div></div>
   <div class="divider"></div>
   <div class="stack"><h2 class="section-title">QR Code de entrada</h2><p class="hint">Criado automaticamente e associado a este aluno. Só permite registar a entrada na escola.</p><div id="studentQr" class="qr-inline"><p class="hint">A carregar QR Code…</p></div></div>
   <div class="actions"><button class="secondary" id="editStudent">Editar dados</button></div>
   <div class="actions"><button class="${s.active===false?'':'danger'}" id="toggleStudent">${s.active===false?'Reativar aluno':'Desativar aluno'}</button></div>
  </section>
 </section>`;
 document.querySelector('#backStudents')!.addEventListener('click',renderStudents);
 loadStudentDetails(s);
 document.querySelector('#editStudent')!.addEventListener('click',()=>studentForm(s));
 document.querySelector('#toggleStudent')!.addEventListener('click',async()=>{const next=s.active===false;const action=next?'reativar':'desativar';if(!confirm('Pretende '+action+' este aluno?'))return;try{await api('/v1/students/'+s.id,'PATCH',{active:next});await loadStudents();viewStudent(s.id)}catch(err){alert((err as Error).message)}});
}
async function loadStudentDetails(s:Student){
 const people=document.querySelector<HTMLDivElement>('#pickupPeople');
 const qr=document.querySelector<HTMLDivElement>('#studentQr');
 if(!people||!qr)return;
 try{
  const result=await api<{people:PickupPerson[]}>(`/v1/students/${s.id}/pickup-people`);
  people.innerHTML=result.people.length?result.people.map(p=>`<article class="student-card"><div><strong>${esc(p.full_name)}</strong><div class="student-meta">${p.type==='guardian'?'Encarregado de Educação':'Pessoa autorizada'}</div></div></article>`).join(''):'<p class="hint">Não existem encarregados ou pessoas autorizadas associados.</p>';
 }catch(err){people.innerHTML='<p class="hint">Não foi possível carregar os contactos: '+esc((err as Error).message)+'</p>'}
 if(s.active===false){qr.innerHTML='<p class="hint">Aluno inativo. Reative-o para consultar ou criar o QR Code.</p>';return}
 try{
  const data=await api<{qrPayload:string}>(`/v1/students/${s.id}/qr`);
  qr.innerHTML='<div class="qr-holder"><canvas id="studentQrCanvas"></canvas></div><div class="actions"><button class="secondary" id="printStudentQr">Imprimir QR Code</button><button class="danger" id="renewStudentQr">Apagar e criar novo</button></div><p class="hint">Ao substituir, o código anterior deixa imediatamente de ser válido.</p>';
  await QRCode.toCanvas(qr.querySelector('#studentQrCanvas') as HTMLCanvasElement,data.qrPayload,{width:220,margin:1,errorCorrectionLevel:'H'});
  qr.querySelector('#printStudentQr')!.addEventListener('click',()=>{const w=window.open('','_blank');if(!w)return;const canvas=qr.querySelector('canvas')!;w.document.write('<title>QR Code - School Pickup</title><h2>'+esc(s.full_name)+'</h2><p>N.º '+esc(s.student_number)+' · '+esc(s.school_year)+' · '+esc(s.class_name)+'</p><img src="'+canvas.toDataURL()+'" /><p>QR Code exclusivo para registo de entrada.</p>');w.document.close();w.print()});
  qr.querySelector('#renewStudentQr')!.addEventListener('click',async()=>{if(!confirm('O QR Code atual será apagado e deixará de funcionar. Criar um novo?'))return;try{await api(`/v1/students/${s.id}/qr/renew`,'POST',{});await loadStudentDetails(s)}catch(err){alert((err as Error).message)}});
 }catch(err){qr.innerHTML='<p class="hint">Não foi possível criar/consultar o QR Code: '+esc((err as Error).message)+'</p>'}
}
async function showQr(id:string){
 try{
  const data=await api<{qrPayload:string;student:Student;purpose:string}>(`/v1/students/${id}/qr`);
  const backdrop=document.createElement('div');backdrop.className='modal-backdrop';backdrop.innerHTML=`<section class="modal stack"><div><h2 class="section-title">${esc(data.student.full_name)}</h2><p class="muted">${esc(data.student.school_year)} · Turma ${esc(data.student.class_name)}</p></div><div class="qr-holder"><canvas id="qrCanvas"></canvas></div><div class="status ok">Válido exclusivamente para registar a entrada</div><p class="hint">Este QR Code não permite registar a saída do aluno. Apresente-o à Portaria.</p><div class="actions" style="justify-content:center"><button id="printQr" class="secondary">Imprimir</button>${user?.role==='admin'?'<button id="revokeQr" class="danger">Revogar e gerar novo</button>':''}<button id="closeQr">Fechar</button></div></section>`;
  document.body.append(backdrop);await QRCode.toCanvas(backdrop.querySelector('#qrCanvas') as HTMLCanvasElement,data.qrPayload,{width:240,margin:1,errorCorrectionLevel:'H'});
  backdrop.querySelector('#closeQr')!.addEventListener('click',()=>backdrop.remove());
  backdrop.addEventListener('click',e=>{if(e.target===backdrop)backdrop.remove()});
  backdrop.querySelector('#printQr')!.addEventListener('click',()=>{const w=window.open('','_blank');if(!w)return;const canvas=backdrop.querySelector('canvas')!;w.document.write('<title>QR Code - School Pickup</title><h2>'+esc(data.student.full_name)+'</h2><img src="'+canvas.toDataURL()+'" /><p>QR Code exclusivo para registo de entrada.</p>');w.document.close();w.print()});
  backdrop.querySelector('#revokeQr')?.addEventListener('click',async()=>{if(!confirm('Revogar o QR atual? O próximo QR será diferente.'))return;try{await api(`/v1/students/${id}/qr/revoke`,'POST',{});backdrop.remove();await showQr(id)}catch(err){alert((err as Error).message)}});
 }catch(err){alert((err as Error).message)}
}
function studentForm(s?:Student){
 const content=document.querySelector<HTMLDivElement>('#content')!;
 const modal=document.createElement('div');modal.className='modal-backdrop';modal.innerHTML=`<section class="modal stack"><h2 class="section-title">${s?'Editar aluno':'Adicionar aluno'}</h2><form id="studentForm" class="stack">
 <div class="field"><label>Número de aluno</label><input name="studentNumber" value="${esc(s?.student_number||'')}" ${s?'disabled':''} ${s?'':'required'}></div>
 <div class="field"><label>Nome completo</label><input name="name" value="${esc(s?.full_name||'')}" required></div>
 <div class="grid"><div class="field"><label>Ano</label><input name="year" value="${esc(s?.school_year||'')}" required></div><div class="field"><label>Turma</label><input name="className" value="${esc(s?.class_name||'')}" required></div></div>
 <div class="actions"><button type="submit">${s?'Guardar':'Criar aluno'}</button><button type="button" class="secondary" id="cancelForm">Cancelar</button></div></form></section>`;
 document.body.append(modal);modal.querySelector('#cancelForm')!.addEventListener('click',()=>modal.remove());
 modal.querySelector<HTMLFormElement>('#studentForm')!.onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget as HTMLFormElement);const body={studentNumber:f.get('studentNumber'),name:f.get('name'),year:f.get('year'),className:f.get('className')};try{if(s)await api('/v1/students/'+s.id,'PATCH',body);else await api('/v1/students','POST',body);modal.remove();await loadStudents();renderStudents()}catch(err){alert((err as Error).message)}};
}
function editStudent(id:string){const s=students.find(x=>x.id===id);if(s)studentForm(s)}
async function renderGate(){
 const content=document.querySelector<HTMLDivElement>('#content')!;
 content.innerHTML=`<section class="panel stack"><div><h1 class="title">Registar entrada</h1><p class="muted">Leia o QR Code pessoal do aluno. Esta operação só regista entrada na escola.</p></div><div id="scanResult"></div><div class="scanner"><div id="qr-reader"></div></div><div class="actions"><button id="startScan">Ativar câmara</button><button class="secondary" id="stopScan">Parar leitura</button></div><div class="field"><label>Ou introduzir código manualmente</label><input id="manualQr" placeholder="SP1.…"><button id="manualSubmit">Validar QR Code</button></div></section>`;
 const result=document.querySelector<HTMLDivElement>('#scanResult')!;
 const process=async(payload:string)=>{try{if(scanner){await scanner.stop().catch(()=>{});scanner.clear();scanner=null}const data=await api<{checkedIn:boolean;student:Student;occurredAt:string}>('/v1/attendance/qr-check-in','POST',{qrPayload:payload});result.innerHTML=message('Entrada registada com sucesso: '+data.student.full_name+' · '+data.student.school_year+' · '+data.student.class_name,'success')}catch(err){result.innerHTML=message((err as Error).message)}};
 document.querySelector('#manualSubmit')!.addEventListener('click',()=>process((document.querySelector<HTMLInputElement>('#manualQr')!.value||'').trim()));
 document.querySelector('#startScan')!.addEventListener('click',async()=>{try{scanner=new Html5Qrcode('qr-reader');await scanner.start({facingMode:'environment'},{fps:10,qrbox:{width:240,height:240}},text=>process(text),()=>{});}catch(err){result.innerHTML=message('Não foi possível ativar a câmara. Verifique as permissões e use HTTPS. '+(err as Error).message)}});
 document.querySelector('#stopScan')!.addEventListener('click',async()=>{if(scanner){await scanner.stop().catch(()=>{});scanner.clear();scanner=null}});
}
async function renderInside(){
 const content=document.querySelector<HTMLDivElement>('#content')!;
 try{const data=await api<{students:Student[]}>('/v1/attendance/inside');content.innerHTML=`<section class="panel stack"><div><h1 class="title">Alunos na escola</h1><p class="muted">Alunos com entrada registada e sem saída posterior.</p></div>${data.students.length?'<div class="table-wrap"><table><thead><tr><th>Aluno</th><th>N.º</th><th>Ano / Turma</th><th>Estado</th></tr></thead><tbody>'+data.students.map(s=>'<tr><td>'+esc(s.full_name)+'</td><td>'+esc(s.student_number)+'</td><td>'+esc(s.school_year)+' / '+esc(s.class_name)+'</td><td><span class="status ok">Na escola</span></td></tr>').join('')+'</tbody></table></div>':'<div class="empty">Não existem alunos registados na escola neste momento.</div>'}</section>`}catch(err){content.innerHTML=message((err as Error).message)}
}
function logout(){token='';user=null;localStorage.removeItem('sp_token');sessionStorage.removeItem('sp_token');renderLogin()}
if(token){renderApp().catch(()=>renderLogin('A sessão expirou. Inicie sessão novamente.'))}else renderLogin();
