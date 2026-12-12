import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown, CircleAlert, Download, GraduationCap, LogOut, Pencil, Plus, Search, Trash2, UserX, ShieldCheck, Upload, Users, X } from 'lucide-react';
import * as XLSX from 'xlsx';

const API = 'https://schoolpickup.renato-tavares.workers.dev';
type User = { id: string; name: string; role: string; schoolId: string };
type Student = { id: string; student_number: string; full_name: string; school_year: string; class_name: string; is_inside?: boolean; active?: boolean; deletable?: boolean };
type Notice = { kind: 'success' | 'error'; text: string };

async function request<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(API + path, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Erro ${response.status}`);
  return payload as T;
}

function Login({ onLogin }: { onLogin: (token: string, user: User) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const result = await fetch(API + '/v1/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error || 'Não foi possível iniciar sessão.');
      onLogin(data.token, data.user);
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
        <label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} placeholder="nome@escola.pt" required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required /></label>
        {error && <div className="notice error"><CircleAlert size={16}/>{error}</div>}
        <button className="primary full" disabled={busy}>{busy ? 'A validar…' : 'Iniciar sessão'}</button>
      </form>
      <div className="secure-note"><ShieldCheck size={15}/> Acesso reservado a utilizadores autorizados</div>
    </section>
  </main>;
}

function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem('sp_token') || '');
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
  const [form, setForm] = useState({ studentNumber: '', name: '', year: '', className: '' });
  const fileRef = useRef<HTMLInputElement>(null);

  const logout = useCallback(() => {
    sessionStorage.removeItem('sp_token'); setToken(''); setUser(null); setStudents([]);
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

  const filteredCount = students.length;
  const insideCount = useMemo(() => students.filter(s => s.is_inside).length, [students]);

  function handleLogin(newToken: string, newUser: User) {
    sessionStorage.setItem('sp_token', newToken); setToken(newToken); setUser(newUser);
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

  function parseCsv(text: string): Array<{studentNumber:string;name:string;year:string;className:string}> {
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
    const headers = split(lines[0]).map(h=>h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
    const idx = (names: string[]) => headers.findIndex(h=>names.includes(h.normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
    const n=idx(['número do aluno','numero do aluno','studentnumber','número','numero']);
    const name=idx(['nome','name']);
    const y=idx(['ano','year']);
    const c=idx(['turma','class','class_name']);
    if ([n,name,y,c].some(i=>i<0)) throw new Error('Cabeçalhos necessários: Número do Aluno, Nome, Ano e Turma.');
    return lines.slice(1).map(line=>split(line)).filter(cells=>cells.some(Boolean)).map(cells=>({
      studentNumber: cells[n] || '', name: cells[name] || '', year: cells[y] || '', className: cells[c] || ''
    }));
  }

  function downloadStudentTemplate() {
    const headers = [
      'Número do Aluno', 'CC Aluno', 'Nome', 'Ano', 'Turma',
      'CC Encarregado 1', 'Nome Encarregado 1',
      'CC Encarregado 2', 'Nome Encarregado 2',
      'autorizado 1', 'autorizado 2', 'autorizado 3',
      'autorizado 4', 'autorizado 5', 'autorizado 6'
    ];
    const studentsSheet = XLSX.utils.aoa_to_sheet([headers]);
    studentsSheet['!cols'] = [
      { wch: 18 }, { wch: 16 }, { wch: 32 }, { wch: 12 }, { wch: 14 },
      { wch: 20 }, { wch: 30 }, { wch: 20 }, { wch: 30 },
      { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }
    ];
    studentsSheet['!autofilter'] = { ref: 'A1:O1' };
    studentsSheet['!freeze'] = { xSplit: 0, ySplit: 1, topLeftCell: 'A2', activePane: 'bottomLeft', state: 'frozen' };

    const instructions = [
      ['TEMPLATE DE IMPORTAÇÃO DE ALUNOS'],
      ['Preencha uma linha por aluno na folha "Alunos".'],
      ['Campos obrigatórios para a importação atual: Número do Aluno, Nome, Ano e Turma.'],
      ['Os restantes campos estão reservados para os dados dos alunos, encarregados de educação e pessoas autorizadas.'],
      ['Não altere os nomes das colunas da primeira linha.'],
      ['O número do aluno tem de ser único. Registos com números já existentes serão ignorados e reportados como duplicados.'],
      ['Guarde o ficheiro em formato .xlsx antes de o carregar na aplicação.'],
      ['Nota: nesta versão, a importação guarda apenas Número do Aluno, Nome, Ano e Turma. Os restantes campos não são importados.']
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
      let records: Array<{studentNumber:string;name:string;year:string;className:string}>;
      if (/\.csv$/i.test(file.name)) {
        records = parseCsv(await file.text());
      } else {
        const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
        if (!rows.length) throw new Error('O ficheiro não contém linhas de alunos.');
        const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const headers = Object.keys(rows[0]);
        const find = (aliases: string[]) => headers.find(header => aliases.includes(normalize(header)));
        const numberKey = find(['numero do aluno','numero','studentnumber']);
        const nameKey = find(['nome','name']);
        const yearKey = find(['ano','year']);
        const classKey = find(['turma','class','class_name']);
        if (!numberKey || !nameKey || !yearKey || !classKey) throw new Error('Cabeçalhos necessários: Número do Aluno, Nome, Ano e Turma.');
        records = rows.map(row => ({
          studentNumber: String(row[numberKey] ?? '').trim(),
          name: String(row[nameKey] ?? '').trim(),
          year: String(row[yearKey] ?? '').trim(),
          className: String(row[classKey] ?? '').trim()
        })).filter(row => row.studentNumber && row.name && row.year && row.className);
      }
      const result = await request<{imported:number;errors:Array<{row:number;message:string}>}>('/v1/students/import', token, {
        method: 'POST', body: JSON.stringify({ students: records })
      });
      const errorDetails = result.errors.slice(0, 3).map(error => `Linha ${error.row}: ${error.message}`).join(' | ');
      const remainingErrors = result.errors.length > 3 ? ` E mais ${result.errors.length - 3} erro(s).` : '';
      setNotice({
        kind: result.errors.length ? 'error' : 'success',
        text: `Importados ${result.imported} alunos. ${result.errors.length ? result.errors.length + ' linha(s) não importada(s). ' + errorDetails + remainingErrors : 'Todos os registos foram importados.'}`
      });
      await loadStudents(token);
    } catch (err) { setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Falha na importação.' }); }
    finally { if (fileRef.current) fileRef.current.value=''; }
  }

  if (!token || !user) return <Login onLogin={handleLogin} />;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="sidebar-brand"><div className="brand-mark small"><GraduationCap size={22}/></div><div><strong>School Pickup</strong><span>Colégio do Sardão</span></div></div>
      <div className="nav-label">GESTÃO</div>
      <div className="nav-item active"><Users size={18}/> Alunos</div>
      <div className="nav-item muted-nav"><BookOpen size={18}/> Administração <span className="soon">brevemente</span></div>
      <div className="sidebar-bottom"><div className="avatar">{(user.name || 'R').slice(0,1).toUpperCase()}</div><div className="user-meta"><strong>{user.name || 'Administrador'}</strong><span>Administrador</span></div><button className="icon-button" title="Terminar sessão" onClick={logout}><LogOut size={18}/></button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div><p className="eyebrow">PAINEL DE ADMINISTRAÇÃO</p><h1>Gestão de alunos</h1></div><div className="top-actions"><span className="school-pill"><ShieldCheck size={15}/> Colégio do Sardão</span><button className="avatar top-avatar">{(user.name || 'R').slice(0,1).toUpperCase()}</button></div></header>
      <section className="content">
        {notice && <div className={`notice ${notice.kind}`}>{notice.kind==='success'?<Check size={17}/>:<CircleAlert size={17}/>}<span>{notice.text}</span><button className="notice-close" onClick={()=>setNotice(null)}><X size={15}/></button></div>}
        <div className="stats-grid">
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
                students.length ? students.map(s=><tr key={s.id}><td className="number-cell">{s.student_number}</td><td className="student-name">{s.full_name}{s.active === false && <span className="inactive-label"> Inativo</span>}</td><td>{s.school_year}</td><td>{s.class_name}</td><td><span className={`status ${s.is_inside?'present':'absent'}`}>{s.is_inside?'Na escola':'Fora'}</span></td><td><div className="row-actions"><button className="icon-button" title="Editar aluno" onClick={()=>setEditing(s)}><Pencil size={15}/></button>{s.active === false ? <button className="icon-button" title="Reativar aluno" onClick={()=>void reactivateStudent(s)}><Check size={15}/></button> : <button className="icon-button" title="Desativar aluno" onClick={()=>void deactivateStudent(s)}><UserX size={15}/></button>}{s.deletable && <button className="icon-button delete-action" title="Apagar aluno" onClick={()=>void deleteStudent(s)}><Trash2 size={15}/></button>}</div></td></tr>) :
                <tr><td colSpan={6} className="empty"><Users size={22}/><strong>Sem alunos registados</strong><span>Adiciona o primeiro aluno ou importa um ficheiro CSV.</span></td></tr>}
            </tbody></table>
          </div>
          <div className="table-footer"><span>{students.length} registo(s)</span><span>Dados do Colégio do Sardão</span></div>
        </section>
        <p className="footnote"><ShieldCheck size={14}/> Os dados apresentados são acedidos através da API autenticada. Não importes números de Cartão de Cidadão nesta versão.</p>
      </section>
    </main>
    {editing && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setEditing(null);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">EDITAR REGISTO</p><h2>Editar aluno</h2></div><button className="icon-button" onClick={()=>setEditing(null)}><X size={19}/></button></div><form onSubmit={saveEdit} className="student-form"><label>Número do aluno<input value={editing.student_number} disabled /></label><label>Nome completo<input value={editing.full_name} onChange={e=>setEditing({...editing,full_name:e.target.value})} required /></label><div className="form-row"><label>Ano<input value={editing.school_year} onChange={e=>setEditing({...editing,school_year:e.target.value})} required /></label><label>Turma<input value={editing.class_name} onChange={e=>setEditing({...editing,class_name:e.target.value})} required /></label></div><div className="modal-actions"><button type="button" className="secondary" onClick={()=>setEditing(null)}>Cancelar</button><button className="primary"><Check size={16}/> Guardar alterações</button></div></form></section></div>}
    {showAdd && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdd(false);}}><section className="modal"><div className="modal-head"><div><p className="eyebrow">NOVO REGISTO</p><h2>Adicionar aluno</h2></div><button className="icon-button" onClick={()=>setShowAdd(false)}><X size={19}/></button></div><form onSubmit={addStudent} className="student-form">
      <label>Número do aluno<input value={form.studentNumber} onChange={e=>setForm({...form,studentNumber:e.target.value})} required/></label>
      <label>Nome completo<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/></label>
      <div className="form-row"><label>Ano<input value={form.year} onChange={e=>setForm({...form,year:e.target.value})} placeholder="Ex.: 5.º" required/></label><label>Turma<input value={form.className} onChange={e=>setForm({...form,className:e.target.value})} placeholder="Ex.: A" required/></label></div>
      <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setShowAdd(false)}>Cancelar</button><button className="primary"><Plus size={16}/> Guardar aluno</button></div>
    </form></section></div>}
  </div>;
}

export default App;