import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { DETAIL_REQUIRED_MESSAGE, attachmentNote, detailText, isDetailEmpty } from './detail';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Calendar, CheckSquare, ChevronLeft, ChevronRight, FileDown, LayoutGrid, List, LogOut, Menu, MessageCircle, Paperclip, Plus, RotateCw, Save, Share2, User, X } from 'lucide-react';
import './styles.css';

const API = import.meta.env.VITE_API_BASE_URL || '/todotaskdev/api';
type UserT = { id:number; name:string; email?:string; role?:'admin'|'user'; isActive?:boolean; projects?:ProjectT[] };
type Status = 'TODO'|'IN_PROGRESS'|'BLOCKED'|'DONE';
type TaskSortKey = 'title'|'projects'|'status'|'assignee'|'date';
type Task = { id:number; title:string; detailHtml:string; status:Status; createdBy:UserT; assignedTo:UserT; projects?:ProjectT[]; createdAt:string; updatedAt:string; comments?:any[]; attachments?:any[]; history?:any[]; commentCount?:number; attachmentCount?:number };
const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024;
const ATTACHMENT_ACCEPT = '.zip,.rar,.pdf,.doc,.docx,.xlsx,.csv,.md,.json,.txt,image/*';
const attachmentSizeError = (files: FileList | null) => Array.from(files || []).find(file => file.size > MAX_ATTACHMENT_SIZE)?.name;
type ProjectT = { id:number; name:string };
const statuses: [Status,string][] = [['TODO','TODO'],['IN_PROGRESS','En proceso'],['BLOCKED','Bloqueada'],['DONE','Finalizada']];
type BoardView = 'kanban'|'table';
type SavedBoardFilters = { search?:string; statusFilter?:Status|'ALL'; assigneeFilter?:string; projectFilter?:string; sortBy?:TaskSortKey; sortDirection?:'asc'|'desc'; page?:number; pageSize?:number };
const BOARD_FILTERS_KEY = 'todotasks-board-filters';
function readBoardFilters():SavedBoardFilters{
  try{
    const saved=JSON.parse(sessionStorage.getItem(BOARD_FILTERS_KEY)||'{}');
    return {
      search:typeof saved.search==='string'?saved.search:'',
      statusFilter:['ALL','TODO','IN_PROGRESS','BLOCKED','DONE'].includes(saved.statusFilter)?saved.statusFilter:'ALL',
      assigneeFilter:typeof saved.assigneeFilter==='string'?saved.assigneeFilter:'ALL',
      projectFilter:typeof saved.projectFilter==='string'?saved.projectFilter:'ALL',
      sortBy:['title','projects','status','assignee','date'].includes(saved.sortBy)?saved.sortBy:'date',
      sortDirection:saved.sortDirection==='asc'?'asc':'desc',
      page:Number.isInteger(saved.page)&&saved.page>0?saved.page:1,
      pageSize:[10,25,50].includes(saved.pageSize)?saved.pageSize:10,
    };
  }catch{return {};}
}
const BoardViewContext = createContext<{view:BoardView;setView:(view:BoardView)=>void}|null>(null);
const BoardHeaderContext = createContext<(content:React.ReactNode)=>void>(()=>{});
const BoardRefreshContext = createContext<(content:React.ReactNode)=>void>(()=>{});
const CurrentUserContext = createContext<UserT|null>(null);
const imageTypes = new Set(['image/png','image/jpeg','image/webp','image/gif']);
function normalizeTaskTitle(title:string){return title.trim().replace(/\p{L}/u,letter=>letter.toLocaleUpperCase());}
function commentHtml(content:string){
  const htmlTags=/<\/?(?:p|div|br|strong|b|em|i|u|ul|ol|li|h[1-6]|blockquote|a|table|thead|tbody|tr|th|td|img|span|hr)\b[^>]*>/i;
  if(htmlTags.test(content)) return DOMPurify.sanitize(content);
  const escaped=content.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return DOMPurify.sanitize(`<div class="legacy-comment-text">${escaped}</div>`);
}

function token(){ return localStorage.getItem('token') || ''; }
async function api(path:string, options:RequestInit={}) {
  const headers:Record<string,string> = { ...(options.headers as any) };
  if (!(options.body instanceof FormData)) headers['Content-Type']='application/json';
  if (token()) headers.Authorization = `Bearer ${token()}`;
  const res = await fetch(`${API}${path}`, { ...options, headers });
  if (res.status === 401 && !window.location.pathname.endsWith('/login')) {
    localStorage.removeItem('token');
    sessionStorage.removeItem(BOARD_FILTERS_KEY);
    window.location.assign(`${import.meta.env.VITE_BASE_PATH || '/todotaskdev/'}login`);
  }
  if (!res.ok) throw new Error((await res.json().catch(()=>({message:'Error'}))).message || 'Error');
  return res.json();
}

function App(){
  return <BrowserRouter basename={import.meta.env.VITE_BASE_PATH || '/todotaskdev/'}>
    <Routes>
      <Route path="/login" element={<Login/>}/>
      <Route path="/" element={<Shell><Board/></Shell>}/>
      <Route path="/new" element={<Shell><TaskForm/></Shell>}/>
      <Route path="/tasks/:id" element={<Shell><TaskDetail/></Shell>}/>
      <Route path="/admin/users" element={<Shell><AdminUsers/></Shell>}/>
    </Routes>
  </BrowserRouter>;
}

function Login(){
  const nav = useNavigate(); const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [err,setErr]=useState('');
  async function submit(e:React.FormEvent){e.preventDefault(); setErr(''); try{const r=await api('/auth/login',{method:'POST',body:JSON.stringify({email,password})}); localStorage.setItem('token',r.accessToken); nav('/');}catch(ex:any){setErr(ex.message)}}
  return <main className="login">
    <section className="brand"><CheckSquare size={58}/><h1>Todo<span>Tasks</span></h1><p>Gestión simple y colaborativa de tareas</p></section>
    <form className="login-card" onSubmit={submit}><h2>Iniciar sesión</h2><p>Ingresa tus credenciales para continuar</p>
      <label>Correo electrónico<input value={email} onChange={e=>setEmail(e.target.value)} /></label>
      <label>Contraseña<input type="password" value={password} onChange={e=>setPassword(e.target.value)} /></label>
      {err && <div className="error">{err}</div>}<button>Iniciar sesión</button>
    </form>
  </main>
}

function Shell({children}:{children:React.ReactNode}){
  const [me,setMe]=useState<UserT|null>(null); const [menuOpen,setMenuOpen]=useState(false); const [view,setView]=useState<BoardView>(()=>localStorage.getItem('todotasks-board-view')==='table'?'table':'kanban'); const [boardHeader,setBoardHeader]=useState<React.ReactNode>(null); const [boardRefresh,setBoardRefresh]=useState<React.ReactNode>(null); const nav=useNavigate(); const location=useLocation();
  useEffect(()=>{api('/auth/me').then(setMe).catch(()=>nav('/login'))},[]);
  function chooseView(next:BoardView){setView(next);localStorage.setItem('todotasks-board-view',next)}
  function out(){localStorage.removeItem('token');sessionStorage.removeItem(BOARD_FILTERS_KEY);nav('/login')}
  return <div className="app">
    <aside className={`side ${menuOpen?'side-open':''}`}>
      <Link className="logo" to="/" onClick={()=>setMenuOpen(false)}><CheckSquare/> Todo<span>Tasks</span></Link>
      <Link to="/" onClick={()=>setMenuOpen(false)}><LayoutGrid/> Tablero</Link>
      <Link to="/new" onClick={()=>setMenuOpen(false)}><Plus/> Crear tarea</Link>
      {me?.role==='admin'&&<Link to="/admin/users" onClick={()=>setMenuOpen(false)}><User/> Usuarios</Link>}
      <button onClick={out}><LogOut/> Cerrar sesión</button>
    </aside>
    {menuOpen&&<button type="button" className="side-backdrop" aria-label="Cerrar menú" onClick={()=>setMenuOpen(false)}/>} 
    <header>
      <button type="button" className="menu-toggle" aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'} aria-expanded={menuOpen} onClick={()=>setMenuOpen((open)=>!open)}>{menuOpen?<X/>:<Menu/>}<span>{menuOpen?'Cerrar menú':'Menú'}</span></button>
      {location.pathname==='/'&&boardHeader}
      <nav>{location.pathname==='/'?<div className="view-toggle header-view-toggle" role="group" aria-label="Vista del tablero"><button type="button" className={view==='kanban'?'active':''} aria-pressed={view==='kanban'} onClick={()=>chooseView('kanban')}><LayoutGrid size={16}/> Kanban</button><button type="button" className={view==='table'?'active':''} aria-pressed={view==='table'} onClick={()=>chooseView('table')}><List size={16}/> Tabla</button></div>:<Link to="/"><LayoutGrid/> Tablero</Link>}<Link to="/new"><Plus/> Crear tarea</Link></nav>
      {location.pathname==='/'&&boardRefresh}
      <div className="profile"><span>{me?.name?.slice(0,2) || 'CV'}</span><b>{me?.name}</b></div>
    </header>
    <CurrentUserContext.Provider value={me}><BoardViewContext.Provider value={{view,setView:chooseView}}><BoardHeaderContext.Provider value={setBoardHeader}><BoardRefreshContext.Provider value={setBoardRefresh}><main className="content">{children}</main></BoardRefreshContext.Provider></BoardHeaderContext.Provider></BoardViewContext.Provider></CurrentUserContext.Provider>
  </div>
}

function Board(){
  const boardView=useContext(BoardViewContext); const setBoardHeader=useContext(BoardHeaderContext); const setBoardRefresh=useContext(BoardRefreshContext); const [localView,setLocalView]=useState<BoardView>(()=>localStorage.getItem('todotasks-board-view')==='table'?'table':'kanban'); const view=boardView?.view??localView; const setView=boardView?.setView??setLocalView;
  const [tasks,setTasks]=useState<Task[]>([]), [assignedProjects,setAssignedProjects]=useState<ProjectT[]>([]), [err,setErr]=useState(''), [loadingTasks,setLoadingTasks]=useState(true), [dragging,setDragging]=useState<number|null>(null), [blockMove,setBlockMove]=useState<{taskId:number;comment:string}|null>(null);
  const [savedFilters]=useState(readBoardFilters);
  const [search,setSearch]=useState(savedFilters.search||''), [statusFilter,setStatusFilter]=useState<Status|'ALL'>(savedFilters.statusFilter||'ALL'), [assigneeFilter,setAssigneeFilter]=useState(savedFilters.assigneeFilter||'ALL'), [projectFilter,setProjectFilter]=useState(savedFilters.projectFilter||'ALL'), [sortBy,setSortBy]=useState<TaskSortKey>(savedFilters.sortBy||'date'), [sortDirection,setSortDirection]=useState<'asc'|'desc'>(savedFilters.sortDirection||'desc'), [page,setPage]=useState(savedFilters.page||1), [pageSize,setPageSize]=useState(savedFilters.pageSize||10);
  const load=()=>{setLoadingTasks(true);setErr('');api('/tasks').then((items:Task[])=>{if(!Array.isArray(items))throw new Error('La respuesta de tareas no tiene el formato esperado.');setTasks(items)}).catch((ex:any)=>setErr(ex.message||'No se pudieron cargar las tareas')).finally(()=>setLoadingTasks(false))};
  useEffect(()=>{void load()},[]);
  useEffect(()=>{api('/projects').then(setAssignedProjects).catch((ex:any)=>setErr(ex.message))},[]);
  useEffect(()=>{localStorage.setItem('todotasks-board-view',view)},[view]);
  useEffect(()=>{sessionStorage.setItem(BOARD_FILTERS_KEY,JSON.stringify({search,statusFilter,assigneeFilter,projectFilter,sortBy,sortDirection,page,pageSize}))},[search,statusFilter,assigneeFilter,projectFilter,sortBy,sortDirection,page,pageSize]);
  const assignees=useMemo(()=>Array.from(new Map(tasks.filter(t=>t.assignedTo).map(t=>[t.assignedTo.id,t.assignedTo])).values()).sort((a,b)=>a.name.localeCompare(b.name)),[tasks]);
  const projects=assignedProjects;
  useEffect(()=>{setBoardHeader(<div className={`header-board-controls ${view==='table'?'table-mode':''}`}><div className="board-heading"><span className="eyebrow">GESTIÓN DE TAREAS</span><h2>Tablero</h2></div>{view==='kanban'&&<label className="board-project-filter">Filtrar por proyecto<select aria-label="Filtrar Kanban por proyecto" value={projectFilter} onChange={e=>setProjectFilter(e.target.value)}><option value="ALL">Todos los proyectos</option>{projects.map(project=><option value={project.id} key={project.id}>{project.name}</option>)}</select></label>}</div>);setBoardRefresh(<button type="button" className="secondary board-refresh" aria-label="Actualizar tareas" title="Actualizar tareas" onClick={()=>void load()} disabled={loadingTasks}><RotateCw size={16}/></button>)},[setBoardHeader,setBoardRefresh,view,projectFilter,projects,loadingTasks]);
  const filteredTasks=useMemo(()=>{
    const term=search.trim().toLocaleLowerCase();
    const matches=tasks.filter(t=>{
      if(statusFilter!=='ALL'&&t.status!==statusFilter) return false;
      if(assigneeFilter!=='ALL'&&String(t.assignedTo?.id||'')!==assigneeFilter) return false;
      if(projectFilter!=='ALL'&&!(t.projects||[]).some(project=>String(project.id)===projectFilter)) return false;
      if(!term) return true;
      const statusLabel=statuses.find(([s])=>s===t.status)?.[1]||t.status;
      const identity=`TT-${String(t.id).padStart(6,'0')}`;
      return [t.title,String(t.id),identity,statusLabel,t.assignedTo?.name||'',t.createdBy?.name||'',...(t.projects||[]).map(project=>project.name)].some(value=>value.toLocaleLowerCase().includes(term));
    });
    const direction=sortDirection==='asc'?1:-1;
    return matches.sort((a,b)=>{
      let result=0;
      if(sortBy==='title') result=a.title.localeCompare(b.title,undefined,{sensitivity:'base'});
      if(sortBy==='projects') result=(a.projects||[]).map(project=>project.name).join(', ').localeCompare((b.projects||[]).map(project=>project.name).join(', '),undefined,{sensitivity:'base'});
      if(sortBy==='status') result=statuses.findIndex(([s])=>s===a.status)-statuses.findIndex(([s])=>s===b.status);
      if(sortBy==='assignee') result=(a.assignedTo?.name||'').localeCompare(b.assignedTo?.name||'',undefined,{sensitivity:'base'});
      if(sortBy==='date') result=new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime();
      return result===0?a.id-b.id:result*direction;
    });
  },[tasks,search,statusFilter,assigneeFilter,projectFilter,sortBy,sortDirection]);
  const pageCount=Math.max(1,Math.ceil(filteredTasks.length/pageSize));
  const currentPage=Math.min(page,pageCount);
  const pageTasks=filteredTasks.slice((currentPage-1)*pageSize,currentPage*pageSize);
  function sortTasks(column:TaskSortKey){if(sortBy===column)setSortDirection(value=>value==='asc'?'desc':'asc');else{setSortBy(column);setSortDirection('asc')}setPage(1)}
  async function moveTask(taskId:number,status:Status,comment=''){
    const previous=tasks;
    setTasks(tasks.map(t=>t.id===taskId?{...t,status,updatedAt:new Date().toISOString()}:t));
    try{await api(`/tasks/${taskId}/status`,{method:'PATCH',body:JSON.stringify({status,comment})});}
    catch(ex:any){setTasks(previous); setErr(ex.message || 'No se pudo mover la tarea');}
    finally{setDragging(null);}
  }
  function dropTask(taskId:number,status:Status){if(status==='BLOCKED') setBlockMove({taskId,comment:''}); else void moveTask(taskId,status)}
  return <section className={`board-page ${view==='table'?'table-view':''}`}>
    {err&&<div className="error">{err}</div>}
    {loadingTasks&&!tasks.length&&<div className="panel loading board-loading">Cargando tareas…</div>}
    <div className="kanban">{statuses.map(([s,label])=>{const items=tasks.filter(t=>t.status===s&&(projectFilter==='ALL'||(t.projects||[]).some(project=>String(project.id)===projectFilter)));return <section className={`col ${s} ${dragging?'drop-ready':''}`} key={s} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault(); const id=Number(e.dataTransfer.getData('text/task-id')); if(id) dropTask(id,s)}}><h3><span></span>{label}<em>{items.length}</em></h3>{items.map(t=><TaskCard key={t.id} task={t} onDragStart={()=>setDragging(t.id)}/>)}</section>})}</div>
    <div className={`mobile-task-table-wrap ${view==='table'?'desktop-table-view':''}`}>
      <div className="table-toolbar">
        <label className="table-search">Buscar<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder="Tarea, estado, persona o código"/></label>
        <label>Estado<select value={statusFilter} onChange={e=>{setStatusFilter(e.target.value as Status|'ALL');setPage(1)}}><option value="ALL">Todos los estados</option>{statuses.map(([status,label])=><option value={status} key={status}>{label}</option>)}</select></label>
        <label>Asignada a<select value={assigneeFilter} onChange={e=>{setAssigneeFilter(e.target.value);setPage(1)}}><option value="ALL">Todas las personas</option>{assignees.map(person=><option value={person.id} key={person.id}>{person.name}</option>)}</select></label>
        <label>Proyecto<select value={projectFilter} onChange={e=>{setProjectFilter(e.target.value);setPage(1)}}><option value="ALL">Todos los proyectos</option>{projects.map(project=><option value={project.id} key={project.id}>{project.name}</option>)}</select></label>
      </div>
      <table className="mobile-task-table"><thead><tr>
        {([['title','Tarea'],['projects','Proyectos'],['status','Estado'],['assignee','Asignada a'],['date','Fecha']] as [TaskSortKey,string][]).map(([column,label])=><th key={column} aria-sort={sortBy===column?(sortDirection==='asc'?'ascending':'descending'):'none'}><button type="button" className="sort-button" onClick={()=>sortTasks(column)}>{label}{sortBy===column?(sortDirection==='asc'?<ArrowUp size={14}/>:<ArrowDown size={14}/>):<ArrowUpDown size={14}/>}</button></th>)}
      </tr></thead><tbody>{pageTasks.map(t=><tr key={t.id}><td><Link to={`/tasks/${t.id}`}><strong>{normalizeTaskTitle(t.title)}</strong><small>TT-{String(t.id).padStart(6,'0')}</small></Link></td><td>{t.projects?.length?<ProjectTags projects={t.projects}/>:<small>Sin proyecto</small>}</td><td><span className={`chip ${t.status}`}>{statuses.find(s=>s[0]===t.status)?.[1]}</span></td><td>{t.assignedTo?.name || 'Sin asignar'}</td><td>{new Date(t.createdAt).toLocaleDateString()}</td></tr>)}</tbody></table>
      {!filteredTasks.length&&<p className="empty">{loadingTasks?'Cargando tareas…':tasks.length?'No hay tareas que coincidan con la búsqueda y los filtros.':'No hay tareas para mostrar.'}</p>}
      <div className="table-pagination">
        <span className="result-count">{filteredTasks.length?`Mostrando ${(currentPage-1)*pageSize+1}–${Math.min(currentPage*pageSize,filteredTasks.length)} de ${filteredTasks.length}`:'0 tareas'}</span>
        <label>Por página<select value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label>
        <div className="page-controls"><button type="button" className="page-button" aria-label="Página anterior" disabled={currentPage<=1} onClick={()=>setPage(value=>Math.max(1,value-1))}><ChevronLeft size={17}/> Anterior</button><span>Página {currentPage} de {pageCount}</span><button type="button" className="page-button" aria-label="Página siguiente" disabled={currentPage>=pageCount} onClick={()=>setPage(value=>Math.min(pageCount,value+1))}>Siguiente <ChevronRight size={17}/></button></div>
      </div>
    </div>
    {blockMove&&<div className="modal-backdrop"><form className="modal" onSubmit={e=>{e.preventDefault(); if(!blockMove.comment.trim()){setErr('Para bloquear una tarea debes indicar el motivo.'); return;} void moveTask(blockMove.taskId,'BLOCKED',blockMove.comment.trim()); setBlockMove(null);}}><h3>Motivo de bloqueo</h3><textarea autoFocus value={blockMove.comment} onChange={e=>setBlockMove({...blockMove,comment:e.target.value})} placeholder="Describe por qué queda bloqueada"/><div className="actions"><button type="button" className="secondary" onClick={()=>{setBlockMove(null); setDragging(null)}}>Cancelar</button><button type="submit">Bloquear tarea</button></div></form></div>}
  </section>
}
function ProjectTags({projects}:{projects:ProjectT[]}){return <div className="project-tags">{projects.map(project=><span className="project-tag" key={project.id}>{project.name}</span>)}</div>}

function TaskCard({task,onDragStart}:{task:Task;onDragStart:()=>void}){return <Link className="task-card" to={`/tasks/${task.id}`} draggable onDragStart={e=>{e.dataTransfer.setData('text/task-id',String(task.id)); onDragStart();}}><h4>{normalizeTaskTitle(task.title)}</h4><div className={`chip ${task.status}`}>{statuses.find(s=>s[0]===task.status)?.[1]}</div><p>TT-{String(task.id).padStart(6,'0')}</p>{!!task.projects?.length&&<ProjectTags projects={task.projects}/>}<div className="people"><small>Creada por<br/><b>{task.createdBy.name}</b></small><small>Asignada a<br/><b>{task.assignedTo.name}</b></small></div><footer><span><Calendar size={15}/>{new Date(task.createdAt).toLocaleDateString()}</span><span><MessageCircle size={15}/>{task.commentCount??task.comments?.length??0}</span><span><Paperclip size={15}/>{task.attachmentCount??task.attachments?.length??0}</span></footer></Link>}

function ProjectPicker({value,onChange}:{value:string[];onChange:(projects:string[])=>void}){
  const [search,setSearch]=useState(''), [options,setOptions]=useState<ProjectT[]>([]), [loading,setLoading]=useState(false), [open,setOpen]=useState(false), [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    const timer=window.setTimeout(()=>{
      setLoading(true); setError('');
      api(`/projects?search=${encodeURIComponent(search.trim())}`).then((items:ProjectT[])=>{if(active)setOptions(items)}).catch((ex:any)=>{if(active)setError(ex.message||'No se pudieron buscar los proyectos')}).finally(()=>{if(active)setLoading(false)});
    },220);
    return()=>{active=false; window.clearTimeout(timer)};
  },[search]);
  const query=search.trim();
  const sameName=(a:string,b:string)=>a.localeCompare(b,undefined,{sensitivity:'base'})===0;
  const exactOption=query?options.find(project=>sameName(project.name,query)):undefined;
  function add(name:string){if(!value.some(project=>sameName(project,name)))onChange([...value,name]);setSearch('');setOpen(true)}
  function remove(name:string){onChange(value.filter(project=>!sameName(project,name)))}
  return <div className="project-picker" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setOpen(false)}}>
    <div className="project-picker-control" onClick={()=>setOpen(true)}>
      {value.map(name=><span className="project-selection" key={name}>{name}<button type="button" aria-label={`Quitar proyecto ${name}`} onClick={()=>remove(name)}>×</button></span>)}
      <input role="combobox" aria-label="Buscar proyectos asignados" aria-expanded={open} aria-autocomplete="list" value={search} onFocus={()=>setOpen(true)} onChange={e=>{setSearch(e.target.value);setOpen(true)}} onKeyDown={e=>{
        if(e.key==='Enter'&&query){e.preventDefault();e.stopPropagation();if(exactOption)add(exactOption.name)}
        if(e.key==='Backspace'&&!search&&value.length){e.preventDefault();remove(value[value.length-1])}
        if(e.key==='Escape')setOpen(false);
      }} placeholder={value.length?'Agregar otro proyecto…':'Buscar proyectos asignados…'}/>
    </div>
    {open&&<div className="project-options" role="listbox">
      {loading&&<div className="project-option-message">Buscando proyectos…</div>}
      {!loading&&options.filter(project=>!value.some(name=>sameName(name,project.name))).map(project=><button type="button" role="option" aria-selected="false" className="project-option" key={project.id} onMouseDown={e=>e.preventDefault()} onClick={()=>add(project.name)}>{project.name}</button>)}
      {!loading&&!options.length&&<div className="project-option-message">No hay proyectos asignados que coincidan.</div>}
      {error&&<div className="project-option-error">{error}</div>}
    </div>}
    <small className="project-picker-help">Solo puedes seleccionar proyectos asignados a tu usuario.</small>
  </div>
}

function Editor({value,onChange,height=420,placeholder='Escribe el detalle de la tarea'}:{value:string;onChange:(v:string)=>void;height?:number;placeholder?:string}){
  const textareaRef=useRef<HTMLTextAreaElement|null>(null);
  const editorRef=useRef<any>(null);
  const idRef=useRef(`tinymce-${Math.random().toString(36).slice(2)}`);
  const [editorReady,setEditorReady]=useState(false);
  const [editorError,setEditorError]=useState('');
  useEffect(()=>{
    let cancelled=false;
    let fallbackTimer:number|undefined;
    function loadTinyMce(){
      if((window as any).tinymce) return Promise.resolve();
      return new Promise<void>((resolve,reject)=>{
        const cdn='https://cdn.jsdelivr.net/npm/tinymce@7/tinymce.min.js';
        const existing=document.querySelector('script[data-tinymce]');
        if(existing){
          if((existing as HTMLScriptElement).src !== cdn) existing.remove();
          else {
          let checks=0;
          const interval=window.setInterval(()=>{checks++; if((window as any).tinymce){window.clearInterval(interval); resolve();} if(checks>80){window.clearInterval(interval); reject(new Error('TinyMCE fue descargado pero no quedó disponible en window.tinymce'));}},50);
          existing.addEventListener('load',()=>resolve(),{once:true});
          existing.addEventListener('error',()=>reject(new Error('No se pudo cargar TinyMCE')),{once:true});
          return;
          }
        }
        const script=document.createElement('script');
        script.src=cdn;
        script.referrerPolicy='origin';
        script.dataset.tinymce='true';
        script.onload=()=>{if((window as any).tinymce) resolve(); else reject(new Error('TinyMCE descargó, pero no inicializó el global tinymce'));};
        script.onerror=()=>reject(new Error('No se pudo cargar TinyMCE'));
        document.head.appendChild(script);
      });
    }
    fallbackTimer=window.setTimeout(()=>setEditorError('TinyMCE tardó demasiado en cargar. Puedes escribir HTML en el campo alterno.'),6000);
    loadTinyMce().then(()=>{
      if(cancelled || !textareaRef.current) return;
      const tinymce=(window as any).tinymce;
      tinymce.init({
        target: textareaRef.current,
        base_url: 'https://cdn.jsdelivr.net/npm/tinymce@7',
        suffix: '.min',
        license_key: 'gpl',
        menubar: false,
        branding: false,
        promotion: false,
        height,
        plugins: 'autolink lists link image table code autoresize',
        toolbar: 'undo redo | blocks | bold italic underline | bullist numlist blockquote | alignleft aligncenter alignright | link image table | removeformat code',
        paste_data_images: true,
        automatic_uploads: true,
        images_upload_handler: (blobInfo:any) => Promise.resolve(`data:${blobInfo.blob().type};base64,${blobInfo.base64()}`),
        content_style: 'body{font-family:Inter,system-ui,Arial,sans-serif;font-size:15px;line-height:1.55;color:#07133d} img{max-width:100%;height:auto;border-radius:8px} table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:8px}th{background:#f2f6fd}',
        setup: (editor:any) => {
          editorRef.current=editor;
          editor.on('Change KeyUp Paste Drop SetContent',()=>onChange(editor.getContent()));
          editor.on('init',()=>{if(fallbackTimer) window.clearTimeout(fallbackTimer); setEditorReady(true); setEditorError('');});
        },
        init_instance_callback: (editor:any) => {
          editor.setContent(value || '');
          onChange(editor.getContent());
          if(fallbackTimer) window.clearTimeout(fallbackTimer);
          setEditorReady(true);
          setEditorError('');
        },
      });
    }).catch((error:Error)=>{if(fallbackTimer) window.clearTimeout(fallbackTimer); setEditorError(error.message);});
    return()=>{cancelled=true; if(fallbackTimer) window.clearTimeout(fallbackTimer); if(editorRef.current){editorRef.current.remove(); editorRef.current=null;}};
  },[]);
  useEffect(()=>{if(editorRef.current && value!==editorRef.current.getContent()) editorRef.current.setContent(value || '');},[value]);
  return <div className="editor tinymce-editor">{!editorReady&&!editorError&&<div className="editor-status">Cargando editor...</div>}{editorError&&<div className="error">TinyMCE no cargó: {editorError}</div>}<textarea id={idRef.current} ref={textareaRef} style={{minHeight:height}} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/></div>
}

function TaskForm(){
  const [users,setUsers]=useState<UserT[]>([]), [title,setTitle]=useState(''), [detail,setDetail]=useState(''), [assigned,setAssigned]=useState(''), [files,setFiles]=useState<FileList|null>(null), [projects,setProjects]=useState<string[]>([]), [err,setErr]=useState(''), [detailErr,setDetailErr]=useState(''); const nav=useNavigate();
  const previews=useMemo(()=>Array.from(files||[]).map(file=>({file,url:imageTypes.has(file.type)?URL.createObjectURL(file):''})),[files]);
  useEffect(()=>()=>previews.forEach(item=>item.url&&URL.revokeObjectURL(item.url)),[previews]);
  useEffect(()=>{api('/users').then(setUsers)},[]);
  function changeDetail(html:string){setDetail(html); if(!isDetailEmpty(html)) setDetailErr('')}
  function changeFiles(list:FileList|null){
    // Si el detalle está vacío (o solo tiene la nota automática anterior), la nota sigue a los adjuntos elegidos.
    const names=Array.from(list||[]).map(file=>file.name); const previous=attachmentNote(Array.from(files||[]).map(file=>file.name));
    setFiles(list);
    if(isDetailEmpty(detail)||(previous&&detailText(detail)===detailText(previous))){const note=attachmentNote(names); setDetail(note); if(note) setDetailErr('')}
  }
  async function submit(e:React.FormEvent){e.preventDefault(); setErr(''); setDetailErr(''); const oversized=attachmentSizeError(files); if(oversized){setErr(`${oversized} supera el límite de 20 MB.`);return} let detailHtml=detail; if(isDetailEmpty(detailHtml)){ if(!files?.length){setDetailErr(DETAIL_REQUIRED_MESSAGE); document.getElementById('task-detail')?.scrollIntoView({behavior:'smooth',block:'center'}); return} detailHtml=attachmentNote(Array.from(files).map(file=>file.name)); setDetail(detailHtml)} if(!projects.length){setErr('Debes seleccionar al menos un proyecto.');return} const fd=new FormData(); fd.append('title',normalizeTaskTitle(title)); fd.append('detailHtml',detailHtml); fd.append('assignedToId',assigned); fd.append('projectNames',JSON.stringify(projects)); Array.from(files||[]).forEach(f=>fd.append('attachments',f)); try{const t=await api('/tasks',{method:'POST',body:fd}); nav(`/tasks/${t.id}`)}catch(ex:any){setErr(ex.message)}}
  return <form className="panel form" onSubmit={submit}>
    <h2>Crear tarea</h2>
    <label>Título *<input maxLength={150} required value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label id="task-detail">Detalle *</label><Editor value={detail} onChange={changeDetail}/>
    <small>Escribe una descripción o carga un adjunto: si subes archivos y no escribes nada, se agrega una nota que los menciona.</small>
    {detailErr&&<div className="error" role="alert">{detailErr}</div>}
    <div className="field">Proyectos *<ProjectPicker value={projects} onChange={setProjects}/></div>
    <div className="grid2"><label>Usuario asignado *<select required value={assigned} onChange={e=>setAssigned(e.target.value)}><option value="" disabled>Selecciona un usuario</option>{users.map(u=><option value={u.id} key={u.id}>{u.name}</option>)}</select></label><label>Estado inicial<input disabled value="TODO"/></label></div>
    <label>Adjuntos<input type="file" accept={ATTACHMENT_ACCEPT} multiple onChange={e=>changeFiles(e.target.files)}/><small>Hasta 20 MB por archivo. ZIP, RAR, PDF, DOC, DOCX, XLSX, CSV, MD, JSON, TXT e imágenes.</small></label>
    {previews.length>0&&<div className="preview-grid">{previews.map(({file,url})=><div className="preview" key={`${file.name}-${file.size}`}>{url?<img src={url} alt={file.name}/>:<Paperclip/>}<b>{file.name}</b><small>{Math.round(file.size/1024)} KB</small></div>)}</div>}
    {err&&<div className="error">{err}</div>}
    <div className="actions form-actions"><Link className="secondary" to="/">Cancelar</Link><button type="submit"><Save size={18}/> <span>Guardar tarea</span></button></div>
  </form>
}

function AttachmentPreview({att}:{att:any}){
  const [src,setSrc]=useState(''), [isOpen,setIsOpen]=useState(false);
  const [loading,setLoading]=useState(false), [error,setError]=useState('');
  useEffect(()=>()=>{if(src)URL.revokeObjectURL(src)},[src]);
  async function loadPreview(){if(src||loading)return;setLoading(true);setError('');try{const response=await fetch(`${API}/attachments/${att.id}/download`,{headers:{Authorization:`Bearer ${token()}`}});if(!response.ok)throw new Error('No se pudo cargar la vista previa');setSrc(URL.createObjectURL(await response.blob()))}catch(ex:any){setError(ex.message||'No se pudo cargar la vista previa')}finally{setLoading(false)}}
  useEffect(()=>{if(!isOpen)return;const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape')setIsOpen(false)};document.addEventListener('keydown',onKeyDown);return()=>document.removeEventListener('keydown',onKeyDown)},[isOpen]);
  const fileLabel=att.originalName?.split('.').pop()?.toUpperCase()||att.mimeType?.split('/').pop()?.toUpperCase()||'ARCHIVO';
  if(!imageTypes.has(att.mimeType)) return <div className="attachment-thumb attachment-file-icon"><Paperclip size={25}/><span>{fileLabel}</span></div>;
  return <>
    {src ? <button type="button" className="image-preview-trigger" aria-label={`Ampliar imagen ${att.originalName}`} onClick={()=>setIsOpen(true)}><img className="attachment-thumb" src={src} alt={att.originalName}/></button> : <button type="button" className="attachment-thumb loading-thumb" onClick={loadPreview} disabled={loading}>{error||(loading?'Cargando imagen…':'Cargar vista previa')}</button>}
    {isOpen&&src&&<div className="image-preview-backdrop" onClick={()=>setIsOpen(false)}><div className="image-preview-modal" role="dialog" aria-modal="true" aria-label={`Vista previa de ${att.originalName}`} onClick={event=>event.stopPropagation()}><button type="button" className="image-preview-close" aria-label="Cerrar vista previa" onClick={()=>setIsOpen(false)}><X size={22}/></button><img src={src} alt={att.originalName}/><p>{att.originalName}</p></div></div>}
  </>;
}

function AdminUsers(){
  const me=useContext(CurrentUserContext); const [users,setUsers]=useState<UserT[]>([]); const [error,setError]=useState(''); const [busy,setBusy]=useState<number|null>(null);
  const load=()=>api('/users/admin').then(setUsers).catch((ex:any)=>setError(ex.message||'No se pudieron cargar los usuarios'));
  useEffect(()=>{if(me?.role==='admin')void load()},[me?.role]);
  if(!me)return <div className="panel loading">Cargando sesión…</div>;
  if(me?.role!=='admin')return <Navigate to="/" replace/>;
  async function remove(user:UserT){if(!confirm(`¿Desactivar a ${user.name}? Se bloqueará su acceso y se conservarán sus tareas e historial.`))return;setBusy(user.id);setError('');try{await api(`/users/${user.id}`,{method:'DELETE'});await load()}catch(ex:any){setError(ex.message||'No se pudo desactivar el usuario')}finally{setBusy(null)}}
  return <section className="panel admin-users"><div className="topline"><div><span className="eyebrow">ADMINISTRACIÓN</span><h2>Usuarios</h2></div><button type="button" className="secondary" onClick={()=>void load()}>Actualizar</button></div>{error&&<p className="error">{error}</p>}<div className="mobile-task-table-wrap"><table className="mobile-task-table"><thead><tr><th>Usuario</th><th>Rol</th><th>Proyectos</th><th>Acceso</th><th>Acción</th></tr></thead><tbody>{users.map(user=><tr key={user.id}><td><strong>{user.name}</strong><small>{user.email}</small></td><td>{user.role==='admin'?'Administrador':'Usuario'}</td><td>{(user.projects||[]).map(project=>project.name).join(', ')||'Sin proyectos'}</td><td>{user.isActive?'Activo':'Desactivado'}</td><td>{user.role==='user'&&user.isActive?<button type="button" className="danger-button" disabled={busy===user.id} onClick={()=>void remove(user)}>{busy===user.id?'Procesando…':'Eliminar'}</button>:'—'}</td></tr>)}{!users.length&&!error&&<tr><td colSpan={5}>Cargando usuarios…</td></tr>}</tbody></table></div></section>;
}

function TaskDetail(){
  const [shareCopied,setShareCopied]=useState(false);
  const currentUser=useContext(CurrentUserContext), nav=useNavigate();
  const {id}=useParams(); const [task,setTask]=useState<Task|null>(null); const [comment,setComment]=useState(''); const [commentError,setCommentError]=useState(''); const [savingComment,setSavingComment]=useState(false); const [status,setStatus]=useState<Status>('TODO'); const [statusComment,setStatusComment]=useState(''); const [err,setErr]=useState(''), [selectedProjects,setSelectedProjects]=useState<string[]>([]), [savingProjects,setSavingProjects]=useState(false), [projectSaveError,setProjectSaveError]=useState(''), [projectSaveSuccess,setProjectSaveSuccess]=useState('');
  const [attachmentFiles,setAttachmentFiles]=useState<FileList|null>(null), [attachmentError,setAttachmentError]=useState(''), [savingAttachments,setSavingAttachments]=useState(false);
  const [comments,setComments]=useState<any[]>([]), [commentsLoaded,setCommentsLoaded]=useState(false), [commentsVisible,setCommentsVisible]=useState(false), [commentsLoading,setCommentsLoading]=useState(false), [commentsError,setCommentsError]=useState('');
  const clean=useMemo(()=>DOMPurify.sanitize(task?.detailHtml || ''),[task?.detailHtml]);
  const load=()=>api(`/tasks/${id}`).then((t)=>{setTask(t); setStatus(t.status); setErr('')}).catch((ex:any)=>setErr(ex.message || 'No se pudo abrir la tarea'));
  useEffect(()=>{setComments([]);setCommentsLoaded(false);setCommentsVisible(false);setCommentsError('');void load()},[id]);
  useEffect(()=>{if(task)setSelectedProjects((task.projects||[]).map(project=>project.name))},[task?.id]);
  if(err) return <article className="detail"><Link to="/" className="back"><ArrowLeft/> Volver</Link><div className="panel error">{err}</div></article>; if(!task) return <div className="panel loading">Cargando tarea...</div>;
  async function change(){await api(`/tasks/${id}/status`,{method:'PATCH',body:JSON.stringify({status,comment:statusComment})}); setStatusComment(''); load()}
  async function loadComments(force=false){setCommentsVisible(true);if(commentsLoaded&&!force)return;setCommentsLoading(true);setCommentsError('');try{const items=await api(`/tasks/${id}/comments`);setComments(items);setCommentsLoaded(true)}catch(ex:any){setCommentsError(ex.message||'No se pudieron cargar los comentarios')}finally{setCommentsLoading(false)}}
  async function addComment(){setCommentError('');const text=comment.replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/gi,' ').trim();if(!text&&!/<img\b/i.test(comment)){setCommentError('Escribe el comentario antes de publicarlo.');return}setSavingComment(true);try{await api(`/tasks/${id}/comments`,{method:'POST',body:JSON.stringify({content:comment})});setComment('');await load();await loadComments(true)}catch(ex:any){setCommentError(ex.message||'No se pudo publicar el comentario')}finally{setSavingComment(false)}}
  async function saveProjects(){if(!selectedProjects.length){setProjectSaveError('Debes seleccionar al menos un proyecto.');setProjectSaveSuccess('');return}setSavingProjects(true);setProjectSaveError('');setProjectSaveSuccess('');try{const updated=await api(`/tasks/${id}`,{method:'PATCH',body:JSON.stringify({projectNames:JSON.stringify(selectedProjects)})});setTask(updated);setSelectedProjects((updated.projects||[]).map((project:ProjectT)=>project.name));setProjectSaveSuccess('Proyectos actualizados.')}catch(ex:any){setProjectSaveError(ex.message||'No se pudieron guardar los proyectos')}finally{setSavingProjects(false)}}
  async function delAtt(att:any){if(confirm('¿Eliminar este archivo?')){await api(`/attachments/${att.id}`,{method:'DELETE'}); load()}}
  async function addAttachments(e:React.FormEvent){e.preventDefault();if(!attachmentFiles?.length)return;const oversized=attachmentSizeError(attachmentFiles);if(oversized){setAttachmentError(`${oversized} supera el límite de 20 MB.`);return}setAttachmentError('');setSavingAttachments(true);const fd=new FormData();Array.from(attachmentFiles).forEach(file=>fd.append('attachments',file));try{const updated=await api(`/tasks/${id}/attachments`,{method:'POST',body:fd});setTask(updated);setAttachmentFiles(null);const input=document.getElementById('task-attachment-files') as HTMLInputElement|null;if(input)input.value=''}catch(ex:any){setAttachmentError(ex.message||'No se pudieron subir los archivos')}finally{setSavingAttachments(false)}}
  async function download(att:any){const res=await fetch(`${API}/attachments/${att.id}/download`,{headers:{Authorization:`Bearer ${token()}`}}); const blob=await res.blob(); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=att.originalName; a.click(); URL.revokeObjectURL(url)}
  async function share(){
    const url=window.location.href;
    // En pantallas tactiles se usa el menu de compartir del sistema.
    if(navigator.share&&window.matchMedia('(pointer: coarse)').matches){
      try{await navigator.share({title:document.title,url});return;}catch(e){if((e as Error).name==='AbortError')return;}
    }
    let copied=false;
    try{await navigator.clipboard.writeText(url);copied=true;}catch{
      const field=document.createElement('textarea'); field.value=url; document.body.appendChild(field); field.select(); copied=document.execCommand('copy'); field.remove();
    }
    if(!copied){window.prompt('Copia el enlace de la tarea',url);return;}
    setShareCopied(true); setTimeout(()=>setShareCopied(false),2500);
  }
  async function deleteTask(){if(!task||!confirm(`¿Eliminar la tarea “${task.title}” y sus comentarios, historial y adjuntos?`))return;try{await api(`/tasks/${task.id}`,{method:'DELETE'});nav('/')}catch(ex:any){setErr(ex.message||'No se pudo eliminar la tarea')}}
  return <article className="detail"><div className="detail-actions"><Link to="/" className="back"><ArrowLeft/> Volver</Link>{currentUser?.role==="admin"&&<button type="button" className="danger-button" onClick={deleteTask}>Eliminar tarea</button>}<button type="button" className="secondary" onClick={share} aria-live="polite"><Share2 size={17}/> {shareCopied?'Enlace copiado':'Compartir'}</button></div><section className="panel"><small>CÓDIGO DE TAREA</small><h2>TT-{String(task.id).padStart(6,'0')}</h2><h1>{normalizeTaskTitle(task.title)}</h1><div className={`chip ${task.status}`}>{statuses.find(s=>s[0]===task.status)?.[1]}</div>{!!task.projects?.length&&<ProjectTags projects={task.projects}/>}</section><section className="panel meta"><div><User/>Creada por <b>{task.createdBy?.name || 'Sin usuario'}</b></div><div><User/>Asignada a <b>{task.assignedTo?.name || 'Sin usuario'}</b></div><div><Calendar/>Creación <b>{new Date(task.createdAt).toLocaleString()}</b></div><div><Calendar/>Actualización <b>{new Date(task.updatedAt).toLocaleString()}</b></div></section><section className="panel project-edit-panel"><div className="project-edit-heading"><div><h3>Proyectos</h3><p>Agrega, busca o quita proyectos de esta tarea. Es obligatorio seleccionar al menos uno.</p></div><button type="button" onClick={saveProjects} disabled={savingProjects||!selectedProjects.length}>{savingProjects?'Guardando…':'Guardar proyectos'}</button></div><ProjectPicker value={selectedProjects} onChange={setSelectedProjects}/>{projectSaveError&&<p className="error">{projectSaveError}</p>}{projectSaveSuccess&&<p className="project-save-success">{projectSaveSuccess}</p>}</section><section className="panel"><h3>Descripción</h3><div className="html" dangerouslySetInnerHTML={{__html:clean}}/></section><section className="panel"><h3>Archivos adjuntos</h3>{task.attachments?.length?task.attachments.map(a=><div className="file" key={a.id}><AttachmentPreview att={a}/><div className="file-info"><Paperclip/> <b>{a.originalName}</b> <small>{Math.round(a.fileSize/1024)} KB</small></div><button type="button" aria-label={`Descargar ${a.originalName}`} onClick={()=>download(a)}><FileDown/></button><button type="button" aria-label={`Eliminar ${a.originalName}`} onClick={()=>delAtt(a)}>×</button></div>):<p className="empty">Sin archivos adjuntos</p>}<form className="attachment-upload" onSubmit={addAttachments}><label htmlFor="task-attachment-files">Agregar archivos</label><input id="task-attachment-files" type="file" accept={ATTACHMENT_ACCEPT} multiple onChange={e=>setAttachmentFiles(e.target.files)}/><small>Hasta 20 MB por archivo. ZIP, RAR, PDF, DOC, DOCX, XLSX, CSV, MD, JSON, TXT e imágenes.</small><button type="submit" disabled={!attachmentFiles?.length||savingAttachments}>{savingAttachments?'Subiendo…':<><Plus size={17}/> Subir adjuntos</>}</button>{attachmentError&&<p className="error">{attachmentError}</p>}</form></section><section className="panel"><h3>Cambiar estado</h3><div className="row"><select value={status} onChange={e=>setStatus(e.target.value as Status)}>{statuses.map(s=><option value={s[0]} key={s[0]}>{s[1]}</option>)}</select><input placeholder="Comentario, obligatorio si bloquea" value={statusComment} onChange={e=>setStatusComment(e.target.value)}/><button onClick={change}>Cambiar</button></div></section><section className="panel"><h3>Historial de estados</h3>{task.history?.length?task.history.map(h=><p key={h.id}><b>{statuses.find(s=>s[0]===h.newStatus)?.[1]}</b> - {h.changedBy?.name || 'Sistema'} <small>{new Date(h.createdAt).toLocaleString()}</small> {h.comment}</p>):<p className="empty">Sin historial</p>}</section><section className="panel comments-panel"><div className="comments-heading"><h3>Comentarios ({task.commentCount||0})</h3><button type="button" className="secondary" onClick={()=>commentsVisible?setCommentsVisible(false):void loadComments()} disabled={commentsLoading}>{commentsLoading?'Cargando comentarios…':commentsVisible?'Ocultar comentarios':'Mostrar comentarios'}</button></div>{commentsError&&<p className="error">{commentsError}</p>}{commentsVisible&&(commentsLoading?<p className="empty">Cargando comentarios…</p>:comments.length?comments.map(c=><article className="comment" key={c.id}><div className="comment-heading"><b>{c.user?.name || 'Usuario'}</b><small>{new Date(c.createdAt).toLocaleString()}</small></div><div className="comment-content html" dangerouslySetInnerHTML={{__html:commentHtml(c.content || '')}}/></article>):<p className="empty">Todavía no hay comentarios.</p>)}<div className="comment-composer"><h4>Agregar comentario</h4><Editor value={comment} onChange={setComment} height={220} placeholder="Escribe tu comentario…"/>{commentError&&<p className="error">{commentError}</p>}<button type="button" onClick={addComment} disabled={savingComment}>{savingComment?'Publicando…':<><MessageCircle size={17}/> Publicar comentario</>}</button></div></section></article>
}

createRoot(document.getElementById('root')!).render(<App/>);
