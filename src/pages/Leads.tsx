import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Topbar, PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { SortTh, type Ordem } from '../components/SortTh';
import { Modal } from '../components/Modal';
import { Icon } from '../components/Icon';
import { LeadsFiltrosPanel } from '../components/LeadsFiltrosPanel';
import { CorretorPicker } from '../components/CorretorPicker';
import { DestinoPicker, type DestinoTransf } from '../components/DestinoPicker';
import { LeadCamposCustom } from '../components/LeadCamposCustom';
import { timeAgo, initials } from '../lib/format';
import { Api } from '../lib/api';
import { FichaLeadModal } from '../components/FichaLeadModal';
import { useApi, ErrorBlock, LoadingBlock } from '../lib/useApi';
import { useToast } from '../lib/toast';
import { useConfirm } from '../lib/confirm';
import { Auth } from '../lib/auth';
import { exportarXlsx } from '../lib/xlsx-simple';

const STATUS_MAP: Record<string, [string, string]> = {
 NOVO: ['neutral', 'Tentando Contato'],
 SDR: ['neutral', 'Tentando Contato'],
 NAO_RESPONDE: ['cancelled', 'Não responde'],
 LISTA_VIP: ['analysis', 'Lista VIP'],
 EM_ATENDIMENTO: ['analysis', 'Em atendimento'],
 QUALIFICANDO: ['analysis', 'Em atendimento'],
 FLUXO: ['analysis', 'Fluxo'],
 PAROU_RESPONDER: ['cancelled', 'Parou de responder'],
 POS_FLUXO: ['analysis', 'Pós Fluxo'],
 VISITA: ['launch', 'Vídeo/Visita'],
 NEGOCIANDO: ['signature', 'Em Negociação'],
 PROPOSTA: ['signature', 'Em Negociação'],
 FECHADO: ['paid', 'Venda'],
 PERDIDO: ['cancelled', 'Perdido'],
};
const STATUSES = ['NOVO', 'NAO_RESPONDE', 'LISTA_VIP', 'EM_ATENDIMENTO', 'FLUXO', 'PAROU_RESPONDER', 'POS_FLUXO', 'VISITA', 'NEGOCIANDO', 'FECHADO', 'PERDIDO'];

// Colunas configuráveis da listagem (a coluna "Nome" é fixa/sempre). O usuário
// liga/desliga cada uma no botão "Configurar visualização" (persiste no navegador).
const COLUNAS_LEAD: { key: string; label: string }[] = [
  { key: 'telefone', label: 'Telefone' },
  { key: 'produto', label: 'Produto (formulário)' },
  { key: 'interesse', label: 'Empreendimento' },
  { key: 'corretor', label: 'Corretor' },
  { key: 'convertido', label: 'Convertido' },
  { key: 'status', label: 'Status' },
  { key: 'entrada', label: 'Entrada' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'email', label: 'E-mail' },
  { key: 'gestor', label: 'Gestor' },
  { key: 'dataCriacao', label: 'Data de criação' },
  { key: 'origem', label: 'Origem' },
  { key: 'campanha', label: 'Campanha' },
];
// Colunas que o servidor sabe ordenar (lista branca em pons-backend routes/leads.js).
const COLS_ORDENAVEIS = new Set(['telefone', 'status', 'entrada', 'email', 'dataCriacao', 'origem', 'campanha']);
const COLS_LEAD_DEFAULT = ['telefone', 'produto', 'interesse', 'corretor', 'convertido', 'status', 'entrada', 'whatsapp'];
const COLS_LEAD_VERSAO = '2'; // subir quando mudar o default pra reaplicar pra quem já tem config salva

// Selo "Novo!" (Vinicius 13/11): o corretor atual ainda não abriu o lead.
function SeloNovo() {
  return <span title="O corretor ainda não abriu este lead" style={{ background: '#F5B800', color: '#3a2a00', fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, lineHeight: '16px', whiteSpace: 'nowrap' }}>Novo!</span>;
}

function celulaLead(key: string, l: any) {
  switch (key) {
    case 'telefone': return <span className="text-xs">{l.telefone || '—'}</span>;
    case 'produto': return <span className="text-xs">{l.produto || '—'}</span>;
    case 'corretor': return l.corretor
      ? <div className="flex gap-2" style={{ alignItems: 'center' }}><div className="avatar avatar--sm">{l.corretor.initials}</div>{l.corretor.nome.split(' ')[0]}</div>
      : <span className="text-xs text-secondary">—</span>;
    case 'convertido': return l.status === 'FECHADO'
      ? <span className="badge badge--success" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}><Icon name="check" size={11} /> Convertido</span>
      : <span className="text-xs text-secondary">—</span>;
    case 'status': { const [k, lab] = STATUS_MAP[l.status] || ['neutral', l.status]; return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span className={`badge badge--${k}`}>{lab}</span>{l.novo && <SeloNovo />}</span>; }
    case 'entrada': return <span className="text-xs">{timeAgo(l.distribuidoEm || l.createdAt)}</span>;
    case 'whatsapp': {
      const digits = String(l.telefone || '').replace(/\D/g, '');
      const podeAbrir = !l.telefoneOculto && digits.length >= 10;
      return podeAbrir
        ? <a className="wa-btn" href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" title="Abrir conversa no WhatsApp" aria-label="WhatsApp"><Icon name="whatsapp" size={17} /></a>
        : <span className="wa-lock" title="Libere o contato pra ver o número"><Icon name="lock" size={14} /></span>;
    }
    case 'email': return <span className="text-xs">{l.email || '—'}</span>;
    case 'gestor': return <span className="text-xs">{l.gestor || l.equipe || '—'}</span>;
    // Para o corretor, lead transferido chega com a data em que ele recebeu (Vini 26/10).
    case 'dataCriacao': { const d = (Auth.user?.role === 'CORRETOR' && l.distribuidoEm) || l.createdAt; return <span className="text-xs">{d ? new Date(d).toLocaleDateString('pt-BR') : '—'}</span>; }
    case 'origem': return <span className="badge badge--neutral">{l.origem}</span>;
    case 'interesse': return <span className="text-xs">{l.interesse || '—'}</span>;
    case 'campanha': return <span className="text-xs">{l.campanha || '—'}</span>;
    default: return null;
  }
}

const PAGE_SIZE = 100;

export default function Leads() {
 const [filterStatus, setFilterStatus] = useState<string[]>([]); // chips e painel: multi-status
 // Painel de filtros (server-side — a busca roda no banco, não na página carregada)
 const [mostrarFiltros, setMostrarFiltros] = useState(false);
 const [filtroOrigem, setFiltroOrigem] = useState<string[]>([]);
 const [filtroEtiqueta, setFiltroEtiqueta] = useState<string[]>([]);
 const [filtroCorretor, setFiltroCorretor] = useState(''); // '' | 'sem' | id do corretor
 // ?base=ID na URL (vindo da tela Bases de Leads) já abre filtrado
 const [searchParams, setSearchParams] = useSearchParams();
 const [filtroEquipe, setFiltroEquipe] = useState<string[]>([]); // ids das equipes
 const [filtroBase, setFiltroBase] = useState<string[]>(() => (searchParams.get('base') ? [String(searchParams.get('base'))] : []));
 // Aplica o ?base=ID sempre que mudar na URL (ex.: atalho "Base Imobiliária" na
 // sidebar clicado com a tela de Leads já aberta — senão o filtro não pegava e
 // mostrava TODOS os leads). Bug 25/08.
 const baseParam = searchParams.get('base');
 useEffect(() => { if (baseParam) setFiltroBase([String(baseParam)]); }, [baseParam]);
 const [filtroCampanha, setFiltroCampanha] = useState<string[]>([]);
 const [filtroFormulario, setFiltroFormulario] = useState<string[]>([]);
 const [filtroEmp, setFiltroEmp] = useState<string[]>([]); // empreendimentos de interesse (Produto)
 const [dataInicial, setDataInicial] = useState('');
 const [dataFinal, setDataFinal] = useState('');
 const [semFollowup, setSemFollowup] = useState(false); // KPI "Sem follow-up"
 const [novosHoje, setNovosHoje] = useState(false); // KPI "Novos hoje"
 const [nuncaAberto, setNuncaAberto] = useState(false); // selo "Novo!": corretor nunca abriu
 const [kpiAtivo, setKpiAtivo] = useState<'' | 'novos' | 'negociacao' | 'semfollowup'>(''); // qual card está selecionado
 const [busca, setBusca] = useState('');
 const [buscaDeb, setBuscaDeb] = useState('');
 const [page, setPage] = useState(1);
 // Ordenação no SERVIDOR (lista paginada): sem ordem = ordem de chegada ao corretor.
 const [ordemLeads, setOrdemLeads] = useState<Ordem>(null);
 const ordenar = (o: Ordem) => { setOrdemLeads(o); setPage(1); };
 const [open, setOpen] = useState(false);
 // ?novo=1 na URL (botão "+ Novo Lead" do Funil) já abre o cadastro.
 const novoParam = searchParams.get('novo');
 useEffect(() => { if (novoParam === '1') setOpen(true); }, [novoParam]);
 // Fecha o cadastro e tira o ?novo da URL (senão reabre ao atualizar a página). Mantém o ?base.
 const fecharNovo = () => {
 setOpen(false);
 if (searchParams.get('novo')) {
 const p = new URLSearchParams(searchParams);
 p.delete('novo');
 setSearchParams(p, { replace: true });
 }
 };
 // Trava do envio: evita lead duplicado por duplo clique com a API lenta.
 const [salvando, setSalvando] = useState(false);
 const salvandoRef = useRef(false);
 const [campoLead, setCampoLead] = useState<any>(null);
 // Colunas visíveis (config do usuário, salva no navegador) + dropdown "Configurar visualização".
 const [colsVis, setColsVis] = useState<Set<string>>(() => {
 try { if (localStorage.getItem('leads.colunas.v') === COLS_LEAD_VERSAO) { const s = localStorage.getItem('leads.colunas'); if (s) return new Set(JSON.parse(s)); } } catch { /* ignore */ }
 return new Set(COLS_LEAD_DEFAULT);
 });
 const [configVisOpen, setConfigVisOpen] = useState(false);
 useEffect(() => { try { localStorage.setItem('leads.colunas', JSON.stringify([...colsVis])); localStorage.setItem('leads.colunas.v', COLS_LEAD_VERSAO); } catch { /* ignore */ } }, [colsVis]);
 const toggleCol = (k: string) => setColsVis((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
 const colunasAtivas = COLUNAS_LEAD.filter((c) => colsVis.has(c.key));

 // Busca com debounce (não bater na API a cada tecla)
 useEffect(() => {
 const t = setTimeout(() => { setBuscaDeb(busca.trim()); setPage(1); }, 400);
 return () => clearTimeout(t);
 }, [busca]);

 const params: any = { page, limit: PAGE_SIZE };
 if (ordemLeads) { params.ordem = ordemLeads.col; params.dir = ordemLeads.dir; }
 if (filterStatus.length) params.status = filterStatus.join(',');
 if (filtroOrigem.length) params.origem = filtroOrigem.join(',');
 if (filtroEtiqueta.length) params.classificacao = filtroEtiqueta.join(',');
 if (filtroCampanha.length) params.campanha = filtroCampanha.join(',');
 if (filtroFormulario.length) params.formulario = filtroFormulario.join(',');
 if (filtroEmp.length) params.empreendimentoId = filtroEmp.join(',');
 if (filtroCorretor === 'sem') params.semCorretor = 'true';
 else if (filtroCorretor) params.corretorId = filtroCorretor;
 if (filtroEquipe.length) params.equipeId = filtroEquipe.join(',');
 if (filtroBase.length) params.baseId = filtroBase.join(',');
 if (dataInicial) params.dataInicial = dataInicial;
 if (dataFinal) params.dataFinal = dataFinal;
 if (semFollowup) params.semFollowup = 'true';
 if (novosHoje) params.novosHoje = 'true';
 if (nuncaAberto) params.nuncaAberto = 'true';
 if (buscaDeb) params.q = buscaDeb;
 const paramsKey = JSON.stringify(params);

 const { data: resp, loading: lLoad, error: lErr, reload } = useApi<{ total: number; leads: any[] }>(() => Api.leadsPaginado(params), [paramsKey]);
 const { data: stats, reload: reloadStats } = useApi<any>(() => Api.leadStats(filtroBase.length ? { baseId: filtroBase.join(',') } : {}), [filtroBase.join(',')]);
 const { data: empreendimentos } = useApi<any[]>(() => Api.empreendimentos());
 const { data: corretores } = useApi<any[]>(() => Api.corretores());
 const { data: equipesFiltro } = useApi<any[]>(() => Api.equipes());
 // Auditoria 22/12 (PONS-10): só quem gerencia filas pede a lista (o resto levava 403 a cada abertura).
 const podeVerFilas = ['CEO', 'DIRETOR_COMERCIAL', 'MARKETING', 'GERENTE_EQUIPE', 'SOCIO_UNIDADE', 'GESTOR'].includes(Auth.user?.role || '');
 const { data: filas } = useApi<any[]>(() => (podeVerFilas ? Api.roletas().catch(() => [] as any) : Promise.resolve([] as any[])));
 const { data: bases } = useApi<any[]>(() => Api.basesLead().catch(() => [] as any));
 const { data: bolsoesNomeados } = useApi<any[]>(() => Api.bolsoes().catch(() => [] as any));
 const { data: opcoes } = useApi<{ origens: string[]; campanhas: string[]; formularios?: string[] }>(() => Api.leadFiltrosOpcoes());
 const toast = useToast();
 const confirm = useConfirm();

 // ── Seleção em massa (checkboxes) — mesma mecânica da Distribuição/bolsão,
 // replicada aqui de propósito: com os filtros novos dá pra filtrar e
 // transferir/arquivar direto da listagem. ──────────────────────────────
 const role = Auth.user?.role || '';
 const podeTransferir = ['CEO', 'DIRETOR_COMERCIAL', 'MARKETING', 'GERENTE_EQUIPE'].includes(role);
 const podeArquivar = ['CEO', 'DIRETOR_COMERCIAL', 'MARKETING'].includes(role);
 const [sel, setSel] = useState<Set<number>>(new Set());
 const [alvoTransf, setAlvoTransf] = useState<DestinoTransf | null>(null);
 const [transferindo, setTransferindo] = useState(false);
 const [telefoneVisivel, setTelefoneVisivel] = useState(false); // mostrar telefone pro corretor ao transferir
 const [arquivando, setArquivando] = useState(false);
 const toggleSel = (id: number) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
 // Limpa a seleção quando filtro/página muda (evita id selecionado fora da tela)
 useEffect(() => { setSel(new Set()); }, [paramsKey]);

 const transferirSelecionados = async () => {
 if (!sel.size || !alvoTransf) return;
 setTransferindo(true);
 try {
 const r = await Api.leadsTransferirDestino([...sel], alvoTransf, telefoneVisivel);
 toast.success(`${r.transferidos} lead(s) transferido(s) para ${r.corretor}.`);
 setSel(new Set()); setAlvoTransf(null); setTelefoneVisivel(false);
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 } finally {
 setTransferindo(false);
 }
 };
 const arquivarSelecionados = async () => {
 if (!sel.size) return;
 const ok = await confirm({ title: `Arquivar ${sel.size} lead(s)?`, message: 'Eles somem das telas (útil pra duplicatas/testes), mas ficam preservados no banco.', tone: 'danger' });
 if (!ok) return;
 setArquivando(true);
 try {
 const r = await Api.leadsArquivar([...sel]);
 toast.success(`${r.arquivados} lead(s) arquivado(s).`);
 setSel(new Set());
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 } finally {
 setArquivando(false);
 }
 };
 const [liberandoTel, setLiberandoTel] = useState(false);
 const [exportando, setExportando] = useState(false); // antes dos return: hook depois de return quebrava a tela (React #310)
 const liberarTelefoneSelecionados = async () => {
 if (!sel.size) return;
 setLiberandoTel(true);
 try {
 const r = await Api.leadsLiberarTelefone([...sel]);
 toast.success(`Telefone liberado em ${r.liberados} lead(s).`);
 setSel(new Set());
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 } finally {
 setLiberandoTel(false);
 }
 };

 if (lLoad && !resp) return <LeadsShell onNew={() => setOpen(true)}><LoadingBlock /></LeadsShell>;
 if (lErr && !resp) return <LeadsShell onNew={() => setOpen(true)}><ErrorBlock error={lErr} label="Erro ao carregar leads" /></LeadsShell>;
 if (!resp) return null;

 const leads = resp.leads || [];
 const total = resp.total ?? leads.length;
 const filtered = leads;
 const temFiltro = !!(filtroOrigem.length || filtroCorretor || filtroEquipe.length || filtroCampanha.length || filtroFormulario.length || filtroEmp.length || filtroBase.length || dataInicial || dataFinal || buscaDeb || filterStatus.length || semFollowup || novosHoje || nuncaAberto);
 // Exportar em Excel (Vinicius 14/11): os leads do filtro atual, só os que o usuário pode ver.
 const exportarLeads = async () => {
 if (exportando) return;
 setExportando(true);
 try {
 const { page: _p, limit: _l, ...filtros } = params;
 const r: any = await Api.leadsPaginado({ ...filtros, exportar: '1' });
 const lista: any[] = r?.leads || [];
 if (!lista.length) { toast.error('Nenhum lead para exportar com esses filtros.'); return; }
 const ehCorretor = Auth.user?.role === 'CORRETOR';
 const dt = (d: any) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
 const cab = ['Nome', 'Telefone', 'E-mail', 'Cidade', 'Produto (formulário)', 'Empreendimento', 'Status', 'Corretor', 'Equipe', 'Gestor', 'Entrada', 'Última interação', 'Observação do corretor', ...(ehCorretor ? [] : ['Origem', 'Campanha'])];
 const linhas = lista.map((l) => [
 l.nome, l.telefone || '', l.email || '', l.cidade || '', l.produto || '', l.interesse || '',
 STATUS_MAP[l.status]?.[1] || l.status, l.corretor?.nome || '', l.equipe || '', l.gestor || '',
 dt(l.distribuidoEm || l.createdAt), dt(l.ultimaInteracao), l.observacaoCorretor || '',
 ...(ehCorretor ? [] : [l.origem || '', l.campanha || '']),
 ]);
 const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
 exportarXlsx(`leads-${hoje}.xlsx`, cab, linhas, 'Leads');
 const ocultos = lista.filter((l) => l.telefoneOculto).length;
 toast.success(`${lista.length.toLocaleString('pt-BR')} leads exportados.` + (ocultos ? ` ${ocultos} com telefone oculto (contato ainda não liberado).` : '') + (lista.length >= 20000 ? ' Limite de 20 mil por arquivo: use os filtros para dividir.' : ''));
 } catch (e: any) {
 toast.error(e?.message || 'Não foi possível exportar agora.');
 } finally { setExportando(false); }
 };
 const limparFiltros = () => {
 setFilterStatus([]); setFiltroOrigem([]); setFiltroCorretor(''); setFiltroEquipe([]); setFiltroCampanha([]); setFiltroFormulario([]);
 setFiltroEmp([]); setFiltroBase([]); setDataInicial(''); setDataFinal(''); setSemFollowup(false); setNovosHoje(false); setNuncaAberto(false); setKpiAtivo(''); setBusca(''); setBuscaDeb(''); setPage(1);
 };
 // Clicar num KPI (card) aplica o filtro correspondente. Toggle: clicar de novo limpa.
 const NEGOCIACAO_STATUS = ['NEGOCIANDO', 'PROPOSTA', 'EM_ATENDIMENTO', 'FLUXO', 'POS_FLUXO', 'VISITA'];
 const aplicarKpi = (kpi: 'novos' | 'negociacao' | 'semfollowup') => {
 // sempre zera os filtros que os KPIs controlam, pra não somar/conflitar
 setFilterStatus([]); setDataInicial(''); setDataFinal(''); setSemFollowup(false); setNovosHoje(false); setPage(1);
 if (kpiAtivo === kpi) { setKpiAtivo(''); return; } // toggle off
 setKpiAtivo(kpi);
 if (kpi === 'novos') setNovosHoje(true);
 else if (kpi === 'negociacao') setFilterStatus(NEGOCIACAO_STATUS);
 else if (kpi === 'semfollowup') setSemFollowup(true);
 };
 // troca de filtro sempre volta pra página 1
 const aoFiltrar = (setter: (v: any) => void) => (v: any) => { setter(v); setPage(1); };

 const submit = async (e: React.FormEvent<HTMLFormElement>) => {
 e.preventDefault();
 if (salvandoRef.current) return;
 const fd = new FormData(e.currentTarget);
 // Telefone: se preenchido, tem que ser número de verdade (>=8 dígitos).
 // Evita digitar o nome no campo telefone (bug antigo do cadastro manual).
 const telRaw = fd.get('telefone') ? String(fd.get('telefone')) : '';
 if (telRaw && telRaw.replace(/\D/g, '').length < 8) {
 toast.error('Telefone inválido — informe um número com DDD (ex.: 47 99999-9999).');
 return;
 }
 salvandoRef.current = true;
 setSalvando(true);
 try {
 const r = await Api.leadCreate({
 nome: String(fd.get('nome') || ''),
 email: fd.get('email') ? String(fd.get('email')) : undefined,
 telefone: fd.get('telefone') ? String(fd.get('telefone')) : undefined,
 origem: String(fd.get('origem') || 'MANUAL'),
 status: String(fd.get('status') || 'NOVO'),
 vip: fd.get('vip') === 'true',
 empreendimentoInteresseId: fd.get('empreendimentoInteresseId')
 ? Number(fd.get('empreendimentoInteresseId'))
 : undefined,
 });
 if (r?.jaExistia) {
 toast.info(`Você já tem este telefone no lead "${r.nome}" — nenhum lead novo foi criado.`, 8000);
 } else if (Array.isArray(r?.duplicadoDe) && r.duplicadoDe.length) {
 // Lead manual pode duplicar (04/11): cria e só avisa onde mais o telefone está.
 toast.success(`Lead criado. Este telefone também está em: ${r.duplicadoDe.map((x: any) => x.nome).join(', ')}.`, 8000);
 } else {
 toast.success('Lead criado com sucesso');
 }
 fecharNovo();
 reload();
 reloadStats();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha ao criar'));
 } finally {
 salvandoRef.current = false;
 setSalvando(false);
 }
 };

 return (
 <>
 <Topbar
 title="Leads"
 right={
 <button className="btn btn--primary btn--sm" onClick={() => setOpen(true)}>
 + Novo Lead
 </button>
 }
 />

 <div className="main__content">
 <PageHeader
 breadcrumb="Comercial · Leads"
 title={temFiltro ? `${total.toLocaleString('pt-BR')} leads no filtro` : `${stats?.total ?? leads.length} leads no sistema`}
 subtitle={`${stats?.novosHoje ?? 0} novos hoje · ${stats?.qualificados ?? 0} em negociação · ${stats?.semFollowup ?? 0} sem follow-up há +3 dias`}
 />

 <div className="kpi-grid">
 <KpiSimple color="blue" label="Novos hoje" value={stats?.novosHoje ?? 0} onClick={() => aplicarKpi('novos')} active={kpiAtivo === 'novos'} />
 <KpiSimple color="green" label="Em negociação" value={stats?.qualificados ?? 0} onClick={() => aplicarKpi('negociacao')} active={kpiAtivo === 'negociacao'} />
 <KpiSimple color="amber" label="Sem follow-up" value={stats?.semFollowup ?? 0} atencao={(stats?.semFollowup ?? 0) > 0} onClick={() => aplicarKpi('semfollowup')} active={kpiAtivo === 'semfollowup'} />
 <KpiSimple color="navy" label={temFiltro ? 'Total no filtro' : 'Total no funil'} value={temFiltro ? total : (stats?.total ?? leads.length)} onClick={() => { setKpiAtivo(''); setFilterStatus([]); setSemFollowup(false); setNovosHoje(false); setDataInicial(''); setDataFinal(''); setPage(1); }} />
 </div>

 <div className="filter-bar">
 <span
 className={'filter-chip ' + (!filterStatus.length ? 'filter-chip--active' : '')}
 onClick={() => { setFilterStatus([]); setPage(1); }}
 >
 Todos
 </span>
 <span
 className={'filter-chip ' + (nuncaAberto ? 'filter-chip--active' : '')}
 onClick={() => { setNuncaAberto((v) => !v); setPage(1); }}
 title="Leads que o corretor ainda não abriu (selo Novo!)"
 >
 Nunca abertos
 </span>
 {STATUSES.map((s) => (
 <span
 key={s}
 className={'filter-chip ' + (filterStatus.includes(s) ? 'filter-chip--active' : '')}
 onClick={() => { setFilterStatus((cur) => cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]); setPage(1); }}
 title="Clique pra marcar/desmarcar (pode combinar vários)"
 >
 {STATUS_MAP[s]?.[1] || s}
 </span>
 ))}
 <input className="field__input leads-filtros__busca" placeholder="Pesquisar nome/telefone…" value={busca} onChange={(e) => setBusca(e.target.value)} />
 <button className="btn btn--sm btn--secondary" onClick={exportarLeads} disabled={exportando} title="Baixa em Excel os leads do filtro atual">
 <Icon name="sheet" size={13} /> {exportando ? 'Exportando…' : 'Exportar Excel'}
 </button>
 <button className={'btn btn--sm ' + (mostrarFiltros ? 'btn--primary' : 'btn--secondary')} onClick={() => setMostrarFiltros((v) => !v)}>
 <Icon name="settings" size={13} /> {mostrarFiltros ? 'Fechar Filtros' : 'Filtros'}
 </button>
 </div>

 {mostrarFiltros && (
 <LeadsFiltrosPanel
 v={{ dataInicial, dataFinal, origem: filtroOrigem, status: filterStatus, classificacao: filtroEtiqueta, campanha: filtroCampanha, formulario: filtroFormulario, empreendimentoId: filtroEmp, corretorId: filtroCorretor, equipeId: filtroEquipe, baseId: filtroBase }}
 onAplicar={(f) => {
 setDataInicial(f.dataInicial);
 setDataFinal(f.dataFinal);
 setFiltroOrigem(f.origem);
 setFilterStatus(f.status);
 setFiltroEtiqueta(f.classificacao);
 setFiltroCampanha(f.campanha);
 setFiltroFormulario(f.formulario);
 setFiltroEmp(f.empreendimentoId);
 setFiltroCorretor(f.corretorId);
 setFiltroEquipe(f.equipeId);
 setFiltroBase(f.baseId);
 setPage(1);
 }}
 statuses={STATUSES.map((k) => ({ key: k, label: STATUS_MAP[k]?.[1] || k }))}
 opcoes={opcoes}
 corretores={corretores}
 empreendimentos={empreendimentos}
 equipes={equipesFiltro}
 bases={bases}
 />
 )}

 <div className="text-xs text-secondary" style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
 <span>Mostrando <strong>{leads.length ? (page - 1) * PAGE_SIZE + 1 : 0}–{(page - 1) * PAGE_SIZE + leads.length}</strong> de <strong>{total.toLocaleString('pt-BR')}</strong></span>
 {temFiltro && (
 <span style={{ cursor: 'pointer', textDecoration: 'underline' }} onClick={limparFiltros}>limpar filtros</span>
 )}
 <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
 <button className="btn btn--ghost btn--sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Anterior</button>
 <button className="btn btn--ghost btn--sm" disabled={page * PAGE_SIZE >= total} onClick={() => setPage((p) => p + 1)}>Próxima →</button>
 </span>
 </div>

 {/* Barra de ação em massa — aparece com leads selecionados (igual à da Distribuição) */}
 {podeTransferir && sel.size > 0 && (
 <div className="flex" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10, padding: '10px 12px', background: 'var(--bg-elevated)', border: '1px solid var(--pons-cyan)', borderRadius: 10 }}>
 <strong style={{ fontSize: 14 }}>{sel.size} selecionado(s)</strong>
 <button className="btn btn--ghost btn--sm" onClick={() => setSel(new Set())}>Limpar seleção</button>
 {podeArquivar && (
 <button className="btn btn--ghost btn--sm" style={{ color: 'var(--color-danger, #e5484d)' }} onClick={arquivarSelecionados} disabled={arquivando}>{arquivando ? 'Arquivando…' : 'Arquivar'}</button>
 )}
 <button className="btn btn--ghost btn--sm" onClick={liberarTelefoneSelecionados} disabled={liberandoTel} title="Libera o número dos leads selecionados pros corretores — sem precisar transferir de novo."><Icon name="phone" size={12} /> {liberandoTel ? 'Liberando…' : 'Liberar telefone'}</button>
 <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }} title="Por padrão o telefone fica oculto (corretor fala pelo template). Marque pra liberar o número.">
 <input type="checkbox" checked={telefoneVisivel} onChange={(e) => setTelefoneVisivel(e.target.checked)} />
 <span className="text-xs text-secondary">Mostrar telefone</span>
 </label>
 <span className="text-xs text-secondary">Transferir para:</span>
 <DestinoPicker corretores={corretores} equipes={equipesFiltro} filas={filas} bases={bases} bolsoes={bolsoesNomeados} value={alvoTransf} onChange={setAlvoTransf} />
 <button className="btn btn--primary btn--sm" onClick={transferirSelecionados} disabled={!alvoTransf || transferindo}>
 {transferindo ? 'Transferindo…' : `Transferir ${sel.size}`}
 </button>
 </div>
 )}

 <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8, position: 'relative' }}>
 <button className="btn btn--secondary btn--sm" onClick={() => setConfigVisOpen((o) => !o)} title="Escolher quais colunas aparecem na tela">
 <Icon name="settings" size={14} /> Configurar visualização
 </button>
 {configVisOpen && (
 <>
 <div style={{ position: 'fixed', inset: 0, zIndex: 19 }} onClick={() => setConfigVisOpen(false)} />
 <div style={{ position: 'absolute', top: '100%', right: 0, zIndex: 30, marginTop: 4, background: 'var(--bg-card)', border: '1px solid var(--border-light)', borderRadius: 10, padding: 12, minWidth: 240, boxShadow: '0 8px 24px rgba(0,0,0,0.4)' }}>
 <div className="font-semibold" style={{ marginBottom: 8, fontSize: 13 }}>Colunas na tela</div>
 <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, opacity: 0.55, marginBottom: 6 }}><Icon name="lock" size={11} /> Nome (sempre visível)</div>
 <div style={{ maxHeight: 320, overflowY: 'auto' }}>
 {COLUNAS_LEAD.map((c) => (
 <label key={c.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', cursor: 'pointer', fontSize: 13 }}>
 <input type="checkbox" checked={colsVis.has(c.key)} onChange={() => toggleCol(c.key)} />
 {c.label}
 </label>
 ))}
 </div>
 </div>
 </>
 )}
 </div>
 <div className="card fade-in" style={{ padding: 0, overflowX: 'auto' }}>
 <table className="table row-hover">
 <thead>
 <tr>
 {podeTransferir && (
 <th style={{ width: 34 }}>
 <input type="checkbox" checked={sel.size >= filtered.length && filtered.length > 0} onChange={() => setSel((s) => s.size >= filtered.length ? new Set() : new Set(filtered.map((l: any) => l.id)))} title="Selecionar todos os da página" />
 </th>
 )}
 <SortTh label="Nome" col="nome" ordem={ordemLeads} onOrdenar={ordenar} />
 {colunasAtivas.map((c) => (COLS_ORDENAVEIS.has(c.key)
 ? <SortTh key={c.key} label={c.label} col={c.key} ordem={ordemLeads} onOrdenar={ordenar} />
 : <th key={c.key}>{c.label}</th>))}
 </tr>
 </thead>
 <tbody>
 {filtered.length === 0 ? (
 <tr>
 <td colSpan={(podeTransferir ? 1 : 0) + 1 + colunasAtivas.length} >
 <EmptyState size="sm" icon="users" title="Nenhum lead" description="Nada encontrado com os filtros atuais." />
 </td>
 </tr>
 ) : (
 filtered.map((l) => {
 return (
 <tr key={l.id} style={sel.has(l.id) ? { background: 'var(--bg-elevated)' } : undefined}>
 {podeTransferir && (
 <td><input type="checkbox" checked={sel.has(l.id)} onChange={() => toggleSel(l.id)} /></td>
 )}
 <td>
 <div className="flex gap-3" style={{ alignItems: 'center' }}>
 <div className="avatar avatar--sm">{initials(l.nome)}</div>
 <div>
 <div className="font-semibold" style={{ cursor: 'pointer' }} onClick={() => setCampoLead(l)} title="Ver campos personalizados">
 {l.nome}{' '}
 {l.vip && (
 <span className="badge badge--launch" style={{ fontSize: 10, padding: '2px 6px' }}>
 VIP
 </span>
 )}
 </div>
 <div className="text-xs text-secondary">{l.telefone || l.email || '—'}</div>
 {l.campanha && (
 <div className="text-xs" style={{ color: 'var(--pons-blue)', marginTop: 2 }} title={l.campanha}>
 <Icon name="megafone" size={11} /> {l.campanha}
 </div>
 )}
 </div>
 </div>
 </td>
 {colunasAtivas.map((c) => <td key={c.key}>{celulaLead(c.key, l)}</td>)}
 </tr>
 );
 })
 )}
 </tbody>
 </table>
 </div>
 </div>

 <Modal
 open={open}
 onClose={fecharNovo}
 title="Novo Lead"
 subtitle="Cadastre um lead manualmente — entrará no funil imediatamente"
 >
 <form id="form-lead" onSubmit={submit}>
 <div className="form-grid">
 <div className="field field--span-2">
 <label htmlFor="lead-nome" className="field__label">Nome <span className="field__required">*</span></label>
 <input id="lead-nome" name="nome" className="field__input" required />
 </div>
 <div className="field">
 <label htmlFor="lead-email" className="field__label">E-mail</label>
 <input id="lead-email" name="email" type="email" className="field__input" />
 </div>
 <div className="field">
 <label htmlFor="lead-telefone" className="field__label">Telefone</label>
 <input id="lead-telefone" name="telefone" type="tel" inputMode="tel" className="field__input" placeholder="(48) 99999-0000" />
 </div>
 <div className="field">
 <label htmlFor="lead-origem" className="field__label">Origem</label>
 <select id="lead-origem" name="origem" className="field__select" defaultValue="MANUAL">
 <option value="META_ADS">Meta Ads</option>
 <option value="INSTAGRAM">Instagram</option>
 <option value="GOOGLE">Google</option>
 <option value="INDICACAO">Indicação</option>
 <option value="SITE">Site</option>
 <option value="MANUAL">Manual</option>
 </select>
 </div>
 <div className="field">
 <label htmlFor="lead-status" className="field__label">Status</label>
 <select id="lead-status" name="status" className="field__select" defaultValue="NOVO">
 <option value="NOVO">Tentando Contato</option>
 <option value="EM_ATENDIMENTO">Em atendimento</option>
 <option value="NEGOCIANDO">Em Negociação</option>
 </select>
 </div>
 <div className="field">
 <label htmlFor="lead-empreendimento" className="field__label">Empreendimento de interesse</label>
 <select id="lead-empreendimento" name="empreendimentoInteresseId" className="field__select" defaultValue="">
 <option value="">—</option>
 {(empreendimentos || []).map((e: any) => (
 <option key={e.id} value={e.id}>{e.nome}</option>
 ))}
 </select>
 </div>
 <div className="field">
 <label htmlFor="lead-vip" className="field__label">VIP?</label>
 <select id="lead-vip" name="vip" className="field__select" defaultValue="false">
 <option value="false">Não</option>
 <option value="true">Sim</option>
 </select>
 </div>
 </div>
 <div className="flex gap-2" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
 <button type="button" className="btn btn--secondary" onClick={fecharNovo}>
 Cancelar
 </button>
 <button type="submit" className="btn btn--primary" disabled={salvando}>{salvando ? 'Criando...' : 'Criar Lead'}</button>
 </div>
 </form>
 </Modal>

 {campoLead && <FichaLeadModal leadId={campoLead.id} onClose={() => setCampoLead(null)} />}
 </>
 );
}

function LeadsShell({ children, onNew }: { children: React.ReactNode; onNew?: () => void }) {
 return (
 <>
 <Topbar
 title="Leads"
 right={
 <button className="btn btn--primary btn--sm" onClick={onNew}>
 + Novo Lead
 </button>
 }
 />
 <div className="main__content">
 <PageHeader breadcrumb="Comercial · Leads" title="Leads" />
 {children}
 </div>
 </>
 );
}

function KpiSimple({ color, label, value, onClick, active, atencao }: { color: string; label: string; value: number; onClick?: () => void; active?: boolean; atencao?: boolean }) {
 return (
 <div
 className={'kpi' + (atencao ? ' kpi--atencao' : '')}
 onClick={onClick}
 style={onClick ? { cursor: 'pointer', outline: active ? '2px solid var(--pons-blue)' : undefined, outlineOffset: -2, borderRadius: 10 } : undefined}
 title={onClick ? (active ? 'Clique pra limpar o filtro' : `Filtrar por "${label}"`) : undefined}
 >
 <div className={`kpi__icon kpi__icon--${color}`}>
 <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
 <circle cx="12" cy="12" r="10" />
 </svg>
 </div>
 <div className="kpi__label">{label}{onClick && active ? ' ·  ✕' : ''}</div>
 <div className="kpi__value">{value}</div>
 </div>
 );
}
