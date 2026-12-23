import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Topbar, PageHeader } from '../components/PageHeader';
import { Modal } from '../components/Modal';
import { Icon } from '../components/Icon';
import { formatCurrencyShort } from '../lib/format';
import { Api } from '../lib/api';
import { Auth } from '../lib/auth';
import { useApi, ErrorBlock, LoadingBlock } from '../lib/useApi';
import { useToast } from '../lib/toast';
import { maskMoedaBR, parseMoedaBR, formatMoedaBR } from '../lib/mascaras';
import './equipes.css';
import { EmptyState } from '../components/EmptyState';

// Editor inline da meta mensal (R$) da equipe. A soma das metas das equipes vira a
// meta geral da casa (dashboard de gestão e corrida do mês). Campo com máscara de
// R$ — antes era número solto e as equipes ficaram com "20" (= R$ 20, 16/10).
// Editam: CEO, Diretor Comercial e Diretor Financeiro (rota PATCH /equipes/:id/meta).
const PAPEIS_META_EQUIPE = ['CEO', 'DIRETOR_COMERCIAL', 'DIRETOR_FINANCEIRO'];
const META_MINIMA = 10000; // abaixo disto o dashboard não considera meta de VGV
const metaParaMascara = (n: any) => (n != null && n !== '' ? maskMoedaBR(String(Math.round(Number(n) * 100))) : '');

function MetaEquipeEditor({ eq, onSaved }: { eq: any; onSaved: () => void }) {
  const toast = useToast();
  const podeEditar = PAPEIS_META_EQUIPE.includes(Auth.user?.role as string);
  const original = metaParaMascara(eq.metaMensal);
  const [valor, setValor] = useState<string>(original);
  const [saving, setSaving] = useState(false);
  const mudou = valor !== original;
  const reais = valor.trim() ? Math.round(parseMoedaBR(valor) || 0) : null;
  const baixa = reais != null && reais > 0 && reais < META_MINIMA;
  const salvar = async () => {
    setSaving(true);
    try {
      await Api.equipeMeta(eq.id, reais);
      toast.success(reais ? `Meta da equipe salva: ${formatMoedaBR(reais)}` : 'Meta da equipe removida');
      onSaved();
    } catch (e: any) {
      toast.error('Erro: ' + (e?.message || 'falha'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div style={{ marginTop: 12 }}>
      <div className="uppercase-tag">Meta mensal de VGV (R$)</div>
      <div className="flex gap-2" style={{ alignItems: 'center', marginTop: 4 }}>
        <input
          type="text" inputMode="numeric" className="field__input" style={{ maxWidth: 190 }}
          value={valor} placeholder="R$ 2.000.000,00" disabled={!podeEditar || saving}
          onChange={(e) => setValor(maskMoedaBR(e.target.value))}
        />
        {podeEditar && (
          <button className="btn btn--primary btn--sm" onClick={salvar} disabled={saving || !mudou} style={{ flexShrink: 0 }}>
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        )}
      </div>
      {baixa && (
        <div className="text-xs" style={{ marginTop: 4, color: 'var(--color-warning-fg)' }}>
          Valor muito baixo para meta de VGV (o dashboard só considera a partir de R$ 10.000,00). Confira se faltaram zeros.
        </div>
      )}
    </div>
  );
}

export default function Equipes() {
 const [view, setView] = useState<'escuderias' | 'resultados'>('escuderias');
 const [open, setOpen] = useState(false);
 const { data: equipes, loading, error, reload } = useApi<any[]>(() => Api.equipes());
 const toast = useToast();
 const nav = useNavigate();

 // ── Transferência de corretor entre equipes (gestores) ────────────────
 // Mesmos papéis do backend (equipes.js): os demais só veem os cards, sem pedir o que não podem ver.
 const podeGestores = ['CEO', 'DIRETOR_FINANCEIRO', 'GESTOR'].includes(Auth.user?.role as string);
 const podeTransferir = podeGestores || Auth.user?.role === 'ASSESSORA_MARKETING';
 const { data: corretores } = useApi<any[]>(() => Api.corretores());
 const { data: transfs, reload: reloadTransfs } = useApi<any[]>(() => (podeTransferir ? Api.equipeTransferencias() : Promise.resolve([])), [podeTransferir]);
 const [transfCorretor, setTransfCorretor] = useState('');
 const [transfDestino, setTransfDestino] = useState('');
 const [transfBusy, setTransfBusy] = useState(false);
 const [transfBusca, setTransfBusca] = useState('');
 const [transfFiltroEquipe, setTransfFiltroEquipe] = useState('');
 const pendentes = (transfs || []).filter((t: any) => t.status === 'PENDENTE');

 // O que o usuário logado comanda (líder formal ou gestor marcado no painel):
 // só pode transferir corretor DESSAS equipes — a lista já nem mostra os demais.
 const { data: minhas } = useApi<{ admin: boolean; equipeIds: number[] }>(() => Api.equipesMinhas());
 const comando = (equipeId?: number) => !!minhas && (minhas.admin || (!!equipeId && minhas.equipeIds.includes(equipeId)));
 // Não-admin com equipes atribuídas: os cards/resultados mostram SÓ as equipes
 // que ele comanda (a lista completa segue disponível como destino de transferência).
 const cardVisivel = (equipeId?: number) => !minhas || minhas.admin || !minhas.equipeIds.length || comando(equipeId);
 const equipesVisiveis = (equipes || []).filter((eq: any) => cardVisivel(eq.id));

 // Resultados reais do mês corrente (GET /equipes/resultados): vendas, receita,
 // ticket médio e comissão efetivamente paga (soma de valorPago dos benefícios).
 // A rota devolve todas as equipes, então o filtro de visibilidade segue aqui no front.
 const { data: resultados } = useApi<any>(() => Api.equipesResultados());
 const resultadosVisiveis = ((resultados?.equipes || []) as any[]).filter((e: any) => cardVisivel(e.id));

 // Criar equipe: o backend aceita CEO e DIRETOR_COMERCIAL (+ o coringa GESTOR).
 const podeCriar = ['CEO', 'DIRETOR_COMERCIAL', 'GESTOR'].includes(Auth.user?.role as string);

 // Busca por nome/telefone + filtro por equipe atual no seletor de corretor
 const normaliza = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
 const soDigitos = (s: string) => (s || '').replace(/\D/g, '');
 const corretoresFiltrados = (corretores || []).filter((c: any) => {
 // Só quem está ativo entra na transferência (cadastros desativados e de teste ficam de fora).
 if (c.ativo === false || c.status === 'INATIVO') return false;
 if (!comando(c.equipe?.id)) return false;
 if (transfFiltroEquipe && String(c.equipe?.id || '') !== transfFiltroEquipe) return false;
 if (!transfBusca.trim()) return true;
 const q = transfBusca.trim();
 const porNome = normaliza(c.nome || c.user?.name || '').includes(normaliza(q));
 const dig = soDigitos(q);
 const porFone = dig.length >= 4 && soDigitos(c.phone || '').includes(dig);
 return porNome || porFone;
 });

 // ── Atribuir líder ─────────────────────────────────────────────────────
 const [liderEquipe, setLiderEquipe] = useState<any | null>(null);
 const [liderBusca, setLiderBusca] = useState('');
 const [liderBusy, setLiderBusy] = useState(false);

 const atribuirLider = async (userId: number, nome: string) => {
 if (!liderEquipe) return;
 setLiderBusy(true);
 try {
 await Api.equipeAtribuirLider(liderEquipe.id, userId);
 toast.success(`${nome} agora é líder de ${liderEquipe.nome}.`);
 setLiderEquipe(null); setLiderBusca('');
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message === 'sem_permissao' ? 'só admin ou o gestor da equipe pode atribuir líder.' : err.message || 'falha'));
 } finally {
 setLiderBusy(false);
 }
 };

 // Candidatos a líder: corretores + gestores (sócias/gerentes sem registro de
 // corretor também podem liderar — o backend cria o vínculo na hora). A lista
 // de gestores é admin-only no backend; se vier 403, segue só com corretores.
 const { data: gestoresData } = useApi<any[]>(() => (podeGestores ? Api.gestoresEquipes().catch(() => []) : Promise.resolve([])), [podeGestores]);
 const candidatosBase = [
 ...(corretores || []).map((c: any) => ({ userId: c.userId, nome: c.nome, phone: c.phone, sub: c.equipe?.nome || 'sem equipe' })),
 ...(gestoresData || [])
 .filter((g: any) => !(corretores || []).some((c: any) => c.userId === g.id))
 .map((g: any) => ({ userId: g.id, nome: g.nome, phone: '', sub: g.role })),
 ];
 const candidatosLider = candidatosBase.filter((c: any) => {
 if (!liderBusca.trim()) return true;
 const q = liderBusca.trim();
 const dig = soDigitos(q);
 return normaliza(c.nome || '').includes(normaliza(q)) || (dig.length >= 4 && soDigitos(c.phone || '').includes(dig));
 });

 const solicitarTransf = async () => {
 if (!transfCorretor || !transfDestino) return;
 setTransfBusy(true);
 try {
 const r = await Api.equipeTransferir({ corretorId: Number(transfCorretor), equipeDestinoId: Number(transfDestino) });
 toast.success(r.efetivada ? 'Transferência efetivada.' : 'Solicitação enviada — aguardando aprovação do gestor da equipe de destino.');
 setTransfCorretor(''); setTransfDestino('');
 reload(); reloadTransfs();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message === 'sem_permissao' ? 'só o gestor da equipe atual do corretor pode transferir.' : err.message || 'falha'));
 } finally {
 setTransfBusy(false);
 }
 };

 const decidirTransf = async (id: number, aprovar: boolean) => {
 try {
 await Api.equipeTransfDecidir(id, aprovar);
 toast.success(aprovar ? 'Transferência aprovada.' : 'Transferência recusada.');
 reload(); reloadTransfs();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 }
 };

 const submit = async (e: React.FormEvent<HTMLFormElement>) => {
 e.preventDefault();
 const fd = new FormData(e.currentTarget);
 try {
 await Api.equipeCreate({
 nome: String(fd.get('nome') || ''),
 descricao: fd.get('descricao') ? String(fd.get('descricao')) : undefined,
 cor: String(fd.get('cor') || '#0E7C9B'),
 metaMensal: fd.get('metaMensal') ? Math.round(parseMoedaBR(String(fd.get('metaMensal'))) || 0) || null : null,
 });
 toast.success('Equipe criada');
 setOpen(false);
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 }
 };

 if (loading) return <Shell onNew={podeCriar ? () => setOpen(true) : undefined}><LoadingBlock /></Shell>;
 if (error) return <Shell onNew={podeCriar ? () => setOpen(true) : undefined}><ErrorBlock error={error} /></Shell>;
 if (!equipes) return null;

 const totais = resultadosVisiveis.reduce(
 (acc: any, e: any) => ({
 vendas: acc.vendas + (Number(e.vendas) || 0),
 receita: acc.receita + (Number(e.receita) || 0),
 comissaoPaga: acc.comissaoPaga + (Number(e.comissaoPaga) || 0),
 corretores: acc.corretores + (Number(e.corretores) || 0),
 }),
 { vendas: 0, receita: 0, comissaoPaga: 0, corretores: 0 },
 );

 return (
 <>
 <Topbar
 title="Equipes"
 right={podeCriar ? (
 <button className="btn btn--primary btn--sm" onClick={() => setOpen(true)}>
 + Nova Equipe
 </button>
 ) : undefined}
 />
 <div className="main__content">
 <PageHeader
 breadcrumb="Gestão · Equipes"
 title="Equipes Comerciais"
 subtitle="Organização do time de corretores por empreendimento ou foco"
 />

 {/* Pendências de transferência — SÓ admin (CEO/Marcelo) transfere e aprova */}
 {minhas?.admin && pendentes.length > 0 && (
 <div className="card" style={{ marginBottom: 16, border: '1px solid rgba(245,158,11,0.4)' }}>
 <div className="uppercase-tag" style={{ marginBottom: 10 }}>Transferências aguardando aprovação</div>
 <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
 {pendentes.map((t: any) => (
 <div key={t.id} className="flex-between" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', padding: '8px 10px', background: 'var(--bg-elevated)', borderRadius: 8 }}>
 <div style={{ fontSize: 13 }}>
 <strong>{t.corretor?.nome}</strong>
 <span className="text-secondary"> · {t.origem?.nome || 'sem equipe'} → <strong>{t.destino?.nome}</strong></span>
 </div>
 {t.podeAprovar ? (
 <div className="flex gap-2">
 <button className="btn btn--primary btn--sm" onClick={() => decidirTransf(t.id, true)}>Aprovar</button>
 <button className="btn btn--ghost btn--sm" onClick={() => decidirTransf(t.id, false)}>Recusar</button>
 </div>
 ) : (
 <span className="badge badge--analysis" style={{ fontSize: 10 }}>Aguardando gestor de {t.destino?.nome}</span>
 )}
 </div>
 ))}
 </div>
 </div>
 )}

 {/* Transferir corretor — restrito ao CEO e ao Marcelo (financeiro administrativo) */}
 {minhas?.admin && (
 <div className="card transf-card">
 <div className="flex-between" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
 <div className="uppercase-tag">Transferir corretor de equipe</div>
 {minhas?.admin && (
 <button className="btn btn--ghost btn--sm" onClick={() => nav('/gestores')}>
 <Icon name="users" size={13} /> Gestores das equipes
 </button>
 )}
 </div>
 <div className="transf-grid">
 <div className="transf-col">
 <div className="transf-col__label">1 · Escolha o corretor</div>
 <div className="transf-filtros">
 <div className="transf-busca">
 <Icon name="search" size={14} />
 <input
 placeholder="Nome ou telefone…"
 value={transfBusca}
 onChange={(e) => setTransfBusca(e.target.value)}
 />
 {transfBusca && (
 <button className="transf-busca__clear" onClick={() => setTransfBusca('')} title="Limpar busca">
 <Icon name="x" size={12} />
 </button>
 )}
 </div>
 <select className="field__select transf-filtro-equipe" value={transfFiltroEquipe} onChange={(e) => setTransfFiltroEquipe(e.target.value)}>
 <option value="">{minhas?.admin ? 'Todas as equipes' : 'Minhas equipes'}</option>
 {equipes.filter((eq: any) => comando(eq.id)).map((eq: any) => <option key={eq.id} value={eq.id}>{eq.nome}</option>)}
 </select>
 </div>
 <div className="transf-lista">
 {corretoresFiltrados.slice(0, 30).map((c: any) => {
 const on = transfCorretor === String(c.id);
 return (
 <button
 key={c.id}
 className={'transf-item' + (on ? ' transf-item--on' : '')}
 onClick={() => setTransfCorretor(on ? '' : String(c.id))}
 >
 <span className="avatar avatar--sm" style={{ flexShrink: 0 }}>{(c.nome || '?').split(' ').map((s: string) => s[0]).join('').slice(0, 2).toUpperCase()}</span>
 <span className="transf-item__info">
 <span className="transf-item__nome">{c.nome || c.user?.name}</span>
 <span className="transf-item__sub">
 {c.equipe?.nome ? (
 <span className="transf-item__equipe" style={{ ['--eq-cor' as any]: c.equipe?.cor || 'var(--pons-blue)' }}>{c.equipe.nome}</span>
 ) : 'sem equipe'}
 {c.phone ? ` · ${c.phone}` : ''}
 </span>
 </span>
 <span className="transf-item__check"><Icon name="check" size={13} /></span>
 </button>
 );
 })}
 {!corretoresFiltrados.length && (
 <div className="transf-vazio">Nenhum corretor encontrado com essa busca.</div>
 )}
 </div>
 {corretoresFiltrados.length > 30 && (
 <div className="field__hint" style={{ marginTop: 6 }}>Mostrando 30 de {corretoresFiltrados.length} — refine a busca pra ver os demais.</div>
 )}
 </div>
 <div className="transf-col">
 <div className="transf-col__label">2 · Equipe de destino</div>
 <div className="transf-chips">
 {equipes.filter((eq: any) => {
 const sel = (corretores || []).find((c: any) => String(c.id) === transfCorretor);
 return !sel || sel.equipe?.id !== eq.id;
 }).map((eq: any) => {
 const on = transfDestino === String(eq.id);
 return (
 <button
 key={eq.id}
 className={'transf-chip' + (on ? ' transf-chip--on' : '')}
 onClick={() => setTransfDestino(on ? '' : String(eq.id))}
 >
 <span className="transf-chip__dot" style={{ background: eq.cor }} />
 {eq.nome}
 </button>
 );
 })}
 </div>
 {(() => {
 const sel = (corretores || []).find((c: any) => String(c.id) === transfCorretor);
 const dest = equipes.find((eq: any) => String(eq.id) === transfDestino);
 return (
 <div className="transf-resumo">
 {sel && dest ? (
 <>
 <strong>{sel.nome}</strong>
 <span className="text-secondary"> · {sel.equipe?.nome || 'sem equipe'}</span>
 <Icon name="chevron-right" size={13} />
 <strong style={{ color: dest.cor }}>{dest.nome}</strong>
 </>
 ) : (
 <span className="text-secondary">Escolha o corretor e a equipe de destino.</span>
 )}
 </div>
 );
 })()}
 <button className="btn btn--primary transf-enviar" disabled={!transfCorretor || !transfDestino || transfBusy} onClick={solicitarTransf}>
 {transfBusy ? 'Enviando…' : 'Transferir corretor'}
 </button>
 </div>
 </div>
 <div className="field__hint" style={{ marginTop: 6 }}>
 Transferência restrita: só CEO e Financeiro Administrativo movem corretores entre equipes.
 </div>
 </div>
 )}

 <div className="tabs" role="tablist">
 <button className={'tab ' + (view === 'escuderias' ? 'tab--active' : '')} role="tab" aria-selected={!!(view === 'escuderias')} onClick={() => setView('escuderias')}>
 Escuderias
 </button>
 <button className={'tab ' + (view === 'resultados' ? 'tab--active' : '')} role="tab" aria-selected={!!(view === 'resultados')} onClick={() => setView('resultados')}>
 Resultados
 </button>
 </div>

 {view === 'escuderias' && (
 <div className="grid-3">
 {equipesVisiveis.map((eq: any, idx: number) => {
 const lider = typeof eq.lider === 'string' ? eq.lider : eq.lider?.nome || '';
 const liderInit = typeof eq.lider === 'string' || !eq.lider?.initials
 ? lider.split(' ').map((s: string) => s[0]).join('').slice(0, 2).toUpperCase()
 : eq.lider.initials;
 const totalCorr = eq.totalCorretores ?? eq.corretores ?? (eq.membros?.length || 0);
 return (
 <div className="card" style={{ position: 'relative', overflow: 'hidden' }} key={eq.id}>
 <div className="racing-stripe" style={{ ['--team-color' as any]: eq.cor }} />
 <div className="card__header" style={{ marginTop: 8 }}>
 <div>
 <div className="uppercase-tag" style={{ color: eq.cor, marginBottom: 2 }}>
 Escuderia · P{idx + 1}
 </div>
 <h3 className="card__title" style={{ fontStyle: 'italic' }}>{eq.nome}</h3>
 <p className="card__subtitle">{eq.descricao || 'Equipe ativa'}</p>
 </div>
 <span className="badge" style={{ background: `${eq.cor}1a`, color: eq.cor }}>
 {totalCorr} {totalCorr === 1 ? 'corretor' : 'corretores'}
 </span>
 </div>

 <div style={{ padding: '12px 16px', background: 'var(--gray-50)', borderRadius: 8, marginBottom: 12 }}>
 <div className="flex-between" style={{ alignItems: 'center', gap: 8 }}>
 {lider ? (
 <div className="flex gap-2" style={{ alignItems: 'center', minWidth: 0 }}>
 <div className="avatar avatar--sm">{liderInit}</div>
 <div style={{ minWidth: 0 }}>
 <div className="uppercase-tag">Líder</div>
 <span className="font-semibold text-sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lider}</span>
 </div>
 </div>
 ) : (
 <span className="text-secondary text-sm">Sem líder definido</span>
 )}
 {minhas?.admin && (
 <button className="btn btn--secondary btn--sm" style={{ flexShrink: 0 }} onClick={() => { setLiderEquipe(eq); setLiderBusca(''); }}>
 {lider ? 'Trocar líder' : 'Atribuir líder'}
 </button>
 )}
 </div>
 </div>

 <MetaEquipeEditor eq={eq} onSaved={reload} />
          {(eq.vendasMes != null || eq.volumeMes != null) && (
 <div className="flex-between" style={{ marginTop: 12 }}>
 <div>
 <div className="uppercase-tag">Vendas mês</div>
 <div className="font-semibold">{eq.vendasMes ?? 0}</div>
 </div>
 <div>
 <div className="uppercase-tag">Volume</div>
 <div className="font-semibold money">{formatCurrencyShort(eq.volumeMes)}</div>
 </div>
 </div>
 )}
 </div>
 );
 })}
 </div>
 )}

 {view === 'resultados' && (
 <>
 <div className="text-secondary text-sm" style={{ marginBottom: 10 }}>
 Período: do dia 1º do mês atual até hoje. Comissão paga = repasses já registrados no Financeiro para as vendas do período.
 </div>
 <div className="kpi-grid">
 <div className="kpi"><div className="kpi__label">Vendas no período</div><div className="kpi__value">{totais.vendas}</div></div>
 <div className="kpi kpi--destaque"><div className="kpi__label">Receita gerada</div><div className="kpi__value">{formatCurrencyShort(totais.receita)}</div></div>
 <div className="kpi"><div className="kpi__label">Comissão paga</div><div className="kpi__value">{formatCurrencyShort(totais.comissaoPaga)}</div></div>
 <div className="kpi"><div className="kpi__label">Corretores</div><div className="kpi__value">{totais.corretores}</div></div>
 </div>

 <div className="card" style={{ padding: 0 }}>
 <table className="table">
 <thead>
 <tr>
 <th>Escuderia</th>
 <th className="numeric">Corretores</th>
 <th className="numeric">Vendas</th>
 <th className="numeric">Receita gerada</th>
 <th className="numeric">Comissão paga</th>
 <th className="numeric">Ticket médio</th>
 </tr>
 </thead>
 <tbody>
 {resultadosVisiveis.map((e: any) => (
 <tr key={e.id}>
 <td><span className="badge" style={{ background: `${e.cor}1a`, color: e.cor }}>{e.nome}</span></td>
 <td className="numeric">{Number(e.corretores) || 0}</td>
 <td className="numeric font-semibold">{Number(e.vendas) || 0}</td>
 <td className="numeric money">{formatCurrencyShort(Number(e.receita) || 0)}</td>
 <td className="numeric money">{formatCurrencyShort(Number(e.comissaoPaga) || 0)}</td>
 <td className="numeric money">{formatCurrencyShort(Number(e.ticketMedio) || 0)}</td>
 </tr>
 ))}
 {!resultadosVisiveis.length && (
 <tr><td colSpan={6}>{resultados ? <EmptyState size="sm" title="Nenhum resultado no período" /> : <span className="text-secondary">Carregando resultados…</span>}</td></tr>
 )}
 </tbody>
 </table>
 </div>
 </>
 )}
 </div>

 <Modal open={!!liderEquipe} onClose={() => setLiderEquipe(null)} title={liderEquipe ? `Líder de ${liderEquipe.nome}` : ''} subtitle="Busque por nome ou telefone e clique pra atribuir">
 {liderEquipe && (
 <div>
 <input
 className="field__input"
 style={{ marginBottom: 10 }}
 placeholder="Buscar por nome ou telefone…"
 value={liderBusca}
 onChange={(e) => setLiderBusca(e.target.value)}
 autoFocus
 />
 <div style={{ display: 'grid', gap: 6, maxHeight: 'min(48vh, 380px)', overflowY: 'auto' }}>
 {candidatosLider.slice(0, 60).map((c: any) => (
 <button
 key={c.userId}
 className="btn btn--secondary"
 disabled={liderBusy}
 style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-start', textAlign: 'left' }}
 onClick={() => atribuirLider(c.userId, c.nome)}
 >
 <span className="avatar avatar--sm" style={{ flexShrink: 0 }}>{(c.nome || '?').split(' ').map((s: string) => s[0]).join('').slice(0, 2).toUpperCase()}</span>
 <span style={{ minWidth: 0 }}>
 <span className="font-semibold text-sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.nome}</span>
 <span className="text-secondary" style={{ fontSize: 12 }}>{c.sub}{c.phone ? ` · ${c.phone}` : ''}</span>
 </span>
 </button>
 ))}
 {!candidatosLider.length && <span className="text-secondary text-sm">Ninguém encontrado com essa busca.</span>}
 </div>
 </div>
 )}
 </Modal>

 <Modal open={open} onClose={() => setOpen(false)} title="Nova Equipe" subtitle="Escuderia comercial">
 <form onSubmit={submit}>
 <div className="form-grid form-grid--single">
 <div className="field">
 <label className="field__label">Nome <span className="field__required">*</span></label>
 <input name="nome" className="field__input" required placeholder="Ex: Time Litoral" />
 </div>
 <div className="field">
 <label className="field__label">Descrição</label>
 <input name="descricao" className="field__input" placeholder="O que essa equipe faz?" />
 </div>
 <div className="field">
 <label className="field__label">Cor da equipe</label>
 <input name="cor" type="color" className="field__input" defaultValue="#0E7C9B" style={{ height: 44, padding: 4 }} />
 </div>
 <div className="field">
 <label className="field__label">Meta mensal de VGV (R$)</label>
 <input name="metaMensal" type="text" inputMode="numeric" className="field__input" placeholder="R$ 2.000.000,00" onChange={(e) => { e.currentTarget.value = maskMoedaBR(e.currentTarget.value); }} />
 </div>
 </div>
 <div className="flex gap-2" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
 <button type="button" className="btn btn--secondary" onClick={() => setOpen(false)}>Cancelar</button>
 <button type="submit" className="btn btn--primary">Criar Equipe</button>
 </div>
 </form>
 </Modal>
 </>
 );
}

function Shell({ children, onNew }: { children: React.ReactNode; onNew?: () => void }) {
 return (
 <>
 <Topbar
 title="Equipes"
 right={onNew ? <button className="btn btn--primary btn--sm" onClick={onNew}>+ Nova Equipe</button> : undefined}
 />
 <div className="main__content">
 <PageHeader breadcrumb="Gestão · Equipes" title="Equipes Comerciais" />
 {children}
 </div>
 </>
 );
}
