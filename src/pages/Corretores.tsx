import { useState } from 'react';
import { CampoData } from '../components/CampoData';

import { Topbar, PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { formatCurrencyShort, formatDate } from '../lib/format';
import { Icon } from '../components/Icon';
import { Api } from '../lib/api';
import { useApi, ErrorBlock, LoadingBlock } from '../lib/useApi';
import { useToast } from '../lib/toast';
import { useConfirm } from '../lib/confirm';
import { MultiFiltro } from '../components/MultiFiltro';
import { Auth } from '../lib/auth';
import { DestinoPicker, type DestinoTransf } from '../components/DestinoPicker';
import { FichaLeadModal } from '../components/FichaLeadModal';
import { TrajetoTransferencias } from '../components/TrajetoTransferencias';

export default function Corretores() {
 // Gestor (líder de equipe) cadastra corretor SÓ nas equipes que lidera — a lista
 // de equipes já vem escopada do backend; aqui a UI força a escolha da equipe.
 const isGestor = Auth.user?.role === 'GERENTE_EQUIPE';
 const [search, setSearch] = useState('');
 const [filtroEquipe, setFiltroEquipe] = useState<string[]>([]); // nomes das equipes (multi)
 const [filtroStatus, setFiltroStatus] = useState<string | null>('ATIVO'); // padrão: só ativos na lista
 const [open, setOpen] = useState(false);
 const [painelId, setPainelId] = useState<number | null>(null);
 const [leadsDe, setLeadsDe] = useState<any | null>(null);
 const [scoreDe, setScoreDe] = useState<any | null>(null);
 const [senhaDe, setSenhaDe] = useState<any | null>(null); // corretor cuja senha o gestor/admin vai trocar
 const [ordenar, setOrdenar] = useState('leads_desc');
 // Gestor troca senha só da equipe que comanda; CEO/Diretor de qualquer um (backend escopa).
 const podeTrocarSenha = ['CEO', 'DIRETOR_COMERCIAL', 'GERENTE_EQUIPE', 'SOCIO_UNIDADE'].includes(Auth.user?.role || '');
 const { data: corretores, loading, error, reload } = useApi<any[]>(() => Api.corretores());
 const { data: equipes } = useApi<any[]>(() => Api.equipes());
 const toast = useToast();
 // Reunião 19/10: o marketing (Vini) bloqueia o envio de WhatsApp pela API oficial
 // de quem não deve consumir o saldo. Bloqueado = o corretor não envia nada pelo sistema.
 const podeBloquearWa = ['CEO', 'DIRETOR_COMERCIAL', 'MARKETING', 'GESTOR_TRAFEGO', 'GESTOR_MARKETING', 'ASSESSORA_MARKETING'].includes(Auth.user?.role || '');
 const [trocandoWa, setTrocandoWa] = useState<number | null>(null);
 const trocarWa = async (c: any) => {
 const bloquear = !c.envioWhatsappBloqueado;
 setTrocandoWa(c.id);
 try {
 await Api.corretoresEnvioWhatsapp([c.id], bloquear);
 toast.success(bloquear ? `${c.nome}: envio de WhatsApp bloqueado.` : `${c.nome}: envio de WhatsApp liberado.`);
 reload();
 } catch (e: any) {
 toast.error('Erro: ' + (e.message || 'falha'));
 } finally {
 setTrocandoWa(null);
 }
 };
 const confirm = useConfirm();
 const exportarCadastrosApp = async () => {
   try { await Api.corretoresAutoCadastroExport(); }
   catch { toast.error('Não foi possível gerar o Excel dos cadastros.'); }
 };

 const submit = async (e: React.FormEvent<HTMLFormElement>) => {
 e.preventDefault();
 const fd = new FormData(e.currentTarget);
 const passwordInput = String(fd.get('password') || '').trim();
 try {
 const r: any = await Api.corretorCreate({
 name: String(fd.get('name') || ''),
 email: String(fd.get('email') || ''),
 // Só envia password se o admin digitou — backend gera senha aleatória se vazio
 ...(passwordInput ? { password: passwordInput } : {}),
 phone: fd.get('phone') ? String(fd.get('phone')) : undefined,
 creci: fd.get('creci') ? String(fd.get('creci')) : undefined,
 equipeId: fd.get('equipeId') ? Number(fd.get('equipeId')) : null,
 status: String(fd.get('status') || 'ATIVO'),
 metaMensal: Number(fd.get('metaMensal')) || 2_000_000,
 banco: fd.get('banco') ? String(fd.get('banco')) : undefined,
 pixKey: fd.get('pixKey') ? String(fd.get('pixKey')) : undefined,
 ...(fd.get('dataAdmissao') ? { dataAdmissao: String(fd.get('dataAdmissao')) } : {}),
 ...(fd.get('percentualComissaoAtual') ? { percentualComissaoAtual: Number(fd.get('percentualComissaoAtual')) } : {}),
 });
 if (r?.senhaTemporaria) {
 toast.success(`Corretor cadastrado. Senha temporária: ${r.senhaTemporaria}`, 12000);
 } else {
 toast.success('Corretor cadastrado');
 }
 setOpen(false);
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 }
 };

 const desativar = async (id: number) => {
 const ok = await confirm({
 title: 'Desativar corretor?',
 message: 'O corretor perderá acesso ao sistema imediatamente. Ele não poderá fazer login nem receber novos leads.',
 confirmText: 'Desativar',
 tone: 'danger',
 });
 if (!ok) return;
 try {
 await Api.corretorDesativar(id);
 toast.success('Corretor desativado');
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 }
 };

 const reativar = async (id: number) => {
 const ok = await confirm({
 title: 'Reativar corretor?',
 message: 'O corretor volta a ter acesso. Leads de BM pessoal que haviam sido arquivados retornam para ele.',
 confirmText: 'Reativar',
 });
 if (!ok) return;
 try {
 await Api.corretorReativar(id);
 toast.success('Corretor reativado');
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 }
 };

 if (loading) return <Shell onNew={() => setOpen(true)}><LoadingBlock /></Shell>;
 if (error) return <Shell onNew={() => setOpen(true)}><ErrorBlock error={error} /></Shell>;
 if (!corretores) return null;
 const eqs = equipes || [];

 // Ativo = cadastro ATIVO e acesso liberado (13/11: Leonardo com acesso desligado seguia em "ativos").
 const ehAtivo = (c: any) => (c.status === 'ATIVO' || c.ativo) && c.userActive !== false;
 const ativos = corretores.filter(ehAtivo).length;

 const ts = (d: any) => (d ? new Date(d).getTime() : 0);
 const sortFns: Record<string, (a: any, b: any) => number> = {
 leads_desc: (a, b) => (b.leadsCount ?? 0) - (a.leadsCount ?? 0),
 leads_asc: (a, b) => (a.leadsCount ?? 0) - (b.leadsCount ?? 0),
 nome_asc: (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'),
 nome_desc: (a, b) => (b.nome || '').localeCompare(a.nome || '', 'pt-BR'),
 entrada_desc: (a, b) => ts(b.dataAdmissao) - ts(a.dataAdmissao),
 entrada_asc: (a, b) => ts(a.dataAdmissao) - ts(b.dataAdmissao),
 };
 const filtered = corretores
 .filter((c: any) => !filtroEquipe.length || filtroEquipe.includes(c.equipe?.nome || c.equipe))
 .filter((c: any) => !filtroStatus || (filtroStatus === 'ATIVO' ? ehAtivo(c) : !ehAtivo(c)))
 .filter((c: any) => {
 if (!search.trim()) return true;
 // Busca ampla: nome, CRECI, e-mail, telefone (só dígitos) e equipe
 const q = search.trim().toLowerCase();
 const dig = q.replace(/\D/g, '');
 return (c.nome || '').toLowerCase().includes(q)
 || (c.creci || '').toLowerCase().includes(q)
 || (c.email || c.user?.email || '').toLowerCase().includes(q)
 || (c.equipe?.nome || '').toLowerCase().includes(q)
 || (dig.length >= 4 && String(c.phone || '').replace(/\D/g, '').includes(dig));
 })
 .sort(sortFns[ordenar] || sortFns.leads_desc);

 return (
 <>
 <Topbar
 title="Corretores"
 right={
 <>
 <div className="topbar__search">
 <Icon name="target" className="topbar__search-icon icon" />
 <input
 type="text"
 placeholder="Nome, CRECI, telefone, e-mail ou equipe…"
 value={search}
 onChange={(e) => setSearch(e.target.value)}
 />
 </div>
 <button className="btn btn--primary btn--sm" onClick={() => setOpen(true)}>+ Novo Corretor</button>
 </>
 }
 />

 <div className="main__content">
 <PageHeader
 breadcrumb="Gestão · Corretores"
 title={
 filtroEquipe.length
 ? `${filtered.length} corretor${filtered.length === 1 ? '' : 'es'} · ${filtroEquipe.length === 1 ? filtroEquipe[0] : `${filtroEquipe.length} equipes`}`
 : (search.trim() || (filtroStatus && filtroStatus !== 'ATIVO') || !filtroStatus)
 ? `${filtered.length} corretor${filtered.length === 1 ? '' : 'es'} no filtro`
 : `${ativos} corretores · ${eqs.length} equipes`
 }
 subtitle={
 (filtroEquipe.length || search.trim() || filtroStatus !== 'ATIVO')
 ? `${filtered.filter(ehAtivo).length} ativos no recorte`
 : `${corretores.length - ativos} inativo(s) fora da lista — use o filtro de status pra vê-los`
 }
 />

 <div className="filter-bar">
 {/* Busca também aqui dentro — a da topbar some no celular */}
 <input
 type="text"
 className="field__input filtro-sel"
 style={{ height: 32, fontSize: 13, paddingTop: 0, paddingBottom: 0, minWidth: 180, flex: '1 1 180px' }}
 placeholder="Buscar por nome, CRECI, telefone…"
 value={search}
 onChange={(e) => setSearch(e.target.value)}
 />
 <MultiFiltro
 label={`Equipes (${eqs.length})`}
 opcoes={eqs.map((e: any) => ({ value: e.nome, label: e.nome }))}
 values={filtroEquipe}
 onChange={setFiltroEquipe}
 />
 <select
 className="field__select filtro-sel"
 style={{ height: 32, fontSize: 13, paddingTop: 0, paddingBottom: 0, fontWeight: 600 }}
 value={filtroStatus || ''}
 onChange={(e) => setFiltroStatus(e.target.value || null)}
 title="Filtrar por status"
 >
 <option value="">Status: todos (inclui inativos)</option>
 <option value="ATIVO">Status: ativos</option>
 <option value="INATIVO">Status: inativos</option>
 </select>
 <select
 className="field__select filtro-sel"
 style={{ height: 32, fontSize: 13, paddingTop: 0, paddingBottom: 0 }}
 value={ordenar}
 onChange={(e) => setOrdenar(e.target.value)}
 title="Ordenar corretores"
 >
 <option value="leads_desc">Ordenar: mais leads</option>
 <option value="leads_asc">Ordenar: menos leads</option>
 <option value="nome_asc">Ordenar: nome A–Z</option>
 <option value="nome_desc">Ordenar: nome Z–A</option>
 <option value="entrada_desc">Ordenar: entrada + recente</option>
 <option value="entrada_asc">Ordenar: entrada + antiga</option>
 </select>
 <button
 className="btn btn--ghost btn--sm"
 style={{ height: 32, marginLeft: 'auto' }}
 onClick={exportarCadastrosApp}
 title="Baixar Excel dos corretores que se cadastraram pelo app"
 >
 <Icon name="sheet" size={14} /> Cadastros do app
 </button>
 </div>

 <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
 <table className="table tabela-corretores">
 <thead>
 <tr>
 <th>Corretor</th>
 <th>Equipe</th>
 <th>CRECI</th>
 <th title="% do corretor nas vendas novas e data de início na empresa">Comissão</th>
 <th className="numeric">Score (mês)</th>
 <th className="numeric">Leads</th>
 <th className="numeric">Vendas (mês)</th>
 <th className="numeric">Volume</th>
 <th>Status</th>
 {podeBloquearWa && <th title="Envio de WhatsApp pelo sistema (API oficial, consome saldo)">WhatsApp</th>}
 <th></th>
 </tr>
 </thead>
 <tbody>
 {filtered.length === 0 ? (
 <tr>
 <td colSpan={podeBloquearWa ? 11 : 10}>
 <EmptyState size="sm" icon="users" title="Nenhum corretor encontrado" description="Ajuste a busca ou os filtros." />
 </td>
 </tr>
 ) : (
 filtered.map((c: any) => {
 const eqNome = c.equipe?.nome || c.equipe;
 const eqColor = c.equipe?.cor || eqs.find((e: any) => e.nome === eqNome)?.cor || '#0E7C9B';
 const isAtivo = ehAtivo(c);
 return (
 <tr key={c.id}>
 <td>
 <div className="flex gap-3" style={{ alignItems: 'center' }}>
 <div className="avatar">{c.initials}</div>
 <div>
 <div className="font-semibold" style={{ cursor: 'pointer', color: 'var(--color-info-fg)' }} onClick={() => setPainelId(c.id)} title="Abrir painel do corretor">{c.nome}</div>
 <div className="text-xs text-secondary">{c.email || c.user?.email}</div>
 </div>
 </div>
 </td>
 <td>
 {eqNome ? (
 <span className="badge" style={{ background: `${eqColor}20`, color: eqColor }}>
 {eqNome}
 </span>
 ) : (
 <span className="text-xs text-secondary">—</span>
 )}
 </td>
 <td className="text-xs">{c.creci || '—'}</td>
 <td className="text-xs" style={{ whiteSpace: 'nowrap' }}>
   {(() => { const r = pctComissaoCorretor(c); return (
     <span style={{ cursor: 'pointer' }} onClick={() => setPainelId(c.id)} title={r.auto ? 'Automático por tempo de casa. Clique para ver ou alterar.' : 'Negociado no cadastro. Clique para ver ou alterar.'}>
       <strong>{r.pct}%</strong>{r.auto ? ' (tempo de casa)' : ''}
       <div className="text-secondary">desde {c.dataAdmissao ? new Date(c.dataAdmissao).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—'}</div>
     </span>
   ); })()}
 </td>
 <td className="numeric">
   <button className="btn btn--ghost btn--sm" style={{ fontWeight: 700, color: (c.scoreMes || 0) > 0 ? 'var(--color-success)' : 'var(--color-info-fg)' }} onClick={() => setScoreDe(c)} title="Ver histórico de score deste corretor">
     {c.scoreMes ?? 0}
   </button>
 </td>
 <td className="numeric">
 {(c.leadsCount ?? 0) > 0 ? (
 <button className="btn btn--ghost btn--sm" style={{ fontWeight: 700, color: 'var(--color-info-fg)' }} onClick={() => setLeadsDe(c)} title="Ver os leads deste corretor">
 {c.leadsCount}
 </button>
 ) : (
 <span className="text-secondary">0</span>
 )}
 </td>
 <td className="numeric font-semibold">{c.vendasMes ?? 0}</td>
 <td className="numeric money">{formatCurrencyShort(c.volumeMes)}</td>
 <td>
 {c.aguardandoLiberacao ? (
 <span className="badge badge--warning" title="Criou a conta pelo app e ainda não foi liberado pelo gestor/sócio">AGUARDANDO LIBERAÇÃO</span>
 ) : (
 <span className={'badge ' + (isAtivo ? 'badge--signed' : 'badge--cancelled')}>
 {isAtivo ? 'ATIVO' : (c.status || 'INATIVO')}
 </span>
 )}
 </td>
 {podeBloquearWa && (
 <td>
 <button
 className={'btn btn--sm ' + (c.envioWhatsappBloqueado ? 'btn--secondary' : 'btn--ghost')}
 style={{ color: c.envioWhatsappBloqueado ? 'var(--color-danger)' : 'var(--color-success)', fontWeight: 700, whiteSpace: 'nowrap' }}
 disabled={trocandoWa === c.id}
 onClick={() => trocarWa(c)}
 title={c.envioWhatsappBloqueado ? 'Bloqueado: não envia mensagem, template nem régua pelo sistema. Clique para liberar.' : 'Liberado para enviar WhatsApp pelo sistema. Clique para bloquear.'}
 >
 {trocandoWa === c.id ? '…' : c.envioWhatsappBloqueado ? 'Bloqueado' : 'Liberado'}
 </button>
 </td>
 )}
 <td>
 {podeTrocarSenha && isAtivo && (
 <button
 className="btn btn--ghost btn--sm"
 onClick={() => setSenhaDe(c)}
 title="Trocar a senha deste corretor"
 >
 <Icon name="lock" size={12} /> Senha
 </button>
 )}
 {isAtivo ? (
 <button
 className="btn btn--ghost btn--sm"
 onClick={() => desativar(c.id)}
 title="Desativar"
 >
 Desativar
 </button>
 ) : (
 <button
 className="btn btn--ghost btn--sm"
 onClick={() => reativar(c.id)}
 title="Reativar"
 >
 Reativar
 </button>
 )}
 {!isAtivo && (
 <button
 className="btn btn--ghost btn--sm"
 onClick={() => Api.finPdf(`/corretores/${c.id}/termo-desligamento.pdf`)}
 title="Baixar termo de desligamento preenchido"
 >
 Termo
 </button>
 )}
 </td>
 </tr>
 );
 })
 )}
 </tbody>
 </table>
 </div>
 </div>

 <Modal open={open} onClose={() => setOpen(false)} title="Novo Corretor" subtitle="Será criado com login + perfil de corretor" size="lg">
 <form onSubmit={submit}>
 <div className="form-grid">
 <div className="field field--span-2">
 <label className="field__label">Nome completo <span className="field__required">*</span></label>
 <input name="name" className="field__input" required />
 </div>
 <div className="field">
 <label className="field__label">E-mail <span className="field__required">*</span></label>
 <input name="email" type="email" className="field__input" required />
 </div>
 <div className="field">
 <label className="field__label">Telefone</label>
 <input name="phone" className="field__input" placeholder="(48) 99999-0000" />
 </div>
 <div className="field">
 <label className="field__label">CRECI</label>
 <input name="creci" className="field__input" placeholder="12345-F SC" />
 </div>
 <div className="field">
 <label className="field__label">Equipe{isGestor && <span className="field__required"> *</span>}</label>
 <select name="equipeId" className="field__select" required={isGestor} defaultValue={isGestor && eqs.length ? String(eqs[0].id) : ''}>
 {!isGestor && <option value="">— Sem equipe —</option>}
 {eqs.map((eq: any) => (
 <option key={eq.id} value={eq.id}>{eq.nome}</option>
 ))}
 </select>
 </div>
 <div className="field">
 <label className="field__label">Status</label>
 <select name="status" className="field__select" defaultValue="ATIVO">
 <option value="ATIVO">Ativo</option>
 <option value="PROBATORIO">Probatório</option>
 </select>
 </div>
 <div className="field">
 <label className="field__label">Meta mensal (R$)</label>
 <input name="metaMensal" type="number" className="field__input" defaultValue="2000000" />
 </div>
 <div className="field">
 <label className="field__label">Banco</label>
 <input name="banco" className="field__input" placeholder="Bradesco" />
 </div>
 <div className="field">
 <label className="field__label">PIX</label>
 <input name="pixKey" className="field__input" placeholder="CPF ou e-mail" />
 </div>
 <div className="field">
 <label className="field__label">Data de Entrada</label>
 <CampoData name="dataAdmissao" className="field__input" />
 </div>
 <div className="field">
 <label className="field__label">Rateio de comissão atual (%)</label>
 <input name="percentualComissaoAtual" type="number" step="0.01" min="0" max="100" className="field__input" placeholder="ex.: 55" />
 <div className="field__hint">Split negociado do corretor — vale nas vendas novas.</div>
 </div>
 <div className="field field--span-2">
 <label className="field__label">Senha inicial</label>
 <input name="password" type="password" className="field__input" required minLength={6} placeholder="mínimo 6 caracteres" autoComplete="new-password" />
 <div className="field__hint">Defina uma senha única — o corretor troca no primeiro acesso</div>
 </div>
 </div>
 <div className="flex gap-2" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
 <button type="button" className="btn btn--secondary" onClick={() => setOpen(false)}>Cancelar</button>
 <button type="submit" className="btn btn--primary">Criar Corretor</button>
 </div>
 </form>
 </Modal>

 {painelId && <CorretorPainelDrawer id={painelId} onClose={() => setPainelId(null)} onSaved={reload} />}
 {leadsDe && <LeadsCorretorModal corretor={leadsDe} onClose={() => setLeadsDe(null)} />}
 {scoreDe && <ScoreCorretorModal corretor={scoreDe} onClose={() => setScoreDe(null)} />}
 {senhaDe && <TrocarSenhaModal corretor={senhaDe} onClose={() => setSenhaDe(null)} />}
 </>
 );
}

// Rótulos amigáveis + ícone/cor pra cada tipo de evento de score.
const SCORE_TIPO_LABEL: Record<string, string> = {
 RESPOSTA_RAPIDA: 'Resposta rápida ao lead',
 NEGOCIANDO: 'Avançou pra negociação',
 CONTRATO: 'Contrato',
 VENDA: 'Venda fechada',
 SEM_RESPOSTA: 'Lead sem resposta',
 AJUSTE_MANUAL: 'Ajuste manual (gestor)',
};
const scoreTipoLabel = (t: string) => SCORE_TIPO_LABEL[t] || t;

// Gestor/admin troca a senha de um corretor. Backend escopa (gestor só da equipe que comanda).
function TrocarSenhaModal({ corretor, onClose }: { corretor: any; onClose: () => void }) {
 const toast = useToast();
 const [senha, setSenha] = useState('');
 const [confirma, setConfirma] = useState('');
 const [mostrar, setMostrar] = useState(false);
 const [saving, setSaving] = useState(false);
 const submit = async (e: any) => {
 e.preventDefault();
 if (senha.length < 6) return toast.error('A senha precisa ter no mínimo 6 caracteres.');
 if (senha !== confirma) return toast.error('As senhas não conferem.');
 setSaving(true);
 try {
 await Api.corretorTrocarSenha(corretor.id, senha);
 toast.success(`Senha de ${corretor.nome} atualizada. Avise o corretor.`);
 onClose();
 } catch (err: any) {
 toast.error(err?.message || 'Não foi possível trocar a senha.');
 } finally {
 setSaving(false);
 }
 };
 return (
 <Modal open onClose={onClose} title={`Trocar senha — ${corretor.nome}`} subtitle={corretor.equipe?.nome || corretor.email || 'sem equipe'} size="sm">
 <form onSubmit={submit}>
 <div className="field">
 <label className="field__label">Nova senha</label>
 <span style={{ position: 'relative', display: 'block' }}>
 <input className="field__input" type={mostrar ? 'text' : 'password'} value={senha} onChange={(e) => setSenha(e.target.value)} minLength={6} required autoFocus placeholder="mínimo 6 caracteres" autoComplete="new-password" style={{ paddingRight: 44, width: '100%' }} />
 <button type="button" onClick={() => setMostrar((v) => !v)} aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'} title={mostrar ? 'Ocultar senha' : 'Mostrar senha'} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', cursor: 'pointer', padding: 4, color: 'currentColor', opacity: 0.7, display: 'inline-flex' }}>
 {mostrar ? (
 <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>
 ) : (
 <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
 )}
 </button>
 </span>
 </div>
 <div className="field">
 <label className="field__label">Confirmar senha</label>
 <input className="field__input" type={mostrar ? 'text' : 'password'} value={confirma} onChange={(e) => setConfirma(e.target.value)} minLength={6} required placeholder="repita a senha" autoComplete="new-password" />
 </div>
 <div className="field__hint" style={{ marginTop: 8 }}>O corretor passa a entrar com essa senha na hora — a senha antiga deixa de valer.</div>
 <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
 <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>Cancelar</button>
 <button type="submit" className="btn btn--primary" disabled={saving}>{saving ? 'Salvando…' : 'Trocar senha'}</button>
 </div>
 </form>
 </Modal>
 );
}

function ScoreCorretorModal({ corretor, onClose }: { corretor: any; onClose: () => void }) {
 const { data, loading, error } = useApi<{ eventos: any[]; porTipo: Record<string, number> }>(() => Api.corretorScoreEventos(corretor.id), [corretor.id]);
 const fmtData = (d: string) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
 const eventos = data?.eventos || [];
 const porTipo = data?.porTipo || {};
 return (
 <Modal open onClose={onClose} title={`Histórico de score — ${corretor.nome}`} subtitle={`Score no mês: ${corretor.scoreMes ?? 0} · ${corretor.equipe?.nome || 'sem equipe'}`} size="xl">
 {loading ? <LoadingBlock /> : error ? <ErrorBlock error={error} /> : (
 <>
 {Object.keys(porTipo).length > 0 && (
 <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
 {Object.entries(porTipo).map(([tipo, pts]) => (
 <span key={tipo} className="badge" style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
 {scoreTipoLabel(tipo)}: <strong style={{ color: pts >= 0 ? 'var(--color-success)' : 'var(--color-danger, #e5484d)', marginLeft: 4 }}>{pts >= 0 ? '+' : ''}{pts}</strong>
 </span>
 ))}
 </div>
 )}
 <table className="table">
 <thead><tr><th>Ação</th><th>Detalhe</th><th>Quando</th><th className="numeric">Pontos</th></tr></thead>
 <tbody>
 {eventos.length === 0 ? (
 <tr><td colSpan={4}><EmptyState size="sm" title="Nenhum evento de score ainda" /></td></tr>
 ) : (
 eventos.map((e) => (
 <tr key={e.id}>
 <td className="font-semibold">{scoreTipoLabel(e.tipo)}</td>
 <td className="text-sm text-secondary">{e.descricao || (e.leadId ? `Lead #${e.leadId}` : e.origem === 'GESTOR_MANUAL' ? 'Ajuste do gestor' : '—')}</td>
 <td className="text-sm text-secondary">{fmtData(e.createdAt)}</td>
 <td className="numeric" style={{ fontWeight: 700, color: (e.pontos ?? 0) >= 0 ? 'var(--color-success)' : 'var(--color-danger, #e5484d)' }}>
 {(e.pontos ?? 0) >= 0 ? '+' : ''}{e.pontos ?? 0}
 </td>
 </tr>
 ))
 )}
 </tbody>
 </table>
 <div className="text-xs text-secondary" style={{ marginTop: 8 }}>Mostrando os últimos {eventos.length} eventos.</div>
 </>
 )}
 </Modal>
 );
}

// Papéis que podem direcionar leads (mesma allow-list do backend transferir-massa).
const ROLES_DIRECIONAR = ['CEO', 'DIRETOR_COMERCIAL', 'MARKETING', 'GERENTE_EQUIPE'];

function LeadsCorretorModal({ corretor, onClose }: { corretor: any; onClose: () => void }) {
 const { data, loading, error, reload } = useApi<any[]>(() => Api.corretorLeads(corretor.id), [corretor.id]);
 const fmtData = (d: string) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
 const toast = useToast();
 const podeDirecionar = ROLES_DIRECIONAR.includes(Auth.user?.role || '');
 // Destinos pra transferência — só carrega pra quem pode direcionar.
 const { data: corretores } = useApi<any[]>(() => (podeDirecionar ? Api.corretores().catch(() => [] as any) : Promise.resolve([])), []);
 const { data: equipes } = useApi<any[]>(() => (podeDirecionar ? Api.equipes().catch(() => [] as any) : Promise.resolve([])), []);
 const { data: filas } = useApi<any[]>(() => (podeDirecionar ? Api.roletas().catch(() => [] as any) : Promise.resolve([])), []);
 const { data: bases } = useApi<any[]>(() => (podeDirecionar ? Api.basesLead().catch(() => [] as any) : Promise.resolve([])), []);
 const { data: bolsoes } = useApi<any[]>(() => (podeDirecionar ? Api.bolsoes().catch(() => [] as any) : Promise.resolve([])), []);
 const [sel, setSel] = useState<Set<number>>(new Set());
 const [fichaLeadId, setFichaLeadId] = useState<number | null>(null); // ficha do lead ao clicar no nome
 const [alvo, setAlvo] = useState<DestinoTransf | null>(null);
 const [telefoneVisivel, setTelefoneVisivel] = useState(false);
 const [enviando, setEnviando] = useState(false);
 const toggle = (id: number) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
 const todos = (data || []).map((l) => l.id);
 const toggleTodos = () => setSel((s) => (s.size === todos.length ? new Set() : new Set(todos)));

 const direcionar = async () => {
   if (!sel.size || !alvo || enviando) return;
   setEnviando(true);
   try {
     const r = await Api.leadsTransferirDestino([...sel], alvo, telefoneVisivel);
     toast.success(`${r.transferidos} lead(s) direcionado(s) para ${r.corretor}.`);
     setSel(new Set()); setAlvo(null); setTelefoneVisivel(false);
     reload();
   } catch (err: any) {
     toast.error('Erro: ' + (err?.message || 'falha'));
   } finally {
     setEnviando(false);
   }
 };

 return (
 <Modal open onClose={onClose} title={`Leads — ${corretor.nome}`} subtitle={`${corretor.leadsCount ?? (data?.length || 0)} leads · ${corretor.equipe?.nome || 'sem equipe'}`} size="xl">
 {loading ? <LoadingBlock /> : error ? <ErrorBlock error={error} /> : (
 <>
 {podeDirecionar && sel.size > 0 && (
 <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 12, marginBottom: 12, background: 'var(--bg-card-hover)', border: '1px solid var(--border-light)', borderRadius: 12 }}>
 <strong style={{ fontSize: 14 }}>{sel.size} selecionado(s)</strong>
 <span className="text-xs text-secondary">Direcionar para:</span>
 <DestinoPicker corretores={corretores} equipes={equipes} filas={filas} bases={bases} bolsoes={bolsoes} value={alvo} onChange={setAlvo} />
 <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
 <input type="checkbox" checked={telefoneVisivel} onChange={(e) => setTelefoneVisivel(e.target.checked)} />
 Liberar telefone
 </label>
 <button className="btn btn--primary btn--sm" onClick={direcionar} disabled={!alvo || enviando}>
 {enviando ? 'Direcionando…' : `Direcionar ${sel.size}`}
 </button>
 </div>
 )}
 <table className="table">
 <thead><tr>
 {podeDirecionar && <th style={{ width: 34 }}><input type="checkbox" checked={todos.length > 0 && sel.size === todos.length} onChange={toggleTodos} title="Selecionar todos" /></th>}
 <th>Nome</th><th>Telefone</th><th>Produto</th><th>Data de entrada</th>
 </tr></thead>
 <tbody>
 {(data || []).length === 0 ? (
 <tr><td colSpan={podeDirecionar ? 5 : 4}><EmptyState size="sm" title="Nenhum lead atribuído" /></td></tr>
 ) : (
 (data || []).map((l) => (
 <tr key={l.id}>
 {podeDirecionar && <td><input type="checkbox" checked={sel.has(l.id)} onChange={() => toggle(l.id)} /></td>}
 <td className="font-semibold" style={{ cursor: 'pointer', color: 'var(--color-info-fg)' }} onClick={() => setFichaLeadId(l.id)} title="Ver dados do lead">{l.nome}</td>
 <td className="text-sm">{l.telefone || '—'}</td>
 <td className="text-sm">{l.produto || '—'}</td>
 <td className="text-sm text-secondary">{fmtData(l.data)}</td>
 </tr>
 ))
 )}
 </tbody>
 </table>
 </>
 )}
 {fichaLeadId != null && <FichaLeadModal leadId={fichaLeadId} onClose={() => setFichaLeadId(null)} />}
 </Modal>
 );
}

function Shell({ children, onNew }: { children: React.ReactNode; onNew?: () => void }) {
 return (
 <>
 <Topbar
 title="Corretores"
 right={<button className="btn btn--primary btn--sm" onClick={onNew}>+ Novo Corretor</button>}
 />
 <div className="main__content">
 <PageHeader breadcrumb="Gestão · Corretores" title="Corretores" />
 {children}
 </div>
 </>
 );
}


// % do corretor que vale nas vendas novas: o negociado no cadastro; sem ele, por tempo de
// casa (1 ano ou mais = 55%, menos = 50%; sem data = 55%), igual ao motor do rateio.
export function pctComissaoCorretor(c: any): { pct: number; auto: boolean } {
  if (c?.percentualComissaoAtual != null && c.percentualComissaoAtual !== '') return { pct: Number(c.percentualComissaoAtual), auto: false };
  if (!c?.dataAdmissao) return { pct: 55, auto: true };
  const umAno = new Date(c.dataAdmissao); umAno.setFullYear(umAno.getFullYear() + 1);
  return { pct: new Date() >= umAno ? 55 : 50, auto: true };
}

// Painel do corretor: cadastro (Data de Entrada + Rateio de comissão atual) +
// tabela de vendas com o % TRAVADO de cada uma (snapshot do fechamento).
function CorretorPainelDrawer({ id, onClose, onSaved }: { id: number; onClose: () => void; onSaved: () => void }) {
  const { data: c, loading, error, reload } = useApi<any>(() => Api.corretor(id), [id]);
  const { data: transfs } = useApi<any[]>(() => Api.transferenciasCorretor(id), [id]);
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [verTransfs, setVerTransfs] = useState(false);
  const [testando, setTestando] = useState(false);

  // Gestão testa a notificação do corretor: dispara push + sino no aparelho dele.
  const testarNotif = async () => {
    setTestando(true);
    try {
      const r = await Api.pushTestCorretor(id);
      if (r.devicesRegistrados > 0) {
        toast.success(`Teste enviado — ${r.devicesRegistrados} aparelho(s) registrado(s). Deve chegar no celular dele agora.`);
      } else {
        toast.error('Enviado, mas ele NÃO tem aparelho registrado — só o sino no app. Ele precisa abrir o app no celular e aceitar as notificações.');
      }
    } catch (err: any) {
      toast.error('Erro ao testar: ' + (err.message || 'falha'));
    } finally {
      setTestando(false);
    }
  };

  const fmt = (v: number) => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 });
  const fmtDate = (d?: string) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
  const dataInput = c?.dataAdmissao ? new Date(c.dataAdmissao).toISOString().slice(0, 10) : '';
  const podeEditarTudo = ['CEO', 'DIRETOR_COMERCIAL'].includes(Auth.user?.role || '');
  const pctAtual = c ? pctComissaoCorretor(c) : null;

  const salvar = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const payload: any = {};
    const dt = String(fd.get('dataAdmissao') || '');
    if (dt) payload.dataAdmissao = dt;
    const pct = String(fd.get('percentualComissaoAtual') || '');
    payload.percentualComissaoAtual = pct ? Number(pct) : null;
    payload.emiteNotaFiscal = fd.get('emiteNotaFiscal') === 'on';
    setSaving(true);
    try {
      // Diretoria altera tudo; gestor da sala/equipe altera só a data de início.
      if (!podeEditarTudo) {
        if (!dt) { toast.error('Informe a data de início.'); return; }
        await Api.corretorDataInicio(id, dt);
        toast.success('Data de início atualizada');
        reload();
        onSaved();
        return;
      }
      await Api.corretorUpdate(id, payload);
      toast.success('Cadastro atualizado');
      reload();
      onSaved();
    } catch (err: any) {
      toast.error('Erro: ' + (err.message || 'falha'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={c ? `Painel — ${c.nome}` : 'Painel do corretor'} size="xl">
      {loading ? <LoadingBlock /> : error ? <ErrorBlock error={error} /> : c ? (
        <>
          <div className="flex gap-3" style={{ alignItems: 'center', marginBottom: 16 }}>
            <div className="avatar">{c.initials}</div>
            <div>
              <div className="font-semibold">{c.nome}</div>
              <div className="text-xs text-secondary">{c.creci ? `CRECI ${c.creci} · ` : ''}{c.status}{c.equipe?.nome ? ` · ${c.equipe.nome}` : ''}</div>
            </div>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
              onClick={testarNotif}
              disabled={testando}
              title="Enviar uma notificação de teste pro celular deste corretor"
            >
              <Icon name="bell" size={14} /> {testando ? 'Testando…' : 'Testar notificação'}
            </button>
          </div>

          <form onSubmit={salvar}>
            <h4 style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Cadastro</h4>
            <div className="form-grid">
              <div className="field">
                <label className="field__label">Início na empresa</label>
                <CampoData name="dataAdmissao" className="field__input" defaultValue={dataInput} />
              </div>
              <div className="field">
                <label className="field__label">Rateio de comissão atual (%)</label>
                <input name="percentualComissaoAtual" type="number" step="0.01" min="0" max="100" className="field__input" defaultValue={c.percentualComissaoAtual ?? ''} placeholder={pctAtual ? `${pctAtual.pct} (automático)` : 'ex.: 55'} disabled={!podeEditarTudo} />
                <div className="field__hint">{pctAtual?.auto ? `Vazio = automático por tempo de casa: hoje ${pctAtual.pct}% (55% com 1 ano ou mais, 50% antes). ` : ''}Vale nas vendas NOVAS, não altera as antigas.</div>
              </div>
              <div className="field">
                <label className="field__label">Nota fiscal</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer', minHeight: 40 }}>
                  <input type="checkbox" name="emiteNotaFiscal" defaultChecked={!!c.emiteNotaFiscal} style={{ width: 'auto' }} disabled={!podeEditarTudo} />
                  Emite a própria nota fiscal
                </label>
                <div className="field__hint">O próprio corretor também marca no Perfil. Vale nas vendas novas.</div>
              </div>
            </div>
            <div className="flex gap-2" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="submit" className="btn btn--primary btn--sm" disabled={saving}>{saving ? 'Salvando…' : 'Salvar cadastro'}</button>
            </div>
          </form>

          {c.cadastro && (
            // Reunião 19/10: liberado pela filial, o financeiro confere o cadastro completo aqui.
            <div style={{ marginTop: 18 }}>
              <h4 style={{ fontWeight: 700, fontSize: 13, margin: '0 0 6px' }}>Dados do cadastro</h4>
              <div className="text-xs text-secondary" style={{ marginBottom: 8 }}>{c.cadastro.situacao}{c.cadastro.origem ? ` · ${c.cadastro.origem}` : ''}{c.cadastro.cadastradoEm ? ` em ${fmtDate(c.cadastro.cadastradoEm)}` : ''}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '6px 16px', fontSize: 13 }}>
                {([
                  ['CPF', c.cadastro.cpf], ['RG', c.cadastro.rg], ['Nascimento', c.cadastro.dataNascimento ? formatDate(c.cadastro.dataNascimento) : null],
                  ['Estado civil', c.cadastro.estadoCivil], ['Naturalidade', c.cadastro.naturalidade], ['CRECI', c.cadastro.creci],
                  ['Telefone', c.cadastro.telefone], ['E-mail', c.cadastro.email], ['Filial', c.cadastro.filial],
                  ['Endereço', c.cadastro.endereco], ['Data de entrada', c.cadastro.dataEntrada ? formatDate(c.cadastro.dataEntrada) : null], ['Modalidade', c.cadastro.modalidade],
                  ['PIX', c.cadastro.pix], ['Titular do PIX', c.cadastro.pixTitular], ['CPF/CNPJ do titular', c.cadastro.pixDocumento],
                  ['Banco', c.cadastro.banco], ['Agência', c.cadastro.agencia], ['Conta', c.cadastro.conta],
                ] as [string, any][]).map(([rot, val]) => (
                  <div key={rot} style={{ minWidth: 0 }}>
                    <div className="text-xs text-secondary">{rot}</div>
                    <div style={{ overflowWrap: 'anywhere' }}>{val || <span className="text-secondary">não informado</span>}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 10, fontSize: 13 }}>
                <div className="text-xs text-secondary">Documentos</div>
                {(c.cadastro.documentos || []).length === 0 ? (
                  <span className="text-secondary">Nenhum documento enviado.</span>
                ) : (c.cadastro.documentos || []).map((d: any) => (
                  <div key={d.id}><a href={d.url} target="_blank" rel="noreferrer">{d.tipo}{d.nomeArquivo ? ` · ${d.nomeArquivo}` : ''}</a> <span className="text-xs text-secondary">({d.status})</span></div>
                ))}
              </div>
            </div>
          )}

          <h4 style={{ fontWeight: 700, fontSize: 13, margin: '18px 0 6px' }}>Rateio de comissão por venda</h4>
          <div className="text-xs text-secondary" style={{ marginBottom: 8 }}>
            Cada venda mantém o <strong>% de quando foi fechada</strong>. Alterar o rateio atual acima só vale pras próximas — vendas e parcelas abaixo permanecem no percentual anterior.
          </div>
          <table className="table">
            <thead><tr><th>Venda</th><th>Data</th><th className="numeric">Valor</th><th className="numeric">% travado</th><th className="numeric">Comissão corretor</th></tr></thead>
            <tbody>
              {(c.vendasRecentes || []).length === 0 ? (
                <tr><td colSpan={5}><EmptyState size="sm" title="Nenhuma venda registrada" /></td></tr>
              ) : c.vendasRecentes.map((v: any) => (
                <tr key={v.id}>
                  <td><div className="font-semibold text-xs">{v.empreendimento}</div><div className="text-xs text-secondary">{v.codigo} · {v.unidade}</div></td>
                  <td className="text-xs">{fmtDate(v.createdAt)}</td>
                  <td className="numeric">{fmt(v.valorVenda)}</td>
                  <td className="numeric">{v.splitCorretorPct != null ? <span className="badge badge--info">{v.splitCorretorPct}%</span> : <span className="text-secondary">—</span>}</td>
                  <td className="numeric money">{v.comissaoCorretor != null ? fmt(v.comissaoCorretor) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Histórico de transferências do corretor: todos os leads que passaram
              por ele (entrada e pulo), com horário — igual a ficha do lead. Só gestão vê. */}
          <h4 style={{ fontWeight: 700, fontSize: 13, margin: '18px 0 6px' }}>Histórico de transferências</h4>
          {(transfs || []).length === 0 ? (
            <div className="text-xs text-secondary">Nenhuma transferência registrada para este corretor.</div>
          ) : (
            <>
              <button className="btn btn--ghost btn--sm" onClick={() => setVerTransfs((v) => !v)}>
                <Icon name="history" size={13} /> {verTransfs ? 'Ocultar' : `Ver histórico (${transfs!.length})`}
              </button>
              {verTransfs && (
                <div className="card" style={{ padding: '14px 16px', marginTop: 8 }}>
                  <TrajetoTransferencias transfs={transfs!} showLead />
                </div>
              )}
            </>
          )}
        </>
      ) : null}
    </Modal>
  );
}
