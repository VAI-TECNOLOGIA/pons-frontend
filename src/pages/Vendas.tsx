import { useState, useRef, useEffect } from 'react';
import { CampoData } from '../components/CampoData';

import { useSearchParams } from 'react-router-dom';
import { Topbar, PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Auth } from '../lib/auth';
import { Icon } from '../components/Icon';
import { formatCurrencyShort, formatCurrencyExact, initials, formatDate } from '../lib/format';
import { Api, recursosDoServidor } from '../lib/api';
import { useApi, ErrorBlock, LoadingBlock } from '../lib/useApi';
import { useToast } from '../lib/toast';
import { useConfirm } from '../lib/confirm';
import { useKanbanDnd } from '../lib/useKanbanDnd';
import { exportarXlsx } from '../lib/xlsx-simple';
import { CampoCnpj } from '../components/CampoCnpj';
import { BuscaSelect } from '../components/BuscaSelect';
import { MultiFiltro } from '../components/MultiFiltro';
import { SortTh, Paginacao, type Ordem } from '../components/SortTh';
import type { CnpjInfo } from '../lib/consultaCnpj';
import { maskCPF, validaCPF, maskTelefone, validaTelefone, validaEmail, idadeEmAnos, brParaIso, maskMoedaBR, formatMoedaBR, parseMoedaBR, maskCEP, buscaCEP } from '../lib/mascaras';

export const STATUS_MAP: Record<string, [string, string]> = {
 PRE_ANALISE: ['analysis', 'Aguardando envio à construtora'],
 AGUARDANDO_APROVACAO_PAULO: ['analysis', 'Aguardando Paulo'], // virtual (aguardandoAprovacao)
 ANALISE_JURIDICA: ['analysis', 'Análise jurídica'],
 AGUARDANDO_CONSTRUTORA: ['analysis', 'Aguardando construtora'],
 CONTRATO_EM_CONFECCAO: ['analysis', 'Contrato em confecção'],
 CONTRATO_EM_CONFERENCIA: ['signature', 'Contrato em conferência'],
 CONTRATO_EM_ALTERACAO: ['signature', 'Contrato em alteração'],
 EM_ASSINATURA: ['signature', 'Em assinatura'],
 ASSINADO: ['signed', 'Assinado'],
 ASSINADO_AGUARDANDO_PAGAMENTO: ['signature', 'Assinado — aguardando pagamento'],
 VENCIDO: ['cancelled', 'Vencido'], // automático: parcela vencida sem pagamento (Marcelo 08/09)
 INADIMPLENTE: ['cancelled', 'Inadimplente'], // legado
 PAGO: ['signed', 'Pago'],
 AGUARDANDO_REPASSE: ['analysis', 'Aguardando repasse de comissão da construtora'],
 AGUARDANDO_REPASSE_CORRETOR: ['analysis', 'Aguardando repasse para o corretor'],
 CONTRATO_QUITADO: ['signed', 'Contrato Quitado'],
 CANCELADO: ['cancelled', 'Cancelado'],
};

// Ordem do dropdown de status (pedido da Glaucia 29/07): fluxo limpo do contrato.
// Fora daqui: "Aguardando construtora" e o "Contrato em confecção" duplicado
// (CONTRATO_EM_CONFECCAO) — legados. Se a venda já estiver num deles, o select
// injeta a opção atual pra ela continuar visível/editável.
export const STATUS_DROPDOWN = [
 'PRE_ANALISE',
 'CONTRATO_EM_CONFECCAO',
 'CONTRATO_EM_CONFERENCIA',
 'CONTRATO_EM_ALTERACAO',
 'EM_ASSINATURA',
 'ASSINADO',
 'ASSINADO_AGUARDANDO_PAGAMENTO',
 'VENCIDO',
 'PAGO',
 'AGUARDANDO_REPASSE',
 'AGUARDANDO_REPASSE_CORRETOR',
 'CONTRATO_QUITADO',
 'CANCELADO',
];

const ESTADO_CIVIL = [
 'Solteiro(a)',
 'Casado(a)',
 'Casado(a) — comunhão total de bens',
 'Casado(a) — separação total de bens',
 'União estável',
 'Divorciado(a)',
 'Viúvo(a)',
];

// Estados civis que EXIGEM (obrigatório) dados do cônjuge/companheiro(a).
const EXIGE_CONJUGE = new Set(['Casado(a)', 'União estável']);
// Casados em comunhão/separação total: MOSTRA os campos do cônjuge, porém
// OPCIONAIS (pedido do financeiro Marcelo 27/07 — antes nem apareciam).
const MOSTRA_CONJUGE = new Set([
  'Casado(a)', 'União estável',
  'Casado(a) — comunhão total de bens', 'Casado(a) — separação total de bens',
]);

// Estados civis (reusado no select do 2º comprador/sociedade).
const ESTADOS_CIVIS = ['Solteiro(a)', 'Casado(a)', 'Casado(a) — comunhão total de bens', 'Casado(a) — separação total de bens', 'União estável', 'Divorciado(a)', 'Viúvo(a)'];
// Um titular adicional (comprador em sociedade) — mesmos dados de qualificação do contrato.
// Os demais titulares têm os mesmos campos e obrigatoriedade do 1º (Gláucia 11/11).
type SocioCompra = { nome: string; cpf: string; rg: string; nascimento: string; profissao: string; estadoCivil: string; endereco: string; participacao: string;
 email: string; telefone: string; internacional: boolean; cep: string; logradouro: string; numero: string; complemento: string; bairro: string; cidade: string; uf: string };
const socioCompraVazio = (): SocioCompra => ({ nome: '', cpf: '', rg: '', nascimento: '', profissao: '', estadoCivil: '', endereco: '', participacao: '',
 email: '', telefone: '', internacional: false, cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' });
const enderecoSocio = (s: SocioCompra) => (s.logradouro
 ? [`${s.logradouro}${s.numero ? `, ${s.numero}` : ''}${s.complemento ? ` - ${s.complemento}` : ''}`, s.bairro, `${s.cidade}${s.uf ? `/${s.uf}` : ''}`, s.cep ? `CEP ${s.cep}` : ''].filter(Boolean).join(', ')
 : s.endereco);

// Origem gravada no lead → rótulo humano + classificação de comissão.
// Tráfego pago/portais = LEAD (desconto campanha); campanha WhatsApp/base = BASE; resto = orgânica.
const ORIGEM_LEAD_INFO: Record<string, { rotulo: string; comissao: 'LEAD' | 'BASE' | 'ORGANICA' }> = {
 META_ADS: { rotulo: 'Tráfego pago (Meta Ads)', comissao: 'LEAD' },
 GOOGLE: { rotulo: 'Tráfego pago (Google)', comissao: 'LEAD' },
 SITE: { rotulo: 'Site Grupo Pons', comissao: 'LEAD' },
 LANDING_PAGE: { rotulo: 'Landing page', comissao: 'LEAD' },
 SIMULADOR: { rotulo: 'Simulador do site', comissao: 'LEAD' },
 AVALIACAO: { rotulo: 'Avaliação do site', comissao: 'LEAD' },
 ZAP: { rotulo: 'ZAP Imóveis', comissao: 'LEAD' },
 WHATSAPP: { rotulo: 'Campanha WhatsApp (base)', comissao: 'BASE' },
 CAMPANHA: { rotulo: 'Campanha (base)', comissao: 'BASE' },
 IMPORTACAO: { rotulo: 'Base importada', comissao: 'BASE' },
 BASE: { rotulo: 'Base da casa', comissao: 'BASE' },
 MANUAL: { rotulo: 'Network', comissao: 'ORGANICA' }, // lead cadastrado à mão pelo corretor (Gláucia 11/11)
};
// Nomenclatura da origem na venda (Gláucia 12/11): quatro opções; códigos crus e nomes antigos viram uma delas.
const ORIGEM_TRAFEGO = 'Gestor de Tráfego da imobiliária (Vinicius)';
const ORIGEM_BASE = 'Lázaro - Base da Imobiliária';
const ORIGEM_NETWORK = 'Network';
const ORIGEM_INDIVIDUAL = 'Campanha Individual';
// Gláucia 12/11: Orgânico (redes sociais, sem desconto) e Indicação (% de quem indicou sai depois da nota).
const ORIGEM_ORGANICO = 'Orgânico';
const ORIGEM_INDICACAO = 'Indicação';
// Gláucia 01/12: Compra Individual, sem desconto de campanha.
const ORIGEM_COMPRA_INDIVIDUAL = 'Compra Individual';
const ROTULOS_ORIGEM = [ORIGEM_TRAFEGO, ORIGEM_BASE, ORIGEM_NETWORK, ORIGEM_INDIVIDUAL, ORIGEM_ORGANICO, ORIGEM_INDICACAO, ORIGEM_COMPRA_INDIVIDUAL];
const COMISSAO_DO_ROTULO: Record<string, 'LEAD' | 'BASE' | 'ORGANICA'> = { [ORIGEM_TRAFEGO]: 'LEAD', [ORIGEM_BASE]: 'BASE', [ORIGEM_NETWORK]: 'ORGANICA', [ORIGEM_INDIVIDUAL]: 'ORGANICA', [ORIGEM_ORGANICO]: 'ORGANICA', [ORIGEM_INDICACAO]: 'ORGANICA', [ORIGEM_COMPRA_INDIVIDUAL]: 'ORGANICA' };
const ORIGEM_ANTIGA: Record<string, string> = {
 'tráfego pago': ORIGEM_TRAFEGO, 'gestor de tráfego da imobiliária (vinícius)': ORIGEM_TRAFEGO,
 'lead lázaro': ORIGEM_BASE, 'base da imobiliária': ORIGEM_BASE,
 'tráfego pago sem o gestor da imobiliária': ORIGEM_INDIVIDUAL, manual: ORIGEM_NETWORK,
};
const ROTULO_DA_COMISSAO: Record<string, string> = { LEAD: ORIGEM_TRAFEGO, BASE: ORIGEM_BASE, ORGANICA: ORIGEM_NETWORK };
const rotuloOrigemVenda = (o?: string | null, comissao?: string | null): string | null => {
 const s = String(o || '').trim();
 const achado = ROTULOS_ORIGEM.find((r) => r.toLowerCase() === s.toLowerCase());
 if (achado) return achado;
 if (ORIGEM_ANTIGA[s.toLowerCase()]) return ORIGEM_ANTIGA[s.toLowerCase()];
 if (comissao && ROTULO_DA_COMISSAO[comissao]) return ROTULO_DA_COMISSAO[comissao];
 return s || null;
};
function origemDoLead(origem?: string | null) {
 if (!origem) return null;
 return ORIGEM_LEAD_INFO[origem] || { rotulo: origem, comissao: 'ORGANICA' as const };
}

// Origem manual (venda sem lead vinculado). A classe de comissão define o rateio:
// LEAD → Gestor de Tráfego (Vinícius) recebe a campanha 6,5%+6,5%; BASE → lázaro
// 3%/1%; ORGANICA → sem desconto, o Gestor de Tráfego NÃO participa.
const ORIGENS_MANUAIS: { rotulo: string; comissao: 'LEAD' | 'BASE' | 'ORGANICA' }[] = [
 { rotulo: ORIGEM_TRAFEGO, comissao: 'LEAD' },
 { rotulo: ORIGEM_BASE, comissao: 'BASE' },
 { rotulo: ORIGEM_NETWORK, comissao: 'ORGANICA' },
 { rotulo: ORIGEM_INDIVIDUAL, comissao: 'ORGANICA' },
 { rotulo: ORIGEM_ORGANICO, comissao: 'ORGANICA' },
 { rotulo: ORIGEM_INDICACAO, comissao: 'ORGANICA' },
 { rotulo: ORIGEM_COMPRA_INDIVIDUAL, comissao: 'ORGANICA' },
];

// Documentos exigidos — padrão imobiliária, por tipo de comprador e estado civil.
function docsNecessarios(tipo: 'PF' | 'PJ', estadoCivil: string): string[] {
 if (tipo === 'PJ') {
 return [
 'Cartão CNPJ',
 'Contrato social e últimas alterações',
 'RG e CPF dos sócios-administradores',
 'Comprovante de endereço da empresa',
 'Comprovante do Arras (sinal)',
 ];
 }
 const base = ['RG e CPF (ou CNH) — frente e verso', 'Comprovante de residência atualizado', 'Comprovante do Arras (sinal)'];
 switch (estadoCivil) {
 case 'Casado(a)':
 return [...base, 'Certidão de casamento', 'RG e CPF (ou CNH) do cônjuge', 'Pacto antenupcial registrado (se houver)'];
 case 'Casado(a) — comunhão total de bens':
 return [...base, 'Certidão de casamento', 'RG e CPF (ou CNH) do cônjuge', 'Pacto antenupcial de comunhão total de bens registrado'];
 case 'Casado(a) — separação total de bens':
 return [...base, 'Certidão de casamento', 'Pacto antenupcial de separação total de bens registrado'];
 case 'União estável':
 return [...base, 'Declaração ou escritura de união estável', 'RG e CPF (ou CNH) do(a) companheiro(a)'];
 case 'Divorciado(a)':
 return [...base, 'Certidão de casamento com averbação do divórcio'];
 case 'Viúvo(a)':
 return [...base, 'Certidão de casamento', 'Certidão de óbito do cônjuge'];
 case 'Solteiro(a)':
 return [...base, 'Certidão de nascimento'];
 default:
 return base;
 }
}

// Origem legível + marca as de tráfego pago (evidência p/ o Gestor de Tráfego).
function fmtOrigemLead(o?: string): string {
  if (!o) return '—';
  const map: Record<string, string> = {
    META_ADS: 'Meta Ads (tráfego pago)', GOOGLE: 'Google Ads (tráfego pago)', INSTAGRAM: 'Instagram',
    SITE: 'Site', LANDING_PAGE: 'Landing page', ZAP: 'Zap Imóveis', SIMULADOR: 'Simulador', AVALIACAO: 'Avaliação',
    WHATSAPP: 'WhatsApp', CAMPANHA: 'Campanha', IMPORTACAO: 'Importação', BASE: 'Base', INDICACAO: 'Indicação', MANUAL: 'Manual',
  };
  return map[o] || String(o).replace(/_/g, ' ');
}

// Bloco de evidência: por que a venda precisa da análise do Gestor de Tráfego —
// mostra a origem que o corretor marcou vs. o lead de tráfego que o sistema achou.
function EvidenciaTrafego({ v }: { v: any }) {
  const ln = v.leadNegado;
  return (
    <div style={{ marginTop: 6, fontSize: 12, background: 'rgba(0,0,0,0.05)', border: '1px solid var(--border-subtle, rgba(0,0,0,0.10))', borderRadius: 8, padding: '8px 10px', lineHeight: 1.5 }}>
      <div>
        <strong>Por que precisa da sua análise:</strong> o corretor marcou a origem como <strong>{v.origemLead || '—'}</strong> (orgânica, sem comissão de tráfego),
        {ln ? ' mas o sistema encontrou este cliente na base como um lead que já existia:' : ' mas o sistema entende que pode ser um lead da base.'}
      </div>
      {ln && (
        <ul style={{ margin: '6px 0 0', paddingLeft: 16 }}>
          <li>Origem do lead na base: <strong>{fmtOrigemLead(ln.origem)}</strong></li>
          {ln.campanha && <li>Campanha: {ln.campanha}</li>}
          {ln.conjuntoAnuncio && <li>Anúncio / conjunto: {ln.conjuntoAnuncio}</li>}
          {ln.formularioNome && <li>Formulário / produto: {ln.formularioNome}</li>}
          <li>Recebido em: {ln.createdAt ? new Date(ln.createdAt).toLocaleDateString('pt-BR') : '—'}{ln.nome ? ` · lead: ${ln.nome}` : ''}</li>
        </ul>
      )}
      <div style={{ marginTop: 6 }}><strong>Observação do corretor:</strong> {v.formulario?.origemLeadContestacao ? v.formulario.origemLeadContestacao : '— (sem observação)'}</div>
      <div style={{ marginTop: 4, opacity: 0.8 }}>Se for o mesmo cliente, a venda deve pagar comissão de tráfego pago. Compare os dados e decida.</div>
    </div>
  );
}

// Distribui as parcelas da entrada (em CENTAVOS): cada parcela = entrada ÷ nº; a
// ARRAS ("sinal, no ato") sai da 1ª parcela e transborda pra 2ª, 3ª… se for maior
// que uma parcela (evita parcela negativa). As parcelas somam (entrada − arras) —
// a arras é paga à parte. Ex.: entrada 20.000, arras 2.000, 2x → [8.000, 10.000].
function distribuirParcelasEntradaCents(entradaCents: number, arrasCents: number, n: number): number[] {
  n = Math.max(1, Math.floor(n) || 1);
  const base = Math.floor(entradaCents / n);
  const slots = Array.from({ length: n }, () => base);
  slots[n - 1] += entradaCents - slots.reduce((a, b) => a + b, 0); // última absorve o arredondamento → soma = entrada
  let resto = Math.max(0, arrasCents);
  for (let i = 0; i < n && resto > 0; i++) {
    const tira = Math.min(slots[i], resto);
    slots[i] -= tira; resto -= tira;
  }
  return slots; // soma = entrada − arras
}

// Edita a negociação de uma venda (valor, entrada/parcelas, mensais, reforços).
// Recompõe parcelas da entrada e comissão no backend. Só antes de haver pagamento.
// Soma meses a 'AAAA-MM-DD' sem pular de mês: 31/01 + 1 = 28/02 (o Date do JS dava 03/03
// e as parcelas saíam fora de ordem — venda 2026-32618, 19/10).
export function somaMesesISO(iso: string, n: number): string {
  const [a, mo, d] = iso.split('-').map(Number);
  const ultimo = new Date(a, mo - 1 + n + 1, 0).getDate();
  const dt = new Date(a, mo - 1 + n, Math.min(d, ultimo));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
const hojeMais1MesISO = () => { const t = new Date(); return somaMesesISO(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`, 1); };

export function EditarNegociacaoModal({ venda, onClose, onSaved }: { venda: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const f = venda.formulario || {};
  const m = (n: any) => (n != null && n !== '' ? maskMoedaBR(String(Math.round(Number(n) * 100))) : '');
  const [salvando, setSalvando] = useState(false);
  const [valorVenda, setValorVenda] = useState(m(venda.valorVenda));
  const [entradaTotal, setEntradaTotal] = useState(m(venda.entradaTotal));
  const [arras, setArras] = useState(m(f.arrasValor));
  const [parcelas, setParcelas] = useState(String(venda.entradaParcelas ?? 1));
  const [venc1, setVenc1] = useState('');
  // Parcelas da entrada com valor editável (cliente que não quer parcelas iguais).
  const [parcelasDet, setParcelasDet] = useState<{ valor: string; venc: string }[]>([]);
  const [parcTocadas, setParcTocadas] = useState(false); // true = usuário mexeu nos valores
  const [parcAtuais, setParcAtuais] = useState(false); // true = abriu com as parcelas já gravadas
  const [mensaisValor, setMensaisValor] = useState(m(f.mensaisValor));
  const [mensaisQtd, setMensaisQtd] = useState(String(f.mensaisQtd ?? ''));
  const [mensaisDia, setMensaisDia] = useState(String(f.mensaisMelhorDia ?? ''));
  const [mensaisInicio, setMensaisInicio] = useState(String(f.mensaisInicio ?? ''));
  const [anuaisValor, setAnuaisValor] = useState(m(f.anuaisValor));
  const [anuaisQtd, setAnuaisQtd] = useState(String(f.anuaisQtd ?? ''));
  const [anuaisInicio, setAnuaisInicio] = useState(String(f.anuaisInicio ?? ''));
  const [anuaisPeriodicidade, setAnuaisPeriodicidade] = useState(String(f.anuaisPeriodicidade ?? 'ANUAL'));
  // Faixas (parcelas mistas): mensais/reforços com valores diferentes por bloco.
  // Ex.: mensais 100x de R$ 1.990 + 20x de outro; reforços 3x de 25.000 + 7x de 59.000.
  const [mensaisPorFaixa, setMensaisPorFaixa] = useState(Array.isArray(f.mensaisDetalhe) && f.mensaisDetalhe.length > 0);
  const [faixasMensais, setFaixasMensais] = useState<{ qtd: string; valor: string; venc: string }[]>(
    Array.isArray(f.mensaisDetalhe) && f.mensaisDetalhe.length
      ? f.mensaisDetalhe.map((x: any) => ({ qtd: String(x.qtd ?? ''), valor: m(x.valor), venc: x.inicio || '' }))
      : [{ qtd: '', valor: '', venc: '' }],
  );
  // Reforços gravados um a um (faixas ou parcelados no cadastro): abre com eles em
  // faixas. Antes abria zerado e a soma não fechava o VGV, então nada salvava
  // (Gláucia 28/11, venda Kansas City 907). Junta os consecutivos de mesmo valor
  // cujas datas seguem a periodicidade; o resto vira faixa de 1.
  const faixasReforcosGravadas = (() => {
    const det = Array.isArray(f.anuaisDetalhe) ? f.anuaisDetalhe.filter(Boolean) : [];
    if (!det.length) return null;
    const passo = passoReforco(f.anuaisPeriodicidade);
    const out: { qtd: string; valor: string; venc: string; posChaves?: boolean; _n: number; _v: number }[] = [];
    for (const p of det) {
      const v = Number(p.valor) || 0;
      const venc = String(p.vencimento || '').slice(0, 10);
      const pos = !!p.posChaves;
      const last = out[out.length - 1];
      const esperado = last && last.venc ? somaMesesISO(last.venc, last._n * passo) : '';
      if (last && last._v === v && !!last.posChaves === pos && ((!last.venc && !venc) || (venc && venc === esperado))) {
        last._n += 1; last.qtd = String(last._n);
      } else {
        out.push({ qtd: '1', valor: m(v), venc, ...(pos ? { posChaves: true } : {}), _n: 1, _v: v });
      }
    }
    return out.map(({ _n, _v, ...x }) => x);
  })();
  const [reforcosPorFaixa, setReforcosPorFaixa] = useState(!!faixasReforcosGravadas);
  const [faixasReforcos, setFaixasReforcos] = useState<{ qtd: string; valor: string; venc: string; posChaves?: boolean }[]>(faixasReforcosGravadas || [{ qtd: '', valor: '', venc: '' }]);
  const [chaves, setChaves] = useState(m(f.chavesValor));
  const [permuta, setPermuta] = useState(m(f.permutaValor));
  // Parte paga FORA do parcelamento (financiamento / direto com a construtora). Precisa
  // ser editável aqui pra fechar o VGV — tanto pra DECLARAR financiamento quanto pra
  // corrigir saldo lançado a mais (vendas que estouravam o VGV).
  const [saldoRem, setSaldoRem] = useState(m(f.saldoRemanescente));
  // Porcentagens da venda (Jú 27/10): a venda guarda as do dia do lançamento; mudar o
  // cadastro do corretor/empreendimento não mexe nela. Só CEO, Dir. financeiro, Adm e Sócio da unidade mudam.
  const podePct = ['CEO', 'DIRETOR_FINANCEIRO', 'ADMINISTRATIVO', 'SOCIO_UNIDADE'].includes(Auth.user?.role || '');
  const pctTxt = (n: any) => (n != null && n !== '' && Number.isFinite(Number(n)) ? String(Number(n)).replace('.', ',') : '');
  const [pctComissao, setPctComissao] = useState(pctTxt(venda.percentualComissao));
  const [pctCorretor, setPctCorretor] = useState('');
  // % que vale quando a venda não tem % digitada: o do tempo de casa (55 ou 50). Antes o campo
  // vazio mostrava "50" de exemplo e parecia que a conta usava 50% (Gláucia 10/12, Kóra 1107).
  const [pctCorretorPadrao, setPctCorretorPadrao] = useState('');
  const [pctOrig, setPctOrig] = useState<{ com: string; cor: string }>({ com: pctTxt(venda.percentualComissao), cor: '' });
  const [comissaoPaga, setComissaoPaga] = useState(false);
  // "Tem nota fiscal" (Márcio 29/10): mesma permissão e mesma trava das porcentagens.
  const [temNf, setTemNf] = useState(!!venda.temNotaFiscal);
  const [temNfOrig, setTemNfOrig] = useState(!!venda.temNotaFiscal);
  // Quem emite a nota (Gláucia 03/11): a imobiliária (comissão inteira) ou o corretor (a dele).
  const [nfPor, setNfPor] = useState<string>(venda.nfEmitidaPor === 'CORRETOR' ? 'CORRETOR' : 'IMOBILIARIA');
  const [nfPorOrig, setNfPorOrig] = useState<string>(venda.nfEmitidaPor === 'CORRETOR' ? 'CORRETOR' : 'IMOBILIARIA');
  // Comissão em valor fechado e em quantas parcelas ela entra (Gláucia 30/10).
  const [comValor, setComValor] = useState('');
  const [comParcelas, setComParcelas] = useState('');
  const [comParcelasOrig, setComParcelasOrig] = useState('');
  // Origem do cliente para a comissão (Gláucia 05/11, venda 00710): tráfego 6,5%, Lázaro 3% ou network.
  const [origemCom, setOrigemCom] = useState('');
  const [origemComOrig, setOrigemComOrig] = useState('');
  // Indicação (Gláucia 12/11): % de quem indicou e o nome.
  const [indPct, setIndPct] = useState('');
  const [indNome, setIndNome] = useState('');
  const [indOrig, setIndOrig] = useState({ pct: '', nome: '' });
  const lerPct = (t: string) => { const n = Number(String(t).replace(/\s|%/g, '').replace(',', '.')); return t.trim() && Number.isFinite(n) ? n : null; };

  // Abre com as parcelas como estão gravadas (valor e vencimento). Antes a tela
  // recalculava tudo (arras saindo da 1ª, vencimento a partir de hoje + 1 mês) e
  // quem só queria trocar as datas salvava valores diferentes sem perceber
  // (venda #00719, 15/10). Se o nº gravado não bate com as parcelas, recalcula.
  useEffect(() => {
    let vivo = true;
    Api.venda(venda.id).then((v: any) => {
      if (vivo && v) {
        setPctComissao(pctTxt(v.percentualComissao));
        setPctCorretor(pctTxt(v.splitCorretorPct));
        setPctCorretorPadrao(v.splitVariante === '50_50' ? '50' : '55');
        setPctOrig({ com: pctTxt(v.percentualComissao), cor: pctTxt(v.splitCorretorPct) });
        setComissaoPaga((v.beneficiarios || []).some((b: any) => (Number(b.valorPago) || 0) > 0));
        setTemNf(!!v.temNotaFiscal);
        setTemNfOrig(!!v.temNotaFiscal);
        setNfPor(v.nfEmitidaPor === 'CORRETOR' ? 'CORRETOR' : 'IMOBILIARIA');
        setNfPorOrig(v.nfEmitidaPor === 'CORRETOR' ? 'CORRETOR' : 'IMOBILIARIA');
        setComParcelas(v.comissaoParcelas ? String(v.comissaoParcelas) : '');
        setComParcelasOrig(v.comissaoParcelas ? String(v.comissaoParcelas) : '');
        const og = v.origemComissao || (v.isLead ? (v.lazaroEstrategia === 'LAZARO' ? 'BASE' : 'LEAD') : 'ORGANICA');
        const rot = rotuloOrigemVenda(v.origemLead, og) || ROTULO_DA_COMISSAO[og];
        const rotOk = COMISSAO_DO_ROTULO[rot] === og ? rot : ROTULO_DA_COMISSAO[og];
        setOrigemCom(rotOk);
        setOrigemComOrig(rotOk);
        setIndPct(pctTxt(v.percentualIndicacao));
        setIndNome(v.indicadorNome || '');
        setIndOrig({ pct: pctTxt(v.percentualIndicacao), nome: v.indicadorNome || '' });
      }
      const pags = [...(v?.pagamentos || [])].sort((a: any, b: any) => (a.numero || 0) - (b.numero || 0));
      if (!vivo || !pags.length || pags.length !== Number(venda.entradaParcelas ?? pags.length)) return;
      setParcelasDet(pags.map((p: any) => ({ valor: formatMoedaBR(Number(p.valor) || 0), venc: String(p.vencimento || '').slice(0, 10) })));
      setVenc1(String(pags[0].vencimento || '').slice(0, 10));
      setParcTocadas(true);
      setParcAtuais(true);
    }).catch(() => { /* sem as parcelas: segue com o cálculo */ });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venda.id]);

  // Trocar o 1º vencimento com as parcelas já definidas: só reposiciona as datas
  // (uma por mês a partir dele) e mantém os valores.
  const mudarVenc1 = (iso: string) => {
    setVenc1(iso);
    if (!parcTocadas || !iso) return;
    setParcelasDet((cur) => cur.map((x, i) => ({ ...x, venc: somaMesesISO(iso, i) })));
  };
  // Mudar entrada ou arras redistribui os valores das parcelas.
  const mudarEntrada = (v: string) => { setParcTocadas(false); setEntradaTotal(v); };
  const mudarArras = (v: string) => { setParcTocadas(false); setArras(v); };

  // Pré-preenche as parcelas da entrada (base = entrada ÷ nº; arras sai da 1ª).
  // Enquanto o usuário não editar os valores, recalcula ao mudar entrada/arras/nº/1º venc.
  useEffect(() => {
    const entradaV = parseMoedaBR(entradaTotal) || 0;
    const arrasV = parseMoedaBR(arras) || 0;
    const n = Math.max(1, Number(parcelas) || 1);
    if (parcTocadas) {
      setParcelasDet((cur) => {
        if (cur.length === n) return cur;
        const arr = cur.slice(0, n);
        while (arr.length < n) arr.push({ valor: '', venc: '' });
        return arr;
      });
      return;
    }
    if (entradaV <= 0) { setParcelasDet([]); return; }
    const cents = (x: number) => Math.round(x * 100);
    const slots = distribuirParcelasEntradaCents(cents(entradaV), cents(arrasV), n);
    const base = venc1 || hojeMais1MesISO();
    setParcelasDet(slots.map((v, i) => ({ valor: formatMoedaBR(Math.max(0, v) / 100), venc: somaMesesISO(base, i) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entradaTotal, arras, parcelas, venc1, parcTocadas]);

  const salvar = async () => {
    const vv = parseMoedaBR(valorVenda) || 0;
    if (vv <= 0) { toast.error('Informe o valor da venda.'); return; }
    const n = Math.max(1, Number(parcelas) || 1);
    const ent = parseMoedaBR(entradaTotal) || 0;
    const arr = parseMoedaBR(arras) || 0;
    // Reconciliação com o VGV (mesma trava do backend): não salva sem fechar. Faixas
    // de mensais e saldo remanescente (financiamento) não são editados aqui → usa os
    // já salvos pra não barrar venda que já fechava por eles.
    {
      const mensaisT = mensaisPorFaixa
        ? faixasMensais.reduce((a, fx) => a + parseMoedaBR(fx.valor) * (Number(fx.qtd) || 0), 0)
        : (parseMoedaBR(mensaisValor) || 0) * (Number(mensaisQtd) || 0);
      const anuaisT = reforcosPorFaixa
        ? faixasReforcos.reduce((a, fx) => a + parseMoedaBR(fx.valor) * (Number(fx.qtd) || 0), 0)
        : (parseMoedaBR(anuaisValor) || 0) * (Number(anuaisQtd) || 0);
      const soma = ent + mensaisT + anuaisT + (parseMoedaBR(chaves) || 0) + (parseMoedaBR(permuta) || 0) + (parseMoedaBR(saldoRem) || 0);
      // Exato, sem centavo (GPI Admin 21/10) — só meio centavo pra ruído de float. Igual ao cadastro/backend.
      if (Math.abs(soma - vv) > 0.005) {
        const dif = vv - soma;
        toast.error(dif > 0
          ? `Faltam ${formatMoedaBR(dif)} pra fechar o VGV (soma ${formatMoedaBR(soma)}). Ajuste os valores ou lance a diferença como financiamento/saldo.`
          : `A soma passa ${formatMoedaBR(Math.abs(dif))} do VGV. Reduza algum valor.`);
        return;
      }
    }
    // Parcelas da entrada: usa os valores (editáveis) da tela. A soma tem que
    // fechar com (entrada − arras) — a arras é paga à parte ("no ato").
    const alvo = Math.max(0, ent - arr);
    const detalhe = parcelasDet.map((p) => ({ valor: parseMoedaBR(p.valor) || 0, vencimento: p.venc || null }));
    // Toda parcela precisa de data válida e em ordem (antes, data vazia ou 31/04 virava
    // "hoje + N meses" no servidor e a 4ª parcela caía em 19/02).
    for (let i = 0; i < detalhe.length; i++) {
      const v = detalhe[i].vencimento || '';
      const [a, mo, d] = v.split('-').map(Number);
      const dt = new Date(a, (mo || 0) - 1, d || 0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || dt.getFullYear() !== a || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
        toast.error(`Informe uma data válida para a ${i + 1}ª parcela da entrada.`);
        return;
      }
      if (i > 0 && v < (detalhe[i - 1].vencimento || '')) {
        toast.error(`A ${i + 1}ª parcela vence antes da ${i}ª. Ajuste as datas para seguirem a ordem.`);
        return;
      }
    }
    const somaP = detalhe.reduce((a, p) => a + p.valor, 0);
    if (!detalhe.length || Math.abs(somaP - alvo) > 1) {
      toast.error(`A soma das parcelas da entrada (${formatMoedaBR(somaP)}) precisa fechar com entrada − arras (${formatMoedaBR(alvo)}).`);
      return;
    }
    // Reforços por faixa → expande em parcelas individuais (valor + vencimento).
    const expandirReforcos = () => {
      const passo = passoReforco(anuaisPeriodicidade);
      const out: { valor: number; vencimento: string | null; posChaves?: boolean }[] = [];
      for (const fx of faixasReforcos) {
        const qtd = Number(fx.qtd) || 0;
        const valor = parseMoedaBR(fx.valor) || 0;
        if (qtd <= 0) continue;
        // Mesma soma de meses da leitura (31/01 + 1 = 28/02): reabrir e salvar não mexe nas datas.
        const base = /^\d{4}-\d{2}-\d{2}$/.test(fx.venc || '') ? fx.venc : '';
        for (let i = 0; i < qtd; i++) {
          out.push({ valor, vencimento: base ? somaMesesISO(base, i * passo) : null, ...(fx.posChaves ? { posChaves: true } : {}) });
        }
      }
      return out;
    };
    // Porcentagens: só manda o que mudou (quem não pode mudar não manda nada).
    const pctExtra: any = {};
    if (podePct && !comissaoPaga) {
      if (pctComissao !== pctOrig.com) {
        const n = lerPct(pctComissao);
        if (n == null || n <= 0 || n > 100) { toast.error('Informe a % de comissão da venda (ex.: 5 ou 5,5).'); return; }
        pctExtra.percentualComissao = n;
      }
      if (pctCorretor !== pctOrig.cor) {
        const n = lerPct(pctCorretor);
        if (n == null || n <= 0 || n >= 100) { toast.error('Informe a % do corretor entre 1 e 99 (ex.: 50).'); return; }
        pctExtra.splitCorretorPct = n;
      }
      if (temNf !== temNfOrig) pctExtra.temNotaFiscal = temNf;
      if (temNf && nfPor !== nfPorOrig) pctExtra.nfEmitidaPor = nfPor;
      if (comParcelas !== comParcelasOrig) {
        const n = comParcelas.trim() ? Number(comParcelas) : null;
        if (n != null && !(Number.isInteger(n) && n >= 1)) { toast.error('Informe em quantas parcelas a comissão entra (ex.: 3) ou deixe em branco.'); return; }
        if (n != null && n > (Number(parcelas) || 1)) { toast.error(`A comissão entra em no máximo ${Number(parcelas) || 1} parcelas (as parcelas da entrada). Deixe em branco para uma por parcela.`); return; }
        pctExtra.comissaoParcelas = n;
      }
      if (origemCom && origemCom !== origemComOrig) {
        pctExtra.origemLead = origemCom;
        if (COMISSAO_DO_ROTULO[origemCom] !== COMISSAO_DO_ROTULO[origemComOrig]) pctExtra.origemComissao = COMISSAO_DO_ROTULO[origemCom];
      }
      if (origemCom === ORIGEM_INDICACAO && (indPct !== indOrig.pct || indNome !== indOrig.nome || origemCom !== origemComOrig)) {
        const n = indPct.trim() ? lerPct(indPct) : null;
        if (n == null || n <= 0 || n >= 100) { toast.error('Informe a % da indicação (ex.: 10).'); return; }
        pctExtra.origemLead = ORIGEM_INDICACAO;
        pctExtra.percentualIndicacao = n;
        pctExtra.indicadorNome = indNome.trim() || null;
      }
    }
    const payload: any = {
      ...pctExtra,
      valorVenda: vv,
      entradaTotal: ent,
      entradaParcelas: detalhe.length,
      entradaParcelasDetalhe: detalhe,
      arrasValor: arr || null,
      // Mensais: por faixa → mensaisFaixasDetalhe; simples → valor×qtd. Manda [] pra
      // limpar faixas quando volta ao simples.
      mensaisValor: mensaisPorFaixa ? null : (parseMoedaBR(mensaisValor) || null),
      mensaisQtd: mensaisPorFaixa ? (faixasMensais.reduce((a, fx) => a + (Number(fx.qtd) || 0), 0) || null) : (Number(mensaisQtd) || null),
      mensaisMelhorDia: Number(mensaisDia) || null,
      mensaisInicio: mensaisInicio.trim() || null,
      mensaisFaixasDetalhe: mensaisPorFaixa
        ? faixasMensais.filter((fx) => (Number(fx.qtd) || 0) > 0).map((fx) => ({ qtd: Number(fx.qtd), valor: parseMoedaBR(fx.valor), inicio: fx.venc || null }))
        : [],
      // Reforços: por faixa → anuaisParcelasDetalhe (expandido); simples → valor×qtd.
      anuaisValor: reforcosPorFaixa ? null : (parseMoedaBR(anuaisValor) || null),
      anuaisQtd: reforcosPorFaixa ? (faixasReforcos.reduce((a, fx) => a + (Number(fx.qtd) || 0), 0) || null) : (Number(anuaisQtd) || null),
      anuaisInicio: anuaisInicio.trim() || null,
      anuaisPeriodicidade: anuaisPeriodicidade || null,
      anuaisParcelasDetalhe: reforcosPorFaixa ? expandirReforcos() : [],
      chavesValor: parseMoedaBR(chaves) || null,
      permutaValor: parseMoedaBR(permuta) || 0,
      saldoRemanescente: parseMoedaBR(saldoRem) || 0,
    };
    setSalvando(true);
    try {
      const r: any = await Api.vendaEditarNegociacao(venda.id, payload);
      toast.success(r?.aguardandoAprovacao ? 'Salvo — acima de 4x, foi para aprovação do Paulo.' : 'Negociação atualizada.');
      onSaved();
    } catch (err: any) {
      const msg = err?.message || 'falha';
      // O servidor já explica o motivo (comissão paga, parcela paga que sairia do plano...).
      toast.error(msg === 'ja_pago' ? 'Esta venda já tem comissão paga a um beneficiário. Ajuste com o financeiro.' : msg);
    } finally { setSalvando(false); }
  };

  const campo = (label: string, node: React.ReactNode) => (
    <div className="field"><label className="field__label">{label}</label>{node}</div>
  );
  const money = (v: string, set: (s: string) => void, ph = 'R$ 0,00') => (
    <input className="field__input" inputMode="numeric" placeholder={ph} value={v} onChange={(e) => set(maskMoedaBR(e.target.value))} />
  );

  // Conferência ao vivo: soma dos componentes × VGV (mesma regra da trava do backend).
  const mensaisTotAtual = mensaisPorFaixa
    ? faixasMensais.reduce((a, fx) => a + parseMoedaBR(fx.valor) * (Number(fx.qtd) || 0), 0)
    : (parseMoedaBR(mensaisValor) || 0) * (Number(mensaisQtd) || 0);
  const anuaisTotAtual = reforcosPorFaixa
    ? faixasReforcos.reduce((a, fx) => a + parseMoedaBR(fx.valor) * (Number(fx.qtd) || 0), 0)
    : (parseMoedaBR(anuaisValor) || 0) * (Number(anuaisQtd) || 0);
  const somaAtual = (parseMoedaBR(entradaTotal) || 0) + mensaisTotAtual + anuaisTotAtual
    + (parseMoedaBR(chaves) || 0) + (parseMoedaBR(permuta) || 0) + (parseMoedaBR(saldoRem) || 0);
  const vgvAtual = parseMoedaBR(valorVenda) || 0;
  const difAtual = vgvAtual - somaAtual;
  const fechaAtual = vgvAtual > 0 && Math.abs(difAtual) <= 0.005;

  return (
    <Modal open onClose={onClose} title="Editar negociação" subtitle={`${venda.clienteNome || 'Venda'} · recalcula parcelas e comissão`}>
      <div className="form-grid">
        {podePct && (
          <>
            {campo('% de comissão da venda', <input className="field__input" inputMode="decimal" placeholder="5" value={pctComissao} disabled={comissaoPaga} onChange={(e) => setPctComissao(e.target.value.replace(/[^\d,.]/g, ''))} />)}
            {campo('Ou comissão em valor fechado (R$)', <input className="field__input" inputMode="numeric" placeholder="R$ 0,00" value={comValor} disabled={comissaoPaga} onChange={(e) => {
              // Valor negociado à parte: vira a % equivalente sobre o valor da venda.
              const txt = maskMoedaBR(e.target.value); setComValor(txt);
              const val = parseMoedaBR(txt); const vv = parseMoedaBR(valorVenda) || 0;
              if (val > 0 && vv > 0) setPctComissao(String(Number(((val / vv) * 100).toFixed(6))).replace('.', ','));
            }} />)}
            {campo('Comissão recebida em quantas parcelas', <input type="number" min={1} className="field__input" placeholder={`Todas (${parcelas || 1})`} value={comParcelas} disabled={comissaoPaga} onChange={(e) => setComParcelas(e.target.value)} />)}
            {campo('% do corretor (sobre a comissão)', <input className="field__input" inputMode="decimal" placeholder={pctCorretorPadrao ? `${pctCorretorPadrao} (pelo tempo de casa)` : ''} value={pctCorretor} disabled={comissaoPaga} onChange={(e) => setPctCorretor(e.target.value.replace(/[^\d,.]/g, ''))} />)}
            <div className="field field--span-2">
              <label className="field__label">Nota fiscal</label>
              <select className="field__select" disabled={comissaoPaga} value={temNf ? nfPor : 'SEM'} onChange={(e) => {
                const v = e.target.value;
                if (v === 'SEM') setTemNf(false); else { setTemNf(true); setNfPor(v); }
              }}>
                <option value="IMOBILIARIA">A imobiliária emite a nota da comissão inteira</option>
                <option value="CORRETOR">O corretor emite a própria nota</option>
                <option value="SEM">Sem nota fiscal</option>
              </select>
              <div className="field__hint">{!temNf
                ? 'Sem desconto de nota: raro, quando o pagamento é feito direto à imobiliária sem nota.'
                : nfPor === 'CORRETOR'
                  ? 'A divisão é sobre a comissão cheia; a nota da imobiliária (alíquota da venda, padrão 16,83%) sai só da parte dela. O corretor emite a nota da parte dele.'
                  : 'A alíquota da nota (padrão 16,83%) sai da comissão antes da divisão entre corretor, gestor e imobiliária.'}</div>
            </div>
            <div className="field field--span-2">
              <label className="field__label">Origem do lead (desconto de campanha)</label>
              <select className="field__select" disabled={comissaoPaga} value={origemCom} onChange={(e) => setOrigemCom(e.target.value)}>
                <option value={ORIGEM_TRAFEGO}>{ORIGEM_TRAFEGO} (6,5%)</option>
                <option value={ORIGEM_BASE}>{ORIGEM_BASE} (3% corretor e 1% imobiliária)</option>
                <option value={ORIGEM_NETWORK}>Network, sem desconto de campanha</option>
                <option value={ORIGEM_INDIVIDUAL}>Campanha Individual, sem desconto de campanha</option>
                <option value={ORIGEM_COMPRA_INDIVIDUAL}>Compra Individual, sem desconto de campanha</option>
                <option value={ORIGEM_ORGANICO}>Orgânico (redes sociais), sem desconto</option>
                <option value={ORIGEM_INDICACAO}>Indicação, com a % de quem indicou</option>
              </select>
              <div className="field__hint">Trocar a origem refaz a comissão: o desconto de campanha sai do corretor e da imobiliária e vai para o gestor de tráfego.</div>
            </div>
            {origemCom === ORIGEM_INDICACAO && (
              <>
                <div className="field">
                  <label className="field__label">% da indicação</label>
                  <input className="field__input" inputMode="decimal" disabled={comissaoPaga} value={indPct} onChange={(e) => setIndPct(e.target.value)} placeholder="Ex.: 10" />
                  <div className="field__hint">Sai da comissão depois do desconto da nota e antes da divisão entre corretor e imobiliária.</div>
                </div>
                <div className="field">
                  <label className="field__label">Quem indicou</label>
                  <input className="field__input" disabled={comissaoPaga} value={indNome} onChange={(e) => setIndNome(e.target.value)} placeholder="Nome de quem indicou" maxLength={120} />
                </div>
              </>
            )}
            <div className="field field--span-2"><div className="field__hint">{comissaoPaga
              ? 'Esta venda já tem comissão paga, então as porcentagens e a nota fiscal não mudam aqui. Ajuste com o financeiro.'
              : <>A venda guarda as porcentagens e a nota fiscal do dia em que foi lançada. Mudar o cadastro do corretor ou do empreendimento <strong>não muda esta venda</strong>: ajuste aqui e salve para refazer a comissão.</>}</div></div>
          </>
        )}
        {campo('Valor da venda *', money(valorVenda, setValorVenda, 'R$ 500.000,00'))}
        {campo('Entrada (total, com arras)', money(entradaTotal, mudarEntrada))}
        {campo('Arras (sinal, no ato)', money(arras, mudarArras))}
        {campo('Parcelas da entrada', <input type="number" min={1} className="field__input" value={parcelas} onChange={(e) => { setParcTocadas(false); setParcelas(e.target.value); }} />)}
        {campo('1º vencimento da entrada', <CampoData className="field__input" value={venc1} onChange={mudarVenc1} />)}
        {parcAtuais && <div className="field field--span-2"><div className="field__hint">Mostrando as parcelas <strong>como estão hoje</strong>. Mudar o 1º vencimento ajusta só as datas; mudar entrada, arras ou nº de parcelas recalcula os valores.</div></div>}
        <div className="field field--span-2"><div className="field__hint">Cada parcela = entrada ÷ nº de parcelas; a <strong>arras sai da 1ª parcela</strong> (pode editar os valores abaixo pra parcelas diferentes). A soma tem que fechar com <strong>entrada − arras</strong>. Acima de 4x vai para aprovação do Paulo.</div></div>
        {parcelasDet.length > 0 && (
          <div className="field field--span-2">
            <label className="field__label">Valores das parcelas da entrada</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {parcelasDet.map((p, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 24 }}>{i + 1}ª</span>
                  <input
                    className="field__input" inputMode="numeric" placeholder="R$ 0,00" value={p.valor}
                    onChange={(e) => { const v = maskMoedaBR(e.target.value); setParcTocadas(true); setParcelasDet((cur) => cur.map((x, j) => (j === i ? { ...x, valor: v } : x))); }}
                    style={{ flex: '1 1 130px', minWidth: 120 }}
                  />
                  <div style={{ flex: '1 1 150px', minWidth: 130 }}>
                    <CampoData className="field__input" value={p.venc} onChange={(e) => { setParcTocadas(true); setParcelasDet((cur) => cur.map((x, j) => (j === i ? { ...x, venc: e } : x))); }} />
                  </div>
                  {i === 0 && (parseMoedaBR(arras) || 0) > 0 && <span style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>+ arras {formatMoedaBR(parseMoedaBR(arras) || 0)} no ato</span>}
                </div>
              ))}
            </div>
            {(() => {
              const somaP = parcelasDet.reduce((a, p) => a + (parseMoedaBR(p.valor) || 0), 0);
              const alvoP = Math.max(0, (parseMoedaBR(entradaTotal) || 0) - (parseMoedaBR(arras) || 0));
              const ok = Math.abs(somaP - alvoP) <= 1;
              return <div className="field__hint" style={{ marginTop: 6, color: ok ? 'var(--color-success)' : 'var(--color-danger)' }}>{ok ? `✓ Soma ${formatMoedaBR(somaP)} = entrada − arras` : `Soma ${formatMoedaBR(somaP)} · precisa fechar com ${formatMoedaBR(alvoP)} (entrada − arras)`}</div>;
            })()}
          </div>
        )}
        {campo('Mensais — valor', money(mensaisValor, setMensaisValor))}
        {campo('Mensais — quantidade', <input type="number" min={0} className="field__input" value={mensaisQtd} onChange={(e) => setMensaisQtd(e.target.value)} />)}
        {campo('Mensais — melhor dia', <input type="number" min={1} max={31} className="field__input" value={mensaisDia} onChange={(e) => setMensaisDia(e.target.value)} />)}
        {campo('Mensais — início (ex.: Janeiro/2027)', <input className="field__input" value={mensaisInicio} onChange={(e) => setMensaisInicio(e.target.value)} />)}
        <div className="field field--span-2">
          <button type="button" className={mensaisPorFaixa ? 'btn btn--secondary btn--sm' : 'btn btn--ghost btn--sm'} style={{ alignSelf: 'flex-start' }} onClick={() => setMensaisPorFaixa((v) => !v)}>
            {mensaisPorFaixa ? '✕ Voltar aos mensais simples' : '＋ Mensais com valores diferentes por faixa'}
          </button>
          <div className="field__hint">Ligue quando as mensais têm blocos de valores diferentes (ex.: 100x de R$ 1.990 + 20x de outro valor). Dia/mês de início acima valem pra todas.</div>
        </div>
        {mensaisPorFaixa && (
          <div className="field field--span-2">
            <label className="field__label">Faixas de mensais <span className="text-secondary" style={{ fontWeight: 400 }}>— quantidade × valor por bloco</span></label>
            <div style={{ display: 'grid', gap: 6 }}>
              {faixasMensais.map((fx, i) => (
                <div key={i} className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="number" min={1} className="field__input" style={{ maxWidth: 90 }} placeholder="100" value={fx.qtd} onChange={(e) => { const v = e.target.value; setFaixasMensais((cur) => cur.map((x, j) => (j === i ? { ...x, qtd: v } : x))); }} />
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>x de</span>
                  <input className="field__input" style={{ maxWidth: 150 }} inputMode="numeric" placeholder="R$ 1.990,00" value={fx.valor} onChange={(e) => { const v = maskMoedaBR(e.target.value); setFaixasMensais((cur) => cur.map((x, j) => (j === i ? { ...x, valor: v } : x))); }} />
                  {faixasMensais.length > 1 && <button type="button" className="btn btn--ghost btn--sm" style={{ color: 'var(--color-danger-fg)' }} onClick={() => setFaixasMensais((cur) => cur.filter((_, j) => j !== i))} title="Remover faixa">✕</button>}
                </div>
              ))}
            </div>
            <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 6, alignSelf: 'flex-start' }} onClick={() => setFaixasMensais((cur) => [...cur, { qtd: '', valor: '', venc: '' }])}>＋ Adicionar faixa</button>
            <div className="field__hint" style={{ fontWeight: 600 }}>Total mensais: {formatMoedaBR(mensaisTotAtual)} · {faixasMensais.reduce((a, fx) => a + (Number(fx.qtd) || 0), 0)}x parcelas</div>
          </div>
        )}
        {campo('Reforços — valor', money(anuaisValor, setAnuaisValor))}
        {campo('Reforços — quantidade', <input type="number" min={0} className="field__input" value={anuaisQtd} onChange={(e) => setAnuaisQtd(e.target.value)} />)}
        {campo('Reforços — início (mês)', <input className="field__input" value={anuaisInicio} onChange={(e) => setAnuaisInicio(e.target.value)} />)}
        {campo('Reforços — periodicidade', <select className="field__select" value={anuaisPeriodicidade} onChange={(e) => setAnuaisPeriodicidade(e.target.value)}><option value="ANUAL">Anual</option><option value="SEMESTRAL">Semestral</option><option value="TRIMESTRAL">Trimestral</option></select>)}
        <div className="field field--span-2">
          <button type="button" className={reforcosPorFaixa ? 'btn btn--secondary btn--sm' : 'btn btn--ghost btn--sm'} style={{ alignSelf: 'flex-start' }} onClick={() => setReforcosPorFaixa((v) => !v)}>
            {reforcosPorFaixa ? '✕ Voltar aos reforços simples' : '＋ Reforços com valores diferentes por faixa'}
          </button>
          <div className="field__hint">Ligue quando os reforços têm blocos diferentes (ex.: 3x de R$ 25.000 + 7x de R$ 59.000). O 1º vencimento de cada bloco segue a periodicidade acima.</div>
        </div>
        {reforcosPorFaixa && (
          <div className="field field--span-2">
            <label className="field__label">Faixas de reforços <span className="text-secondary" style={{ fontWeight: 400 }}>— quantidade × valor × 1º vencimento</span></label>
            <div style={{ display: 'grid', gap: 6 }}>
              {faixasReforcos.map((fx, i) => (
                <div key={i} className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="number" min={1} className="field__input" style={{ maxWidth: 80 }} placeholder="3" value={fx.qtd} onChange={(e) => { const v = e.target.value; setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, qtd: v } : x))); }} />
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>x de</span>
                  <input className="field__input" style={{ maxWidth: 150 }} inputMode="numeric" placeholder="R$ 25.000,00" value={fx.valor} onChange={(e) => { const v = maskMoedaBR(e.target.value); setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, valor: v } : x))); }} />
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>· 1º venc</span>
                  <div style={{ maxWidth: 150 }}><CampoData className="field__input" value={fx.venc} onChange={(e) => { setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, venc: e } : x))); }} /></div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}><input type="checkbox" checked={!!fx.posChaves} onChange={(e) => { const v = e.target.checked; setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, posChaves: v } : x))); }} /> Pós-chaves</label>
                  {faixasReforcos.length > 1 && <button type="button" className="btn btn--ghost btn--sm" style={{ color: 'var(--color-danger-fg)' }} onClick={() => setFaixasReforcos((cur) => cur.filter((_, j) => j !== i))} title="Remover faixa">✕</button>}
                </div>
              ))}
            </div>
            <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 6, alignSelf: 'flex-start' }} onClick={() => setFaixasReforcos((cur) => [...cur, { qtd: '', valor: '', venc: '' }])}>＋ Adicionar faixa</button>
            <div className="field__hint" style={{ fontWeight: 600 }}>Total reforços: {formatMoedaBR(anuaisTotAtual)} · {faixasReforcos.reduce((a, fx) => a + (Number(fx.qtd) || 0), 0)}x</div>
          </div>
        )}
        {campo('Chaves', money(chaves, setChaves))}
        {campo('Permuta', money(permuta, setPermuta))}
        {campo('Saldo remanescente / financiamento', money(saldoRem, setSaldoRem))}
        <div className="field field--span-2">
          <div className="field__hint" style={{ fontWeight: 600, color: fechaAtual ? 'var(--color-success)' : 'var(--color-danger)' }}>
            {vgvAtual <= 0 ? 'Informe o valor da venda.' : fechaAtual
              ? `✓ Fecha o VGV (soma ${formatMoedaBR(somaAtual)})`
              : `Soma ${formatMoedaBR(somaAtual)} · ${difAtual > 0 ? 'faltam' : 'excede em'} ${formatMoedaBR(Math.abs(difAtual))} pra fechar o VGV (${formatMoedaBR(vgvAtual)})`}
          </div>
          <div className="field__hint">A diferença que for financiamento/banco vai em “Saldo remanescente”. Só salva quando fechar.</div>
        </div>
      </div>
      <div className="flex gap-2" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <button type="button" className="btn btn--secondary" onClick={onClose}>Cancelar</button>
        <button type="button" className="btn btn--primary" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar negociação'}</button>
      </div>
    </Modal>
  );
}

// ── Editar DADOS da venda (cliente, cônjuge, sócio, imóvel) ─────────────────
// Gestão edita tudo que não é valor (valor fica em "Editar negociação"). Cada
// alteração entra no Histórico de edições da venda, com quem fez e antes → depois.
const GRUPOS_DADOS_VENDA: Array<{ titulo: string; campos: Array<[string, string, ('cpf' | 'tel' | 'texto')?]> }> = [
  { titulo: 'Cliente', campos: [['clienteNome', 'Nome / razão social *'], ['clienteCpf', 'CPF', 'cpf'], ['clienteCnpj', 'CNPJ'], ['clienteRg', 'RG (c/ órgão expedidor)'], ['clienteNascimento', 'Nascimento'], ['clienteProfissao', 'Profissão'], ['clienteEstadoCivil', 'Estado civil'], ['clienteEmail', 'E-mail'], ['clienteTelefone', 'Telefone', 'tel'], ['clienteEndereco', 'Endereço completo (c/ CEP)']] },
  { titulo: 'Imóvel', campos: [['unidade', 'Unidade *'], ['tipologia', 'Tipologia'], ['construtora', 'Construtora'], ['campanha', 'Campanha'], ['origemLead', 'Origem do lead']] },
  { titulo: 'Cônjuge', campos: [['conjugeNome', 'Nome'], ['conjugeCpf', 'CPF', 'cpf'], ['conjugeRg', 'RG'], ['conjugeNascimento', 'Nascimento'], ['conjugeProfissao', 'Profissão'], ['conjugeEmail', 'E-mail'], ['conjugeTelefone', 'Telefone', 'tel']] },
  { titulo: 'Sócio / 2º comprador', campos: [['socioNome', 'Nome'], ['socioCpf', 'CPF', 'cpf'], ['socioRg', 'RG'], ['socioNascimento', 'Nascimento'], ['socioProfissao', 'Profissão'], ['socioEstadoCivil', 'Estado civil'], ['socioEmail', 'E-mail'], ['socioTelefone', 'Telefone', 'tel'], ['socioEndereco', 'Endereço']] },
];

export function EditarDadosVendaModal({ vendaId, onClose, onSaved, soCliente = false }: { vendaId: number; onClose: () => void; onSaved: () => void; soCliente?: boolean }) {
  const toast = useToast();
  const { data: venda } = useApi<any>(() => Api.venda(vendaId), [vendaId]);
  const { data: emps } = useApi<any[]>(() => Api.empreendimentos());
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (!venda || form) return;
    const f: Record<string, any> = { empreendimentoId: venda.empreendimentoId ?? '', salaGpi: venda.salaGpi ?? '' };
    GRUPOS_DADOS_VENDA.forEach((g) => g.campos.forEach(([k]) => { f[k] = venda[k] ?? ''; }));
    setForm(f);
  }, [venda, form]);

  // Telefone começando com + é internacional (Carol 17/11): sem a máscara do Brasil.
  const set = (k: string, v: string, tipo?: string) => setForm((f) => ({ ...(f || {}), [k]: tipo === 'cpf' ? maskCPF(v) : tipo === 'tel' ? (v.trim().startsWith('+') ? v.replace(/[^\d+()\- ]/g, '') : maskTelefone(v)) : v }));

  const salvar = async () => {
    if (!form || salvando) return;
    if (!String(form.clienteNome || '').trim()) { toast.error('Informe o nome do cliente.'); return; }
    if (!soCliente && !String(form.unidade || '').trim()) { toast.error('Informe a unidade.'); return; }
    // Manda só o que mudou (o histórico registra campo a campo).
    const payload: Record<string, any> = {};
    Object.entries(form).forEach(([k, v]) => {
      const atual = venda?.[k] ?? '';
      if (soCliente && !/^(cliente|conjuge|socio)/.test(k)) return; // corretor: só os dados do cliente (11/11)
      if (String(atual) !== String(v ?? '')) payload[k] = k === 'empreendimentoId' ? Number(v) : (String(v ?? '').trim() || null);
    });
    if (!Object.keys(payload).length) { toast.info('Nada foi alterado.'); return; }
    setSalvando(true);
    try {
      const r = await Api.vendaEditarDados(vendaId, payload);
      toast.success(`${r.alterados} ${r.alterados === 1 ? 'campo alterado' : 'campos alterados'} — registrado no histórico da venda.`);
      onSaved();
    } catch (e: any) {
      toast.error('Erro ao salvar: ' + (e?.message || 'falha'));
    } finally { setSalvando(false); }
  };

  return (
    <Modal open onClose={onClose} title="Editar dados da venda" subtitle={`${venda?.clienteNome || 'Venda'} · toda alteração fica no histórico da venda, com quem fez`} size="lg">
      {!form ? <LoadingBlock /> : (
        <>
          {GRUPOS_DADOS_VENDA.filter((g) => !soCliente || g.titulo !== 'Imóvel').map((g) => (
            <div key={g.titulo} style={{ marginBottom: 16 }}>
              <div className="uppercase-tag" style={{ marginBottom: 8 }}>{g.titulo}</div>
              <div className="form-grid">
                {g.titulo === 'Imóvel' && (
                  <>
                    <div className="field">
                      <label className="field__label">Empreendimento</label>
                      <select className="field__select" value={form.empreendimentoId} onChange={(e) => set('empreendimentoId', e.target.value)}>
                        {(emps || []).map((e: any) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label className="field__label">Sala GPI</label>
                      <select className="field__select" value={form.salaGpi} onChange={(e) => set('salaGpi', e.target.value)}>
                        <option value="">—</option>
                        {!ehSalaOficial(form.salaGpi) && form.salaGpi && <option value={form.salaGpi}>{form.salaGpi}</option>}
                        {SALAS_GPI.map((sala) => <option key={sala.valor} value={sala.valor}>{sala.rotulo}</option>)}
                      </select>
                    </div>
                  </>
                )}
                {g.campos.map(([k, label, tipo]) => (
                  <div className="field" key={k}>
                    <label className="field__label">{label}</label>
                    <input className="field__input" value={form[k] ?? ''} onChange={(e) => set(k, e.target.value, tipo)} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="field__hint" style={{ marginBottom: 8 }}>Valores (valor da venda, entrada, parcelas) ficam em <strong>Editar negociação</strong>.</div>
          <div className="flex gap-2" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="btn btn--secondary" onClick={onClose}>Cancelar</button>
            <button type="button" className="btn btn--primary" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar alterações'}</button>
          </div>
        </>
      )}
    </Modal>
  );
}

// ── Histórico de edições da venda (log de segurança, ninguém apaga) ─────────
const ACAO_HISTORICO: Record<string, string> = {
  VENDA_CRIADA: 'Venda cadastrada', VENDA_DADOS_EDITADOS: 'Dados editados', VENDA_NEGOCIACAO_EDITADA: 'Negociação editada',
  VENDA_STATUS_ALTERADO: 'Fase alterada', VENDA_CANCELADA: 'Venda cancelada', VENDA_REATIVADA: 'Venda reativada', VENDA_COMISSAO_PARCELA: 'Comissão da parcela', VENDA_PROTOCOLO_ENVIADO: 'Protocolo enviado', VENDA_APROVADA: 'Venda aprovada', VENDA_RATEIO_SEM_GESTOR: 'Rateio sem gestor', VENDA_RATEIO_GESTOR_PCT: '% do gestor', VENDA_ARRAS_CONFIRMADO: 'Arras',
};
const fmtValorHist = (campo: string, v: any) => {
  if (v == null || v === '') return '(vazio)';
  if (typeof v === 'number' && /valor|entrada|arras|chaves|permuta|saldo/i.test(campo) && !/qtd|parcelas|dia/i.test(campo)) return formatCurrencyExact(v);
  if (campo === 'status') return STATUS_MAP[v]?.[1] || String(v);
  return String(v);
};

export function VendaHistorico({ vendaId }: { vendaId: number }) {
  const { data, loading, error } = useApi(() => Api.vendaHistorico(vendaId), [vendaId]);
  return (
    <div className="card" style={{ marginTop: 16, padding: '14px 16px' }}>
      <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <div className="uppercase-tag">Histórico de edições</div>
        <span className="text-xs text-secondary">Registro permanente: quem alterou, quando e o que mudou. Não pode ser apagado.</span>
      </div>
      {loading ? <div className="text-xs text-secondary">Carregando…</div>
        : error ? <div className="text-xs text-secondary">Não consegui carregar o histórico.</div>
        : !(data || []).length ? <div className="text-xs text-secondary">Nenhuma edição registrada ainda. As próximas alterações aparecem aqui.</div>
        : (
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {(data || []).map((e) => (
              <li key={e.id} style={{ borderLeft: '3px solid var(--border-light)', paddingLeft: 10 }}>
                <div style={{ fontSize: 13 }}>
                  <strong>{ACAO_HISTORICO[e.acao] || e.acao}</strong> · {e.quem}{e.papel ? ` (${e.papel})` : ''}
                  <span className="text-xs text-secondary"> · {new Date(e.em).toLocaleString('pt-BR')}</span>
                </div>
                {e.campos.length > 0 && (
                  <ul style={{ margin: '4px 0 0', paddingLeft: 16, fontSize: 12.5 }}>
                    {e.campos.map((c, i) => (
                      <li key={i}><span className="text-secondary">{c.rotulo || c.campo}:</span> {fmtValorHist(c.campo, c.antes)} → <strong>{fmtValorHist(c.campo, c.depois)}</strong></li>
                    ))}
                  </ul>
                )}
                {e.detalhe && <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{e.detalhe}</div>}
              </li>
            ))}
          </ol>
        )}
    </div>
  );
}

// ── Observações da venda (Gláucia 26/10): recado que todos os envolvidos leem ──
export function VendaNotas({ vendaId }: { vendaId: number }) {
  const toast = useToast();
  const [notas, setNotas] = useState<Array<{ id: number; texto: string; autorNome: string; autorPapel: string | null; createdAt: string }> | null>(null);
  const [texto, setTexto] = useState('');
  const [salvando, setSalvando] = useState(false);
  const carregar = () => Api.vendaNotas(vendaId).then(setNotas).catch(() => setNotas([]));
  useEffect(() => { carregar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [vendaId]);
  const salvar = async () => {
    if (!texto.trim()) return;
    setSalvando(true);
    try {
      await Api.vendaNotaCriar(vendaId, texto.trim());
      setTexto('');
      toast.success('Observação registrada.');
      await carregar();
    } catch (err: any) {
      toast.error(err?.message || 'Não consegui registrar a observação.');
    } finally {
      setSalvando(false);
    }
  };
  return (
    <div className="card" style={{ marginTop: 16, padding: '14px 16px' }}>
      <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <div className="uppercase-tag">Observações</div>
        <span className="text-xs text-secondary">Recado para todos os envolvidos nesta venda. Fica registrado com nome e horário.</span>
      </div>
      <textarea
        className="field__input"
        rows={3}
        style={{ width: '100%', fontSize: 16, resize: 'vertical', minHeight: 72 }}
        placeholder="Escreva algo importante que todos precisam ler"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      <div className="flex" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn btn--primary btn--sm" disabled={salvando || !texto.trim()} onClick={salvar}>{salvando ? 'Salvando…' : 'Adicionar observação'}</button>
      </div>
      {notas === null ? <div className="text-xs text-secondary">Carregando…</div>
        : notas.length === 0 ? null
        : (
          <ol style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {notas.map((n) => (
              <li key={n.id} style={{ borderLeft: '3px solid var(--pons-blue, var(--border-light))', paddingLeft: 10 }}>
                <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.texto}</div>
                <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{n.autorNome} · {new Date(n.createdAt).toLocaleString('pt-BR')}</div>
              </li>
            ))}
          </ol>
        )}
    </div>
  );
}

// Salas GPI — as mesmas do controle de vendas do financeiro (uma planilha por sala,
// Marcelo 29/09). Pedido do Adm 29/09: sala em LISTA, não digitável. O VALOR gravado
// segue o que as vendas já cadastradas usam ("3202", "3203"…), pra agrupar certo.
const SALAS_GPI: { valor: string; rotulo: string }[] = [
  { valor: '604', rotulo: '604' }, { valor: '703', rotulo: '703' }, { valor: '803', rotulo: '803' },
  { valor: '2ª Avenida', rotulo: '2ª Avenida' }, { valor: '3202', rotulo: '3202 Mista' }, { valor: '3203', rotulo: '3203 Delas' },
  { valor: 'Itajaí Seixas', rotulo: 'Itajaí Seixas' }, { valor: 'Itajaí Embraed', rotulo: 'Itajaí Embraed' },
  { valor: 'Capão da Canoa', rotulo: 'Capão da Canoa' }, { valor: 'Tramandaí', rotulo: 'Tramandaí' },
  { valor: 'GPI Digital', rotulo: 'GPI Digital' },
];
const ehSalaOficial = (v: string) => SALAS_GPI.some((s) => s.valor === v);
// Sala da venda para o filtro: "Sala 3203" e "3203" são a mesma sala.
const salaChave = (v: any) => String(v || '').trim().replace(/^sala\s+/i, '');

// Rateio da comissão pra exibição: soma TODAS as parcelas (a tela mostrava só a
// 1ª, que ainda carrega a taxa de marketing — % parecia "incorreta", Adm 29/09) e
// descreve a REGRA de cada fatia, além da fatia real sobre a comissão.
function linhasRateio(rm: any): { papel: string; nome: string; valor: number; pctComissao: number | null; regra: string | null }[] {
  if (!rm) return [];
  const parcelas: any[] = Array.isArray(rm.parcelas) ? rm.parcelas : [rm];
  const base = parcelas[0] || {};
  const bruto = parcelas.reduce((s: number, p: any) => s + (Number(p.valorComissaoBruta) || 0), 0);
  const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const imobBruto = Number(base.imobiliaria?.valorBruto) || 0;
  const regra = (papel: string): string | null => {
    switch (papel) {
      case 'CORRETOR': {
        if (base.splitCorretorPct == null) return null;
        const desc = [base.corretor?.descontoMarketing ? 'marketing' : '', (base.corretor?.descontoCampanha || base.corretor?.descontoLazaro) ? 'campanha' : ''].filter(Boolean);
        return `${fmt(base.splitCorretorPct)}% do líquido (após NF)${desc.length ? ` − ${desc.join(' e ')}` : ''}`;
      }
      case 'GESTOR': return imobBruto ? `${fmt((base.imobiliaria.descontoGestor / imobBruto) * 100)}% da parte da imobiliária` : null;
      case 'DIRECAO': return imobBruto ? `${fmt((base.imobiliaria.descontoDirecao / imobBruto) * 100)}% da parte da imobiliária` : null;
      case 'CASA': return base.splitImobPct != null ? `restante dos ${fmt(base.splitImobPct)}% da imobiliária` : null;
      case 'NOTA_FISCAL': return base.valorComissaoBruta ? `${fmt((base.valorNF / base.valorComissaoBruta) * 100)}% da comissão` : null;
      case 'GESTOR_TRAFEGO': return 'retenção de campanha (corretor + imobiliária)';
      case 'MARKETING': return 'taxa fixa, só na 1ª parcela';
      default: return null;
    }
  };
  const mapa = new Map<string, { papel: string; nome: string; valor: number }>();
  for (const p of parcelas) for (const b of (p.beneficiarios || [])) {
    const cur = mapa.get(b.papel) || { papel: b.papel, nome: b.nome, valor: 0 };
    cur.valor += Number(b.valor) || 0;
    mapa.set(b.papel, cur);
  }
  return [...mapa.values()].map((b) => ({ ...b, valor: Math.round(b.valor * 100) / 100, pctComissao: bruto ? (b.valor / bruto) * 100 : null, regra: regra(b.papel) }));
}

// Parcelas no Formulário GPI — mesma leitura do protocolo do WhatsApp (backend
// resumoMensais/resumoReforcos): QUANTIDADE × valor, faixas, dia e início.
function resumoMensaisGpi(f: any, brl: (v: any) => string | null): string | null {
  const dia = f.mensaisMelhorDia ? ` · todo dia ${f.mensaisMelhorDia}` : '';
  const det = Array.isArray(f.mensaisDetalhe) ? f.mensaisDetalhe.filter((x: any) => x && x.qtd) : [];
  const dtBr = (v: any) => { if (!v) return ''; const q = String(v).slice(0, 10).split('-'); return q.length === 3 ? ` (1º venc. ${q[2]}/${q[1]}/${q[0]})` : ''; };
  if (det.length) {
    const temData = det.some((x: any) => x.inicio);
    const total = det.reduce((a: number, x: any) => a + (Number(x.qtd) || 0), 0);
    const faixas = det.map((x: any) => `${x.qtd}x de ${brl(x.valor)}${dtBr(x.inicio)}`).join(' + ');
    return `${total} parcelas: ${faixas}${temData ? '' : (f.mensaisInicio ? ` · início ${f.mensaisInicio}` : '')}${dia}`;
  }
  if (!f.mensaisValor) return null;
  return `${f.mensaisQtd ? `${f.mensaisQtd}x de ` : ''}${brl(f.mensaisValor)}${dia}${f.mensaisInicio ? ` · início ${f.mensaisInicio}` : ''}`;
}
// Meses entre um reforço e o próximo: anual 12, semestral 6, trimestral 3 (Carol 22/10).
function passoReforco(per: string | null | undefined): number {
  return per === 'SEMESTRAL' ? 6 : per === 'TRIMESTRAL' ? 3 : 12;
}
function rotuloPeriodicidade(per: string | null | undefined): string {
  return per === 'SEMESTRAL' ? ' · semestral' : per === 'TRIMESTRAL' ? ' · trimestral' : ' · anual';
}
function resumoReforcosGpi(f: any, brl: (v: any) => string | null): string | null {
  const per = rotuloPeriodicidade(f.anuaisPeriodicidade);
  const ini = f.anuaisInicio ? ` · início ${f.anuaisInicio}` : '';
  const det = Array.isArray(f.anuaisDetalhe) ? f.anuaisDetalhe.filter(Boolean) : [];
  if (det.length) {
    const agrupar = (lista: any[]) => {
      const grupos: { valor: number; qtd: number }[] = [];
      for (const q of lista) { const val = Number(q?.valor) || 0; const last = grupos[grupos.length - 1]; if (last && last.valor === val) last.qtd += 1; else grupos.push({ valor: val, qtd: 1 }); }
      return grupos.map((g) => `${g.qtd}x de ${brl(g.valor)}`).join(' + ');
    };
    const pos = det.filter((q: any) => q?.posChaves);
    if (pos.length) {
      const antes = det.filter((q: any) => !q?.posChaves);
      return `${det.length} parcelas: ${[antes.length ? `antes das chaves ${agrupar(antes)}` : null, `pós-chaves ${agrupar(pos)}`].filter(Boolean).join(' · ')}${per}${ini}`;
    }
    return `${det.length} parcelas: ${agrupar(det)}${per}${ini}`;
  }
  if (!f.anuaisValor) return null;
  return `${f.anuaisQtd ? `${f.anuaisQtd}x de ` : ''}${brl(f.anuaisValor)}${per}${ini}`;
}

export default function Vendas() {
 const [selected, setSelected] = useState<number | null>(null);
 // Deep-link vindo da Análise de Vendas (?venda=<id>): abre a venda direto.
 const [searchParams, setSearchParams] = useSearchParams();
 useEffect(() => {
   const vid = searchParams.get('venda');
   if (vid) {
     setSelected(Number(vid));
     searchParams.delete('venda');
     setSearchParams(searchParams, { replace: true });
   }
   // eslint-disable-next-line react-hooks/exhaustive-deps
 }, []);
 const [openNew, setOpenNew] = useState(false);
 const [tipoComprador, setTipoComprador] = useState<'PF' | 'PJ'>('PF');
 const [step, setStep] = useState(0);
 const formRef = useRef<HTMLFormElement>(null);
 const [view, setView] = useState<'lista' | 'kanban'>('lista');
 const { data: vendas, loading, error, reload } = useApi<any[]>(() => Api.vendas());
 const { data: emps } = useApi<any[]>(() => Api.empreendimentos());
 const { data: corretores } = useApi<any[]>(() => Api.corretores());
 // Equipes trazem o líder (= gestor) e os membros — base do filtro por gestor (Marcelo 08/09).
 const { data: equipes } = useApi<any[]>(() => Api.equipes());

 // ── Filtros da lista (pedido Jú Beal 02/09): período, filial, status,
 // corretor e empreendimento. Client-side: a lista inteira já vem carregada.
 // Multi-seleção (filial/status/corretor/emp = arrays); período fica string.
 const [filtro, setFiltro] = useState<{ de: string; ate: string; filial: string[]; sala: string[]; status: string[]; corretorId: string[]; emp: string[]; gestorId: string[]; busca: string }>({ de: '', ate: '', filial: [], sala: [], status: [], corretorId: [], emp: [], gestorId: [], busca: '' });
 const [ordemLista, setOrdemLista] = useState<Ordem>(null);
 const [paginaLista, setPaginaLista] = useState(1);
 const setF = (k: string, v: string) => setFiltro((f) => ({ ...f, [k]: v }));
 const setFArr = (k: 'filial' | 'sala' | 'status' | 'corretorId' | 'emp' | 'gestorId', v: string[]) => setFiltro((f) => ({ ...f, [k]: v }));
 const temFiltro = !!(filtro.de || filtro.ate || filtro.filial.length || filtro.sala.length || filtro.status.length || filtro.corretorId.length || filtro.emp.length || filtro.gestorId.length || filtro.busca.trim());
 // Busca por contrato (Marcelo 08/09): código, cliente, unidade, empreendimento, construtora.
 const buscaNorm = filtro.busca.trim().toLowerCase();
 // Gestor = líder da equipe. Corretores do gestor = membros das equipes que ele lidera (+ ele mesmo).
 const corretoresDoGestor = new Set<number>();
 for (const e of (equipes || [])) {
   if (!e.lider || !filtro.gestorId.includes(String(e.lider.id))) continue;
   corretoresDoGestor.add(e.lider.id);
   for (const m of (e.membros || [])) corretoresDoGestor.add(m.id);
 }
 const corretoresDaFilial = new Set((corretores || []).filter((c: any) => filtro.filial.includes(String(c.equipe?.id || ''))).map((c: any) => c.id));
 const empNomeDe = (v: any) => (typeof v.empreendimento === 'string' ? v.empreendimento : v.empreendimento?.nome || '');
 const vendasFiltradas = (vendas || []).filter((v: any) => {
   // Busca por contrato é INDEPENDENTE dos filtros (Marcelo 12/09): havendo texto
   // na busca, procura no total de vendas e ignora período/filial/status/corretor/
   // gestor/empreendimento — pra achar qualquer contrato sem ter que limpar filtro.
   if (buscaNorm) {
     const alvo = [v.codigo, v.clienteNome || v.cliente, v.unidade, empNomeDe(v), typeof v.construtora === 'string' ? v.construtora : v.construtora?.nome].filter(Boolean).join(' ').toLowerCase();
     return alvo.includes(buscaNorm);
   }
   if (filtro.de && new Date(v.createdAt) < new Date(filtro.de + 'T00:00:00')) return false;
   if (filtro.ate && new Date(v.createdAt) > new Date(filtro.ate + 'T23:59:59')) return false;
   // Venda cancelada sai da lista (Gláucia 27/10: a duplicada cancelada seguia "Aguardando Paulo");
   // volta filtrando Status = Cancelado ou buscando o contrato.
   if (!filtro.status.length && v.status === 'CANCELADO') return false;
   if (filtro.status.length && !filtro.status.includes(v.status)) return false;
   if (filtro.corretorId.length && !filtro.corretorId.includes(String(v.corretor?.id || ''))) return false;
   if (filtro.emp.length && !filtro.emp.includes(empNomeDe(v))) return false;
   if (filtro.filial.length && !corretoresDaFilial.has(v.corretor?.id)) return false;
   // Sala da venda (Gláucia 28/10): a Equipe segue a equipe ATUAL do corretor e misturava salas.
   if (filtro.sala.length && !filtro.sala.includes(salaChave(v.salaGpi))) return false;
   if (filtro.gestorId.length && !corretoresDoGestor.has(v.corretor?.id)) return false;
   return true;
 });
 // Ordenação (clique no cabeçalho) + paginação da LISTA. O Excel e os totais
 // continuam usando vendasFiltradas inteira.
 const POR_PAGINA_VENDAS = 50;
 const chaveOrdem = (v: any): string | number => {
   switch (ordemLista?.col) {
     case 'codigo': return Number(v.codigo) || v.id || 0;
     case 'data': return v.createdAt ? new Date(v.createdAt).getTime() : 0;
     case 'cliente': return String(v.clienteNome || v.cliente || '').toLowerCase();
     case 'emp': return String(empNomeDe(v) || '').toLowerCase();
     case 'corretor': return String((typeof v.corretor === 'string' ? v.corretor : v.corretor?.nome || v.corretorTitular?.user?.name) || '').toLowerCase();
     case 'vgv': return v.valorVenda ?? v.valor ?? 0;
     case 'comissao': return ((v.valorVenda ?? v.valor ?? 0) * (v.percentualComissao || 0)) / 100;
     case 'status': return String(v.status || '');
     default: return 0;
   }
 };
 const vendasOrdenadas = ordemLista
   ? [...vendasFiltradas].sort((a: any, b: any) => {
       const x = chaveOrdem(a), y = chaveOrdem(b);
       const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR');
       return ordemLista.dir === 'asc' ? c : -c;
     })
   : vendasFiltradas;
 const ultimaPaginaVendas = Math.max(1, Math.ceil(vendasOrdenadas.length / POR_PAGINA_VENDAS));
 const paginaVendas = Math.min(paginaLista, ultimaPaginaVendas);
 const vendasPagina = vendasOrdenadas.slice((paginaVendas - 1) * POR_PAGINA_VENDAS, paginaVendas * POR_PAGINA_VENDAS);
 // Salas que aparecem nas vendas (oficiais primeiro, com o rótulo da lista; depois as digitadas).
 const salasOpcoes = (() => {
   const vistas = new Set((vendas || []).map((v: any) => salaChave(v.salaGpi)).filter(Boolean));
   const oficiais = SALAS_GPI.filter((s) => vistas.has(s.valor)).map((s) => ({ value: s.valor, label: s.rotulo }));
   const outras = [...vistas].filter((x) => !ehSalaOficial(x)).sort((a, b) => a.localeCompare(b, 'pt-BR')).map((x) => ({ value: x, label: x }));
   return [...oficiais, ...outras];
 })();
 const filiaisOpcoes = Array.from(new Map((corretores || []).filter((c: any) => c.equipe).map((c: any) => [String(c.equipe.id), c.equipe.nome])).entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
 const empsOpcoes = Array.from(new Set((vendas || []).map(empNomeDe).filter(Boolean))).sort() as string[];
 const gestoresOpcoes = Array.from(new Map((equipes || []).filter((e: any) => e.lider).map((e: any) => [String(e.lider.id), e.lider.nome])).entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
 const equipeDoCorretor = new Map<number, string>(); const gestorDoCorretor = new Map<number, string>();
 for (const e of (equipes || [])) for (const m of [...(e.membros || []), ...(e.lider ? [e.lider] : [])]) { equipeDoCorretor.set(m.id, e.nome); if (e.lider) gestorDoCorretor.set(m.id, e.lider.nome); }
 // Exporta a lista FILTRADA em .xlsx (gerador próprio, sem dependência) — pedido Marcelo 08/09.
 const exportarExcel = () => {
   const dt = (d: any) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');
   const linhas = vendasFiltradas.map((v: any) => {
     const valor = Number(v.valorVenda ?? v.valor ?? 0); const pct = Number(v.percentualComissao ?? 0);
     return [v.codigo || v.id, dt(v.createdAt), v.clienteNome || v.cliente || '', empNomeDe(v), v.unidade || '', typeof v.construtora === 'string' ? v.construtora : v.construtora?.nome || '',
       v.corretor?.nome || '', equipeDoCorretor.get(v.corretor?.id) || '', gestorDoCorretor.get(v.corretor?.id) || '', valor, pct, Math.round(valor * pct) / 100,
       (STATUS_MAP[v.status] || [null, v.status])[1], rotuloOrigemVenda(v.origemLead, v.origemComissao) || '', v.salaGpi || '', dt(v.assinadoEm)];
   });
   const hoje = new Date().toISOString().slice(0, 10);
   exportarXlsx(`vendas-${hoje}.xlsx`, ['Código', 'Data', 'Cliente', 'Empreendimento', 'Unidade', 'Construtora', 'Corretor', 'Equipe', 'Gestor', 'VGV', '% Comissão', 'Comissão', 'Status', 'Origem do lead', 'Sala GPI', 'Assinado em'], linhas, 'Vendas');
 };
 const corretoresOpcoes = Array.from(new Map((vendas || []).filter((v: any) => v.corretor?.id).map((v: any) => [String(v.corretor.id), v.corretor.nome])).entries()).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
 const toast = useToast();
 const role = Auth.user?.role;
 // Quem pode aprovar a origem de tráfego: o Gestor de Tráfego + supervisão (CEO / Diretor Comercial).
 const podeAprovarTrafego = ['GESTOR_TRAFEGO', 'CEO', 'DIRETOR_COMERCIAL'].includes(role || '');
 // Editar negociação da venda: gestor de equipe (só a própria equipe, travado no backend) + diretoria/adm.
 const podeEditarNegociacao = ['GERENTE_EQUIPE', 'SOCIO_UNIDADE', 'GESTOR', 'CEO', 'DIRETOR_COMERCIAL', 'DIRETOR_FINANCEIRO', 'ADMINISTRATIVO'].includes(role || '');
 const [editNeg, setEditNeg] = useState<any>(null);
 const [editDados, setEditDados] = useState<number | null>(null);
 const [histVersao, setHistVersao] = useState(0); // recarrega o histórico após editar
 const [histParc, setHistParc] = useState(0); // parcela confirmada/editada: recarrega lista e histórico sem remontar o plano
 // Define a origem: TRAFEGO (paga comissão do gestor) ou NETWORK (orgânica, sem comissão de tráfego).
 const decidirTrafego = async (vid: number, decisao: 'TRAFEGO' | 'NETWORK') => {
   try {
     await Api.vendaDecidirTrafego(vid, decisao);
     toast.success(decisao === 'TRAFEGO' ? 'Definida como Tráfego pago (Lead).' : 'Definida como Network (orgânica).');
     reload();
   } catch (err: any) { toast.error('Erro: ' + (err.message || 'falha')); }
 };
 const isCorretor = role === 'CORRETOR';
 // Rateio/comissão (incl. % do gestor) só pode ser editado por Administrativo,
 // Financeiro e Paulo (CEO). Quem cadastra (corretor/gerente/diretor comercial)
 // usa o rateio herdado da política — sem editar e sem ver a % do gestor.
 const podeEditarRateio = role === 'CEO' || role === 'DIRETOR_FINANCEIRO' || role === 'FINANCEIRO' || role === 'ADMINISTRATIVO';
 const podeEditarStatus = role === 'CEO' || role === 'DIRETOR_FINANCEIRO';
 // Marcar parcela como paga: CEO/Financeiro + Administrativo de Vendas (Glaucia),
 // p/ dar baixa nas parcelas das vendas (inclusive as importadas da planilha).
 const podeMarcarPago = podeEditarStatus || role === 'ADMINISTRATIVO';
 // Mudança de STATUS da venda (kanban/dropdown): Administrativo de Vendas (Glaucia)
 // e o CEO (Paulo) — pedido 29/07 reabriu pro CEO. Financeiro segue só lendo.
 // Diretor Financeiro (Marcelo) também audita/avança contratos (08/09).
 const podeMudarStatus = role === 'ADMINISTRATIVO' || role === 'CEO' || role === 'DIRETOR_FINANCEIRO';
 // Cancelar venda (o "excluir" da gestão): líder de equipe/gestor. Reversível.
 const podeCancelar = role === 'CEO' || role === 'DIRETOR_COMERCIAL' || role === 'GERENTE_EQUIPE' || role === 'SOCIO_UNIDADE' || role === 'ADMINISTRATIVO';
 const confirm = useConfirm();
 const cancelarVenda = async (v: any) => {
   const ok = await confirm({ title: `Cancelar a venda de ${v.clienteNome || v.cliente || 'cliente'}?`, message: 'A venda vai pra "Cancelado" e sai do fluxo. Pode ser reaberta depois.', tone: 'danger', confirmText: 'Cancelar venda' });
   if (!ok) return;
   try {
     await Api.vendaCancelar(v.id);
     toast.success('Venda cancelada.');
     setSelected(null);
     reload();
   } catch (err: any) {
     toast.error('Erro: ' + (err?.message || 'falha'));
   }
 };

 // Reativar venda cancelada por engano: volta para a fase de antes (27/10).
 const reativarVenda = async (v: any) => {
   const ok = await confirm({ title: `Reativar a venda de ${v.clienteNome || v.cliente || 'cliente'}?`, message: 'A venda sai de "Cancelado" e volta para a fase em que estava antes do cancelamento. Fica registrado no histórico.', confirmText: 'Reativar venda' });
   if (!ok) return;
   try {
     await Api.vendaReativar(v.id);
     toast.success('Venda reativada.');
     setSelected(null);
     reload();
   } catch (err: any) {
     toast.error('Erro: ' + (err?.message || 'falha'));
   }
 };

 // Distrato na construtora (Gláucia 01/12): venda paga que caiu depois, direto com a
 // construtora. Continua contando como paga, mas a unidade fica livre para venda nova.
 const distratoConstrutora = async (v: any, desfazer = false) => {
   const ok = await confirm(desfazer
     ? { title: 'Desfazer o distrato na construtora?', message: 'A unidade volta a ficar ocupada por esta venda. Fica registrado no histórico.', confirmText: 'Desfazer distrato' }
     : { title: `Distrato na construtora: ${v.clienteNome || v.cliente || 'cliente'}`, message: 'Use quando o cliente desistiu direto com a construtora depois da venda. A venda continua como está nos relatórios e na comissão, e a unidade fica livre para uma venda nova. Fica registrado no histórico.', confirmText: 'Registrar distrato' });
   if (!ok) return;
   try {
     await Api.vendaDistratoConstrutora(v.id, { desfazer });
     toast.success(desfazer ? 'Distrato desfeito.' : 'Distrato registrado. A unidade está livre para venda nova.');
     setSelected(null);
     reload();
   } catch (err: any) {
     toast.error('Erro: ' + (err?.message || 'falha'));
   }
 };

 // ── Lead vinculado: origem vem do banco (corretor não escolhe; pode contestar) ──
 const { data: leadsDisponiveis } = useApi<any[]>(() => Api.leads());
 const [leadBusca, setLeadBusca] = useState('');
 const [leadSel, setLeadSel] = useState<any>(null);
 const [contestarOpen, setContestarOpen] = useState(false);
 const [contestacao, setContestacao] = useState('');
 const [origemManualIdx, setOrigemManualIdx] = useState(0);
 const [indicPct, setIndicPct] = useState('');
 const [indicNome, setIndicNome] = useState('');
 // Busca automática de lead na base (por nome/telefone/email) enquanto preenche o comprador.
 const [leadAutoSug, setLeadAutoSug] = useState<any[]>([]);
 const [leadSugDispensada, setLeadSugDispensada] = useState(false);
 // Corretor disse "não é o mesmo cliente" pra um lead da base → venda vai pra
 // aprovação do Gestor de Tráfego (guarda o id do lead negado pra mandar no POST).
 const [leadNegadoId, setLeadNegadoId] = useState<number | null>(null);
 const origemInfo = leadSel ? origemDoLead(leadSel.origem) : null;

 // ── Comprador (controlados pra receber os dados do lead) ──
 const [cliente, setCliente] = useState({ nome: '', email: '', telefone: '' });
 const [estadoCivil, setEstadoCivil] = useState('');
 // Telefone internacional: marcação extra que desliga a máscara nacional.
 const [telIntl, setTelIntl] = useState(false);
 // Sala GPI pré-preenchida com a da última venda do corretor (editável).
 const [salaGpi, setSalaGpi] = useState('');
 // Entrada abaixo do mínimo: só segue se a construtora autorizou → aprovação do Paulo.
 const [entradaAutorizada, setEntradaAutorizada] = useState(false);
 const [entradaAutorizacaoObs, setEntradaAutorizacaoObs] = useState('');
 // Guarda o último valor de sala preenchido AUTOMATICAMENTE. Serve pra saber se
 // pode sobrescrever ao trocar o corretor (só sobrescreve o auto, nunca o que o
 // usuário digitou à mão).
 const salaAutoRef = useRef('');
 // Documentos anexados JÁ na criação (pedido do financeiro 27/07): o corretor
 // seleciona os arquivos aqui e eles sobem pra venda logo após criar. Corretor
 // não salva a venda sem anexar pelo menos um documento.
 const [docsAnexar, setDocsAnexar] = useState<File[]>([]);
 const anexoRef = useRef<HTMLInputElement>(null);
 const temConjuge = EXIGE_CONJUGE.has(estadoCivil); // obrigatório
 const mostraConjuge = MOSTRA_CONJUGE.has(estadoCivil); // exibe os campos (obrigatório OU opcional)
 const [emancipado, setEmancipado] = useState(false);
 // Cliente internacional sem CPF (imóvel não incorporado): tira a
 // obrigatoriedade do CPF do cliente e do cônjuge — pedido Marcelo 06/08.
 const [clienteInternacional, setClienteInternacional] = useState(false);
 // Cônjuge estrangeiro sem CPF (independente do cliente): tira a obrigatoriedade do CPF do cônjuge.
 const [conjugeInternacional, setConjugeInternacional] = useState(false);
 const nascimentoRef = useRef<HTMLInputElement>(null);
 // Compra em sociedade (Ju 03/09): vários titulares (até 6) com % de cada — só contrato.
 const [sociedadeAtiva, setSociedadeAtiva] = useState(false);
 const [participacaoTitular, setParticipacaoTitular] = useState('');
 const [sociosCompra, setSociosCompra] = useState<SocioCompra[]>([]);
 const updSocio = (i: number, campo: keyof SocioCompra, valor: any) => setSociosCompra((cur) => cur.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));
 const buscarCepSocio = async (i: number) => {
 const s = sociosCompra[i];
 if (!s || s.internacional || s.cep.replace(/\D/g, '').length !== 8) return;
 const r = await buscaCEP(s.cep);
 if (!r) { toast.error('CEP não encontrado.'); return; }
 setSociosCompra((cur) => cur.map((x, j) => (j === i ? { ...x, logradouro: r.logradouro || x.logradouro, bairro: r.bairro || x.bairro, cidade: r.cidade, uf: r.uf } : x)));
 };
 const somaParticipacao = (Number(String(participacaoTitular).replace(',', '.')) || 0) + sociosCompra.reduce((a, s) => a + (Number(String(s.participacao).replace(',', '.')) || 0), 0);

 // Busca automática do lead na base enquanto o corretor preenche nome/telefone/email.
 // Se já vinculou ou dispensou a sugestão, não busca. Debounce de 400ms.
 useEffect(() => {
 if (leadSel || leadSugDispensada) { setLeadAutoSug([]); return; }
 const nome = cliente.nome.trim();
 const tel = (cliente.telefone || '').replace(/\D/g, '');
 const email = cliente.email.trim();
 const q = tel.length >= 4 ? tel : email.length >= 3 ? email : nome.length >= 3 ? nome : '';
 if (!q) { setLeadAutoSug([]); return; }
 const t = setTimeout(() => {
 Api.leadsBuscar(q).then((r) => setLeadAutoSug(Array.isArray(r) ? r : [])).catch(() => setLeadAutoSug([]));
 }, 400);
 return () => clearTimeout(t);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [cliente.nome, cliente.telefone, cliente.email, leadSel, leadSugDispensada]);

 // Endereço estruturado do cliente PF (busca CEP + campos separados). Montado
 // num input oculto clienteEndereco pro submit (que lê via FormData).
 const [endPF, setEndPF] = useState({ cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' });
 const [buscandoCep, setBuscandoCep] = useState(false);
 // Endereço fora do Brasil com CPF brasileiro (Pons 11/11: cliente na Itália): CEP e
 // estado livres, sem busca de CEP. Cliente internacional (sem CPF) já liga isso.
 const [enderecoExterior, setEnderecoExterior] = useState(false);
 const endExterior = clienteInternacional || enderecoExterior;
 const enderecoPFStr = [
 [endPF.logradouro, endPF.numero].filter(Boolean).join(', '),
 endPF.complemento, endPF.bairro,
 endPF.cidade && `${endPF.cidade}/${endPF.uf}`,
 endPF.cep && `CEP ${endPF.cep}`,
 ].filter(Boolean).join(' — ');
 // CEP único de cidade (ex.: Itapema) volta sem rua e bairro: mantém o que a pessoa já digitou.
 const onBuscarCep = async () => {
 if (endPF.cep.replace(/\D/g, '').length !== 8) { toast.error('CEP incompleto.'); return; }
 setBuscandoCep(true);
 const r = await buscaCEP(endPF.cep);
 setBuscandoCep(false);
 if (!r) { toast.error('CEP não encontrado.'); return; }
 setEndPF((e) => ({ ...e, logradouro: r.logradouro || e.logradouro, bairro: r.bairro || e.bairro, cidade: r.cidade, uf: r.uf }));
 };

 // ── Validações de campo (plugam no :invalid do form → bloqueiam avançar) ──
 const validaNascimento = (iso: string, el?: HTMLInputElement | null) => {
 if (!el) return;
 const anos = idadeEmAnos(iso);
 let msg = '';
 if (anos != null && anos < 16) msg = 'Comprador menor de 16 anos não é permitido.';
 else if (anos != null && anos < 18 && !emancipado) msg = 'Entre 16 e 18 anos só com emancipação — marque a opção abaixo.';
 el.setCustomValidity(msg);
 };
 const onCpf = (e: React.FormEvent<HTMLInputElement>) => {
 const el = e.currentTarget;
 el.value = maskCPF(el.value);
 el.setCustomValidity(el.value && !validaCPF(el.value) ? 'CPF inválido — confira os números.' : '');
 };
 const onRg = (e: React.FormEvent<HTMLInputElement>) => {
 const el = e.currentTarget;
 // Estrangeiro identifica-se por passaporte (sem órgão expedidor): aceita qualquer texto.
 const intl = el.name === 'conjugeRg' ? conjugeInternacional : clienteInternacional;
 if (intl) { el.setCustomValidity(''); return; }
 el.setCustomValidity(el.value && !/\d.*[A-Za-z]{2,}/.test(el.value) ? 'Inclua o órgão expedidor (ex.: 1234567 SSP/SC).' : '');
 };
 const onTelefoneCtrl = (e: React.ChangeEvent<HTMLInputElement>) => {
 // Modo internacional: sem máscara BR — aceita +, dígitos, espaços e hífens.
 if (telIntl) {
 const limpo = e.target.value.replace(/[^\d+()\- ]/g, '');
 e.target.setCustomValidity(limpo && limpo.replace(/\D/g, '').length < 7 ? 'Número internacional muito curto.' : '');
 setCliente((c) => ({ ...c, telefone: limpo }));
 return;
 }
 const masked = maskTelefone(e.target.value);
 e.target.setCustomValidity(masked && !validaTelefone(masked) ? 'Telefone incompleto (DDD + número).' : '');
 setCliente((c) => ({ ...c, telefone: masked }));
 };
 // Versão não-controlada (comprador PJ) — mesma regra do internacional.
 const onTelefoneCliente = (e: React.FormEvent<HTMLInputElement>) => {
 const el = e.currentTarget;
 if (telIntl) {
 el.value = el.value.replace(/[^\d+()\- ]/g, '');
 el.setCustomValidity(el.value && el.value.replace(/\D/g, '').length < 7 ? 'Número internacional muito curto.' : '');
 return;
 }
 el.value = maskTelefone(el.value);
 el.setCustomValidity(el.value && !validaTelefone(el.value) ? 'Telefone incompleto (DDD + número).' : '');
 };
 // Cônjuge e sócio: se começar com +, é número de fora do Brasil (Carol 17/11) e fica sem a máscara BR.
 const onTelefone = (e: React.FormEvent<HTMLInputElement>) => {
 const el = e.currentTarget;
 if (el.value.trim().startsWith('+')) {
 el.value = el.value.replace(/[^\d+()\- ]/g, '');
 el.setCustomValidity(el.value.replace(/\D/g, '').length < 7 ? 'Número internacional muito curto.' : '');
 return;
 }
 el.value = maskTelefone(el.value);
 el.setCustomValidity(el.value && !validaTelefone(el.value) ? 'Telefone incompleto (DDD + número).' : '');
 };
 const onEmailCtrl = (e: React.ChangeEvent<HTMLInputElement>) => {
 e.target.setCustomValidity(e.target.value && !validaEmail(e.target.value) ? 'E-mail inválido.' : '');
 setCliente((c) => ({ ...c, email: e.target.value }));
 };
 const onEmail = (e: React.FormEvent<HTMLInputElement>) => {
 const el = e.currentTarget;
 el.setCustomValidity(el.value && !validaEmail(el.value) ? 'E-mail inválido.' : '');
 };
 // Reavalia a idade quando marca/desmarca emancipado.
 useEffect(() => { const el = nascimentoRef.current; validaNascimento(brParaIso(el?.value || ''), el); }, [emancipado]);

 // Backspace fora de campo de texto NÃO pode voltar a página (perde o formulário).
 useEffect(() => {
 const onKey = (ev: KeyboardEvent) => {
 if (ev.key !== 'Backspace') return;
 const t = ev.target as HTMLElement | null;
 const editavel = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
 if (!editavel) ev.preventDefault();
 };
 window.addEventListener('keydown', onKey);
 return () => window.removeEventListener('keydown', onKey);
 }, []);

 // ── Imóvel: seleção puxa unidades e valores do cadastro ──
 const [empSelId, setEmpSelId] = useState('');
 const [unidades, setUnidades] = useState<any[]>([]);
 const [unidadeSelId, setUnidadeSelId] = useState('');
 const [unidadeLivre, setUnidadeLivre] = useState('');
 const [unidadeOcupadaCod, setUnidadeOcupadaCod] = useState<string | null>(null);
 const empSel = (emps || []).find((e: any) => String(e.id) === empSelId) || null;
 const unidadeSel = unidades.find((u: any) => String(u.id) === unidadeSelId) || null;
 useEffect(() => {
 setUnidades([]); setUnidadeSelId('');
 if (!empSelId) return;
 Api.empreendimentoUnidades(Number(empSelId))
 .then((r: any) => setUnidades(r?.unidades || []))
 .catch(() => setUnidades([]));
 }, [empSelId]);

 // Unidade já vendida por nós? Checa em tempo real (venda CANCELADA não conta —
 // a unidade volta a ficar livre quando a venda cai).
 const unidadeStr = unidadeSel ? [unidadeSel.identificacao, unidadeSel.torre].filter(Boolean).join(' · ') : unidadeLivre.trim();
 useEffect(() => {
 setUnidadeOcupadaCod(null);
 const emp = Number(empSelId);
 if (!emp || !unidadeStr) return;
 const t = setTimeout(() => {
 Api.unidadeStatus(emp, unidadeStr)
 .then((r) => setUnidadeOcupadaCod(r.ocupada ? r.codigo : null))
 .catch(() => setUnidadeOcupadaCod(null));
 }, 400);
 return () => clearTimeout(t);
 }, [empSelId, unidadeStr]);

 // ── Negociação: valor sugerido pela tabela do imóvel, editável pelo corretor ──
 const [valorVenda, setValorVenda] = useState('');
 const [entradaTotal, setEntradaTotal] = useState(''); // controlado p/ validar % mínimo da política
 const [chavesValor, setChavesValor] = useState(''); // controlado p/ espelhar o % do empreendimento
 // Negociação (controlados p/ reconciliar com o VGV ao vivo)
 const [entradaParcelas, setEntradaParcelas] = useState('1');
 const [entradaData, setEntradaData] = useState(''); // 1º vencimento das parcelas
 const [arrasValor, setArrasValor] = useState('');
 // Parcelas da entrada: valor+vencimento por parcela, pré-preenchidas e editáveis.
 const [parcelasEntrada, setParcelasEntrada] = useState<{ valor: string; venc: string }[]>([]);
 const [parcelasTocadas, setParcelasTocadas] = useState(false);
 const [mensaisValor, setMensaisValor] = useState('');
 const [mensaisQtd, setMensaisQtd] = useState('');
 const [mensaisDia, setMensaisDia] = useState('');
 // Mensais por FAIXA (opcional): quando as parcelas mensais têm valores diferentes
 // por bloco (ex.: 80x 3.990 + 20x 4.000 + 20x 5.000). O dia/início são compartilhados.
 const [mensaisPorFaixa, setMensaisPorFaixa] = useState(false);
 const [faixasMensais, setFaixasMensais] = useState<{ qtd: string; valor: string; venc: string }[]>([{ qtd: '', valor: '', venc: '' }]);
 const [anuaisValor, setAnuaisValor] = useState('');
 const [anuaisQtd, setAnuaisQtd] = useState('');
 const [anuaisMes, setAnuaisMes] = useState('');
 // Reforço parcelado (opcional, via botão): valor+vencimento por reforço, editável.
 const [reforcoParcelado, setReforcoParcelado] = useState(false);
 const [parcelasReforco, setParcelasReforco] = useState<{ valor: string; venc: string; posChaves?: boolean }[]>([]);
 const [parcelasReforcoTocadas, setParcelasReforcoTocadas] = useState(false);
 // Reforços por FAIXA (opcional): blocos de valores diferentes (ex.: 5x de 50.000
 // + 5x de 64.800), igual aos mensais por faixa — pedido Gutierre 30/09. Cada faixa
 // tem qtd × valor × 1º vencimento; expande em parcelas individuais no envio.
 const [reforcosPorFaixa, setReforcosPorFaixa] = useState(false);
 const [faixasReforcos, setFaixasReforcos] = useState<{ qtd: string; valor: string; venc: string; posChaves?: boolean }[]>([{ qtd: '', valor: '', venc: '' }]);
 // Periodicidade do reforço: ANUAL (12 em 12 meses) ou SEMESTRAL (6 em 6). Ju Peixera 03/09.
 const [reforcoPeriodicidade, setReforcoPeriodicidade] = useState<'ANUAL' | 'SEMESTRAL' | 'TRIMESTRAL'>('ANUAL');
 // Trimestral só aparece quando o servidor publicado já aceita (Railway parado em 22/10).
 const [temTrimestral, setTemTrimestral] = useState(false);
 useEffect(() => { recursosDoServidor().then((r) => setTemTrimestral(r.includes('reforco-trimestral'))); }, []);
 // Parte paga FORA do parcelamento Pons (financiamento/direto com a construtora)
 const [saldoRem, setSaldoRem] = useState('');
 // Permuta: parte do VGV paga com imóvel/bem dado como pagamento. Entra na reconciliação. Ju 03/09.
 const [permuta, setPermuta] = useState('');
 // ── Reconciliação com o VGV ──────────────────────────────────────────────
 const recon = (() => {
 const vgv = parseMoedaBR(valorVenda);
 const entrada = parseMoedaBR(entradaTotal);
 const arras = parseMoedaBR(arrasValor);
 const mensaisTot = mensaisPorFaixa
 ? faixasMensais.reduce((a, f) => a + parseMoedaBR(f.valor) * (Number(f.qtd) || 0), 0)
 : parseMoedaBR(mensaisValor) * (Number(mensaisQtd) || 0);
 const anuaisTot = reforcosPorFaixa
 ? faixasReforcos.reduce((a, f) => a + parseMoedaBR(f.valor) * (Number(f.qtd) || 0), 0)
 : reforcoParcelado
 ? parcelasReforco.reduce((a, p) => a + parseMoedaBR(p.valor), 0)
 : parseMoedaBR(anuaisValor) * (Number(anuaisQtd) || 0);
 const chaves = parseMoedaBR(chavesValor);
 const permutaTot = parseMoedaBR(permuta);
 const saldoFora = parseMoedaBR(saldoRem);
 const soma = entrada + mensaisTot + anuaisTot + chaves + permutaTot + saldoFora;
 const saldo = vgv - soma; // > 0 = a financiar; < 0 = excede o VGV
 const nParc = Math.max(1, Number(entradaParcelas) || 1);
 const parcela = Math.max(0, (entrada - arras)) / nParc;
 // Tolerância ZERO (só meio centavo pra ruído de float): o VGV tem que bater no
 // centavo com o valor real da unidade (GPI Admin 21/10 — unidade de R$ 300.000 não
 // pode fechar em R$ 300.000,20 nem R$ 299.999,80). REVERTE a folga de R$1 do Márcio
 // (28/09): venda de 120× valor quebrado (120× 6.666,67 = 800.000,40) agora precisa
 // ajustar 1 parcela ou jogar os centavos no Saldo remanescente pra fechar exato.
 const TOL_VGV = 0.005;
 return { vgv, entrada, arras, mensaisTot, anuaisTot, chaves, permutaTot, soma, saldo, parcela, nParc, excede: saldo < -TOL_VGV, fecha: vgv > 0 && Math.abs(saldo) <= TOL_VGV };
 })();
 const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
 // Expande as faixas de reforços [{qtd, valor, 1º venc}] em parcelas individuais
 // [{valor, vencimento}] — dentro de cada bloco os vencimentos seguem a
 // periodicidade (anual/semestral) a partir do 1º venc da faixa. É o que vai pro
 // backend (anuaisParcelasDetalhe); o protocolo reagrupa reforços de mesmo valor.
 const expandirFaixasReforcos = () => {
   const passo = passoReforco(reforcoPeriodicidade);
   const out: { valor: number; vencimento: string | null; posChaves?: boolean }[] = [];
   for (const f of faixasReforcos) {
     const qtd = Number(f.qtd) || 0;
     const valor = parseMoedaBR(f.valor);
     if (qtd <= 0) continue;
     const base = f.venc && /^\d{4}-\d{2}-\d{2}$/.test(f.venc) ? f.venc : null;
     for (let i = 0; i < qtd; i++) {
       const venc: string | null = base ? somaMesesISO(base, i * passo) : null;
       out.push({ valor, vencimento: venc, ...(f.posChaves ? { posChaves: true } : {}) });
     }
   }
   return out;
 };

 // Pré-preenche as parcelas da entrada (base = entrada/nParc; arras sai da 1ª;
 // a última acerta o arredondamento pra soma fechar com entrada − arras).
 // Enquanto o corretor não editar, recalcula ao mudar entrada/arras/nº/1º venc.
 useEffect(() => {
 const entradaV = parseMoedaBR(entradaTotal);
 const arrasV = parseMoedaBR(arrasValor);
 const n = Math.max(1, Number(entradaParcelas) || 1);
 if (parcelasTocadas) {
 // Usuário editou: só ajusta o TAMANHO da lista se o nº de parcelas mudou.
 setParcelasEntrada((cur) => {
 if (cur.length === n) return cur;
 const arr = cur.slice(0, n);
 while (arr.length < n) arr.push({ valor: '', venc: '' });
 return arr;
 });
 return;
 }
 if (entradaV <= 0) { setParcelasEntrada([]); return; }
 // Conta em CENTAVOS — em reais inteiros as parcelas arredondavam e a soma
 // não fechava com a entrada (R$ 62.073,91 em 5x saía R$ 62.074, Glaucia 07/08).
 const cents = (x: number) => Math.round(x * 100);
 // Cada parcela = entrada ÷ n; a arras sai da 1ª parcela (transborda pra 2ª… se
 // for maior que uma parcela — evita a 1ª negativa). As parcelas somam (entrada −
 // arras); a arras é o ato, pago à parte. Pedido do financeiro/Márcio (out/26).
 const vals = distribuirParcelasEntradaCents(cents(entradaV), cents(arrasV), n);
 const baseISO = entradaData || hojeMais1MesISO();
 const arr = vals.map((v, i) => ({ valor: formatMoedaBR(Math.max(0, v) / 100), venc: somaMesesISO(baseISO, i) }));
 setParcelasEntrada(arr);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [entradaTotal, arrasValor, entradaParcelas, entradaData, parcelasTocadas]);

 // Pré-preenche as parcelas do reforço quando o botão "Parcelar reforço" liga.
 // Base: anuaisValor por reforço, vencimentos ANUAIS (a partir do mês do reforço,
 // ano que vem). Editável — depois de editar, só ajusta o nº de linhas.
 useEffect(() => {
 if (!reforcoParcelado) return;
 const n = Math.max(1, Number(anuaisQtd) || 1);
 if (parcelasReforcoTocadas) {
 setParcelasReforco((cur) => {
 if (cur.length === n) return cur;
 const arr = cur.slice(0, n);
 while (arr.length < n) arr.push({ valor: '', venc: '' });
 return arr;
 });
 return;
 }
 const valorCada = parseMoedaBR(anuaisValor);
 const base = new Date();
 base.setFullYear(base.getFullYear() + 1);
 const mesIdx = MESES.indexOf(anuaisMes);
 if (mesIdx >= 0) base.setMonth(mesIdx);
 base.setDate(1);
 const baseMes = base.getMonth();
 const passoMeses = passoReforco(reforcoPeriodicidade);
 const arr = Array.from({ length: n }, (_, i) => {
 const dd = new Date(base); dd.setMonth(baseMes + i * passoMeses);
 return { valor: valorCada > 0 ? formatMoedaBR(valorCada) : '', venc: dd.toISOString().slice(0, 10) };
 });
 setParcelasReforco(arr);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [reforcoParcelado, anuaisValor, anuaisQtd, anuaisMes, reforcoPeriodicidade, parcelasReforcoTocadas]);
 // Editou uma parcela da entrada → as SEGUINTES se recorrigem sozinhas pra
 // soma fechar com (entrada − arras). Pedido do financeiro (24/07).
 const editarParcelaValor = (i: number, vMask: string) => {
 setParcelasEntrada((cur) => {
 const arr = cur.map((x, j) => (j === i ? { ...x, valor: vMask } : { ...x }));
 // Mesma regra do pré-cálculo: tudo em CENTAVOS pra soma fechar exata.
 const cents = (x: number) => Math.round(x * 100);
 const alvo = cents(parseMoedaBR(entradaTotal)) - cents(parseMoedaBR(arrasValor));
 const nRest = arr.length - (i + 1);
 if (nRest > 0 && alvo > 0) {
 const somaAte = arr.slice(0, i + 1).reduce((a, p) => a + cents(parseMoedaBR(p.valor)), 0);
 const resto = alvo - somaAte;
 const base = Math.floor(resto / nRest);
 for (let j = i + 1; j < arr.length; j++) arr[j] = { ...arr[j], valor: formatMoedaBR(Math.max(0, base) / 100) };
 const somaTotal = arr.reduce((a, p) => a + cents(parseMoedaBR(p.valor)), 0);
 const diff = alvo - somaTotal;
 const last = arr.length - 1;
 if (diff !== 0) arr[last] = { ...arr[last], valor: formatMoedaBR(Math.max(0, cents(parseMoedaBR(arr[last].valor)) + diff) / 100) };
 }
 return arr;
 });
 setParcelasTocadas(true);
 };

 // Conta bancária do protocolo: resolvida pela unidade do corretor titular.
 const [corretorTitularId, setCorretorTitularId] = useState('');
 const [contaBanco, setContaBanco] = useState<any>(null);
 const corretorParaConta = isCorretor ? (Auth.user?.corretor?.id || 0) : Number(corretorTitularId || 0);
 useEffect(() => {
 if (!corretorParaConta) { setContaBanco(null); return; }
 Api.contaBancariaResolver(corretorParaConta).then((r) => setContaBanco(r.conta)).catch(() => setContaBanco(null));
 }, [corretorParaConta]);
 useEffect(() => {
 if (!isCorretor && !corretorTitularId && corretores?.length) setCorretorTitularId(String(corretores[0].id));
 }, [corretores]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(() => {
 const v = unidadeSel?.valor || empSel?.valorInicial || '';
 setValorVenda(v ? formatMoedaBR(Number(v)) : '');
 }, [unidadeSelId, empSelId]); // eslint-disable-line react-hooks/exhaustive-deps

 // ── Comissão: herdada da política do empreendimento; "especial" destrava ──
 const [comEspecial, setComEspecial] = useState(false);
 // NF: alíquota global (config) + valor desta venda (pode personalizar) + controlado.
 const [nfAliquotaGlobal, setNfAliquotaGlobal] = useState(16.83);
 const [nfAliquota, setNfAliquota] = useState('16.83');
 // NF padrão MARCADO (financeiro 24/07): a exceção é não ter nota
 const [temNf, setTemNf] = useState(true);
 const [salvandoNfGlobal, setSalvandoNfGlobal] = useState(false);
 useEffect(() => { Api.nfAliquota().then((r) => { setNfAliquotaGlobal(r.pct); setNfAliquota(String(r.pct)); }).catch(() => {}); }, []);
 const { data: politicas } = useApi<any[]>(() => Api.rateioPoliticas());
 const politicaEmp = empSel ? (politicas || []).find((p: any) => p.empreendimento?.id === empSel.id) : null;
 const politicaDefault = (politicas || []).find((p: any) => p.isDefault) || null;
 const politicaVigente = politicaEmp || politicaDefault;
 // Entrada mínima oficial: financeiro do empreendimento (entradaMinPct) vence a política
 const entradaMinimaOficial = (empSel as any)?.entradaMinPct ?? politicaVigente?.entradaMinimaPct ?? null;
 // A comissão cadastrada no financeiro do empreendimento manda; senão a política; senão 5%.
 const pctPonsHerdado = empSel?.comissaoPct ?? politicaVigente?.percentualComissao ?? 5;

 // ESPELHO do empreendimento: sugere entrada (mínimo %) e valor na chave (%)
 // calculados sobre o valor da venda — só quando o campo ainda está vazio.
 useEffect(() => {
 const vv = parseMoedaBR(valorVenda);
 if (!vv || !politicaVigente) return;
 if (!entradaTotal && entradaMinimaOficial) {
 // Ceil: a sugestão nunca fica um centavo ABAIXO do mínimo (Math.round podia)
 setEntradaTotal(formatMoedaBR(Math.ceil(vv * (entradaMinimaOficial / 100))));
 }
 if (!chavesValor && politicaVigente.chavesPct) {
 setChavesValor(formatMoedaBR(Math.round(vv * (politicaVigente.chavesPct / 100))));
 }
 }, [valorVenda, politicaVigente?.id]); // eslint-disable-line react-hooks/exhaustive-deps

 // ── Confirmação: snapshot do form pro resumo final ──
 const [resumo, setResumo] = useState<any>(null);
 // Trava anti clique-duplo: o "Avançar" vira o botão de salvar NA MESMA posição —
 // sem essa espera, um clique rápido criava a venda sem a pessoa ver a Confirmação.
 const [podeSalvar, setPodeSalvar] = useState(false);

 // ── Rascunho da Nova Venda (Ju Peixera 03/09: atualizar/fechar perdia tudo) ──
 // Autosave no navegador enquanto preenche + restaura ao reabrir + botão manual.
 const rascunhoKey = `nova-venda-rascunho:${Auth.user?.id || 'anon'}`;
 const [rascunhoAchado, setRascunhoAchado] = useState<{ at: number } | null>(null);
 const acabouDeSalvarRef = useRef(false); // evita salvar rascunho após criar a venda
 const snapshotRef = useRef<() => any>(() => null); // sempre aponta pro coletarRascunho atual

 // Reabrir o modal zera o fluxo inteiro
 useEffect(() => {
 if (!openNew) return;
 acabouDeSalvarRef.current = false;
 // Detecta rascunho salvo pra oferecer restauração (não sobrescreve sozinho).
 try { const raw = localStorage.getItem(rascunhoKey); const d = raw ? JSON.parse(raw) : null; setRascunhoAchado(d?.at ? { at: d.at } : null); } catch { setRascunhoAchado(null); }
 setStep(0); setTipoComprador('PF');
 setLeadSel(null); setLeadBusca(''); setContestarOpen(false); setContestacao('');
 setLeadNegadoId(null); setLeadSugDispensada(false); setLeadAutoSug([]);
 setCliente({ nome: '', email: '', telefone: '' }); setEstadoCivil('');
 setEmpSelId(''); setUnidadeSelId(''); setUnidades([]); setUnidadeLivre(''); setUnidadeOcupadaCod(null);
 setValorVenda(''); setEntradaTotal(''); setEntradaAutorizada(false); setEntradaAutorizacaoObs(''); setChavesValor(''); setPermuta(''); setSaldoRem(''); setComEspecial(false); setTemNf(true); setNfAliquota(String(nfAliquotaGlobal));
 setEmancipado(false); setClienteInternacional(false); setConjugeInternacional(false); setEndPF({ cep: '', logradouro: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' });
 setSociedadeAtiva(false); setParticipacaoTitular(''); setSociosCompra([]);
 setEntradaParcelas('1'); setEntradaData(''); setArrasValor(''); setParcelasEntrada([]); setParcelasTocadas(false); setMensaisValor(''); setMensaisQtd(''); setMensaisDia(''); setMensaisPorFaixa(false); setFaixasMensais([{ qtd: '', valor: '', venc: '' }]); setAnuaisValor(''); setAnuaisQtd(''); setAnuaisMes(''); setReforcoParcelado(false); setParcelasReforco([]); setParcelasReforcoTocadas(false); setReforcosPorFaixa(false); setFaixasReforcos([{ qtd: '', valor: '', venc: '' }]); setReforcoPeriodicidade('ANUAL');
 setResumo(null); setOrigemManualIdx(0);
 setTelIntl(false); setSalaGpi(''); salaAutoRef.current = ''; setDocsAnexar([]);
 }, [openNew]);

 // Coleta o estado atual (controlados + inputs não-controlados via FormData).
 const coletarRascunho = () => {
 const form = formRef.current ? Object.fromEntries(new FormData(formRef.current).entries()) : {};
 const st: any = { step, tipoComprador, estadoCivil, cliente, telIntl, salaGpi, entradaAutorizada, entradaAutorizacaoObs, emancipado, clienteInternacional, conjugeInternacional, origemManualIdx, leadSel, leadNegadoId, leadSugDispensada, leadBusca, valorVenda, entradaTotal, chavesValor, permuta, saldoRem, entradaParcelas, entradaData, arrasValor, parcelasEntrada, parcelasTocadas, mensaisValor, mensaisQtd, mensaisDia, mensaisPorFaixa, faixasMensais, anuaisValor, anuaisQtd, anuaisMes, reforcoParcelado, parcelasReforco, parcelasReforcoTocadas, reforcosPorFaixa, faixasReforcos, reforcoPeriodicidade, empSelId, unidadeSelId, unidadeLivre, comEspecial, temNf, nfAliquota, endPF,
 sociedadeAtiva, participacaoTitular, sociosCompra };
 return { v: 1, at: Date.now(), form, st };
 };
 snapshotRef.current = coletarRascunho;

 const rascunhoTemConteudo = (d: any) => {
 const s = d?.st || {};
 if (s.cliente?.nome || s.valorVenda || s.entradaTotal || s.leadSel) return true;
 return Object.entries(d?.form || {}).some(([k, v]) => v && String(v).trim() && !['tipoComprador', 'anuaisPeriodicidade'].includes(k) && String(v).trim() !== 'PF' && String(v).trim() !== 'ANUAL');
 };

 const salvarRascunho = (silent = false) => {
 try {
 const d = snapshotRef.current();
 if (!rascunhoTemConteudo(d)) { if (!silent) toast.error('Nada preenchido pra salvar ainda'); return; }
 localStorage.setItem(rascunhoKey, JSON.stringify(d));
 if (!silent) { setRascunhoAchado({ at: d.at }); toast.success('Rascunho salvo'); }
 } catch { if (!silent) toast.error('Não consegui salvar o rascunho'); }
 };

 const limparRascunho = () => { try { localStorage.removeItem(rascunhoKey); } catch { /* ignore */ } setRascunhoAchado(null); };

 const restaurarRascunho = () => {
 try {
 const raw = localStorage.getItem(rascunhoKey); if (!raw) return;
 const d = JSON.parse(raw); const s = d.st || {};
 if (s.tipoComprador) setTipoComprador(s.tipoComprador);
 setEstadoCivil(s.estadoCivil || '');
 setCliente(s.cliente || { nome: '', email: '', telefone: '' });
 setTelIntl(!!s.telIntl); setSalaGpi(s.salaGpi || ''); setEntradaAutorizada(!!s.entradaAutorizada); setEntradaAutorizacaoObs(s.entradaAutorizacaoObs || ''); setEmancipado(!!s.emancipado);
 setClienteInternacional(!!s.clienteInternacional); setConjugeInternacional(!!s.conjugeInternacional);
 setOrigemManualIdx(s.origemManualIdx || 0); setLeadSel(s.leadSel || null); setLeadNegadoId(s.leadNegadoId ?? null); setLeadSugDispensada(!!s.leadSugDispensada); setLeadBusca(s.leadBusca || '');
 setValorVenda(s.valorVenda || ''); setEntradaTotal(s.entradaTotal || ''); setChavesValor(s.chavesValor || ''); setPermuta(s.permuta || ''); setSaldoRem(s.saldoRem || '');
 setEntradaParcelas(s.entradaParcelas || '1'); setEntradaData(s.entradaData || ''); setArrasValor(s.arrasValor || ''); setParcelasEntrada(s.parcelasEntrada || []); setParcelasTocadas(!!s.parcelasTocadas);
 setMensaisValor(s.mensaisValor || ''); setMensaisQtd(s.mensaisQtd || ''); setMensaisDia(s.mensaisDia || ''); setMensaisPorFaixa(!!s.mensaisPorFaixa); setFaixasMensais(s.faixasMensais || [{ qtd: '', valor: '', venc: '' }]);
 setAnuaisValor(s.anuaisValor || ''); setAnuaisQtd(s.anuaisQtd || ''); setAnuaisMes(s.anuaisMes || ''); setReforcoParcelado(!!s.reforcoParcelado); setParcelasReforco(s.parcelasReforco || []); setParcelasReforcoTocadas(!!s.parcelasReforcoTocadas); setReforcosPorFaixa(!!s.reforcosPorFaixa); setFaixasReforcos(s.faixasReforcos || [{ qtd: '', valor: '', venc: '' }]); setReforcoPeriodicidade(s.reforcoPeriodicidade || 'ANUAL');
 setEmpSelId(s.empSelId || ''); setUnidadeSelId(s.unidadeSelId || ''); setUnidadeLivre(s.unidadeLivre || '');
 setComEspecial(!!s.comEspecial); setTemNf(s.temNf !== false); setNfAliquota(s.nfAliquota || String(nfAliquotaGlobal));
 if (s.endPF) setEndPF(s.endPF);
 setSociedadeAtiva(!!s.sociedadeAtiva); setParticipacaoTitular(s.participacaoTitular || ''); setSociosCompra(Array.isArray(s.sociosCompra) ? s.sociosCompra.map((x: any) => ({ ...socioCompraVazio(), ...x })) : []);
 setStep(typeof s.step === 'number' ? s.step : 0);
 // inputs não-controlados: aplica no DOM depois que os campos condicionais renderizam
 const form = d.form || {};
 setTimeout(() => {
 if (!formRef.current) return;
 Object.entries(form).forEach(([name, val]) => {
 try {
 formRef.current!.querySelectorAll(`[name="${(window.CSS && CSS.escape) ? CSS.escape(name) : name}"]`).forEach((el: any) => {
 if (el.type === 'checkbox' || el.type === 'radio') { if (el.value === val || val === 'on') el.checked = true; }
 else if (el.value !== undefined) el.value = val as string;
 });
 } catch { /* ignore campo ausente */ }
 });
 }, 80);
 setRascunhoAchado(null);
 toast.success('Rascunho restaurado');
 } catch { toast.error('Não consegui restaurar o rascunho'); }
 };

 // Autosave enquanto o modal está aberto + salva ao fechar (inclusive sem querer) e no refresh.
 useEffect(() => {
 if (!openNew) return;
 const persist = () => {
 if (acabouDeSalvarRef.current) return;
 try { const d = snapshotRef.current(); if (rascunhoTemConteudo(d)) localStorage.setItem(rascunhoKey, JSON.stringify(d)); } catch { /* ignore */ }
 };
 const id = window.setInterval(persist, 4000);
 window.addEventListener('beforeunload', persist);
 return () => { window.clearInterval(id); window.removeEventListener('beforeunload', persist); persist(); };
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [openNew]);

 // Sala GPI sugerida: a da última venda do corretor (dele mesmo quando é
 // CORRETOR; do titular selecionado quando é gestão). Só preenche se vazio.
 useEffect(() => {
 if (!openNew) return;
 const cid = isCorretor ? undefined : (corretorTitularId ? Number(corretorTitularId) : undefined);
 if (!isCorretor && !cid) return;
 Api.vendaSalaSugerida(cid)
 .then((r) => {
 if (!r.salaGpi || !ehSalaOficial(r.salaGpi)) return; // sugestão só se for sala da lista oficial
 // Sobrescreve quando o campo está vazio OU ainda tem o valor auto anterior
 // (troca de corretor). Se o usuário digitou algo diferente, respeita.
 setSalaGpi((s) => {
 if (!s || s === salaAutoRef.current) { salaAutoRef.current = r.salaGpi!; return r.salaGpi!; }
 return s;
 });
 })
 .catch(() => {});
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [openNew, corretorTitularId]);

 // Preenche um campo nativo do formulário SEM sobrescrever o que já foi digitado
 // (o usuário sempre pode clicar e alterar depois).
 const preencherCampoNativo = (nomeCampo: string, v?: string | null) => {
 const el = formRef.current?.querySelector(`[name="${nomeCampo}"]`) as HTMLInputElement | null;
 if (el && !el.value && v) {
 const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
 setter.call(el, v);
 el.dispatchEvent(new Event('input', { bubbles: true }));
 }
 };

 // Vincular lead: preenche o comprador com TUDO que o sistema já sabe do lead
 // (nome, telefone, e-mail, CPF, cidade) + origem automática. Campos seguem editáveis.
 const vincularLead = (l: any) => {
 setLeadSel(l);
 setLeadNegadoId(null); setLeadSugDispensada(false); setLeadAutoSug([]);
 setCliente((c) => ({
 nome: l?.nome || c.nome || '',
 email: l?.email || c.email || '',
 telefone: l?.telefone || c.telefone || '',
 }));
 preencherCampoNativo('clienteCpf', l?.cpf);
 if (l?.cidade) setEndPF((c) => ({ ...c, cidade: c.cidade || l.cidade }));
 setContestarOpen(false); setContestacao('');
 };

 // CNPJ consultado na Receita → auto-preenche razão social, contato, endereço e sócio-adm.
 const preencherDaReceita = (info: CnpjInfo) => {
 setCliente((c) => ({
 nome: c.nome || info.razaoSocial || '',
 email: c.email || info.email || '',
 telefone: c.telefone || info.telefone || '',
 }));
 const form = formRef.current;
 if (!form) return;
 const setNativo = (nomeCampo: string, v: string) => {
 const el = form.querySelector(`[name="${nomeCampo}"]`) as HTMLInputElement | null;
 if (el && !el.value && v) {
 const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
 setter.call(el, v);
 el.dispatchEvent(new Event('input', { bubbles: true }));
 }
 };
 // Branch PJ usa inputs não-controlados — preenche direto (só quando vazios)
 setNativo('clienteNome', info.razaoSocial || '');
 setNativo('clienteEmail', info.email || '');
 setNativo('clienteTelefone', info.telefone || '');
 const endereco = [
 [info.logradouro, info.numero].filter(Boolean).join(', '),
 info.bairro,
 info.municipio && `${info.municipio}/${info.uf}`,
 info.cep && `CEP ${info.cep}`,
 ].filter(Boolean).join(' — ');
 setNativo('clienteEndereco', endereco);
 const socioAdm = info.socios.find((s) => /adminis/i.test(s.qualificacao || '')) || info.socios[0];
 if (socioAdm) setNativo('socioNome', socioAdm.nome);
 };

 // Etapas — a última é sempre a CONFIRMAÇÃO; corretor não vê a de comissão
 const PASSOS = isCorretor
 ? ['Comprador', 'Imóvel & corretor', 'Negociação', 'Confirmação']
 : ['Comprador', 'Imóvel & corretor', 'Negociação', 'Comissão & rateio', 'Confirmação'];
 const stepConfirma = PASSOS.length - 1;

 // Valida só os campos visíveis da etapa atual antes de avançar
 const proximaEtapa = () => {
 const cur = formRef.current?.querySelector(`[data-step="${step}"]`);
 const bad = cur?.querySelector(':invalid') as HTMLInputElement | null;
 if (bad) {
   // Campo obrigatório escondido (seção recolhida) não mostra o balão do navegador e o Avançar parecia travado
   // sem motivo (Gláucia 31/10, 1606 do Monvera): avisa qual é o campo.
   const rotulo = bad.closest('.field, label, div')?.querySelector('label')?.textContent?.trim() || bad.getAttribute('aria-label') || bad.placeholder || bad.name || 'um campo obrigatório';
   if (bad.offsetParent === null) toast.error(`Falta preencher: ${rotulo}.`);
   else { bad.reportValidity(); bad.focus(); toast.error(`Falta preencher: ${rotulo}.`); }
   return;
 }
 // Os seletores com busca não têm aviso do navegador: sem isto a falta só aparecia no Salvar, três etapas depois.
 if (step === 1 && !empSelId) { toast.error('Selecione o empreendimento.'); return; }
 if (step === 1 && !isCorretor && !corretorTitularId) { toast.error('Selecione o corretor titular.'); return; }
 // Unidade já vendida por nós: não deixa avançar (a anterior tem que cair antes).
 if (step === 1 && unidadeOcupadaCod) { toast.error(`Esta unidade já tem uma venda ativa (${unidadeOcupadaCod}). Cancele a anterior para liberá-la.`); return; }
 // Reconciliação: na Negociação, os valores preenchidos têm que FECHAR EXATO com
 // o VGV pra avançar (sem saldo em aberto). Nas outras etapas não trava.
 if (step === 2 && !recon.fecha) {
 toast.error(recon.saldo > 0
 ? `Faltam ${formatMoedaBR(recon.saldo)} pra fechar com o VGV. Ajuste os valores ou declare a diferença como Saldo remanescente (pago fora do parcelamento).`
 : `A soma dos pagamentos passa ${formatMoedaBR(Math.abs(recon.saldo))} do VGV. Reduza algum valor pra fechar.`);
 return;
 }
 // Entrada nunca abaixo da comissão (Gláucia 02/12): a comissão sai da entrada.
 if (step === 2 && pctPonsHerdado > 0) {
 const vvNum = parseMoedaBR(valorVenda);
 const etNum = parseMoedaBR(entradaTotal);
 const minCom = vvNum * (pctPonsHerdado / 100);
 if (vvNum > 0 && etNum < minCom - 0.005) {
 toast.error(`Entrada ${formatMoedaBR(etNum)} (${((etNum / vvNum) * 100).toFixed(2)}%) é menor que a comissão de ${pctPonsHerdado}% = ${formatMoedaBR(minCom)}. A entrada tem que ser no mínimo o valor da comissão.`);
 return;
 }
 }
 // Entrada abaixo do mínimo do empreendimento: NÃO avança (regra 21/07), EXCETO
 // quando a construtora autorizou — aí segue e a venda vai pra aprovação do Paulo
 // (Adm 29/09). Mínimo oficial = financeiro do empreendimento, igual ao backend.
 if (step === 2 && entradaMinimaOficial != null) {
 const vvNum = parseMoedaBR(valorVenda);
 const etNum = parseMoedaBR(entradaTotal);
 // Compara por VALOR (não por % arredondado): entrada tem que ser >= mínimo exato.
 const minEntrada = vvNum * (entradaMinimaOficial / 100);
 if (vvNum > 0 && etNum < minEntrada - 0.005 && !entradaAutorizada) {
 toast.error(`Entrada ${formatMoedaBR(etNum)} (${((etNum / vvNum) * 100).toFixed(2)}%) está abaixo do mínimo de ${entradaMinimaOficial}% = ${formatMoedaBR(minEntrada)}. Ajuste, ou marque que a construtora autorizou para enviar à aprovação do Paulo.`);
 return;
 }
 }
 // Parcelas da entrada: a soma tem que fechar com (entrada − arras).
 if (step === 2 && parcelasEntrada.length > 0) {
 const somaP = parcelasEntrada.reduce((a, p) => a + parseMoedaBR(p.valor), 0);
 const alvoP = parseMoedaBR(entradaTotal) - parseMoedaBR(arrasValor);
 // Tolera até R$1 de arredondamento (protocolo real tem centavos: 4x + 120 mensais
 // + 10 reforços nunca fecham no centavo exato). Mesmo limite que o backend usa pro saldo.
 if (Math.abs(somaP - alvoP) > 1) { toast.error('A soma das parcelas da entrada precisa fechar com (entrada − arras). Ajuste antes de avançar.'); return; }
 }
 const prox = Math.min(step + 1, stepConfirma);
 // Entrando na confirmação: tira o snapshot dos campos pro resumo
 if (prox === stepConfirma && formRef.current) {
 const fd = new FormData(formRef.current);
 setResumo(Object.fromEntries(fd.entries()));
 setPodeSalvar(false);
 setTimeout(() => setPodeSalvar(true), 800);
 }
 setStep(prox);
 };

 const submit = async (e: React.FormEvent<HTMLFormElement>) => {
 e.preventDefault();
 // Enter antes da última etapa só avança — não cria a venda sem querer
 if (step < PASSOS.length - 1) { proximaEtapa(); return; }
 // Recém-chegou na Confirmação: ignora o clique/Enter herdado do "Avançar"
 if (!podeSalvar) return;
 // Com noValidate, valida na mão: pula pra etapa do primeiro campo inválido
 const invalido = formRef.current?.querySelector(':invalid') as HTMLInputElement | null;
 if (invalido) {
 const st = Number(invalido.closest('[data-step]')?.getAttribute('data-step') || 0);
 setStep(st);
 setTimeout(() => invalido.reportValidity(), 80);
 return;
 }
 const fd = new FormData(e.currentTarget);
 const num = (v: FormDataEntryValue | null) => parseMoedaBR(String(v || ''));
 const str = (k: string) => { const v = fd.get(k); return v ? String(v) : undefined; };
 const optNum = (k: string) => (fd.get(k) ? num(fd.get(k)) : undefined);
 // Pickers com busca usam input hidden (sem validação nativa do browser)
 if (!empSelId) { toast.error('Selecione o empreendimento.'); return; }
 if (!isCorretor && !corretorTitularId) { toast.error('Selecione o corretor titular.'); return; }
 // Entrada abaixo do mínimo do empreendimento NÃO prossegue (antes só alertava
 // e mandava pra aprovação — regra endurecida em 21/07).
 if (politicaVigente?.entradaMinimaPct != null) {
 const vvNum = num(valorVenda);
 const etNum = num(fd.get('entradaTotal'));
 if (vvNum > 0) {
 const minEntrada = vvNum * (politicaVigente.entradaMinimaPct / 100);
 if (etNum < minEntrada - 0.005) {
 toast.error(`Entrada ${formatMoedaBR(etNum)} (${((etNum / vvNum) * 100).toFixed(2)}%) está abaixo do mínimo de ${politicaVigente.entradaMinimaPct}% = ${formatMoedaBR(minEntrada)}. Ajuste pra registrar a venda.`);
 return;
 }
 }
 }
 try {
 // Origem da comissão: negociação especial (admin) > lead vinculado (banco) > manual
 const origemComissaoFinal = (podeEditarRateio && comEspecial && fd.get('origemComissao'))
 ? String(fd.get('origemComissao'))
 : origemInfo?.comissao ?? ORIGENS_MANUAIS[origemManualIdx].comissao;
 const origemLeadTexto = origemInfo?.rotulo ?? ORIGENS_MANUAIS[origemManualIdx].rotulo;
 if (origemLeadTexto === ORIGEM_INDICACAO) {
 const n = Number(String(indicPct).replace(',', '.'));
 if (!(n > 0 && n < 100)) { toast.error('Informe a % da indicação (ex.: 10).'); return; }
 }
 const r = await Api.vendaCreate({
 clienteNome: String(fd.get('clienteNome') || ''),
 clienteCpf: fd.get('clienteCpf') ? String(fd.get('clienteCpf')) : undefined,
 clienteEmail: fd.get('clienteEmail') ? String(fd.get('clienteEmail')) : undefined,
 clienteTelefone: fd.get('clienteTelefone') ? String(fd.get('clienteTelefone')) : undefined,
 empreendimentoId: Number(fd.get('empreendimentoId')),
 corretorTitularId: Number(fd.get('corretorTitularId') || 0),
 leadId: leadSel?.id ?? undefined,
 // Corretor negou um lead da base → venda vai pra aprovação do Gestor de Tráfego.
 ...(leadNegadoId && !leadSel ? { leadNegadoId } : {}),
 // Unidade selecionada do estoque preenche identificação/tipologia sozinha
 unidade: unidadeSel
 ? [unidadeSel.identificacao, unidadeSel.torre].filter(Boolean).join(' · ')
 : String(fd.get('unidade') || ''),
 // Tipologia vem SÓ do cadastro da unidade (sem digitação livre)
 tipologia: unidadeSel?.tipologia || undefined,
 valorVenda: num(valorVenda),
 entradaTotal: num(fd.get('entradaTotal')),
 entradaParcelas: Number(fd.get('entradaParcelas')) || 1,
 // Valores/vencimentos individuais das parcelas da entrada (editados pelo corretor).
 ...(parcelasEntrada.length ? { entradaParcelasDetalhe: parcelasEntrada.map((p) => ({ valor: parseMoedaBR(p.valor), vencimento: p.venc })) } : {}),
 // Comissão: herdada da política do empreendimento; especial sobrescreve
 percentualComissao: podeEditarRateio && comEspecial ? num(fd.get('percentualComissao')) : pctPonsHerdado,
 splitCorretor: 55, splitGerente: 15, splitCasa: 30, // legacy (ignorado pela regra Pons)
 temNotaFiscal: podeEditarRateio && comEspecial ? temNf : true,
 // Alíquota NF desta venda (personalizada ou o padrão global) — só de quem edita rateio.
 ...(podeEditarRateio && comEspecial && temNf && Number(nfAliquota) > 0 ? { percentualNotaFiscal: Number(nfAliquota) } : {}),
 origemComissao: origemComissaoFinal,
 origemLead: origemLeadTexto,
 ...(origemLeadTexto === ORIGEM_INDICACAO ? { percentualIndicacao: Number(String(indicPct).replace(',', '.')) || 0, indicadorNome: indicNome.trim() || null } : {}),
 ...(contestacao.trim() ? { origemLeadContestacao: contestacao.trim() } : {}),
 extraIndicacoes: podeEditarRateio && comEspecial ? num(fd.get('extraIndicacoes')) : 0,
 // splitVariante só na negociação especial — sem ela o motor usa o rateio do
 // corretor (negociado no cadastro ou automático por tempo de casa)
 ...(podeEditarRateio && comEspecial && fd.get('splitVariante') ? { splitVariante: String(fd.get('splitVariante')) } : {}),
 // % do gestor: vazio = automático (cadastro do gestor; 0 em filial sem gestor).
 ...(podeEditarRateio && comEspecial && fd.get('percentualGestorPons') ? { percentualGestor: Number(fd.get('percentualGestorPons')) } : {}),
 aplicarGestorTrafego: false,
 // Formulário oficial GPI (protocolo PF/PJ)
 tipoComprador,
 salaGpi: str('salaGpi'),
 // Entrada abaixo do mínimo autorizada pela construtora → backend manda pro Paulo.
 ...(entradaAutorizada ? { entradaAbaixoMinimoAutorizada: true, entradaAutorizacaoObs: entradaAutorizacaoObs.trim() || undefined } : {}),
 clienteRg: str('clienteRg'),
 clienteNascimento: str('clienteNascimento'),
 clienteProfissao: str('clienteProfissao'),
 clienteEstadoCivil: str('clienteEstadoCivil'),
 clienteEndereco: str('clienteEndereco'),
 clienteCnpj: str('clienteCnpj'),
 observacoesVenda: str('observacoesVenda'),
 conjugeNome: str('conjugeNome'),
 conjugeCpf: str('conjugeCpf'),
 conjugeRg: str('conjugeRg'),
 conjugeNascimento: str('conjugeNascimento'),
 conjugeProfissao: str('conjugeProfissao'),
 conjugeEmail: str('conjugeEmail'),
 conjugeTelefone: str('conjugeTelefone'),
 socioNome: str('socioNome'),
 socioCpf: str('socioCpf'),
 socioRg: str('socioRg'),
 socioNascimento: str('socioNascimento'),
 socioProfissao: str('socioProfissao'),
 socioEmail: str('socioEmail'),
 socioTelefone: str('socioTelefone'),
 socioEstadoCivil: str('socioEstadoCivil'),
 socioEndereco: str('socioEndereco'),
 construtora: str('construtora'),
 arrasValor: optNum('arrasValor'),
 mensaisValor: mensaisPorFaixa ? undefined : optNum('mensaisValor'),
 mensaisMelhorDia: fd.get('mensaisMelhorDia') ? Number(fd.get('mensaisMelhorDia')) : undefined,
 // Em modo faixa a Qtd é a soma das faixas; e vai o detalhe [{qtd, valor}].
 mensaisQtd: mensaisPorFaixa
 ? (faixasMensais.reduce((a, f) => a + (Number(f.qtd) || 0), 0) || undefined)
 : (fd.get('mensaisQtd') ? Number(fd.get('mensaisQtd')) : undefined),
 ...(mensaisPorFaixa && faixasMensais.some((f) => (Number(f.qtd) || 0) > 0)
 ? { mensaisFaixasDetalhe: faixasMensais.filter((f) => (Number(f.qtd) || 0) > 0).map((f) => ({ qtd: Number(f.qtd), valor: parseMoedaBR(f.valor), inicio: f.venc || null })) }
 : {}),
 // Selects Mês+Ano → salva legível: "Dezembro/2026"
 mensaisInicio: (() => { const m = str('mensaisInicioMes'); if (!m) return undefined; return `${m}/${str('mensaisInicioAno') || new Date().getFullYear()}`; })(),
 anuaisValor: reforcosPorFaixa ? undefined : optNum('anuaisValor'),
 anuaisInicio: str('anuaisInicio'),
 // Reforços por faixa → expande em parcelas individuais. Parcelado → linha a linha. Senão Valor×Qtd.
 anuaisQtd: reforcosPorFaixa
 ? (expandirFaixasReforcos().length || undefined)
 : reforcoParcelado ? parcelasReforco.length : (fd.get('anuaisQtd') ? Number(fd.get('anuaisQtd')) : undefined),
 ...(reforcosPorFaixa
 ? (() => { const ps = expandirFaixasReforcos(); return ps.length ? { anuaisParcelasDetalhe: ps } : {}; })()
 : (reforcoParcelado && parcelasReforco.length ? { anuaisParcelasDetalhe: parcelasReforco.map((p) => ({ valor: parseMoedaBR(p.valor), vencimento: p.venc, ...(p.posChaves ? { posChaves: true } : {}) })) } : {})),
 anuaisPeriodicidade: (parseMoedaBR(anuaisValor) > 0 || reforcoParcelado || reforcosPorFaixa) ? reforcoPeriodicidade : undefined,
 chavesValor: optNum('chavesValor'),
 permutaValor: parseMoedaBR(permuta) || undefined,
 saldoRemanescente: parseMoedaBR(saldoRem) || undefined,
 // Compra em sociedade (só quando ligada e há sócios com nome)
 ...(sociedadeAtiva && participacaoTitular ? { participacaoTitular: Number(String(participacaoTitular).replace(',', '.')) || undefined } : {}),
 ...(sociedadeAtiva && sociosCompra.some((s) => s.nome.trim()) ? {
 compradoresSociedade: sociosCompra.filter((s) => s.nome.trim()).map((s) => ({
 nome: s.nome, cpf: s.internacional ? '' : s.cpf, rg: s.rg, nascimento: s.nascimento, profissao: s.profissao,
 estadoCivil: s.estadoCivil, endereco: enderecoSocio(s), email: s.email || undefined, telefone: s.telefone || undefined,
 participacao: s.participacao ? Number(String(s.participacao).replace(',', '.')) : undefined,
 })),
 } : {}),
 });
 // Anexa os documentos selecionados na criação à venda recém-criada.
 if (r?.id && docsAnexar.length) {
 try { await Api.vendaDocumentoUpload(r.id, docsAnexar); } catch { toast.error('Venda criada, mas falhou ao anexar os documentos — anexe na venda.'); }
 }
 toast.success(r?.aguardandoAprovacao
 ? 'Venda registrada — parcelamento 4x+ enviado pro Paulo aprovar.'
 : 'Venda registrada');
 acabouDeSalvarRef.current = true; limparRascunho(); // venda criada → descarta o rascunho
 setOpenNew(false);
 await reload();
 if (r?.id) setSelected(r.id);
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || err.details?.message || 'falha'));
 }
 };

 const atualizarStatus = async (id: number, status: string) => {
 try {
 await Api.vendaUpdateStatus(id, status);
 toast.success('Status atualizado');
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 }
 };

 if (loading) return <Shell onNew={() => setOpenNew(true)}><LoadingBlock /></Shell>;
 if (error) return <Shell onNew={() => setOpenNew(true)}><ErrorBlock error={error} /></Shell>;
 if (!vendas) return null;
 const sel = selected ? vendas.find((v: any) => v.id === selected) : null;

 return (
 <>
 <Topbar
 title="Vendas"
 right={
 <button className="btn btn--primary btn--sm" onClick={() => setOpenNew(true)}>
 + Nova Venda
 </button>
 }
 />
 <div className="main__content">
 <PageHeader
 breadcrumb="Comercial · Vendas"
 title={temFiltro ? `${vendasFiltradas.length} de ${vendas.length} vendas` : `${vendas.length} vendas`}
 subtitle={`VGV total ${formatCurrencyShort(vendasFiltradas.reduce((s: number, v: any) => s + (v.valorVenda ?? v.valor ?? 0), 0))} · Comissão ${formatCurrencyShort(vendasFiltradas.reduce((s: number, v: any) => s + ((v.valorVenda ?? v.valor ?? 0) * (v.percentualComissao ?? 5)) / 100, 0))} · Clique numa venda para ver rateio e recebimento`}
 />

 <ParcelasAtrasadas onSelect={setSelected} />

 {/* Fila do Gestor de Tráfego: vendas em que o corretor indicou que o cliente
     NÃO é lead da base. Aparece pro Gestor de Tráfego analisar/definir e pros
     admins acompanharem — com o entendimento do sistema e a observação do corretor. */}
 {(() => {
 const pend = (vendas || []).filter((v: any) => v.aguardandoAprovacaoTrafego);
 if (!pend.length) return null;
 const ehGestorTrafego = podeAprovarTrafego;
 return (
 <div className="card" style={{ padding: '12px 14px', marginBottom: 12, background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.4)' }}>
 <div style={{ fontWeight: 700, color: 'var(--color-warning-fg)', marginBottom: 8 }}>
 {ehGestorTrafego ? 'Aguardando sua análise — Tráfego pago' : 'Aguardando aprovação do Gestor de Tráfego'} · {pend.length}
 </div>
 <div style={{ display: 'grid', gap: 8 }}>
 {pend.map((v: any) => (
 <div key={v.id} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', background: 'var(--bg-card)', borderRadius: 8, border: '1px solid var(--border-subtle, rgba(0,0,0,0.08))' }}>
 <div style={{ minWidth: 0, flex: '1 1 320px' }}>
 <div style={{ fontWeight: 600 }}>{v.clienteNome} <span className="text-secondary" style={{ fontWeight: 400 }}>· {v.empreendimento}{v.codigo ? ` · ${v.codigo}` : ''} · corretor {v.corretor?.nome || '—'}</span></div>
 <EvidenciaTrafego v={v} />
 </div>
 <div className="flex gap-2" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
 <button className="btn btn--secondary btn--sm" onClick={() => setSelected(v.id)}>Abrir</button>
 {ehGestorTrafego && (
 <>
 <button className="btn btn--primary btn--sm" onClick={() => decidirTrafego(v.id, 'TRAFEGO')}>É tráfego pago (Lead)</button>
 <button className="btn btn--secondary btn--sm" onClick={() => decidirTrafego(v.id, 'NETWORK')}>É Network</button>
 </>
 )}
 </div>
 </div>
 ))}
 </div>
 </div>
 );
 })()}

 <div className="flex gap-2" style={{ marginBottom: 12 }}>
 <button
 className={`btn btn--sm ${view === 'lista' ? 'btn--primary' : 'btn--secondary'}`}
 onClick={() => setView('lista')}
 >
 Lista
 </button>
 <button
 className={`btn btn--sm ${view === 'kanban' ? 'btn--primary' : 'btn--secondary'}`}
 onClick={() => setView('kanban')}
 >
 Kanban
 </button>
 </div>

 {/* Barra de filtros (Jú Beal 02/09). Vale pra Lista e pros totais do topo. */}
 {view === 'lista' && (
 <div className="card" style={{ padding: '10px 12px', marginBottom: 12 }}>
 <div className="flex gap-2" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
 <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
 <CampoData className="field__input" title="De" value={filtro.de} onChange={(e) => setF('de', e)} style={{ width: 145 }} />
 <span className="text-xs text-secondary">até</span>
 <CampoData className="field__input" title="Até" value={filtro.ate} onChange={(e) => setF('ate', e)} style={{ width: 145 }} />
 </div>
 <input className="field__input" type="search" placeholder="Buscar contrato: código, cliente, unidade ou empreendimento" value={filtro.busca} onChange={(e) => setF('busca', e.target.value)} style={{ flex: '1 1 280px', minWidth: 220 }} />
 <MultiFiltro label="Equipe" opcoes={filiaisOpcoes.map(([id, nome]) => ({ value: id, label: String(nome) }))} values={filtro.filial} onChange={(v) => setFArr('filial', v)} />
 <MultiFiltro label="Sala" opcoes={salasOpcoes} values={filtro.sala} onChange={(v) => setFArr('sala', v)} />
 <MultiFiltro label="Status" opcoes={Object.entries(STATUS_MAP).map(([k, [, lbl]]) => ({ value: k, label: String(lbl) }))} values={filtro.status} onChange={(v) => setFArr('status', v)} />
 <MultiFiltro label="Corretor" opcoes={corretoresOpcoes.map(([id, nome]) => ({ value: id, label: String(nome) }))} values={filtro.corretorId} onChange={(v) => setFArr('corretorId', v)} />
 <MultiFiltro label="Gestor" opcoes={gestoresOpcoes.map(([id, nome]) => ({ value: id, label: String(nome) }))} values={filtro.gestorId} onChange={(v) => setFArr('gestorId', v)} />
 <MultiFiltro label="Empreendimento" opcoes={empsOpcoes.map((n) => ({ value: n, label: n }))} values={filtro.emp} onChange={(v) => setFArr('emp', v)} />
 <button className="btn btn--secondary btn--sm" onClick={exportarExcel} disabled={vendasFiltradas.length === 0} title="Baixa a lista filtrada em Excel (.xlsx)">
 Exportar Excel ({vendasFiltradas.length})
 </button>
 {temFiltro && (
 <button className="btn btn--ghost btn--sm"
 onClick={() => setFiltro({ de: '', ate: '', filial: [], sala: [], status: [], corretorId: [], emp: [], gestorId: [], busca: '' })}>
 Limpar filtros
 </button>
 )}
 </div>
 </div>
 )}

 {/* Enquanto o modal de Nova Venda está aberto (cobre a tela), não renderiza a
     lista/kanban — evita re-render de ~140 linhas a cada tecla digitada no form,
     que causava a lentidão relatada. Volta a aparecer ao fechar o modal. */}
 {!openNew && (view === 'kanban' ? (
 <VendaKanban onSelect={setSelected} podeMover={podeMudarStatus} />
 ) : (
 <div className="card" style={{ padding: 0 }}>
 <table className="table tabela-compacta">
 <thead>
 <tr>
 <SortTh label="Código" col="codigo" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 <SortTh label="Data" col="data" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 <SortTh label="Cliente" col="cliente" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 <SortTh label="Empreendimento" col="emp" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 <SortTh label="Corretor" col="corretor" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 <SortTh label="VGV" col="vgv" className="numeric" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 <SortTh label="Comissão" col="comissao" className="numeric" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 <SortTh label="Status" col="status" ordem={ordemLista} onOrdenar={(o) => { setOrdemLista(o); setPaginaLista(1); }} />
 </tr>
 </thead>
 <tbody>
 {vendasFiltradas.length === 0 && (
 <tr><td colSpan={8}><EmptyState size="sm" icon="sales" title="Nenhuma venda com esses filtros" description="Ajuste os filtros para ver mais resultados." /></td></tr>
 )}
 {vendasPagina.map((v: any) => {
 // Venda esperando o OK do Paulo: mostra "Aguardando Paulo" no lugar do status
 // cru (PRE_ANALISE = "Aguardando envio à construtora"), igual ao detalhe.
 const statusKey = v.aguardandoAprovacao && v.status !== 'CANCELADO' ? 'AGUARDANDO_APROVACAO_PAULO' : v.status;
 const [k, lbl] = STATUS_MAP[statusKey] || ['neutral', v.status];
 const cliente = v.clienteNome || v.cliente || '—';
 const empNome = typeof v.empreendimento === 'string' ? v.empreendimento : v.empreendimento?.nome || '';
 const construtora = typeof v.construtora === 'string' ? v.construtora : v.construtora?.nome || '';
 const corrNome = typeof v.corretor === 'string' ? v.corretor : v.corretor?.nome || v.corretorTitular?.user?.name || '—';
 const corrInit = v.corretor?.initials || initials(corrNome);
 const valor = v.valorVenda ?? v.valor ?? 0;
 const pct = v.percentualComissao;
 const dataVnd = v.createdAt ? new Date(v.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
 return (
 <tr key={v.id} style={{ cursor: 'pointer' }} onClick={() => setSelected(v.id)}>
 <td className="font-semibold" style={{ whiteSpace: 'nowrap' }}>
 <div>#{v.codigo || String(v.id).padStart(5, '0')}</div>
 {v.salaGpi && <span className="badge badge--neutral" style={{ fontSize: 10 }}>{/^sala/i.test(String(v.salaGpi).trim()) ? v.salaGpi : `Sala ${v.salaGpi}`}</span>}
 </td>
 <td style={{ whiteSpace: 'nowrap' }}>{dataVnd}</td>
 <td>{cliente}</td>
 <td>
 <div>{empNome} · {v.unidade}</div>
 {construtora && <div className="text-xs text-secondary">{construtora}</div>}
 </td>
 <td>
 <div className="flex gap-2" style={{ alignItems: 'center' }}>
 <div className="avatar avatar--sm">{corrInit}</div>
 {corrNome.split(' ')[0]}
 </div>
 </td>
 <td className="numeric money">{formatCurrencyExact(valor)}</td>
 <td className="numeric">
 {pct ? (
 <>
 <div className="money">{formatCurrencyExact((valor * pct) / 100)}</div>
 <div className="text-xs text-secondary">{pct.toLocaleString('pt-BR')}%</div>
 </>
 ) : '—'}
 </td>
 <td>
 <div><span className={`badge badge--${k}`}>{lbl}</span></div>
 {v.distratoConstrutoraEm && <div className="text-xs" style={{ marginTop: 3, color: 'var(--color-warning-fg, #b45309)', fontWeight: 600 }}>Distrato na construtora</div>}
 {v.origemLead && (
 <div className="text-xs text-secondary" style={{ marginTop: 3, maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={rotuloOrigemVenda(v.origemLead, v.origemComissao) || ''}>
 {rotuloOrigemVenda(v.origemLead, v.origemComissao) || '—'}
 </div>
 )}
 </td>
 </tr>
 );
 })}
 </tbody>
 </table>
 <Paginacao pagina={paginaVendas} total={vendasOrdenadas.length} porPagina={POR_PAGINA_VENDAS} onPagina={setPaginaLista} />
 </div>
 ))}

 {sel && (
 <Modal
 open={!!sel}
 onClose={() => setSelected(null)}
 size="lg"
 title={String(sel.clienteNome || sel.cliente || 'Venda')}
 subtitle={`Venda #${String(sel.id).padStart(5, '0')} · ${(typeof sel.empreendimento === 'string' ? sel.empreendimento : sel.empreendimento?.nome) || ''} · ${sel.unidade || ''} · ${sel.corretorTitular?.user?.name || sel.corretor?.nome || sel.corretor || ''}`}
 footer={
 <>
 <div style={{ marginRight: 'auto', display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', maxWidth: '100%' }}>
 <strong style={{ fontSize: 18, color: 'var(--color-success, #4C9A2A)' }}>{formatCurrencyExact(sel.valorVenda ?? sel.valor)}</strong>
 <span className="text-xs text-secondary">Comissão estimada: <strong>{formatCurrencyExact(sel.comissao ?? ((sel.valorVenda ?? sel.valor ?? 0) * (sel.percentualComissao ?? 6)) / 100)}</strong></span>
 </div>
 {(podeEditarNegociacao || (role === 'CORRETOR' && sel.status !== 'CANCELADO')) && (
 <button className="btn btn--secondary" onClick={() => setEditDados(sel.id)}>{podeEditarNegociacao ? 'Editar dados' : 'Editar dados do cliente'}</button>
 )}
 {podeEditarNegociacao && sel.status !== 'CANCELADO' && (
 <button className="btn btn--secondary" onClick={() => setEditNeg(sel)}>Editar negociação</button>
 )}
 {podeCancelar && sel.status !== 'CANCELADO' && (
 sel.distratoConstrutoraEm
   ? <button className="btn btn--ghost" onClick={() => distratoConstrutora(sel, true)}>Desfazer distrato</button>
   : <button className="btn btn--ghost" onClick={() => distratoConstrutora(sel)} title="O cliente desistiu direto com a construtora: a venda continua nos relatórios e a unidade fica livre">Distrato na construtora</button>
 )}
 {podeCancelar && sel.status !== 'CANCELADO' && (
 <button className="btn btn--ghost" style={{ color: 'var(--color-danger, #e5484d)' }} onClick={() => cancelarVenda(sel)}>Cancelar venda</button>
 )}
 {podeCancelar && sel.status === 'CANCELADO' && (
 <button className="btn btn--primary" onClick={() => reativarVenda(sel)}>Reativar venda</button>
 )}
 <button className="btn btn--secondary" onClick={() => setSelected(null)}>Fechar</button>
 </>
 }
 >
 {sel.distratoConstrutoraEm && (
 <div className="text-sm" style={{ padding: '10px 14px', marginBottom: 12, borderRadius: 10, background: 'var(--bg-card-hover)', borderLeft: '3px solid var(--color-warning-fg, #b45309)' }}>
 <strong>Distrato na construtora</strong> em {new Date(sel.distratoConstrutoraEm).toLocaleDateString('pt-BR')}. A venda continua nos relatórios e a unidade {sel.unidade || ''} está livre para venda nova.
 </div>
 )}
 <div style={{ padding: '12px 16px', background: 'var(--bg-card-hover)', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
 {/* Enquanto aguarda o Paulo, o status EFETIVO é "Aguardando aprovação do Paulo"
     (não "Aguardando envio"/"em confecção") — e o dropdown fica travado. */}
 {sel.aguardandoAprovacao && sel.status !== 'CANCELADO' ? (
 <>
 <div className="uppercase-tag">Status da venda</div>
 <span className="badge badge--analysis">Aguardando aprovação do Paulo</span>
 </>
 ) : (
 <>
 <span className={`badge badge--${(STATUS_MAP[sel.status] || ['neutral'])[0]}`}>{(STATUS_MAP[sel.status] || [, sel.status])[1]}</span>
 <div className="uppercase-tag">Status da venda</div>
 {podeMudarStatus ? (
 <div className="filtro-busca" style={{ width: 260 }}>
 <BuscaSelect
 limpavel={false}
 itens={(STATUS_DROPDOWN.includes(sel.status) ? STATUS_DROPDOWN : [sel.status, ...STATUS_DROPDOWN]).map((val) => ({ id: val, label: (STATUS_MAP[val] || ['neutral', val])[1] }))}
 value={sel.status}
 onChange={(id) => id && atualizarStatus(sel.id, String(id))}
 placeholder="Mudar status…"
 />
 </div>
 ) : (
 <div className="text-xs text-secondary">Somente o Administrativo de Vendas, o Financeiro (diretoria) e o CEO alteram o status.</div>
 )}
 </>
 )}
 </div>

 {/* Documentos logo abaixo do status (Rafael Veiga 17/11: no fim da ficha ninguém achava). */}
 <VendaDocumentos vendaId={sel.id} podeRemover={podeEditarStatus} />

 {sel.aguardandoAprovacao && sel.status !== 'CANCELADO' && (
 <div style={{ margin: '16px 0', padding: '14px 16px', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.35)', borderRadius: 10 }}>
 <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--color-warning-fg)', marginBottom: 4 }}>
 {sel.aprovacaoMotivo || `Parcelamento ${sel.entradaParcelas}x`} — aguardando aprovação do Paulo
 </div>
 {role === 'CEO' ? (
 <button
 className="btn btn--primary btn--sm"
 style={{ marginTop: 6 }}
 onClick={async () => {
 try {
 await Api.vendaAprovar(sel.id);
 toast.success('Parcelamento aprovado.');
 reload();
 } catch (err: any) {
 toast.error('Erro: ' + (err.message || 'falha'));
 }
 }}
 >
 Aprovar parcelamento
 </button>
 ) : (
 <div className="text-xs text-secondary">Só o Paulo (CEO) libera esse parcelamento.</div>
 )}
 </div>
 )}

 {sel.aguardandoAprovacaoTrafego && (
 <div style={{ margin: '16px 0', padding: '14px 16px', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.35)', borderRadius: 10 }}>
 <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--color-warning-fg)', marginBottom: 4 }}>
 Aguardando aprovação do Gestor de Tráfego — o corretor negou um lead da base
 </div>
 <EvidenciaTrafego v={sel} />
 {podeAprovarTrafego ? (
 <div className="flex gap-2" style={{ marginTop: 8, flexWrap: 'wrap' }}>
 <button className="btn btn--primary btn--sm" onClick={() => decidirTrafego(sel.id, 'TRAFEGO')} title="É o mesmo lead de tráfego pago — aplica a comissão do Gestor de Tráfego.">É tráfego pago (Lead)</button>
 <button className="btn btn--secondary btn--sm" onClick={() => decidirTrafego(sel.id, 'NETWORK')} title="Cliente novo / orgânico — sem comissão de tráfego.">É Network</button>
 </div>
 ) : (
 <div className="text-xs text-secondary">Só o Gestor de Tráfego (ou a diretoria) define essa venda.</div>
 )}
 </div>
 )}

 {/* Resumo consolidado — tudo que veio da planilha/protocolo visível de cara */}
 <div style={{ margin: '16px 0', padding: '14px 16px', background: 'var(--bg-card-hover)', borderRadius: 10 }}>
 <div className="uppercase-tag" style={{ marginBottom: 10 }}>Resumo da venda</div>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '10px 16px' }}>
 <div><div className="text-xs text-secondary">Data da venda</div><strong>{sel.createdAt ? new Date(sel.createdAt).toLocaleDateString('pt-BR') : '—'}</strong></div>
 <div><div className="text-xs text-secondary">VGV</div><strong>{formatCurrencyExact(sel.valorVenda ?? sel.valor ?? 0)}</strong></div>
 <div><div className="text-xs text-secondary">Comissão</div><strong>{sel.percentualComissao ? `${formatCurrencyExact(((sel.valorVenda ?? 0) * sel.percentualComissao) / 100)} (${sel.percentualComissao.toLocaleString('pt-BR')}%)` : '—'}</strong></div>
 <div><div className="text-xs text-secondary">Construtora</div><strong>{typeof sel.construtora === 'string' ? sel.construtora : sel.construtora?.nome || '—'}</strong></div>
 <div><div className="text-xs text-secondary">Unidade</div><strong>{sel.unidade || '—'}</strong></div>
 <div><div className="text-xs text-secondary">Sala GPI</div><strong>{sel.salaGpi || '—'}</strong></div>
 <div><div className="text-xs text-secondary">Origem do lead</div><strong>{rotuloOrigemVenda(sel.origemLead, sel.origemComissao) || '—'}</strong></div>
 <div><div className="text-xs text-secondary">Corretor</div><strong>{sel.corretor?.nome || sel.corretorTitular?.user?.name || '—'}</strong></div>
 <div><div className="text-xs text-secondary">Contrato assinado</div><strong>{sel.assinadoEm ? `Sim · ${new Date(sel.assinadoEm).toLocaleDateString('pt-BR')}` : 'Não'}</strong></div>
 </div>
 {sel.observacoesRateio && (
 <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-light)' }}>
 <div className="text-xs text-secondary" style={{ marginBottom: 4 }}>Observações / auditoria</div>
 <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{sel.observacoesRateio}</div>
 </div>
 )}
 </div>

 <FormularioGpi f={sel.formulario} />

 <VendaParcelas key={sel.id + ':' + histVersao} vendaId={sel.id} onAlterou={() => { reload(); setHistParc((x) => x + 1); }} podeConfirmar={podeMarcarPago} rateioCompleto={podeEditarRateio || role === 'DIRETOR_COMERCIAL'} />

 <VendaNotas vendaId={sel.id} />
 <VendaHistorico key={sel.id + ':' + histVersao + ':' + histParc} vendaId={sel.id} />
 </Modal>
 )}

 {editNeg && (
 <EditarNegociacaoModal venda={editNeg} onClose={() => setEditNeg(null)} onSaved={() => { setEditNeg(null); setHistVersao((v) => v + 1); reload(); }} />
 )}
 {editDados && (
 <EditarDadosVendaModal vendaId={editDados} soCliente={!podeEditarNegociacao} onClose={() => setEditDados(null)} onSaved={() => { setEditDados(null); setHistVersao((v) => v + 1); reload(); }} />
 )}

 <Modal open={openNew} onClose={() => setOpenNew(false)} title="Nova Venda" subtitle="Formulário oficial GPI — preencha etapa por etapa" size="lg">
 <form ref={formRef} onSubmit={submit} noValidate>
 {rascunhoAchado && (
 <div className="card" style={{ marginBottom: 16, padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', background: 'var(--color-warning-bg, #fff8e6)', border: '1px solid var(--color-warning, #e6b800)' }}>
 <div className="text-xs"><Icon name="doc" size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />Você tem um rascunho salvo às <strong>{new Date(rascunhoAchado.at).toLocaleString('pt-BR')}</strong>. Restaurar o que já tinha preenchido?</div>
 <div className="flex gap-2">
 <button type="button" className="btn btn--primary btn--sm" onClick={restaurarRascunho}>Restaurar</button>
 <button type="button" className="btn btn--ghost btn--sm" onClick={limparRascunho}>Descartar</button>
 </div>
 </div>
 )}
 <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
 {PASSOS.map((p, i) => {
 const ativo = i === step;
 const feito = i < step;
 return (
 <button
 key={p}
 type="button"
 onClick={() => feito && setStep(i)}
 style={{
 display: 'inline-flex', alignItems: 'center', gap: 7, padding: '6px 12px 6px 7px', borderRadius: 999,
 border: '1px solid ' + (ativo ? 'var(--blue-500)' : 'var(--border-light)'),
 background: ativo ? 'var(--bg-elevated)' : 'transparent',
 color: ativo ? 'var(--text-primary)' : 'var(--text-secondary)',
 fontSize: 12, fontWeight: 700, cursor: feito ? 'pointer' : 'default',
 }}
 title={feito ? 'Voltar pra esta etapa' : undefined}
 >
 <span style={{
 width: 20, height: 20, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
 fontSize: 11, fontWeight: 800,
 background: feito ? 'var(--color-success)' : ativo ? 'var(--blue-500)' : 'var(--bg-elevated)',
 color: feito || ativo ? '#fff' : 'var(--text-secondary)',
 }}>
 {feito ? <Icon name="check" size={11} /> : i + 1}
 </span>
 {p}
 </button>
 );
 })}
 </div>

 <div data-step="0" style={{ display: step === 0 ? 'block' : 'none' }} className="fade-in">
 <div className="text-xs text-secondary" style={{ marginBottom: 10 }}>Dados do comprador conforme o formulário oficial do protocolo GPI.</div>

 {/* Sugestão automática: achou lead na base pelo nome/telefone/email digitado */}
 {!leadSel && !leadSugDispensada && leadAutoSug.length > 0 && (
 <div className="card" style={{ padding: '12px 14px', marginBottom: 14, background: 'var(--color-info-bg, #eaf4ff)', border: '1px solid var(--pons-blue)' }}>
 <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
 <Icon name="search" size={13} /> Encontramos {leadAutoSug.length > 1 ? 'leads' : 'este lead'} na base — é o mesmo cliente?
 </div>
 <div style={{ display: 'grid', gap: 6 }}>
 {leadAutoSug.slice(0, 4).map((l: any) => (
 <div key={l.id} className="flex" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
 <div style={{ flex: 1, minWidth: 180 }}>
 <div className="font-semibold" style={{ fontSize: 13 }}>{l.nome} <span className="text-xs text-secondary">· {l.telefone || l.email || ''}</span></div>
 <div className="text-xs text-secondary">Origem: <strong>{origemDoLead(l.origem)?.rotulo || l.origem}</strong>{l.campanha ? ` · ${l.campanha}` : ''}{l.corretorNome ? ` · corretor: ${l.corretorNome}` : ''}</div>
 </div>
 <button type="button" className="btn btn--primary btn--sm" onClick={() => vincularLead(l)}>Vincular</button>
 </div>
 ))}
 </div>
 <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 8 }} onClick={() => { setLeadNegadoId(leadAutoSug[0]?.id ?? null); setLeadSugDispensada(true); }}>Não é o mesmo cliente</button>
 </div>
 )}

 {/* Corretor negou um lead da base → aviso de que vai pra aprovação do Gestor de Tráfego */}
 {leadNegadoId && !leadSel && (
 <div className="card" style={{ padding: '10px 14px', marginBottom: 14, background: 'var(--color-warning-bg, #fff6e6)', border: '1px solid var(--color-warning, #f5a623)' }}>
 <div className="text-xs" style={{ fontWeight: 600 }}>
 <Icon name="warn" size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />Você indicou que o cliente <strong>não é</strong> um lead da base. A venda entra <strong>pendente</strong> até a aprovação do <strong>Gestor de Tráfego</strong>.
 <button type="button" className="btn btn--ghost btn--sm" style={{ marginLeft: 8 }} onClick={() => { setLeadNegadoId(null); setLeadSugDispensada(false); }}>Desfazer</button>
 </div>
 <textarea className="field__input" style={{ marginTop: 8, width: '100%', minHeight: 58, resize: 'vertical' }} maxLength={600}
 placeholder="Explique por que é um cliente novo / de tráfego pago — o Gestor de Tráfego vai ler isto para aprovar."
 value={contestacao} onChange={(e) => setContestacao(e.target.value)} />
 <div className="text-xs text-secondary" style={{ marginTop: 2 }}>{contestacao.length}/600 · essa observação vai para o Gestor de Tráfego analisar.</div>
 </div>
 )}

 {/* Lead vinculado (via busca automática pelo nome) — quadro de busca manual
 removido a pedido do financeiro (24/07): digitou o nome, o sistema sugere. */}
 {leadSel && (
 <div className="card" style={{ padding: '10px 14px', marginBottom: 14, background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
 <div className="avatar avatar--sm">{initials(leadSel.nome)}</div>
 <div style={{ flex: 1, minWidth: 180 }}>
 <div className="font-semibold" style={{ fontSize: 13 }}>{leadSel.nome} <span className="text-xs text-secondary">(lead do banco)</span></div>
 <div className="text-xs text-secondary">
 Origem: <strong>{origemDoLead(leadSel.origem)?.rotulo}</strong>
 {leadSel.campanha ? ` · ${leadSel.campanha}` : ''}
 </div>
 </div>
 <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setLeadSel(null); setContestarOpen(false); setContestacao(''); }}>Desvincular</button>
 </div>
 )}

 <div className="flex gap-2" style={{ marginBottom: 14 }}>
 <button type="button" className={'btn btn--sm ' + (tipoComprador === 'PF' ? 'btn--primary' : 'btn--secondary')} onClick={() => setTipoComprador('PF')}>Pessoa Física</button>
 <button type="button" className={'btn btn--sm ' + (tipoComprador === 'PJ' ? 'btn--primary' : 'btn--secondary')} onClick={() => setTipoComprador('PJ')}>Pessoa Jurídica</button>
 </div>
 {tipoComprador === 'PF' ? (
 <>
 <div className="form-grid" style={{ marginBottom: 16 }}>
 <div className="field field--span-2">
 <label className="field__label">Nome completo <span className="field__required">*</span></label>
 <input name="clienteNome" className="field__input" required value={cliente.nome} onChange={(e) => setCliente((c) => ({ ...c, nome: e.target.value }))} />
 </div>
 <div className="field">
 <label className="field__label">CPF {!clienteInternacional && <span className="field__required">*</span>}</label>
 <input name="clienteCpf" className="field__input" inputMode="numeric" placeholder="000.000.000-00" onInput={onCpf} required={!clienteInternacional} />
 <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 6, cursor: 'pointer' }}>
 <input type="checkbox" checked={clienteInternacional} onChange={(e) => { setClienteInternacional(e.target.checked); const rg = document.querySelector('input[name="clienteRg"]') as HTMLInputElement | null; if (rg) rg.setCustomValidity(''); }} style={{ width: 'auto' }} />
 Cliente internacional (ainda sem CPF)
 </label>
 {clienteInternacional && <div className="field__hint">Imóvel sem incorporação — CPF dispensado. Identificação pelo passaporte; CEP e Estado/Província aceitam formato internacional (com letras).</div>}
 </div>
 <div className="field">
 <label className="field__label">{clienteInternacional ? 'Passaporte / documento' : 'RG (c/ órgão expedidor)'} <span className="field__required">*</span></label>
 <input name="clienteRg" className="field__input" placeholder={clienteInternacional ? 'Nº do passaporte ou documento de identificação' : '1234567 SSP/SC'} onInput={onRg} required />
 </div>
 <div className="field">
 <label className="field__label">Data de nascimento <span className="field__required">*</span></label>
 <CampoData inputRef={nascimentoRef} name="clienteNascimento" className="field__input" onChange={(iso, el) => validaNascimento(iso, el)} required />
 <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 6, cursor: 'pointer' }}>
 <input type="checkbox" checked={emancipado} onChange={(e) => setEmancipado(e.target.checked)} />
 Menor emancipado (16–18 anos)
 </label>
 </div>
 <div className="field">
 <label className="field__label">Profissão <span className="field__required">*</span></label>
 <input name="clienteProfissao" className="field__input" required />
 </div>
 <div className="field">
 <label className="field__label">E-mail <span className="field__required">*</span></label>
 <input name="clienteEmail" type="email" className="field__input" value={cliente.email} onChange={onEmailCtrl} required />
 </div>
 <div className="field">
 <label className="field__label">Telefone <span className="field__required">*</span></label>
 <input name="clienteTelefone" className="field__input" inputMode="tel" placeholder={telIntl ? '+1 305 555 0100' : '(47) 99999-9999'} value={cliente.telefone} onChange={onTelefoneCtrl} required />
 <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 4 }}>
 <input type="checkbox" checked={telIntl} onChange={(e) => { setTelIntl(e.target.checked); if (!e.target.checked) setCliente((c) => ({ ...c, telefone: maskTelefone(c.telefone) })); }} style={{ width: 'auto' }} />
 Número internacional (sem máscara nacional)
 </label>
 </div>
 <div className="field">
 <label className="field__label">Estado civil <span className="field__required">*</span></label>
 <select name="clienteEstadoCivil" className="field__select" required value={estadoCivil} onChange={(e) => setEstadoCivil(e.target.value)}>
 <option value="">— Selecionar —</option>
 {ESTADO_CIVIL.map((e) => <option key={e} value={e}>{e}</option>)}
 </select>
 <div className="field__hint">Define os documentos exigidos e os dados do cônjuge.</div>
 </div>
 <div className="field">
 <label className="field__label">{endExterior ? 'Código postal' : 'CEP'} <span className="field__required">*</span></label>
 <div style={{ display: 'flex', gap: 6 }}>
 <input className="field__input" inputMode={endExterior ? 'text' : 'numeric'} placeholder={endExterior ? 'Ex.: 00124' : '00000-000'} required value={endPF.cep}
 onChange={(e) => setEndPF((c) => ({ ...c, cep: endExterior ? e.target.value.toUpperCase() : maskCEP(e.target.value) }))}
 onBlur={() => { if (!endExterior && endPF.cep.replace(/\D/g, '').length === 8 && !endPF.logradouro) onBuscarCep(); }} />
 {!endExterior && <button type="button" className="btn btn--secondary btn--sm" onClick={onBuscarCep} disabled={buscandoCep}>{buscandoCep ? '...' : 'Buscar'}</button>}
 </div>
 <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 6, cursor: clienteInternacional ? 'default' : 'pointer' }}>
 <input type="checkbox" checked={endExterior} disabled={clienteInternacional} onChange={(e) => setEnderecoExterior(e.target.checked)} style={{ width: 'auto' }} />
 Endereço no exterior (cliente com CPF que mora fora)
 </label>
 </div>
 <div className="field">
 <label className="field__label">Logradouro <span className="field__required">*</span></label>
 <input className="field__input" required value={endPF.logradouro} onChange={(e) => setEndPF((c) => ({ ...c, logradouro: e.target.value }))} />
 </div>
 <div className="field">
 <label className="field__label">Número <span className="field__required">*</span></label>
 <input className="field__input" required value={endPF.numero} onChange={(e) => setEndPF((c) => ({ ...c, numero: e.target.value }))} />
 </div>
 <div className="field">
 <label className="field__label">Complemento</label>
 <input className="field__input" value={endPF.complemento} onChange={(e) => setEndPF((c) => ({ ...c, complemento: e.target.value }))} />
 </div>
 <div className="field">
 <label className="field__label">Bairro {!endExterior && <span className="field__required">*</span>}</label>
 <input className="field__input" required={!endExterior} value={endPF.bairro} onChange={(e) => setEndPF((c) => ({ ...c, bairro: e.target.value }))} />
 </div>
 <div className="field">
 <label className="field__label">Cidade <span className="field__required">*</span></label>
 <input className="field__input" required value={endPF.cidade} onChange={(e) => setEndPF((c) => ({ ...c, cidade: e.target.value }))} />
 </div>
 <div className="field">
 <label className="field__label">{endExterior ? 'Estado / província e país' : 'UF'} <span className="field__required">*</span></label>
 <input className="field__input" maxLength={endExterior ? 60 : 2} placeholder={endExterior ? 'Ex.: Roma, Itália' : ''} required value={endPF.uf} onChange={(e) => setEndPF((c) => ({ ...c, uf: endExterior ? e.target.value : e.target.value.toUpperCase() }))} />
 </div>
 <input type="hidden" name="clienteEndereco" value={enderecoPFStr} />
 </div>

 {/* Cônjuge: obrigatório em casado/união estável; opcional em comunhão/separação total */}
 {mostraConjuge && (
 <div style={{ borderLeft: '3px solid var(--blue-500)', paddingLeft: 14, marginTop: 6 }} className="fade-in">
 <div className="uppercase-tag" style={{ marginBottom: 8 }}>
 {estadoCivil === 'União estável' ? 'Companheiro(a)' : 'Cônjuge'} — {temConjuge ? `obrigatório para ${estadoCivil.toLowerCase()}` : 'opcional (preencha se tiver os dados)'}
 </div>
 <div className="form-grid" style={{ marginBottom: 4 }}>
 <div className="field field--span-2">
 <label className="field__label">Nome completo {temConjuge && <span className="field__required">*</span>}</label>
 <input name="conjugeNome" className="field__input" required={temConjuge} />
 </div>
 <div className="field">
 <label className="field__label">CPF {temConjuge && !clienteInternacional && !conjugeInternacional && <span className="field__required">*</span>}</label>
 <input name="conjugeCpf" className="field__input" inputMode="numeric" placeholder="000.000.000-00" onInput={onCpf} required={temConjuge && !clienteInternacional && !conjugeInternacional} disabled={conjugeInternacional} />
 <label className="field__hint" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, cursor: 'pointer' }}>
 <input type="checkbox" checked={conjugeInternacional} onChange={(e) => { setConjugeInternacional(e.target.checked); const rg = document.querySelector('input[name="conjugeRg"]') as HTMLInputElement | null; if (rg) rg.setCustomValidity(''); }} style={{ width: 'auto' }} />
 Cônjuge estrangeiro (ainda sem CPF)
 </label>
 </div>
 <div className="field">
 <label className="field__label">{conjugeInternacional ? 'Passaporte / documento' : 'RG (c/ órgão expedidor)'} {temConjuge && <span className="field__required">*</span>}</label>
 <input name="conjugeRg" className="field__input" placeholder={conjugeInternacional ? 'Nº do passaporte ou documento' : '1234567 SSP/SC'} onInput={onRg} required={temConjuge} />
 </div>
 <div className="field">
 <label className="field__label">Data de nascimento {temConjuge && <span className="field__required">*</span>}</label>
 <CampoData name="conjugeNascimento" className="field__input" required={temConjuge} />
 </div>
 <div className="field">
 <label className="field__label">Profissão {temConjuge && <span className="field__required">*</span>}</label>
 <input name="conjugeProfissao" className="field__input" required={temConjuge} />
 </div>
 <div className="field">
 <label className="field__label">E-mail {temConjuge && <span className="field__required">*</span>}</label>
 <input name="conjugeEmail" type="email" className="field__input" onInput={onEmail} required={temConjuge} />
 </div>
 <div className="field">
 <label className="field__label">Telefone {temConjuge && <span className="field__required">*</span>}</label>
 <input name="conjugeTelefone" className="field__input" inputMode="tel" placeholder="(47) 99999-9999 ou +1 305 555 0100" onInput={onTelefone} required={temConjuge} />
 </div>
 </div>
 </div>
 )}

 {/* Compra em sociedade — múltiplos titulares (Ju 03/09), independente do estado civil */}
 <div style={{ borderLeft: '3px solid var(--blue-500)', paddingLeft: 14, marginTop: 12 }}>
 <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
 <input type="checkbox" checked={sociedadeAtiva} onChange={(e) => { const on = e.target.checked; setSociedadeAtiva(on); if (on && sociosCompra.length === 0) { setSociosCompra([socioCompraVazio()]); if (!participacaoTitular) setParticipacaoTitular('50'); } }} style={{ width: 'auto' }} />
 Comprado em sociedade (mais de um titular)
 </label>
 {sociedadeAtiva && (
 <div className="fade-in" style={{ marginTop: 10 }}>
 <div className="field__hint" style={{ marginBottom: 10 }}>Adicione os demais titulares (irmãos, sócios) — sem precisar marcar como cônjuge. O % de cada sai no contrato/protocolo; não afeta comissão. Até 6 titulares no total.</div>
 <div className="field" style={{ maxWidth: 260 }}>
 <label className="field__label">Participação do titular principal (%)</label>
 <input className="field__input" inputMode="numeric" placeholder="50" value={participacaoTitular} onChange={(e) => setParticipacaoTitular(e.target.value.replace(/[^0-9.,]/g, ''))} />
 </div>
 {sociosCompra.map((s, i) => (
 <div key={i} style={{ borderLeft: '2px solid var(--border-light)', paddingLeft: 12, marginTop: 12 }}>
 <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
 <div className="uppercase-tag">{i + 2}º titular (sócio)</div>
 <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSociosCompra((cur) => cur.filter((_, j) => j !== i))}>✕ remover</button>
 </div>
 <div className="form-grid" style={{ marginBottom: 4 }}>
 <div className="field field--span-2"><label className="field__label">Nome completo <span className="field__required">*</span></label><input className="field__input" required value={s.nome} onChange={(e) => updSocio(i, 'nome', e.target.value)} /></div>
 <div className="field"><label className="field__label">CPF {!s.internacional && <span className="field__required">*</span>}</label><input className="field__input" inputMode="numeric" placeholder="000.000.000-00" required={!s.internacional} disabled={s.internacional} value={s.internacional ? '' : s.cpf} onChange={(e) => updSocio(i, 'cpf', maskCPF(e.target.value))} />
 <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginTop: 6, cursor: 'pointer' }}><input type="checkbox" checked={s.internacional} onChange={(e) => updSocio(i, 'internacional', e.target.checked)} style={{ width: 'auto' }} /> Titular internacional (ainda sem CPF)</label></div>
 <div className="field"><label className="field__label">{s.internacional ? 'Passaporte / documento' : 'RG (c/ órgão expedidor)'} <span className="field__required">*</span></label><input className="field__input" required placeholder={s.internacional ? 'Nº do passaporte ou documento' : '1234567 SSP/SC'} value={s.rg} onChange={(e) => updSocio(i, 'rg', e.target.value)} /></div>
 <div className="field"><label className="field__label">Data de nascimento <span className="field__required">*</span></label><CampoData className="field__input" required value={s.nascimento} onChange={(e) => updSocio(i, 'nascimento', e)} /></div>
 <div className="field"><label className="field__label">Profissão <span className="field__required">*</span></label><input className="field__input" required value={s.profissao} onChange={(e) => updSocio(i, 'profissao', e.target.value)} /></div>
 <div className="field"><label className="field__label">E-mail <span className="field__required">*</span></label><input type="email" className="field__input" required value={s.email} onChange={(e) => updSocio(i, 'email', e.target.value.trim())} /></div>
 <div className="field"><label className="field__label">Telefone <span className="field__required">*</span></label><input className="field__input" inputMode="tel" required placeholder="(47) 99999-9999" value={s.telefone} onChange={(e) => updSocio(i, 'telefone', s.internacional ? e.target.value : maskTelefone(e.target.value))} /></div>
 <div className="field"><label className="field__label">Estado civil <span className="field__required">*</span></label><select className="field__select" required value={s.estadoCivil} onChange={(e) => updSocio(i, 'estadoCivil', e.target.value)}><option value="">— Selecionar —</option>{ESTADOS_CIVIS.map((ec) => <option key={ec} value={ec}>{ec}</option>)}</select></div>
 <div className="field"><label className="field__label">Participação (%) <span className="field__required">*</span></label><input className="field__input" inputMode="numeric" required placeholder="50" value={s.participacao} onChange={(e) => updSocio(i, 'participacao', e.target.value.replace(/[^0-9.,]/g, ''))} /></div>
 <div className="field"><label className="field__label">{s.internacional ? 'Código postal' : 'CEP'} <span className="field__required">*</span></label>
 <div style={{ display: 'flex', gap: 6 }}><input className="field__input" inputMode={s.internacional ? 'text' : 'numeric'} required placeholder={s.internacional ? 'Ex.: SW1A 1AA' : '00000-000'} value={s.cep} onChange={(e) => updSocio(i, 'cep', s.internacional ? e.target.value.toUpperCase() : maskCEP(e.target.value))} onBlur={() => { if (!s.logradouro) buscarCepSocio(i); }} />
 {!s.internacional && <button type="button" className="btn btn--secondary btn--sm" onClick={() => buscarCepSocio(i)}>Buscar</button>}</div></div>
 <div className="field"><label className="field__label">Logradouro <span className="field__required">*</span></label><input className="field__input" required value={s.logradouro} onChange={(e) => updSocio(i, 'logradouro', e.target.value)} /></div>
 <div className="field"><label className="field__label">Número <span className="field__required">*</span></label><input className="field__input" required value={s.numero} onChange={(e) => updSocio(i, 'numero', e.target.value)} /></div>
 <div className="field"><label className="field__label">Complemento</label><input className="field__input" value={s.complemento} onChange={(e) => updSocio(i, 'complemento', e.target.value)} /></div>
 <div className="field"><label className="field__label">Bairro <span className="field__required">*</span></label><input className="field__input" required value={s.bairro} onChange={(e) => updSocio(i, 'bairro', e.target.value)} /></div>
 <div className="field"><label className="field__label">Cidade <span className="field__required">*</span></label><input className="field__input" required value={s.cidade} onChange={(e) => updSocio(i, 'cidade', e.target.value)} /></div>
 <div className="field"><label className="field__label">{s.internacional ? 'Estado / Província' : 'UF'} <span className="field__required">*</span></label><input className="field__input" required maxLength={s.internacional ? 40 : 2} value={s.uf} onChange={(e) => updSocio(i, 'uf', s.internacional ? e.target.value : e.target.value.toUpperCase())} /></div>
 </div>
 </div>
 ))}
 {sociosCompra.length < 5 && <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 8 }} onClick={() => setSociosCompra((cur) => [...cur, socioCompraVazio()])}>＋ Adicionar comprador</button>}
 <div className="field__hint" style={{ marginTop: 10, fontWeight: 600, color: Math.abs(somaParticipacao - 100) > 0.01 ? 'var(--color-danger)' : 'var(--text-secondary)' }}>
 Soma das participações: {somaParticipacao}% {Math.abs(somaParticipacao - 100) > 0.01 ? '— precisa somar 100%' : '✓'}
 </div>
 </div>
 )}
 </div>

 </>
 ) : (
 <>
 <div className="form-grid" style={{ marginBottom: 16 }}>
 <div className="field field--span-2">
 <label className="field__label">Razão social <span className="field__required">*</span></label>
 <input name="clienteNome" className="field__input" required />
 </div>
 <div className="field">
 <CampoCnpj name="clienteCnpj" label="CNPJ" onInfo={preencherDaReceita} />
 </div>
 <div className="field">
 <label className="field__label">Telefone <span className="field__required">*</span></label>
 <input name="clienteTelefone" className="field__input" inputMode="tel" placeholder={telIntl ? '+1 305 555 0100' : '(47) 99999-9999'} onInput={onTelefoneCliente} required />
 <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 4 }}>
 <input type="checkbox" checked={telIntl} onChange={(e) => setTelIntl(e.target.checked)} style={{ width: 'auto' }} />
 Número internacional (sem máscara nacional)
 </label>
 </div>
 <div className="field">
 <label className="field__label">E-mail <span className="field__required">*</span></label>
 <input name="clienteEmail" type="email" className="field__input" onInput={onEmail} required />
 </div>
 <div className="field field--span-2">
 <label className="field__label">Endereço completo (c/ CEP) <span className="field__required">*</span></label>
 <input name="clienteEndereco" className="field__input" placeholder="Rua, nº, bairro, cidade/UF, CEP" required />
 </div>
 </div>
 <div style={{ borderLeft: '3px solid var(--border-light)', paddingLeft: 14, marginTop: 6 }}>
 <div className="uppercase-tag" style={{ marginBottom: 8 }}>Sócio-administrador</div>
 <div className="form-grid" style={{ marginBottom: 4 }}>
 <div className="field field--span-2">
 <label className="field__label">Nome completo <span className="field__required">*</span></label>
 <input name="socioNome" className="field__input" required />
 </div>
 <div className="field">
 <label className="field__label">CPF <span className="field__required">*</span></label>
 <input name="socioCpf" className="field__input" inputMode="numeric" placeholder="000.000.000-00" onInput={onCpf} required />
 </div>
 <div className="field">
 <label className="field__label">RG (c/ órgão expedidor) <span className="field__required">*</span></label>
 <input name="socioRg" className="field__input" placeholder="1234567 SSP/SC" onInput={onRg} required />
 </div>
 <div className="field">
 <label className="field__label">Data de nascimento <span className="field__required">*</span></label>
 <CampoData name="socioNascimento" className="field__input" required />
 </div>
 <div className="field">
 <label className="field__label">Profissão <span className="field__required">*</span></label>
 <input name="socioProfissao" className="field__input" required />
 </div>
 <div className="field">
 <label className="field__label">E-mail</label>
 <input name="socioEmail" type="email" className="field__input" onInput={onEmail} />
 </div>
 <div className="field">
 <label className="field__label">Telefone</label>
 <input name="socioTelefone" className="field__input" inputMode="tel" placeholder="(47) 99999-9999 ou +1 305 555 0100" onInput={onTelefone} />
 </div>
 <div className="field">
 <label className="field__label">Estado civil</label>
 <select name="socioEstadoCivil" className="field__select" defaultValue="">
 <option value="">—</option>
 {ESTADO_CIVIL.map((e) => <option key={e} value={e}>{e}</option>)}
 </select>
 </div>
 <div className="field field--span-2">
 <label className="field__label">Endereço completo (c/ CEP)</label>
 <input name="socioEndereco" className="field__input" placeholder="Rua, nº, bairro, cidade/UF, CEP" />
 </div>
 </div>
 </div>
 </>
 )}

 {/* Documentos exigidos — muda conforme PF/PJ e o estado civil selecionado */}
 {(tipoComprador === 'PJ' || estadoCivil) && (
 <div className="card fade-in" style={{ marginTop: 14, padding: '12px 16px', background: 'var(--bg-elevated)' }}>
 <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
 <Icon name="doc" size={13} /> Documentos exigidos — {tipoComprador === 'PJ' ? 'Pessoa Jurídica' : estadoCivil}
 </div>
 <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--text-secondary)' }}>
 {docsNecessarios(tipoComprador, estadoCivil).map((d) => <li key={d}>{d}</li>)}
 </ul>
 <div className="text-xs text-secondary" style={{ marginTop: 6 }}>Anexe na venda depois de criar (seção Documentos do protocolo).</div>
 </div>
 )}
 </div>

 <div data-step="1" style={{ display: step === 1 ? 'block' : 'none' }} className="fade-in">
 <div className="text-xs text-secondary" style={{ marginBottom: 10 }}>Selecione o empreendimento — os dados do imóvel vêm do cadastro.</div>
 <div className="form-grid" style={{ marginBottom: 12 }}>
 <div className="field">
 <label className="field__label">Empreendimento <span className="field__required">*</span></label>
 <BuscaSelect
 itens={[...(emps || [])].sort((a: any, b: any) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')).map((e: any) => ({
 id: e.id,
 label: e.nome,
 sub: [e.construtora?.nome, e.cidade && `${e.cidade}/${e.estado || ''}`].filter(Boolean).join(' · '),
 }))}
 value={empSelId}
 onChange={(id) => setEmpSelId(id ? String(id) : '')}
 placeholder="Buscar empreendimento pelo nome…"
 vazio="Nenhum empreendimento encontrado."
 />
 <input type="hidden" name="empreendimentoId" value={empSelId} />
 </div>
 {unidades.length > 0 ? (
 <div className="field">
 <label className="field__label">Unidade (do estoque) <span className="field__required">*</span></label>
 <select className="field__select" required value={unidadeSelId} onChange={(e) => setUnidadeSelId(e.target.value)}>
 <option value="">— Selecionar —</option>
 {unidades.map((u: any) => (
 <option key={u.id} value={u.id} disabled={u.status && u.status !== 'DISPONIVEL'}>
 {[u.identificacao, u.torre].filter(Boolean).join(' · ')}
 {u.tipologia ? ` — ${u.tipologia}` : ''}
 {u.valor ? ` — R$ ${Number(u.valor).toLocaleString('pt-BR')}` : ''}
 {u.status && u.status !== 'DISPONIVEL' ? ` (${u.status})` : ''}
 </option>
 ))}
 </select>
 <div className="field__hint">Tipologia e valor entram sozinhos.</div>
 </div>
 ) : (
 <div className="field">
 <label className="field__label">Unidade <span className="field__required">*</span></label>
 <input name="unidade" className="field__input" required placeholder="Apt 1207 · Torre A" value={unidadeLivre} onChange={(e) => setUnidadeLivre(e.target.value)} />
 <div className="field__hint">Este empreendimento ainda não tem estoque cadastrado — cadastre as unidades em Empreendimentos pra selecionar daqui.</div>
 </div>
 )}
 {unidadeOcupadaCod && (
 <div className="field" style={{ gridColumn: '1 / -1' }}>
 <div className="text-xs" style={{ color: 'var(--color-danger-fg)', fontWeight: 600 }}><Icon name="warn" size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />Esta unidade já possui uma venda ativa nossa ({unidadeOcupadaCod}). Cancele a venda anterior para liberá-la.</div>
 </div>
 )}
 <div className="field">
 <label className="field__label">Corretor titular <span className="field__required">*</span></label>
 {isCorretor ? (
 <>
 <input className="field__input" value={Auth.user?.name || ''} disabled />
 <input type="hidden" name="corretorTitularId" value="0" />
 <div className="field__hint">A venda é registrada no seu nome.</div>
 </>
 ) : (
 <>
 <BuscaSelect
 itens={(corretores || []).map((c: any) => ({
 id: c.id,
 label: c.nome,
 sub: (c.equipe && (c.equipe.nome || (typeof c.equipe === 'string' ? c.equipe : ''))) || '',
 }))}
 value={corretorTitularId}
 onChange={(id) => setCorretorTitularId(id ? String(id) : '')}
 placeholder="Buscar corretor pelo nome…"
 vazio="Nenhum corretor encontrado."
 />
 <input type="hidden" name="corretorTitularId" value={corretorTitularId} />
 </>
 )}
 </div>
 <div className="field">
 <label className="field__label">Sala GPI</label>
 <select name="salaGpi" className="field__select" value={salaGpi} onChange={(e) => setSalaGpi(e.target.value)}>
 <option value="">Selecione a sala</option>
 {salaGpi && !ehSalaOficial(salaGpi) && <option value={salaGpi}>{salaGpi} (valor antigo)</option>}
 {SALAS_GPI.map((sala) => <option key={sala.valor} value={sala.valor}>{sala.rotulo}</option>)}
 </select>
 <div className="field__hint">Preenchida com a sala da sua última venda — ajuste se mudou.</div>
 </div>
 </div>

 {/* Card do imóvel selecionado — SÓ dados que existem no cadastro */}
 {empSel && (
 <div className="card fade-in" style={{ padding: '12px 16px', marginBottom: 14, background: 'var(--bg-elevated)' }}>
 <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
 <Icon name="building" size={13} /> {empSel.nome}
 </div>
 <div className="text-xs text-secondary">
 {[
 empSel.construtora?.nome && `Construtora ${empSel.construtora.nome}`,
 empSel.cidade && `${empSel.cidade}${empSel.estado ? '/' + empSel.estado : ''}`,
 empSel.status && String(empSel.status).replace('_', '-').toLowerCase(),
 unidadeSel?.valor
 ? `Unidade R$ ${Number(unidadeSel.valor).toLocaleString('pt-BR')}`
 : empSel.valorInicial && `a partir de R$ ${Number(empSel.valorInicial).toLocaleString('pt-BR')}`,
 ].filter(Boolean).join(' · ')}
 </div>
 {unidadeSel && (
 <div className="text-xs" style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
 {[
 unidadeSel.tipologia,
 unidadeSel.quartos && `${unidadeSel.quartos} quarto${unidadeSel.quartos > 1 ? 's' : ''}`,
 unidadeSel.areaPrivativa && `${unidadeSel.areaPrivativa} m² privativos`,
 unidadeSel.vagas && `${unidadeSel.vagas} vaga${unidadeSel.vagas > 1 ? 's' : ''}`,
 unidadeSel.andar && `${unidadeSel.andar}º andar`,
 ].filter(Boolean).map((t: any) => (
 <span key={String(t)} className="badge badge--neutral" style={{ fontSize: 10 }}>{t}</span>
 ))}
 </div>
 )}
 </div>
 )}

 {/* Origem: vem do lead vinculado (banco). Corretor não escolhe — contesta. */}
 <div className="card" style={{ padding: '12px 16px', marginBottom: 4, background: 'var(--bg-elevated)' }}>
 <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
 <Icon name="target" size={13} /> Origem do lead
 </div>
 {leadSel ? (
 <>
 <div className="flex" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
 <span className="badge badge--info">{origemInfo?.rotulo}</span>
 <span className="text-xs text-secondary">registrada no sistema — entra no cálculo da comissão</span>
 {!contestarOpen && (
 <button type="button" className="btn btn--ghost btn--sm" style={{ marginLeft: 'auto' }} onClick={() => setContestarOpen(true)}>
 Contestar origem
 </button>
 )}
 </div>
 {contestarOpen && (
 <div className="fade-in" style={{ marginTop: 12, padding: 12, border: '1px dashed var(--pons-blue)', borderRadius: 10, background: 'var(--bg-card)' }}>
 <label className="field__label" style={{ display: 'block', marginBottom: 6 }}>Por que você não concorda com essa origem?</label>
 <textarea
 className="field__textarea"
 rows={3}
 maxLength={600}
 value={contestacao}
 onChange={(e) => setContestacao(e.target.value)}
 placeholder="Ex.: o cliente veio por indicação do proprietário da unidade 302, não pela campanha."
 style={{ width: '100%', fontFamily: 'inherit', resize: 'vertical' }}
 />
 <div className="flex-between" style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
 <span className="text-xs text-secondary">A contestação vai junto com a venda pro financeiro analisar.</span>
 <span className="text-xs text-secondary">{contestacao.length}/600</span>
 </div>
 <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 8 }} onClick={() => { setContestarOpen(false); setContestacao(''); }}>
 <Icon name="x" size={12} /> Cancelar contestação
 </button>
 </div>
 )}
 </>
 ) : (
 <div className="field" style={{ marginBottom: 0 }}>
 <select className="field__select" value={origemManualIdx} onChange={(e) => setOrigemManualIdx(Number(e.target.value))}>
 {ORIGENS_MANUAIS.map((o, i) => <option key={o.rotulo} value={i}>{o.rotulo}</option>)}
 </select>
 <div className="field__hint">Sem lead vinculado — informe a origem manualmente (vincule o lead na etapa 1 pra origem automática).</div>
 {ORIGENS_MANUAIS[origemManualIdx].rotulo === ORIGEM_INDICACAO && (
 <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,2fr)', gap: 10, marginTop: 10 }}>
 <div className="field" style={{ marginBottom: 0 }}>
 <label className="field__label">% da indicação</label>
 <input className="field__input" inputMode="decimal" value={indicPct} onChange={(e) => setIndicPct(e.target.value)} placeholder="Ex.: 10" />
 </div>
 <div className="field" style={{ marginBottom: 0 }}>
 <label className="field__label">Quem indicou</label>
 <input className="field__input" value={indicNome} onChange={(e) => setIndicNome(e.target.value)} placeholder="Nome de quem indicou" maxLength={120} />
 </div>
 <div className="field__hint" style={{ gridColumn: '1 / -1' }}>A % sai da comissão depois do desconto da nota e antes da divisão entre corretor e imobiliária.</div>
 </div>
 )}
 </div>
 )}
 </div>
 </div>

 <div data-step="2" style={{ display: step === 2 ? 'block' : 'none' }} className="fade-in">
 <div className="text-xs text-secondary" style={{ marginBottom: 10 }}>Valores e condições de pagamento — arras, mensais, anuais, chaves e permuta.</div>

 {/* Referência do imóvel — o corretor preenche o valor negociado livremente */}
 {empSel && (
 <div className="card" style={{ padding: '12px 16px', marginBottom: 14, background: 'var(--bg-elevated)' }}>
 <div style={{ fontSize: 12, fontWeight: 700 }}>
 {empSel.nome}
 {unidadeSel ? ` — ${[unidadeSel.identificacao, unidadeSel.torre].filter(Boolean).join(' · ')}` : ''}
 </div>
 <div className="text-xs text-secondary">
 {[
 unidadeSel?.tipologia,
 unidadeSel?.areaPrivativa && `${unidadeSel.areaPrivativa} m²`,
 (unidadeSel?.valor || empSel?.valorInicial)
 ? `valor de tabela R$ ${Number(unidadeSel?.valor || empSel?.valorInicial).toLocaleString('pt-BR')} (referência)`
 : 'sem valor de tabela no cadastro',
 ].filter(Boolean).join(' · ')}
 </div>
 {/* Regras da venda cadastradas no empreendimento — espelhadas nos campos abaixo */}
 {politicaVigente && (politicaVigente.entradaMinimaPct || politicaVigente.chavesPct || politicaVigente.parcelasMensaisMax || politicaVigente.reforcosAnuaisMax || politicaVigente.percentualComissao) ? (
 <div className="text-xs" style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
 {politicaVigente.entradaMinimaPct ? <span className="badge badge--info" style={{ fontSize: 10 }}>entrada mín. {politicaVigente.entradaMinimaPct}%</span> : null}
 {politicaVigente.chavesPct ? <span className="badge badge--info" style={{ fontSize: 10 }}>chaves {politicaVigente.chavesPct}%</span> : null}
 {politicaVigente.parcelasMensaisMax ? <span className="badge badge--neutral" style={{ fontSize: 10 }}>até {politicaVigente.parcelasMensaisMax} mensais</span> : null}
 {politicaVigente.reforcosAnuaisMax ? <span className="badge badge--neutral" style={{ fontSize: 10 }}>{politicaVigente.reforcosAnuaisMax} reforços anuais</span> : null}
 {!isCorretor && politicaVigente.percentualComissao ? <span className="badge badge--neutral" style={{ fontSize: 10 }}>comissão {politicaVigente.percentualComissao}%</span> : null}
 </div>
 ) : null}
 </div>
 )}

 <div className="form-grid" style={{ marginBottom: 16 }}>
 <div className="field">
 <label className="field__label">Valor da venda <span className="field__required">*</span></label>
 <input
 className="field__input"
 required
 inputMode="numeric"
 placeholder="R$ 780.000,00"
 value={valorVenda}
 onChange={(e) => setValorVenda(maskMoedaBR(e.target.value))}
 onFocus={(e) => e.currentTarget.select()}
 />
 {!!(unidadeSel?.valor || empSel?.valorInicial) && (
 <div className="field__hint">Sugerido pelo valor de tabela — ajuste para o valor negociado.</div>
 )}
 </div>
 <div className="field">
 <label className="field__label">Entrada total</label>
 <input name="entradaTotal" className="field__input" inputMode="numeric" placeholder="R$ 156.000,00" value={entradaTotal} onChange={(e) => setEntradaTotal(maskMoedaBR(e.target.value))} onFocus={(e) => e.currentTarget.select()} />
 {pctPonsHerdado > 0 && parseMoedaBR(valorVenda) > 0 && parseMoedaBR(entradaTotal) > 0 && parseMoedaBR(entradaTotal) < parseMoedaBR(valorVenda) * (pctPonsHerdado / 100) - 0.005 && (
 <div className="field__hint" style={{ color: 'var(--color-danger-fg)', fontWeight: 600 }}>Entrada menor que a comissão de {pctPonsHerdado}% ({formatMoedaBR(parseMoedaBR(valorVenda) * (pctPonsHerdado / 100))}). A entrada tem que ser no mínimo o valor da comissão.</div>
 )}
 {entradaMinimaOficial != null && (() => {
 const vv = parseMoedaBR(valorVenda), et = parseMoedaBR(entradaTotal);
 if (!vv || !et) return <div className="field__hint">Mínimo do empreendimento: {entradaMinimaOficial}% de entrada.</div>;
 const pct = (et / vv) * 100;
 // Compara por VALOR exato (tolera só meio centavo de float): entrada 40.387,00
 // é abaixo dos 40.387,15 (7% real) — não pode passar como "dentro da política".
 const minEntrada = vv * (entradaMinimaOficial / 100);
 return et < minEntrada - 0.005
 ? (
 <div>
 <div className="field__hint" style={{ color: 'var(--color-danger-fg)', fontWeight: 600 }}>Entrada de {pct.toFixed(2)}% ({formatMoedaBR(et)}) — abaixo do mínimo de {entradaMinimaOficial}% ({formatMoedaBR(minEntrada)}). Só segue com autorização da construtora.</div>
 <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8, fontSize: 13, cursor: 'pointer' }}>
 <input type="checkbox" checked={entradaAutorizada} onChange={(e) => setEntradaAutorizada(e.target.checked)} style={{ marginTop: 3 }} />
 <span>A construtora autorizou esta entrada — enviar a venda para aprovação do Paulo</span>
 </label>
 {entradaAutorizada && (
 <input className="field__input" style={{ marginTop: 6 }} placeholder="Quem autorizou na construtora / observação (opcional)" value={entradaAutorizacaoObs} onChange={(e) => setEntradaAutorizacaoObs(e.target.value)} maxLength={300} />
 )}
 </div>
 )
 : <div className="field__hint" style={{ color: 'var(--color-success)' }}>Entrada de {pct.toFixed(2)}% — dentro da política ({entradaMinimaOficial}% mín. = {formatMoedaBR(minEntrada)}).</div>;
 })()}
 </div>
 <div className="field">
 <label className="field__label">Arras / sinal (R$) <span className="text-secondary" style={{ fontWeight: 400 }}>— pago no ato</span></label>
 <input name="arrasValor" className="field__input" inputMode="numeric" placeholder="R$ 20.000,00" value={arrasValor} onChange={(e) => setArrasValor(maskMoedaBR(e.target.value))} />
 <div className="field__hint">Faz parte da entrada. É quitado na reserva — sem vencimento.</div>
 </div>
 <div className="field">
 <label className="field__label">Parcelas da entrada</label>
 <input name="entradaParcelas" type="number" min={1} className="field__input" value={entradaParcelas} onChange={(e) => { setEntradaParcelas(e.target.value); setParcelasTocadas(false); }} />
 {Number(entradaParcelas) > 4 && (
 <div className="field__hint" style={{ color: '#d97706' }}>Acima de 4x — vai pra aprovação do Paulo.</div>
 )}
 </div>
 <div className="field">
 <label className="field__label">1º vencimento da entrada</label>
 <CampoData name="entradaData" className="field__input" value={entradaData} onChange={(e) => setEntradaData(e)} />
 {politicaVigente?.parcelasMensaisMax ? <div className="field__hint">Empreendimento libera até {politicaVigente.parcelasMensaisMax} mensais{politicaVigente.reforcosAnuaisMax ? ` e ${politicaVigente.reforcosAnuaisMax} reforços` : ''}.</div> : null}
 </div>
 {parcelasEntrada.length > 0 && (
 <div className="field field--span-2">
 <label className="field__label">Valores e vencimentos das parcelas da entrada <span className="text-secondary" style={{ fontWeight: 400 }}>— pré-preenchido, editável</span></label>
 <div style={{ display: 'grid', gap: 6 }}>
 {parcelasEntrada.map((p, i) => (
 <div key={i} className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
 <span style={{ width: 30, fontSize: 12, color: 'var(--text-secondary)' }}>{i + 1}ª</span>
 <input className="field__input" style={{ maxWidth: 160 }} inputMode="numeric" value={p.valor} onChange={(e) => editarParcelaValor(i, maskMoedaBR(e.target.value))} />
 <CampoData className="field__input" style={{ maxWidth: 170 }} value={p.venc} onChange={(e) => { const v = e; setParcelasEntrada((cur) => cur.map((x, j) => j === i ? { ...x, venc: v } : x)); setParcelasTocadas(true); }} />
 </div>
 ))}
 </div>
 {(() => {
 const soma = parcelasEntrada.reduce((a, p) => a + parseMoedaBR(p.valor), 0);
 const alvo = parseMoedaBR(entradaTotal) - parseMoedaBR(arrasValor);
 const bate = Math.abs(soma - alvo) <= 1;
 return <div className="field__hint" style={{ color: bate ? 'var(--color-success)' : 'var(--color-danger)', fontWeight: 600 }}>Soma das parcelas: {formatMoedaBR(soma)} · esperado (entrada − arras): {formatMoedaBR(alvo)} {bate ? '✓' : '— ajuste até fechar'}</div>;
 })()}
 {parcelasTocadas && <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 4 }} onClick={() => setParcelasTocadas(false)}>Recalcular automático</button>}
 </div>
 )}
 <div className="field" style={mensaisPorFaixa ? { opacity: 0.45 } : undefined}>
 <label className="field__label">Mensais (R$)</label>
 <input name="mensaisValor" className="field__input" inputMode="numeric" placeholder="R$ 4.500,00" value={mensaisValor} disabled={mensaisPorFaixa} onChange={(e) => setMensaisValor(maskMoedaBR(e.target.value))} />
 {mensaisPorFaixa && <div className="field__hint">Usando faixas abaixo</div>}
 </div>
 <div className="field" style={mensaisPorFaixa ? { opacity: 0.45 } : undefined}>
 <label className="field__label">Qtd de parcelas mensais</label>
 <input name="mensaisQtd" type="number" min={0} className="field__input" placeholder="36" value={mensaisQtd} disabled={mensaisPorFaixa} onChange={(e) => setMensaisQtd(e.target.value)} />
 {!mensaisPorFaixa && recon.mensaisTot > 0 && <div className="field__hint">Total mensais: <strong>{formatMoedaBR(recon.mensaisTot)}</strong></div>}
 </div>
 <div className="field">
 <label className="field__label">Melhor dia do mês</label>
 <input name="mensaisMelhorDia" type="number" min={1} max={31} className="field__input" placeholder="10" value={mensaisDia} onChange={(e) => setMensaisDia(e.target.value)} />
 </div>
 <div className="field">
 <label className="field__label">Mês da 1ª parcela mensal</label>
 <div style={{ display: 'flex', gap: 8 }}>
 <select name="mensaisInicioMes" className="field__select" style={{ flex: 2 }} defaultValue="">
 <option value="">— Mês —</option>
 {MESES.map((m) => <option key={m} value={m}>{m}</option>)}
 </select>
 <select name="mensaisInicioAno" className="field__select" style={{ flex: 1 }} defaultValue={String(new Date().getFullYear())}>
 {[0, 1, 2].map((i) => { const a = new Date().getFullYear() + i; return <option key={a} value={a}>{a}</option>; })}
 </select>
 </div>
 </div>
 {/* Mensais por faixa: valores diferentes por bloco de parcelas (opcional) */}
 <div className="field field--span-2">
 <button
 type="button"
 className={mensaisPorFaixa ? 'btn btn--secondary btn--sm' : 'btn btn--ghost btn--sm'}
 style={{ alignSelf: 'flex-start' }}
 onClick={() => setMensaisPorFaixa((v) => !v)}
 >
 {mensaisPorFaixa ? '✕ Voltar aos mensais simples' : '＋ Mensais com valores diferentes por faixa'}
 </button>
 <div className="field__hint">Ligue quando as mensais têm blocos de valores diferentes (ex.: 80x de R$ 3.990 + 20x de R$ 4.000). O dia e o mês de início acima valem pra todas.</div>
 </div>
 {mensaisPorFaixa && (
 <div className="field field--span-2">
 <label className="field__label">Faixas de mensais <span className="text-secondary" style={{ fontWeight: 400 }}>— quantidade × valor × 1º vencimento por bloco</span></label>
 <div style={{ display: 'grid', gap: 6 }}>
 {faixasMensais.map((f, i) => (
 <div key={i} className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
 <input type="number" min={1} className="field__input" style={{ maxWidth: 80 }} placeholder="80" value={f.qtd} onChange={(e) => { const v = e.target.value; setFaixasMensais((cur) => cur.map((x, j) => (j === i ? { ...x, qtd: v } : x))); }} />
 <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>x de</span>
 <input className="field__input" style={{ maxWidth: 140 }} inputMode="numeric" placeholder="R$ 3.990,00" value={f.valor} onChange={(e) => { const v = maskMoedaBR(e.target.value); setFaixasMensais((cur) => cur.map((x, j) => (j === i ? { ...x, valor: v } : x))); }} />
 <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>· 1º venc</span>
 <CampoData className="field__input" style={{ maxWidth: 150 }} value={f.venc} title="1º vencimento deste bloco (as parcelas seguem mensalmente a partir daqui)" onChange={(e) => { const v = e; setFaixasMensais((cur) => cur.map((x, j) => (j === i ? { ...x, venc: v } : x))); }} />
 {faixasMensais.length > 1 && (
 <button type="button" className="btn btn--ghost btn--sm" style={{ color: 'var(--color-danger-fg)' }} onClick={() => setFaixasMensais((cur) => cur.filter((_, j) => j !== i))} title="Remover faixa">✕</button>
 )}
 </div>
 ))}
 </div>
 <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 6, alignSelf: 'flex-start' }} onClick={() => setFaixasMensais((cur) => {
   // Encadeia a data: o próximo bloco começa 1 mês após a última parcela do bloco anterior.
   const last = cur[cur.length - 1];
   let venc = '';
   if (last?.venc && (Number(last.qtd) || 0) > 0) { venc = somaMesesISO(last.venc, Number(last.qtd)); }
   return [...cur, { qtd: '', valor: '', venc }];
 })}>＋ Adicionar faixa</button>
 <div className="field__hint">Cada bloco vence mensalmente a partir do 1º vencimento. Ao adicionar uma faixa, a data já vem encadeada (logo após o bloco anterior) — edite se precisar.</div>
 <div className="field__hint" style={{ fontWeight: 600 }}>Total mensais: {formatMoedaBR(recon.mensaisTot)} · {faixasMensais.reduce((a, f) => a + (Number(f.qtd) || 0), 0)}x parcelas</div>
 </div>
 )}
 <div className="field" style={reforcosPorFaixa ? { opacity: 0.45 } : undefined}>
 <label className="field__label">Reforços / balões (R$)</label>
 <input name="anuaisValor" className="field__input" inputMode="numeric" placeholder="R$ 30.000,00" value={anuaisValor} disabled={reforcosPorFaixa} onChange={(e) => setAnuaisValor(maskMoedaBR(e.target.value))} />
 {reforcosPorFaixa && <div className="field__hint">Usando faixas abaixo</div>}
 </div>
 <div className="field" style={reforcosPorFaixa ? { opacity: 0.45 } : undefined}>
 <label className="field__label">Qtd de reforços</label>
 <input name="anuaisQtd" type="number" min={0} className="field__input" placeholder="3" value={anuaisQtd} disabled={reforcosPorFaixa} onChange={(e) => setAnuaisQtd(e.target.value)} />
 {!reforcosPorFaixa && recon.anuaisTot > 0 && <div className="field__hint">Total reforços: <strong>{formatMoedaBR(recon.anuaisTot)}</strong></div>}
 </div>
 <div className="field">
 <label className="field__label">Periodicidade dos reforços</label>
 <select name="anuaisPeriodicidade" className="field__select" value={reforcoPeriodicidade} onChange={(e) => { setReforcoPeriodicidade(e.target.value as 'ANUAL' | 'SEMESTRAL' | 'TRIMESTRAL'); setParcelasReforcoTocadas(false); }}>
 <option value="ANUAL">Anual — de 12 em 12 meses</option>
 <option value="SEMESTRAL">Semestral — de 6 em 6 meses</option>
 {temTrimestral && <option value="TRIMESTRAL">Trimestral — de 3 em 3 meses</option>}
 </select>
 </div>
 <div className="field">
 <label className="field__label">Mês de vencimento {reforcoPeriodicidade !== 'ANUAL' ? 'do 1º reforço' : 'dos reforços'}</label>
 <select name="anuaisInicio" className="field__select" value={anuaisMes} onChange={(e) => setAnuaisMes(e.target.value)}>
 <option value="">— Mês —</option>
 {MESES.map((m) => <option key={m} value={m}>{m}</option>)}
 </select>
 </div>
 {/* Reforços por FAIXA: blocos de valores diferentes (ex.: 5x 50.000 + 5x 64.800) */}
 {!reforcoParcelado && (
 <div className="field field--span-2">
 <button
 type="button"
 className={reforcosPorFaixa ? 'btn btn--secondary btn--sm' : 'btn btn--ghost btn--sm'}
 style={{ alignSelf: 'flex-start' }}
 onClick={() => setReforcosPorFaixa((v) => !v)}
 >
 {reforcosPorFaixa ? '✕ Voltar ao reforço simples' : '＋ Reforços com valores diferentes por faixa'}
 </button>
 <div className="field__hint">Ligue quando os reforços têm blocos de valores diferentes (ex.: 5x de R$ 50.000 + 5x de R$ 64.800). Cada bloco tem qtd × valor × 1º vencimento e segue a periodicidade acima.</div>
 </div>
 )}
 {reforcosPorFaixa && (
 <div className="field field--span-2">
 <label className="field__label">Faixas de reforços <span className="text-secondary" style={{ fontWeight: 400 }}>— quantidade × valor × 1º vencimento por bloco</span></label>
 <div style={{ display: 'grid', gap: 6 }}>
 {faixasReforcos.map((f, i) => (
 <div key={i} className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
 <input type="number" min={1} className="field__input" style={{ maxWidth: 80 }} placeholder="5" value={f.qtd} onChange={(e) => { const v = e.target.value; setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, qtd: v } : x))); }} />
 <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>x de</span>
 <input className="field__input" style={{ maxWidth: 150 }} inputMode="numeric" placeholder="R$ 50.000,00" value={f.valor} onChange={(e) => { const v = maskMoedaBR(e.target.value); setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, valor: v } : x))); }} />
 <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>· 1º venc</span>
 <CampoData className="field__input" style={{ maxWidth: 150 }} value={f.venc} title="1º vencimento deste bloco (os reforços seguem a periodicidade a partir daqui)" onChange={(e) => { const v = e; setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, venc: v } : x))); }} />
 <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}><input type="checkbox" checked={!!f.posChaves} onChange={(e) => { const v = e.target.checked; setFaixasReforcos((cur) => cur.map((x, j) => (j === i ? { ...x, posChaves: v } : x))); }} /> Pós-chaves</label>
 {faixasReforcos.length > 1 && (
 <button type="button" className="btn btn--ghost btn--sm" style={{ color: 'var(--color-danger-fg)' }} onClick={() => setFaixasReforcos((cur) => cur.filter((_, j) => j !== i))} title="Remover faixa">✕</button>
 )}
 </div>
 ))}
 </div>
 <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 6, alignSelf: 'flex-start' }} onClick={() => setFaixasReforcos((cur) => {
   // Encadeia a data: o próximo bloco começa 1 período após o fim do bloco anterior.
   const last = cur[cur.length - 1];
   const passo = passoReforco(reforcoPeriodicidade);
   let venc = '';
   if (last?.venc && (Number(last.qtd) || 0) > 0) { venc = somaMesesISO(last.venc, Number(last.qtd) * passo); }
   return [...cur, { qtd: '', valor: '', venc }];
 })}>＋ Adicionar faixa</button>
 <div className="field__hint">Ao adicionar uma faixa, a data já vem encadeada (logo após o bloco anterior) — edite se precisar. Ex.: 5x de 50.000 começando 11/2027 e 5x de 64.800 começando 11/2032.</div>
 <div className="field__hint">Marque Pós-chaves na faixa que vence depois da entrega das chaves: o protocolo mostra os reforços antes e pós-chaves separados.</div>
 <div className="field__hint" style={{ fontWeight: 600 }}>Total reforços: {formatMoedaBR(recon.anuaisTot)} · {faixasReforcos.reduce((a, f) => a + (Number(f.qtd) || 0), 0)}x</div>
 </div>
 )}
 {/* Botão: parcelar o reforço (valores/datas individuais) — alternativa p/ datas irregulares. */}
 {!reforcosPorFaixa && (
 <div className="field field--span-2">
 <button
 type="button"
 className={reforcoParcelado ? 'btn btn--secondary btn--sm' : 'btn btn--ghost btn--sm'}
 style={{ alignSelf: 'flex-start' }}
 onClick={() => { setReforcoParcelado((v) => !v); setParcelasReforcoTocadas(false); }}
 >
 {reforcoParcelado ? '✕ Voltar ao reforço simples' : '＋ Parcelar o reforço (valores e datas por parcela)'}
 </button>
 <div className="field__hint">Alternativa: edite cada reforço linha a linha (datas irregulares). Pra blocos de valores, use “por faixa” acima.</div>
 </div>
 )}
 {reforcoParcelado && parcelasReforco.length > 0 && (
 <div className="field field--span-2">
 <label className="field__label">Valores e vencimentos dos reforços <span className="text-secondary" style={{ fontWeight: 400 }}>— pré-preenchido, editável</span></label>
 <div style={{ display: 'grid', gap: 6 }}>
 {parcelasReforco.map((p, i) => (
 <div key={i} className="flex" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
 <span style={{ width: 30, fontSize: 12, color: 'var(--text-secondary)' }}>{i + 1}º</span>
 <input className="field__input" style={{ maxWidth: 160 }} inputMode="numeric" value={p.valor} onChange={(e) => { const v = maskMoedaBR(e.target.value); setParcelasReforco((cur) => cur.map((x, j) => j === i ? { ...x, valor: v } : x)); setParcelasReforcoTocadas(true); }} />
 <CampoData className="field__input" style={{ maxWidth: 170 }} value={p.venc} onChange={(e) => { const v = e; setParcelasReforco((cur) => cur.map((x, j) => j === i ? { ...x, venc: v } : x)); setParcelasReforcoTocadas(true); }} />
 <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}><input type="checkbox" checked={!!p.posChaves} onChange={(e) => { const v = e.target.checked; setParcelasReforco((cur) => cur.map((x, j) => (j === i ? { ...x, posChaves: v } : x))); setParcelasReforcoTocadas(true); }} /> Pós-chaves</label>
 </div>
 ))}
 </div>
 <div className="field__hint" style={{ fontWeight: 600 }}>Total dos reforços: {formatMoedaBR(parcelasReforco.reduce((a, p) => a + parseMoedaBR(p.valor), 0))} · {parcelasReforco.length}x</div>
 {parcelasReforcoTocadas && <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 4 }} onClick={() => setParcelasReforcoTocadas(false)}>Recalcular automático</button>}
 </div>
 )}
 <div className="field">
 <label className="field__label">Chaves (R$)</label>
 <input name="chavesValor" className="field__input" inputMode="numeric" placeholder="R$ 150.000,00" value={chavesValor} onChange={(e) => setChavesValor(maskMoedaBR(e.target.value))} onFocus={(e) => e.currentTarget.select()} />
 </div>
 <div className="field">
 <label className="field__label">Permuta (R$)</label>
 <input className="field__input" inputMode="numeric" placeholder="R$ 0,00" value={permuta} onChange={(e) => setPermuta(maskMoedaBR(e.target.value))} onFocus={(e) => e.currentTarget.select()} />
 <div className="field__hint">Imóvel, carro ou outro bem dado como parte do pagamento. Informe o valor aceito na negociação e anexe nos documentos da venda o documento do bem (matrícula, CRLV ou avaliação). Entra na conferência do valor total.</div>
 </div>
 <div className="field">
 <label className="field__label">Saldo remanescente (R$)</label>
 <input className="field__input" inputMode="numeric" placeholder="R$ 0,00" value={saldoRem} onChange={(e) => setSaldoRem(maskMoedaBR(e.target.value))} onFocus={(e) => e.currentTarget.select()} />
 <div className="field__hint">Parte paga FORA do parcelamento (financiamento / direto com a construtora) — entra na conferência e sai no protocolo.</div>
 {politicaVigente?.chavesPct ? <div className="field__hint">Sugerido: {politicaVigente.chavesPct}% do valor da venda (regra do empreendimento) — ajuste se negociado.</div> : null}
 </div>
 </div>

 {/* Reconciliação com o VGV — soma dos pagamentos vs valor da venda */}
 {recon.vgv > 0 && (
 <div className="card" style={{ marginBottom: 16, padding: '12px 16px', background: recon.fecha ? 'var(--bg-elevated)' : 'var(--color-danger-bg, #fde8ea)', border: recon.fecha ? undefined : '1px solid var(--color-danger)' }}>
 <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: 6 }}>Conferência dos valores × VGV</div>
 <div className="text-xs" style={{ display: 'grid', gap: 3 }}>
 <div className="flex" style={{ justifyContent: 'space-between' }}><span className="text-secondary">Valor da venda (VGV)</span><strong>{formatMoedaBR(recon.vgv)}</strong></div>
 <div className="flex" style={{ justifyContent: 'space-between' }}><span className="text-secondary">Entrada + mensais + reforços + chaves{recon.permutaTot > 0 ? ' + permuta' : ''} + saldo remanescente</span><strong>{formatMoedaBR(recon.soma)}</strong></div>
 {!recon.fecha && (
 <div className="flex" style={{ justifyContent: 'space-between', paddingTop: 4, borderTop: '1px solid var(--border-light)' }}>
 <span className="text-secondary">Diferença</span>
 <strong style={{ color: 'var(--color-danger)' }}>{formatMoedaBR(Math.abs(recon.saldo))}</strong>
 </div>
 )}
 </div>
 {recon.fecha
 ? <div className="text-xs" style={{ color: 'var(--color-success)', marginTop: 6, fontWeight: 600 }}>Os valores fecham com o VGV ✓</div>
 : <div className="text-xs" style={{ color: 'var(--color-danger)', marginTop: 6, fontWeight: 600 }}>
 {recon.saldo > 0
 ? `Faltam ${formatMoedaBR(recon.saldo)} pra fechar com o VGV — ajuste algum valor ou declare como Saldo remanescente (pago fora do parcelamento).`
 : `A soma passa ${formatMoedaBR(Math.abs(recon.saldo))} do VGV — reduza algum valor pra fechar.`}
 </div>}
 </div>
 )}

 <div className="card" style={{ marginBottom: 16, padding: '12px 16px', background: 'var(--bg-elevated)' }}>
 <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-secondary)', marginBottom: 4 }}>Dados bancários — conta da unidade (manter no protocolo)</div>
 {contaBanco ? (
 <div className="text-xs text-secondary">
 Titular: {contaBanco.razaoSocial}{contaBanco.cnpj ? ` · CNPJ: ${contaBanco.cnpj}` : ''}{contaBanco.banco ? ` · Banco: ${contaBanco.banco}` : ''}{contaBanco.agencia ? ` · Agência: ${contaBanco.agencia}` : ''}{contaBanco.conta ? ` · Conta: ${contaBanco.conta}` : ''}{contaBanco.pix ? ` · PIX: ${contaBanco.pix}` : ''}
 {(!contaBanco.banco || !contaBanco.conta) && <span style={{ color: '#d97706' }}> — dados bancários incompletos; cadastre em Contas Bancárias.</span>}
 </div>
 ) : (
 <div className="text-xs" style={{ color: '#d97706' }}>Conta da unidade não cadastrada. Cadastre em Financeiro → Contas Bancárias (ou vincule a empresa da filial).</div>
 )}
 </div>
 </div>

 {!isCorretor && (
 <div data-step="3" style={{ display: step === 3 ? 'block' : 'none' }} className="fade-in">
 <div className="text-xs text-secondary" style={{ marginBottom: 10 }}>O rateio é travado na criação da venda e não muda depois.</div>

 {/* Herdado: política do empreendimento + negociação do corretor */}
 <div className="card" style={{ padding: '12px 16px', marginBottom: 14, background: 'var(--bg-elevated)' }}>
 <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Comissão herdada</div>
 <div className="text-xs text-secondary" style={{ display: 'grid', gap: 3 }}>
 <div>• Pons recebe <strong>{pctPonsHerdado}%</strong> da venda {politicaEmp ? `(política do empreendimento "${politicaEmp.nome}")` : politicaDefault ? `(política padrão "${politicaDefault.nome}")` : '(padrão)'}</div>
 <div>• Split do corretor: <strong>rateio do cadastro dele</strong> (negociado ou automático 50% → 55% após 12 meses)</div>
 <div>• Origem: <strong>{origemInfo?.rotulo ?? ORIGENS_MANUAIS[origemManualIdx].rotulo}</strong> {leadSel ? '(do lead vinculado)' : '(manual)'}</div>
 </div>
 {podeEditarRateio && (
 <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer', marginTop: 10 }}>
 <input type="checkbox" checked={comEspecial} onChange={(e) => setComEspecial(e.target.checked)} style={{ width: 'auto' }} />
 Negociação especial da comissão (editar valores)
 </label>
 )}
 </div>

 {comEspecial && (
 <div className="fade-in">
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 12 }}>
 <div className="field">
 <label className="field__label">% Comissão (sobre venda)</label>
 <input type="number" step="0.01" name="percentualComissao" className="field__input" defaultValue={pctPonsHerdado} />
 </div>
 <div className="field">
 <label className="field__label">Split (override)</label>
 <select name="splitVariante" className="field__select" defaultValue="">
 <option value="">Automático (cadastro do corretor)</option>
 <option value="55_45">Corretor 55% / Imob. 45%</option>
 <option value="50_50">Corretor 50% / Imob. 50%</option>
 </select>
 </div>
 <div className="field">
 <label className="field__label">% Gestor</label>
 <select name="percentualGestorPons" className="field__select" defaultValue="">
 <option value="">Automático (cadastro do gestor)</option>
 <option value="0">0% (sem gestor)</option><option value="10">10%</option><option value="13">13%</option><option value="15">15%</option>
 </select>
 <div className="field__hint">Automático usa o % do gestor da sala; filial sem gestor fica 0%.</div>
 </div>
 <div className="field">
 <label className="field__label">Origem (override)</label>
 <select name="origemComissao" className="field__select" defaultValue={origemInfo?.comissao ?? ORIGENS_MANUAIS[origemManualIdx].comissao}>
 <option value="LEAD">Lead (campanha −6,5% / −6,5%)</option>
 <option value="BASE">Base (−3% corretor / −1% imob.)</option>
 <option value="ORGANICA">Orgânica (sem desconto)</option>
 </select>
 <div className="field__hint">Define os descontos do Gestor de Tráfego.</div>
 </div>
 <div className="field">
 <label className="field__label">Extra indicações (R$)</label>
 <input type="number" step="0.01" min="0" name="extraIndicacoes" className="field__input" defaultValue="0" />
 <div className="field__hint">Bônus somado ao corretor (sai da parte da casa).</div>
 </div>
 </div>
 <div className="flex" style={{ gap: 16, marginBottom: 4, flexWrap: 'wrap' }}>
 <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
 <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
 <input type="checkbox" checked={temNf} onChange={(e) => setTemNf(e.target.checked)} /> Tem Nota Fiscal
 </label>
 {temNf && (
 <>
 <div className="field" style={{ maxWidth: 170 }}>
 <label className="field__label">Alíquota NF (%)</label>
 <input type="number" step="0.01" min="0" className="field__input" value={nfAliquota} onChange={(e) => setNfAliquota(e.target.value)} />
 <div className="field__hint">Padrão global: {nfAliquotaGlobal}% — pode personalizar nesta venda.</div>
 </div>
 <button type="button" className="btn btn--ghost btn--sm" disabled={salvandoNfGlobal || Number(nfAliquota) === nfAliquotaGlobal} onClick={async () => {
 const pct = Number(nfAliquota);
 if (!(pct >= 0 && pct <= 100)) { toast.error('Alíquota inválida.'); return; }
 setSalvandoNfGlobal(true);
 try { const r = await Api.nfAliquotaSave(pct); setNfAliquotaGlobal(r.pct); toast.success(`Alíquota global atualizada para ${r.pct}%.`); }
 catch (err: any) { toast.error('Erro: ' + (err.message || 'falha')); }
 finally { setSalvandoNfGlobal(false); }
 }}>Definir como padrão global</button>
 </>
 )}
 </div>
 </div>
 </div>
 )}
 </div>
 )}

 {/* ── CONFIRMAÇÃO: conferir tudo antes de enviar pro contrato ── */}
 <div data-step={stepConfirma} style={{ display: step === stepConfirma ? 'block' : 'none' }} className="fade-in">
 <div className="text-xs text-secondary" style={{ marginBottom: 12 }}>Confira os dados antes de confirmar.</div>

 <div style={{ display: 'grid', gap: 12 }}>
 <div className="card" style={{ padding: '12px 16px' }}>
 <div className="uppercase-tag" style={{ marginBottom: 6 }}>Comprador</div>
 <div className="text-xs" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '4px 16px' }}>
 <div><span className="text-secondary">Nome:</span> <strong>{cliente.nome || '—'}</strong></div>
 <div><span className="text-secondary">{tipoComprador === 'PJ' ? 'CNPJ' : 'CPF'}:</span> <strong>{String(resumo?.[tipoComprador === 'PJ' ? 'clienteCnpj' : 'clienteCpf'] || '—')}</strong></div>
 {tipoComprador === 'PF' && <div><span className="text-secondary">Estado civil:</span> <strong>{estadoCivil || '—'}</strong></div>}
 {(temConjuge || resumo?.conjugeNome) && <div><span className="text-secondary">Cônjuge:</span> <strong>{String(resumo?.conjugeNome || '—')}</strong></div>}
 <div><span className="text-secondary">Telefone:</span> <strong>{cliente.telefone || '—'}</strong></div>
 <div><span className="text-secondary">E-mail:</span> <strong>{cliente.email || '—'}</strong></div>
 </div>
 </div>

 <div className="card" style={{ padding: '12px 16px' }}>
 <div className="uppercase-tag" style={{ marginBottom: 6 }}>Imóvel & origem</div>
 <div className="text-xs" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '4px 16px' }}>
 <div><span className="text-secondary">Empreendimento:</span> <strong>{empSel?.nome || '—'}</strong></div>
 <div><span className="text-secondary">Unidade:</span> <strong>{unidadeSel ? [unidadeSel.identificacao, unidadeSel.torre].filter(Boolean).join(' · ') : String(resumo?.unidade || '—')}</strong></div>
 <div><span className="text-secondary">Corretor:</span> <strong>{isCorretor ? (Auth.user?.name || 'você') : ((corretores || []).find((c: any) => String(c.id) === String(resumo?.corretorTitularId))?.nome || '—')}</strong></div>
 <div><span className="text-secondary">Origem:</span> <strong>{origemInfo?.rotulo ?? ORIGENS_MANUAIS[origemManualIdx].rotulo}</strong></div>
 {contestacao.trim() && <div style={{ gridColumn: '1/-1' }}><span className="badge badge--cancelled" style={{ fontSize: 10 }}>ORIGEM CONTESTADA</span> <span className="text-secondary">{contestacao}</span></div>}
 </div>
 </div>

 <div className="card" style={{ padding: '12px 16px' }}>
 <div className="uppercase-tag" style={{ marginBottom: 6 }}>Valores</div>
 <div className="text-xs" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '4px 16px' }}>
 <div><span className="text-secondary">Valor da venda:</span> <strong>{formatMoedaBR(parseMoedaBR(valorVenda))}</strong></div>
 <div><span className="text-secondary">Entrada:</span> <strong>{resumo?.entradaTotal ? `${formatMoedaBR(parseMoedaBR(String(resumo.entradaTotal)))} em ${resumo?.entradaParcelas || 1}x` : '—'}</strong></div>
 {resumo?.arrasValor ? <div><span className="text-secondary">Arras:</span> <strong>{formatMoedaBR(parseMoedaBR(String(resumo.arrasValor)))}</strong></div> : null}
 {resumo?.mensaisValor ? <div><span className="text-secondary">Mensais:</span> <strong>{formatMoedaBR(parseMoedaBR(String(resumo.mensaisValor)))}{resumo?.mensaisMelhorDia ? ` · dia ${resumo.mensaisMelhorDia}` : ''}</strong></div> : null}
 {resumo?.anuaisValor ? <div><span className="text-secondary">Anuais:</span> <strong>{formatMoedaBR(parseMoedaBR(String(resumo.anuaisValor)))}</strong></div> : null}
 {resumo?.chavesValor ? <div><span className="text-secondary">Chaves:</span> <strong>{formatMoedaBR(parseMoedaBR(String(resumo.chavesValor)))}</strong></div> : null}
 </div>
 </div>

 {!isCorretor && (
 <div className="card" style={{ padding: '12px 16px' }}>
 <div className="uppercase-tag" style={{ marginBottom: 6 }}>Comissão</div>
 <div className="text-xs text-secondary">
 Pons recebe <strong>{comEspecial && resumo?.percentualComissao ? resumo.percentualComissao : pctPonsHerdado}%</strong> da venda · split do corretor {comEspecial && resumo?.splitVariante ? `override ${String(resumo.splitVariante).replace('_', '/')}` : 'pelo cadastro (automático/negociado)'} · origem {origemInfo?.rotulo ?? ORIGENS_MANUAIS[origemManualIdx].rotulo}
 {comEspecial && <span className="badge badge--info" style={{ fontSize: 10, marginLeft: 6 }}>NEGOCIAÇÃO ESPECIAL</span>}
 </div>
 </div>
 )}

 {/* Observações da venda (Gláucia 04/12): pedidos do cliente; saem no protocolo (PDF e WhatsApp). */}
 <div className="card" style={{ padding: '12px 16px' }}>
 <label className="uppercase-tag" htmlFor="observacoesVenda" style={{ display: 'block', marginBottom: 6 }}>Observações da venda</label>
 <textarea id="observacoesVenda" name="observacoesVenda" className="field__input" maxLength={4000} style={{ width: '100%', minHeight: 72, resize: 'vertical', fontSize: 16 }}
 placeholder="Pedidos e combinados com o cliente (ex.: troca de vaga, prazo de entrega das chaves, condição especial)" />
 <div className="text-xs text-secondary" style={{ marginTop: 4 }}>Opcional. Aparece no protocolo da venda.</div>
 </div>

 <div className="card" style={{ padding: '12px 16px', background: 'var(--bg-elevated)' }}>
 <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
 <Icon name="doc" size={13} /> Documentos exigidos{isCorretor ? ' — anexe para concluir' : ''}
 </div>
 <ul style={{ margin: '0 0 10px', paddingLeft: 18, fontSize: 12, color: 'var(--text-secondary)' }}>
 {docsNecessarios(tipoComprador, estadoCivil).map((d) => <li key={d}>{d}</li>)}
 </ul>
 {/* Botão ANEXAR logo abaixo da lista (pedido do financeiro). Corretor só
     salva depois de anexar; gestão pode anexar aqui ou depois na venda. */}
 <label className="btn btn--secondary btn--sm" style={{ cursor: 'pointer' }}>
 <Icon name="plus" size={13} /> Anexar documentos
 <input
 ref={anexoRef}
 type="file"
 multiple
 accept="image/*,application/pdf"
 style={{ display: 'none' }}
 onChange={(e) => {
 // Guarda a lista ANTES de limpar o campo: o React pode rodar a atualização depois, com o campo já vazio.
 const novos = Array.from(e.target.files || []);
 if (novos.length) setDocsAnexar((prev) => [...prev, ...novos]);
 if (anexoRef.current) anexoRef.current.value = '';
 }}
 />
 </label>
 {docsAnexar.length > 0 ? (
 <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
 {docsAnexar.map((f, i) => (
 <div key={i} className="flex-between" style={{ alignItems: 'center', fontSize: 12, background: 'var(--bg-card)', borderRadius: 8, padding: '5px 8px' }}>
 <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Icon name="doc" size={12} /> {f.name}</span>
 <button type="button" onClick={() => setDocsAnexar((prev) => prev.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', lineHeight: 0 }}><Icon name="x" size={13} /></button>
 </div>
 ))}
 </div>
 ) : (
 <div className="text-xs text-secondary" style={{ marginTop: 6 }}>
 {isCorretor ? 'Anexe os documentos acima para poder salvar a venda.' : 'Você pode anexar agora ou depois, na venda criada.'}
 </div>
 )}
 </div>
 </div>
 </div>

 {/* Aviso destacado: corretor precisa anexar doc pra liberar o botão salvar.
     Sem isso o botão fica cinza e a pessoa clica sem entender por quê. */}
 {step === stepConfirma && isCorretor && docsAnexar.length === 0 && (
 <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(234,179,8,.12)', border: '1px solid rgba(234,179,8,.45)', color: 'var(--color-warning-fg)', borderRadius: 10, padding: '11px 14px', fontSize: 14, fontWeight: 600 }}>
 <Icon name="warn" size={18} />
 <span>Anexe os documentos acima para liberar o botão <strong>Salvar venda</strong>. Sem os documentos a venda não pode ser registrada.</span>
 </div>
 )}

 <div className="flex" style={{ justifyContent: 'space-between', marginTop: 20, gap: 8, flexWrap: 'wrap' }}>
 <div className="flex gap-2">
 <button type="button" className="btn btn--secondary" onClick={() => setOpenNew(false)}>Cancelar</button>
 <button type="button" className="btn btn--ghost" onClick={() => salvarRascunho(false)} title="Salva o que já preencheu — dá pra retomar depois">Salvar rascunho</button>
 </div>
 <div className="flex gap-2">
 {step > 0 && (
 <button type="button" className="btn btn--secondary" onClick={() => setStep((s) => s - 1)}>
 <Icon name="arrow_left" size={13} /> Voltar
 </button>
 )}
 {step < stepConfirma ? (
 <button type="button" className="btn btn--primary" onClick={proximaEtapa}>
 Avançar <Icon name="arrow_right" size={13} />
 </button>
 ) : (
 <button type="submit" className="btn btn--primary" disabled={!podeSalvar || (isCorretor && docsAnexar.length === 0)}>
 <Icon name="check" size={14} /> {!podeSalvar ? 'Revise o resumo acima…' : (isCorretor && docsAnexar.length === 0) ? 'Anexe os documentos…' : 'Salvar venda'}
 </button>
 )}
 </div>
 </div>
 </form>
 </Modal>
 </div>
 </>
 );
}

// Dados do formulário oficial GPI (protocolo PF/PJ) preenchidos na criação da
// venda — só renderiza o que foi preenchido; some se a venda for anterior ao form.
export function FormularioGpi({ f }: { f: any }) {
 if (!f) return null;
 const brl = (v: any) => (v || v === 0 ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null);
 const rows: [string, any][] = ([
 ['Tipo de comprador', f.tipoComprador === 'PJ' ? 'Pessoa Jurídica' : 'Pessoa Física'],
 ['Sala GPI', f.salaGpi],
 ['CPF', f.clienteCpf],
 ['CNPJ', f.clienteCnpj],
 ['RG', f.clienteRg],
 ['Nascimento', f.clienteNascimento],
 ['Profissão', f.clienteProfissao],
 ['Estado civil', f.clienteEstadoCivil],
 ['E-mail', f.clienteEmail],
 ['Telefone', f.clienteTelefone],
 ['Endereço', f.clienteEndereco],
 ['Cônjuge', f.conjugeNome],
 ['CPF do cônjuge', f.conjugeCpf],
 ['RG do cônjuge', f.conjugeRg],
 ['Sócio-administrador', f.socioNome],
 ['CPF do sócio', f.socioCpf],
 ['Origem do lead', rotuloOrigemVenda(f.origemLead, f.origemComissao)],
 ['Construtora (form)', f.construtora],
 ['Arras', f.arrasValor ? `${brl(f.arrasValor)} · venc. ${f.arrasVencimento || '—'}` : null],
 ['Mensais', resumoMensaisGpi(f, brl)],
 ['Anuais', resumoReforcosGpi(f, brl)],
 ['Chaves', brl(f.chavesValor)],
 ] as [string, any][]).filter(([, v]) => v !== null && v !== undefined && v !== '');
 // Só o tipo preenchido (venda antiga) não justifica o bloco
 if (rows.length <= 1) return null;
 return (
 <div style={{ margin: '16px 0', padding: '14px 16px', background: 'var(--bg-card-hover)', borderRadius: 10 }}>
 <div className="uppercase-tag" style={{ marginBottom: 8 }}>Formulário GPI</div>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '6px 16px' }}>
 {rows.map(([k, v]) => (
 <div key={k} style={{ fontSize: 12 }}>
 <span className="text-secondary">{k}:</span> <strong>{String(v)}</strong>
 </div>
 ))}
 </div>
 </div>
 );
}

// Kanban comercial/financeiro: colunas por fase da venda (contrato em análise →
// assinatura → assinado aguardando pagamento → inadimplente → pago → repasse).
// Cor de cada fase — pinta o topo da coluna e o destaque dos cards.
const COR_FASE: Record<string, string> = {
 PRE_ANALISE: '#3FB6D4',
 ANALISE_JURIDICA: '#8493B4',
 AGUARDANDO_CONSTRUTORA: '#F2B544',
 CONTRATO_EM_CONFECCAO: '#F2B544',
 CONTRATO_EM_CONFERENCIA: '#E08E1A',
 EM_ASSINATURA: '#9B59B6',
 ASSINADO: '#88C559',
 ASSINADO_AGUARDANDO_PAGAMENTO: '#0E7C9B',
 INADIMPLENTE: '#C70A1A',
 PAGO: '#88C559',
 AGUARDANDO_REPASSE: '#0E7C9B',
};

function VendaKanban({ onSelect, podeMover }: { onSelect: (id: number) => void; podeMover: boolean }) {
 // Hooks ANTES de qualquer return condicional (Rules of Hooks).
 const { data, loading, error } = useApi<{ colunas: any[] }>(() => Api.vendaKanban());
 const [colunas, setColunas] = useState<any[]>([]);
 // Padrão: mostra TODAS as fases (inclusive vazias) — o usuário recolhe se quiser.
 const [mostrarVazias, setMostrarVazias] = useState(true);
 const toast = useToast();
 useEffect(() => { if (data) setColunas(data.colunas); }, [data]);

 // Move otimista: tira o card da coluna de origem, joga na de destino, ajusta
 // totais. Em erro, reverte. Só dispara pra quem pode editar status.
 const moveVenda = async (id: number, toFase: string) => {
 let card: any = null;
 let fromFase: string | undefined;
 for (const col of colunas) {
 const found = col.cards.find((c: any) => c.id === id);
 if (found) { card = found; fromFase = col.fase; break; }
 }
 if (!card || fromFase === toFase) return;
 const prev = colunas;
 const valor = card.valorVenda || 0;
 setColunas((cur) => cur.map((col) => {
 if (col.fase === fromFase) return { ...col, cards: col.cards.filter((c: any) => c.id !== id), total: col.total - 1, valorTotal: col.valorTotal - valor };
 if (col.fase === toFase) return { ...col, cards: [card, ...col.cards], total: col.total + 1, valorTotal: col.valorTotal + valor };
 return col;
 }));
 try {
 await Api.vendaUpdateStatus(id, toFase);
 toast.success(`Venda movida para "${STATUS_MAP[toFase]?.[1] || toFase}"`);
 } catch (err: any) {
 setColunas(prev);
 toast.error('Erro ao mover: ' + (err?.message || 'falha'));
 }
 };

 const dnd = useKanbanDnd(moveVenda);

 if (loading) return <LoadingBlock />;
 if (error) return <ErrorBlock error={error} />;

 const totalVendas = colunas.reduce((s, c) => s + c.total, 0);
 const totalValor = colunas.reduce((s, c) => s + (c.valorTotal || 0), 0);
 const vazias = colunas.filter((c) => !c.cards.length).length;
 // Com o modal recolhido, esconde colunas vazias (menos a primeira, que é a
 // porta de entrada) — evita o scroll infinito de fases sem nada.
 const visiveis = mostrarVazias ? colunas : colunas.filter((c, i) => c.cards.length > 0 || i === 0);

 return (
 <>
 <div className="flex" style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
 <div className="text-sm">
 <strong>{totalVendas}</strong> venda{totalVendas === 1 ? '' : 's'} em andamento · <strong className="money">{formatCurrencyShort(totalValor)}</strong>
 </div>
 {vazias > 0 && (
 <button className="btn btn--ghost btn--sm" onClick={() => setMostrarVazias((v) => !v)}>
 <Icon name={mostrarVazias ? 'zoom_out' : 'zoom_in'} size={13} /> {mostrarVazias ? 'Ocultar fases vazias' : `Mostrar ${vazias} fases vazias`}
 </button>
 )}
 </div>
 <div style={{ display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8 }}>
 {visiveis.map((col) => {
 const cor = COR_FASE[col.fase] || '#0E7C9B';
 // Coluna virtual "Aguardando aprovação do Paulo": não arrasta nem recebe drop
 // (a venda só sai dali quando o Paulo aprova, pelo botão de aprovação).
 const isVirtual = col.fase === 'AGUARDANDO_APROVACAO_PAULO';
 const podeMoverCol = podeMover && !isVirtual;
 const isDropTarget = podeMoverCol && dnd.hoverCol === col.fase;
 return (
 <div
 key={col.fase}
 data-kanban-col={col.fase}
 style={{
 minWidth: 250,
 flex: '0 0 250px',
 borderRadius: 12,
 padding: 10,
 background: isDropTarget ? 'var(--bg-card-hover)' : 'var(--bg-elevated)',
 borderTop: `3px solid ${cor}`,
 outline: isDropTarget ? `2px dashed ${cor}` : '2px dashed transparent',
 transition: 'outline-color .12s, background .12s',
 }}
 onDragOver={podeMoverCol ? dnd.onDragOver(col.fase) : undefined}
 onDragLeave={podeMoverCol ? dnd.onDragLeave(col.fase) : undefined}
 onDrop={podeMoverCol ? dnd.onDrop(col.fase) : undefined}
 >
 <div className="flex" style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 6 }}>
 <span style={{ fontSize: 12, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
 <span style={{ width: 8, height: 8, borderRadius: '50%', background: cor, flexShrink: 0 }} />
 <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={col.label}>{col.label}</span>
 </span>
 <span className="text-xs" style={{ fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
 {col.total} · {formatCurrencyShort(col.valorTotal)}
 </span>
 </div>
 <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 46 }}>
 {col.cards.map((c: any) => (
 <div
 key={c.id}
 className="card kanban-card"
 draggable={podeMoverCol}
 onDragStart={podeMoverCol ? dnd.onDragStart(c.id) : undefined}
 onDragEnd={podeMover ? dnd.onDragEnd : undefined}
 onPointerDown={podeMover ? dnd.onPointerDown(c.id) : undefined}
 style={{
 padding: 12,
 cursor: podeMover ? 'grab' : 'pointer',
 opacity: dnd.draggingId === c.id ? 0.45 : 1,
 borderLeft: `3px solid ${cor}`,
 ['--sg-accent' as any]: cor,
 }}
 onClick={() => onSelect(c.id)}
 >
 <div className="font-semibold" style={{ fontSize: 13 }}>{c.clienteNome}</div>
 <div className="text-xs text-secondary" style={{ marginTop: 2 }}>
 #{c.codigo} · {c.empreendimento}
 </div>
 <div className="flex" style={{ alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
 <span className="money" style={{ fontWeight: 800, fontFamily: 'var(--font-display)' }}>{formatCurrencyShort(c.valorVenda)}</span>
 <div className="avatar avatar--sm" title={c.corretor?.nome}>
 {c.corretor?.initials || initials(c.corretor?.nome || '')}
 </div>
 </div>
 {c.aguardandoAprovacao && (
 <span className="badge badge--cancelled" style={{ fontSize: 10, marginTop: 8, display: 'inline-block' }}>
 Aguardando aprovação {c.entradaParcelas}x
 </span>
 )}
 </div>
 ))}
 {!col.cards.length && (
 <div className="text-xs text-secondary" style={{ textAlign: 'center', padding: '14px 8px', border: '1.5px dashed var(--border-light)', borderRadius: 8 }}>
 {isDropTarget ? 'Soltar aqui' : 'Nenhuma venda nesta fase'}
 </div>
 )}
 </div>
 </div>
 );
 })}
 </div>
 </>
 );
}

// Documentos do protocolo (fotos/PDFs) anexados à venda.
export function VendaDocumentos({ vendaId, podeRemover }: { vendaId: number; podeRemover?: boolean }) {
 const toast = useToast();
 const [docs, setDocs] = useState<any[]>([]);
 const [busy, setBusy] = useState(false);
 const fileRef = useRef<HTMLInputElement>(null);

 const load = async () => {
 try { setDocs(await Api.vendaDocumentos(vendaId)); } catch { /* ignore */ }
 };
 useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [vendaId]);

 const upload = async (files: FileList | File[]) => {
 const list = Array.from(files);
 if (!list.length) return;
 setBusy(true);
 try {
 await Api.vendaDocumentoUpload(vendaId, list);
 toast.success(`${list.length} arquivo(s) anexado(s).`);
 await load();
 } catch (err: any) {
 toast.error('Erro ao anexar: ' + (err?.message || 'falha'));
 } finally {
 setBusy(false);
 if (fileRef.current) fileRef.current.value = '';
 }
 };

 const remover = async (docId: number) => {
 try {
 await Api.vendaDocumentoDelete(vendaId, docId);
 await load();
 } catch (err: any) {
 toast.error('Erro: ' + (err?.message || 'falha'));
 }
 };

 return (
 <div style={{ margin: '16px 0', padding: '14px 16px', background: 'var(--bg-card-hover)', borderRadius: 10 }}>
 <div className="flex-between" style={{ marginBottom: 8, alignItems: 'center' }}>
 <div className="uppercase-tag">Documentos do protocolo</div>
 <label className="btn btn--secondary btn--sm" style={{ cursor: busy ? 'wait' : 'pointer' }}>
 <Icon name="plus" size={13} /> {busy ? 'Enviando…' : 'Anexar'}
 <input
 ref={fileRef}
 type="file"
 multiple
 accept="image/*,application/pdf"
 style={{ display: 'none' }}
 disabled={busy}
 onChange={(e) => e.target.files && upload(e.target.files)}
 />
 </label>
 </div>
 {docs.length === 0 ? (
 <div className="text-xs text-secondary">Nenhum documento anexado. Fotos e PDFs até 15MB.</div>
 ) : (
 <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
 {docs.map((d) => (
 <div key={d.id} className="flex-between" style={{ alignItems: 'center', padding: '6px 8px', background: 'var(--bg-card)', borderRadius: 8 }}>
 <a href={d.url} target="_blank" rel="noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--pons-blue, #2563eb)', textDecoration: 'none', overflow: 'hidden' }}>
 <Icon name="doc" size={14} />
 <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.nome}</span>
 </a>
 {podeRemover && (
 <button className="btn btn--ghost btn--sm" onClick={() => remover(d.id)} title="Remover">
 <Icon name="trash" size={12} />
 </button>
 )}
 </div>
 ))}
 </div>
 )}
 </div>
 );
}

function ParcelasAtrasadas({ onSelect }: { onSelect: (id: number) => void }) {
 const { data, loading } = useApi<any[]>(() => Api.parcelasAtrasadas());
 const [aberto, setAberto] = useState(false);
 if (loading || !data || data.length === 0) return null;
 const totalValor = data.reduce((s, p) => s + (p.valor || 0), 0);
 return (
 <div style={{ margin: '0 0 12px', padding: '12px 16px', background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.35)', borderRadius: 10 }}>
 <div className="flex-between" style={{ alignItems: 'center', cursor: 'pointer' }} onClick={() => setAberto((v) => !v)}>
 <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--color-danger-fg)' }}>
 {data.length} parcela(s) em atraso · {formatCurrencyShort(totalValor)}
 </div>
 <button className="btn btn--ghost btn--sm">{aberto ? 'Ocultar' : 'Ver'}</button>
 </div>
 {aberto && (
 <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
 {data.map((p) => (
 <div key={p.id} className="flex-between" style={{ alignItems: 'center', padding: '6px 8px', background: 'var(--bg-card)', borderRadius: 8, cursor: 'pointer' }} onClick={() => onSelect(p.vendaId)}>
 <div style={{ fontSize: 13 }}>
 <strong>#{p.codigo}</strong> · {p.clienteNome} · parcela {p.numero}/{p.total}
 <div className="text-xs text-secondary">{p.corretor || '—'} · {p.unidade}</div>
 </div>
 <div style={{ textAlign: 'right' }}>
 <div style={{ fontSize: 13, fontWeight: 700 }}>{formatCurrencyShort(p.valor)}</div>
 <div className="text-xs" style={{ color: 'var(--color-danger-fg)' }}>{p.diasAtraso} dia(s)</div>
 </div>
 </div>
 ))}
 </div>
 )}
 </div>
 );
}

const PARCELA_BADGE: Record<string, [string, string]> = {
 AGENDADO: ['neutral', 'Agendado'],
 ABERTO: ['analysis', 'Aberto'],
 PAGO: ['signed', 'Pago'],
 ATRASADO: ['cancelled', 'Vencida'],
};
// Parcela não paga com vencimento antes de hoje = Vencida, mesmo antes do vigia diário das 8h (Gláucia 30/10).
const parcelaVencida = (p: any) => p.status !== 'PAGO' && (p.status === 'ATRASADO' || (!!p.vencimento && String(p.vencimento).slice(0, 10) < new Date().toLocaleDateString('sv-SE')));

const RATEIO_LABELS: Record<string, string> = {
 corretor: 'Corretor', gestor: 'Gestor', trafego: 'Tráfego', gtTrafego: 'Gt de Tráfego',
 midias: 'Mídias', direcaoAdm: 'Direção Adm', direcaoCom: 'Direção Com.', setorMkt: 'Setor MKT',
 nf: 'NF', custoVenda: 'Custo Venda', sitComissoes: 'Sit. Comissões', ctrAssinado: 'CTR Assinado',
};

export function VendaParcelas({ vendaId, podeConfirmar, rateioCompleto, onAlterou }: { vendaId: number; podeConfirmar?: boolean; rateioCompleto?: boolean; onAlterou?: () => void }) {
 const toast = useToast();
 const [parcelas, setParcelas] = useState<any[]>([]);
 // Comissão da imobiliária por parcela = comissão da venda ÷ nº de parcelas (mesma conta
 // do rateio). O valor da parcela é o que o cliente paga à construtora (Gláucia 26/10).
 const [comissaoParcela, setComissaoParcela] = useState(0);
 // Comissão em menos parcelas que a entrada (Gláucia 30/10): parte igual nas N primeiras.
 const [comissaoN, setComissaoN] = useState(0);
 // Plano da comissão calculado no servidor (inclui a retenção inicial da construtora — Tetto, 03/11).
 const [planoCom, setPlanoCom] = useState<Record<number, number> | null>(null);
 const [retencaoPct, setRetencaoPct] = useState<number | null>(null);
 const [proporcional, setProporcional] = useState(false);
 const [acordoTxt, setAcordoTxt] = useState('');
 const comissaoDa = (p: any) => (planoCom && planoCom[Number(p.numero)] != null ? planoCom[Number(p.numero)] : (comissaoN && Number(p.numero) > comissaoN ? 0 : comissaoParcela));
 // Recebimento parcial: parcela com o campo de valor aberto.
 const [parcial, setParcial] = useState<{ id: number; valor: string } | null>(null);
 // Comissão da parcela digitada (Gláucia 03/11): as outras dividem o que falta.
 const [editCom, setEditCom] = useState<{ id: number; valor: string } | null>(null);
 const [comManual, setComManual] = useState<Record<number, boolean>>({});
 const [comTotal, setComTotal] = useState(0);
 // Nota da venda (para o "como a venda" da nota por parcela — Gláucia 06/11).
 const [nfVenda, setNfVenda] = useState<string>('');
 const mudarNfParcela = async (pagamentoId: number, valor: string) => {
 setBusy(pagamentoId);
 try {
 await Api.vendaParcelaNf(vendaId, pagamentoId, valor === 'IMOBILIARIA' || valor === 'CORRETOR' ? valor : null);
 toast.success('Nota da parcela salva. O rateio da parcela foi refeito.');
 await load();
 onAlterou?.();
 } catch (err: any) {
 toast.error('Erro: ' + (err?.message || 'falha'));
 } finally {
 setBusy(null);
 }
 };
 const [gerandoNf, setGerandoNf] = useState<number | null>(null);
 const solicitarNf = async (pagamentoId: number) => {
 setGerandoNf(pagamentoId);
 try { await Api.vendaSolicitacaoNfAbrir(vendaId, pagamentoId); } catch (err: any) { toast.error(err?.message || 'Falha ao gerar a solicitação de nota.'); } finally { setGerandoNf(null); }
 };
 const trocarAbriuMao = async (valor: boolean) => {
 if (valor && !window.confirm('Confirmar que o corretor abriu mão da comissão? Ele não recebe nesta venda.')) return;
 setBusy(-1);
 try {
 await Api.vendaCorretorAbriuMao(vendaId, valor);
 toast.success(valor ? 'Corretor sem comissão nesta venda. A parte dele foi para o Grupo Pons.' : 'Comissão do corretor voltou ao cálculo normal.');
 await load();
 onAlterou?.();
 } catch (err: any) {
 toast.error(err?.message || 'Falha ao salvar.');
 } finally {
 setBusy(null);
 }
 };
 const marcarNfSolicitada = async (pagamentoId: number, solicitada: boolean) => {
 setBusy(pagamentoId);
 try {
 await Api.vendaNfSolicitada(vendaId, pagamentoId, solicitada);
 setParcelas((cur) => cur.map((x: any) => (x.id === pagamentoId ? { ...x, nfSolicitadaEm: solicitada ? new Date().toISOString() : null } : x)));
 onAlterou?.();
 } catch (err: any) {
 toast.error('Erro: ' + (err?.message || 'falha'));
 } finally {
 setBusy(null);
 }
 };
 const salvarComValor = async (pagamentoId: number, valor: number | null) => {
 setBusy(pagamentoId);
 try {
 await Api.vendaComissaoValor(vendaId, pagamentoId, valor);
 setEditCom(null);
 toast.success(valor == null ? 'Comissão da parcela voltou ao cálculo automático.' : 'Comissão da parcela salva. As outras parcelas mostram o que falta.');
 await load();
 onAlterou?.();
 } catch (err: any) {
 toast.error('Erro: ' + (err?.message || 'falha'));
 } finally {
 setBusy(null);
 }
 };
 const [busy, setBusy] = useState<number | null>(null);
 const [abriuMao, setAbriuMao] = useState(false); // corretor abriu mão da comissão (Gláucia 18/11)
 const [rateioMotor, setRateioMotor] = useState<any>(null); // vendas do sistema (sem planilha): rateio calculado
 // Arras faz parte da entrada mas não é parcela — entra como linha própria para
 // o plano de recebimento fechar com a entrada (pedido Marcelo 16/10).
 const [arras, setArras] = useState<{ valor: number; venc: string; pago: boolean; incluso: boolean } | null>(null);

 const load = async () => {
 try {
 const v = await Api.venda(vendaId);
 const pags = v?.pagamentos || [];
 setParcelas(pags);
 setAbriuMao(!!v?.corretorAbriuMao);
 // Divide pelo total de parcelas da venda, não pelas linhas gravadas: venda importada com a 4/4 faltando dividia por 3 (Gláucia 28/10).
 const nParcelas = Math.max(pags.length, ...pags.map((p: any) => Number(p.total) || 0));
 const nCom = Number(v?.comissaoParcelas) > 0 && Number(v?.comissaoParcelas) < nParcelas ? Number(v.comissaoParcelas) : 0;
 setComissaoN(nCom);
 const plano = v?.comissaoPlano?.parcelas;
 setPlanoCom(Array.isArray(plano) && plano.length ? Object.fromEntries(plano.map((x: any) => [Number(x.numero), Number(x.comissao) || 0])) : null);
 setComManual(Array.isArray(plano) ? Object.fromEntries(plano.filter((x: any) => x.manual).map((x: any) => [Number(x.numero), true])) : {});
 setComTotal(Number(v?.comissaoPlano?.total) || 0);
 setNfVenda(!v?.temNotaFiscal ? 'sem nota' : v?.nfEmitidaPor === 'CORRETOR' ? 'corretor + imob' : 'imobiliária');
 setRetencaoPct(Number(v?.retencaoInicialPctVgv) > 0 ? Number(v.retencaoInicialPctVgv) : null);
 setProporcional(!!v?.comissaoProporcional);
 setAcordoTxt(Number(v?.comissaoEntradaPct) > 0 ? `÷ ${String(v.comissaoEntradaPct).replace('.', ',')} × ${String(Number(v?.comissaoAcordoPct) > 0 ? v.comissaoAcordoPct : (v?.percentualComissao ?? 5)).replace('.', ',')}` : '');
 setComissaoParcela(nParcelas ? Math.round(((Number(v?.valorVenda) || 0) * ((v?.percentualComissao ?? 5) / 100) / (nCom || nParcelas)) * 100) / 100 : 0);
 const av = Number(v?.arrasValor) || 0;
 const venc = String(v?.arrasVencimento || '');
 // Venda antiga sem parcelas detalhadas: a entrada foi dividida igual e o arras
 // já está DENTRO das parcelas — aí a linha aparece só como informação.
 const somaParcelas = pags.reduce((s: number, p: any) => s + (Number(p.valor) || 0), 0);
 const incluso = av > 0 && Number(v?.entradaTotal) > 0 && Math.abs(somaParcelas - Number(v.entradaTotal)) < 1;
 setArras(av > 0 ? { valor: av, venc: /^\d{4}-\d{2}-\d{2}/.test(venc) ? venc.slice(0, 10).split('-').reverse().join('/') : (venc || '—'), pago: !!v?.arrasPagoEm, incluso } : null);
 if (rateioCompleto && !pags.some((p: any) => p.rateioPlanilha)) {
 try { setRateioMotor(await Api.rateioVenda(vendaId)); } catch { /* sem rateio calculável */ }
 }
 } catch { /* ignore */ }
 };
 useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [vendaId]);

 const mudarStatus = async (pagamentoId: number, status: string) => {
 setBusy(pagamentoId);
 try {
 await Api.vendaParcelaStatus(vendaId, pagamentoId, status);
 toast.success(status === 'PAGO' ? 'Pagamento confirmado.' : 'Parcela atualizada.');
 await load();
 onAlterou?.();
 } catch (err: any) {
 toast.error('Erro: ' + (err?.message || 'falha'));
 } finally {
 setBusy(null);
 }
 };

 const mudarComissao = async (pagamentoId: number, recebida: boolean, valor?: number) => {
 setBusy(pagamentoId);
 try {
 await Api.vendaComissaoRecebida(vendaId, pagamentoId, recebida, valor);
 setParcial(null);
 toast.success(recebida ? 'Comissão recebida registrada.' : 'Comissão voltou para a receber.');
 await load();
 onAlterou?.();
 } catch (err: any) {
 toast.error('Erro: ' + (err?.message || 'falha'));
 } finally {
 setBusy(null);
 }
 };

 const mudarArras = async (pago: boolean) => {
 setBusy(-1);
 try {
 await Api.vendaArras(vendaId, pago);
 toast.success(pago ? 'Arras confirmado.' : 'Confirmação do arras desfeita.');
 await load();
 onAlterou?.();
 } catch (err: any) {
 toast.error('Erro: ' + (err?.message || 'falha'));
 } finally {
 setBusy(null);
 }
 };

 if (parcelas.length === 0 && !rateioMotor && !arras) return null;
 const pagas = parcelas.filter((p) => p.status === 'PAGO');
 const arrasConta = !!arras && !arras.incluso;
 const totalEntrada = parcelas.reduce((s, p) => s + (p.valor || 0), 0) + (arrasConta ? arras!.valor : 0);
 const totalPago = pagas.reduce((s, p) => s + (p.valor || 0), 0) + (arrasConta && arras!.pago ? arras!.valor : 0);
 const nItens = parcelas.length + (arrasConta ? 1 : 0);
 // Parcelas do plano que não existem no sistema (venda importada com a 4/4 faltando — Gláucia 28/10)
 const totalPlano = Math.max(0, ...parcelas.map((p) => Number(p.total) || 0));
 const faltando = Array.from({ length: totalPlano }, (_, i) => i + 1).filter((n) => !parcelas.some((p) => Number(p.numero) === n));
 const nPagos = pagas.length + (arrasConta && arras!.pago ? 1 : 0);
 // Rateio da planilha por parcela — colunas que têm valor em pelo menos uma linha
 const rateios = parcelas.map((p) => { try { return p.rateioPlanilha ? JSON.parse(p.rateioPlanilha) : null; } catch { return null; } });
 const temPlanilha = rateios.some(Boolean);
 const colunas = Object.keys(RATEIO_LABELS).filter((c) => c === 'sitComissoes' || rateios.some((r) => r && r[c] !== undefined && r[c] !== null && r[c] !== ''));
 // Plano de recebimento mostra o valor CHEIO com centavos (R$ 14.000,00) — não
 // a versão "14K" abreviada, que esconde os centavos e parece arredondamento.
 const moeda = (v: any) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
 return (
 <div style={{ margin: '16px 0', padding: '14px 16px', background: 'var(--bg-card-hover)', borderRadius: 10 }}>
 <div className="flex-between" style={{ alignItems: 'baseline', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
 <div className="uppercase-tag">Parcelas / plano de recebimento</div>
 <div className="text-xs text-secondary">
 {nPagos}/{nItens} pagas · {moeda(totalPago)} de {moeda(totalEntrada)}{arrasConta ? ' (com arras)' : ''}
 </div>
 </div>
 {podeConfirmar && comTotal > 0 && (() => {
 // Total da comissão da venda × o que já entrou (Gláucia 03/11).
 const recebido = parcelas.filter((p) => p.comissaoRecebidaEm).reduce((s, p) => s + (p.comissaoRecebidaValor != null ? Number(p.comissaoRecebidaValor) : comissaoDa(p)), 0);
 return (
 <div className="text-xs" style={{ marginBottom: 8 }}>
 Comissão da venda: <strong>{moeda(comTotal)}</strong> · recebida: <strong>{moeda(recebido)}</strong> · falta: <strong>{moeda(Math.max(0, comTotal - recebido))}</strong>
 </div>
 );
 })()}
 {podeConfirmar && (comissaoParcela > 0 || !!retencaoPct || proporcional) && (
 <div className="text-xs text-secondary" style={{ marginBottom: 8 }}>
 Confirmar = o cliente pagou a parcela à construtora. Comissão = o que a imobiliária recebe nessa parcela{retencaoPct ? ` (a construtora fica primeiro com ${String(retencaoPct).replace('.', ',')}% do VGV; depois a comissão entra até completar)` : proporcional ? (acordoTxt ? ` (regra da construtora: parcela ${acordoTxt})` : ' (proporcional ao valor de cada parcela, regra da construtora)') : ` (${moeda(comissaoParcela)}${comissaoN ? `, nas ${comissaoN} primeiras parcelas` : ''})`}; o rateio é feito sobre ela. Se a construtora pagou só uma parte, use Recebida em parte.
 </div>
 )}
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 6 }}>
 {arras && (
 <div className="flex-between" style={{ alignItems: 'center', gap: 8, padding: '5px 10px', background: 'var(--bg-card)', borderRadius: 8, minWidth: 0, boxShadow: 'inset 3px 0 0 var(--pons-blue)' }}>
 <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title="Arras (sinal) — faz parte da entrada">
 <strong>Arras</strong> · {moeda(arras.valor)} · {arras.venc}{arras.incluso ? ' · já dentro das parcelas' : ''}
 </div>
 <div className="flex gap-2" style={{ alignItems: 'center', flexShrink: 0 }}>
 {(!podeConfirmar || arras.pago) && <span className={`badge badge--${arras.pago ? 'signed' : 'analysis'}`} style={{ fontSize: 10 }}>{arras.pago ? 'Pago' : 'Aberto'}</span>}
 {podeConfirmar && !arras.pago && (
 <button className="btn btn--secondary btn--sm" style={{ padding: '3px 10px' }} disabled={busy === -1} onClick={() => mudarArras(true)}>
 {busy === -1 ? '…' : 'Confirmar'}
 </button>
 )}
 {podeConfirmar && arras.pago && (
 <button className="btn btn--ghost btn--sm" style={{ padding: '3px 8px' }} disabled={busy === -1} onClick={() => mudarArras(false)} title="Desfazer">
 Desfazer
 </button>
 )}
 </div>
 </div>
 )}
 {parcelas.map((p) => {
 const [k, lbl] = PARCELA_BADGE[p.status] || ['neutral', p.status];
 const venc = p.vencimento ? formatDate(p.vencimento) : '—'; // dia gravado à meia-noite UTC não volta 1 dia (Paulo via 27/02 no lugar de 28/02)
 return (
 <div key={p.id} style={{ padding: '5px 10px', background: 'var(--bg-card)', borderRadius: 8, minWidth: 0 }}>
 <div className="flex-between" style={{ alignItems: 'center', gap: 8, minWidth: 0 }}>
 <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
 <strong>{p.numero}/{p.total}</strong> · {moeda(p.valor)} · {venc}
 </div>
 <div className="flex gap-2" style={{ alignItems: 'center', flexShrink: 0 }}>
 {(!podeConfirmar || p.status === 'PAGO' || parcelaVencida(p)) && <span className={`badge badge--${parcelaVencida(p) ? 'cancelled' : k}`} style={{ fontSize: 10 }}>{parcelaVencida(p) ? 'Vencida' : lbl}</span>}
 {podeConfirmar && p.status !== 'PAGO' && (
 <button className="btn btn--secondary btn--sm" style={{ padding: '3px 10px' }} disabled={busy === p.id} onClick={() => mudarStatus(p.id, 'PAGO')}>
 {busy === p.id ? '…' : 'Confirmar'}
 </button>
 )}
 {podeConfirmar && p.status === 'PAGO' && (
 <button className="btn btn--ghost btn--sm" style={{ padding: '3px 8px' }} disabled={busy === p.id} onClick={() => mudarStatus(p.id, 'ABERTO')} title="Desfazer">
 Desfazer
 </button>
 )}
 </div>
 </div>
 {/* Editar aparece também na parcela zerada pela regra da construtora (Gláucia 18/12, 2701 em 18x). */}
 {podeConfirmar && (
 <div style={{ marginTop: 4, paddingTop: 4, borderTop: '1px dashed var(--border-light)' }}>
 <div className="flex-between" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
 <div className="text-xs text-secondary" style={{ minWidth: 0 }}>
 Comissão: <strong>{moeda(comissaoDa(p))}</strong>{comManual[Number(p.numero)] ? ' (digitada)' : ''}
 {' '}<button type="button" className="btn btn--ghost btn--sm" style={{ padding: '0 6px', fontSize: 12 }} disabled={busy === p.id} onClick={() => setEditCom(editCom?.id === p.id ? null : { id: p.id, valor: formatMoedaBR(comissaoDa(p)) })}>Editar</button>
 {!p.rateioPlanilha && (
 <> · Nota:{' '}
 <select className="field__select" style={{ display: 'inline-block', width: 'auto', padding: '1px 6px', fontSize: 12, height: 'auto' }} disabled={busy === p.id} value={p.nfEmitidaPor || ''} onChange={(e) => mudarNfParcela(p.id, e.target.value)} title="Quem emite a nota desta parcela">
 <option value="">como a venda ({nfVenda || '…'})</option>
 <option value="IMOBILIARIA">imobiliária</option>
 <option value="CORRETOR">corretor + imob</option>
 </select>
 </>
 )}
 {p.comissaoRecebidaEm && p.comissaoRecebidaValor != null && Number(p.comissaoRecebidaValor) < comissaoDa(p) - 0.005 ? <> · recebido {moeda(p.comissaoRecebidaValor)}, falta {moeda(comissaoDa(p) - Number(p.comissaoRecebidaValor))}</> : null}
 </div>
 <div className="flex gap-2" style={{ alignItems: 'center', flexShrink: 0 }}>
 {p.comissaoRecebidaEm ? (
 <>
 <span className="badge badge--signed" style={{ fontSize: 10 }}>{p.comissaoRecebidaValor != null && Number(p.comissaoRecebidaValor) < comissaoDa(p) - 0.005 ? 'Parcial' : 'Recebida'}</span>
 <button className="btn btn--ghost btn--sm" style={{ padding: '3px 8px' }} disabled={busy === p.id} onClick={() => mudarComissao(p.id, false)} title="Desfazer">Desfazer</button>
 </>
 ) : (
 <>
 <button className="btn btn--ghost btn--sm" style={{ padding: '3px 8px' }} disabled={busy === p.id} onClick={() => setParcial(parcial?.id === p.id ? null : { id: p.id, valor: '' })}>Recebida em parte</button>
 <button className="btn btn--secondary btn--sm" style={{ padding: '3px 10px' }} disabled={busy === p.id} onClick={() => mudarComissao(p.id, true)}>Comissão recebida</button>
 </>
 )}
 </div>
 </div>
 {editCom?.id === p.id && (
 <div className="flex gap-2" style={{ alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
 <input className="field__input" inputMode="numeric" placeholder="Comissão desta parcela (R$)" style={{ maxWidth: 200, fontSize: 16 }} value={editCom?.valor ?? ''} onChange={(e) => setEditCom({ id: p.id, valor: maskMoedaBR(e.target.value) })} />
 <button className="btn btn--primary btn--sm" disabled={busy === p.id || !editCom?.valor} onClick={() => salvarComValor(p.id, parseMoedaBR(editCom?.valor ?? ''))}>Salvar</button>
 {comManual[Number(p.numero)] && <button className="btn btn--ghost btn--sm" disabled={busy === p.id} onClick={() => salvarComValor(p.id, null)}>Voltar ao automático</button>}
 <button className="btn btn--ghost btn--sm" onClick={() => setEditCom(null)}>Cancelar</button>
 <div className="field__hint" style={{ flexBasis: '100%' }}>As parcelas sem valor digitado dividem o que falta para completar a comissão da venda.</div>
 </div>
 )}
 {parcial?.id === p.id && (
 <div className="flex gap-2" style={{ alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
 <input className="field__input" inputMode="numeric" placeholder="Valor recebido (R$)" style={{ maxWidth: 180, fontSize: 16 }} value={parcial?.valor ?? ""} onChange={(e) => setParcial({ id: p.id, valor: maskMoedaBR(e.target.value) })} />
 <button className="btn btn--primary btn--sm" disabled={busy === p.id || !(parseMoedaBR(parcial?.valor ?? "") > 0)} onClick={() => mudarComissao(p.id, true, parseMoedaBR(parcial?.valor ?? ""))}>Registrar</button>
 <button className="btn btn--ghost btn--sm" onClick={() => setParcial(null)}>Cancelar</button>
 </div>
 )}
 </div>
 )}
 </div>
 );
 })}
 {faltando.map((n) => (
 <div key={`faltando-${n}`} style={{ padding: '5px 10px', background: 'var(--bg-card)', borderRadius: 8, minWidth: 0, border: '1px dashed var(--color-warning-fg, #d97706)' }}>
 <div style={{ fontSize: 13 }}><strong>{n}/{totalPlano}</strong> · não lançada no sistema</div>
 <div className="text-xs text-secondary">Inclua o valor e a data em Editar negociação; as parcelas pagas continuam pagas.</div>
 </div>
 ))}
 </div>

 {/* Comissão do corretor por parcela — mesmo formato das parcelas de pagamento */}
 {temPlanilha && (
 <div style={{ marginTop: 14 }}>
 <div className="uppercase-tag" style={{ marginBottom: 8 }}>Comissão do corretor (por parcela)</div>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 6 }}>
 {parcelas.map((p, i) => {
 const r = rateios[i];
 const valorCorretor = r && typeof r.corretor === 'number' ? r.corretor : null;
 if (valorCorretor === null) return null;
 // Situação da comissão nesta parcela (não do cliente): os botões daqui mudavam o pagamento do cliente
 // à construtora e a corretora via "pago" (Gláucia 28/10). Confirmar/Comissão recebida ficam no plano acima.
 const sit: [string, string] = p.comissaoRecebidaEm ? ['signed', 'Comissão recebida'] : p.status === 'PAGO' ? ['analysis', 'Cliente pagou'] : parcelaVencida(p) ? ['cancelled', 'Vencida'] : ['neutral', 'A receber'];
 const venc = p.vencimento ? formatDate(p.vencimento) : '—'; // dia gravado à meia-noite UTC não volta 1 dia (Paulo via 27/02 no lugar de 28/02)
 return (
 <div key={p.id} className="flex-between" style={{ alignItems: 'center', gap: 8, padding: '5px 10px', background: 'var(--bg-card)', borderRadius: 8, minWidth: 0 }}>
 <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
 <strong>{p.numero}/{p.total}</strong> · {valorCorretor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} · {venc}
 </div>
 <span className={`badge badge--${sit[0]}`} style={{ fontSize: 10, flexShrink: 0 }}>{sit[1]}</span>
 </div>
 );
 })}
 </div>
 </div>
 )}

 {/* Rateio da venda — totais somados das parcelas, no formato do resumo */}
 {temPlanilha && (() => {
 const somas: Record<string, number> = {};
 rateios.forEach((r) => {
 if (!r) return;
 Object.keys(RATEIO_LABELS).forEach((c) => {
 if (typeof r[c] === 'number') somas[c] = (somas[c] || 0) + r[c];
 });
 });
 const campos = Object.keys(RATEIO_LABELS).filter((c) => c !== 'sitComissoes' && c !== 'ctrAssinado' && somas[c] !== undefined && somas[c] > 0);
 if (campos.length === 0) return null;
 return (
 <div style={{ marginTop: 14 }}>
 <div className="uppercase-tag" style={{ marginBottom: 8 }}>Rateio da comissão (total da venda)</div>
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '10px 16px' }}>
 {campos.map((c) => (
 <div key={c}>
 <div className="text-xs text-secondary">{RATEIO_LABELS[c]}</div>
 <strong>{somas[c].toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>
 </div>
 ))}
 </div>
 </div>
 );
 })()}

 {/* Vendas criadas pelo sistema: rateio do motor Pons — TOTAL da venda (todas as parcelas) + regra de cada fatia */}
 {!temPlanilha && rateioMotor && (() => {
 const linhas = linhasRateio(rateioMotor);
 if (!linhas.length) return null;
 const nParc = Array.isArray(rateioMotor.parcelas) ? rateioMotor.parcelas.length : 1;
 return (
 <div style={{ marginTop: 14 }}>
 <div className="uppercase-tag" style={{ marginBottom: 8 }}>Rateio da comissão</div>
 {podeConfirmar && (
 <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 10, cursor: 'pointer' }}>
 <input type="checkbox" style={{ width: 18, height: 18 }} checked={abriuMao} disabled={busy === -1} onChange={(e) => trocarAbriuMao(e.target.checked)} />
 Corretor abriu mão da comissão
 </label>
 )}
 {!podeConfirmar && abriuMao && <div className="text-xs text-secondary" style={{ marginBottom: 8 }}>O corretor abriu mão da comissão nesta venda.</div>}
 {abriuMao && rateioMotor.corretorAbriuMao && (() => {
 const a = rateioMotor.corretorAbriuMao;
 const br = (n: number) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
 const pct = (n: number) => (Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
 return (
 <div style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 10, padding: '10px 12px', marginBottom: 12, fontSize: 13 }}>
 <div style={{ fontWeight: 600, marginBottom: 4 }}>Valor que o corretor deixa de receber: {br(a.deixaDeReceber)}</div>
 <div className="text-xs text-secondary">
 Comissão cheia {br(a.comissaoCheia)} ({pct(a.percentualCheio)}%) − nota fiscal {br(a.valorNF)} = {br(a.baseLiquida)} × {pct(a.splitCorretorPct)}% do corretor = {br(a.parteCorretor)}{a.descontoMarketing > 0 ? ` − marketing ${br(a.descontoMarketing)}` : ''} = {br(a.deixaDeReceber)}.
 </div>
 {a.recebido != null && <div className="text-xs text-secondary" style={{ marginTop: 4 }}>
 Esse valor é desconto ao comprador no contrato: a construtora paga ao Grupo Pons {br(a.recebido)} (comissão cheia − {br(a.deixaDeReceber)}). Lance como comissão da venda o valor que a construtora paga; a divisão abaixo sai sobre a comissão cheia.
 </div>}
 </div>
 );
 })()}
 <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '10px 16px' }}>
 {linhas.map((b) => (
 <div key={b.papel}>
 <div className="text-xs text-secondary">{b.nome}</div>
 <strong>{b.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>
 {b.regra && <div className="text-xs text-secondary">{b.regra}</div>}
 {b.pctComissao != null && <div className="text-xs text-secondary">{b.pctComissao.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% da comissão</div>}
 </div>
 ))}
 </div>
 {nParc > 1 && (
 <div className="text-xs text-secondary" style={{ marginTop: 6 }}>
 Comissão parcelada em {nParc}x — valores somados de todas as parcelas; a taxa de marketing entra só na 1ª.
 </div>
 )}
 {nParc >= 1 && (() => {
 // Rateio POR PARCELA (Gláucia 30/10): quanto cada um recebe em cada parcela da comissão.
 // Comissão em parcela única (Gláucia 18/11, Kansas City 901): o motor devolve o rateio
 // direto, sem lista de parcelas; vira uma linha 1/1 para a tabela e a marca de NF.
 const ps: any[] = Array.isArray(rateioMotor.parcelas) ? rateioMotor.parcelas : [{ numero: 1, ...rateioMotor }];
 // Colunas na ordem dos descontos (Gláucia 06/11): parte do corretor (líquido, nota, marketing,
 // tráfego) e parte da imobiliária (total sem a nota, nota, gestor, direção, tráfego, Grupo Pons).
 const n2 = (v: any) => Number(v) || 0;
 const nfInfo = (p: any) => {
 const nf = n2(p.valorNF);
 const soImob = nf > 0 && Math.abs(n2(p.baseLiquida) + n2(p.valorIndicacao) - n2(p.valorComissaoBruta)) < 0.01; // corretor emite a própria nota
 const doCorretor = soImob ? 0 : nf * (n2(p.splitCorretorPct) / 100);
 return { doCorretor, daImob: nf - doCorretor };
 };
 const cols: { k: string; nome: string; grupo: 'C' | 'I' | 'T'; forte?: boolean; v: (p: any) => number }[] = [
 { k: 'cor', nome: 'Corretor titular', grupo: 'C', forte: true, v: (p) => n2(p.corretor?.valorLiquido) },
 { k: 'cnf', nome: 'Nota fiscal (imposto)', grupo: 'C', v: (p) => nfInfo(p).doCorretor },
 { k: 'mkt', nome: 'Marketing (R$ 199)', grupo: 'C', v: (p) => n2(p.corretor?.descontoMarketing) },
 { k: 'ctr', nome: 'Gestor de tráfego', grupo: 'C', v: (p) => n2(p.corretor?.descontoCampanha) + n2(p.corretor?.descontoLazaro) },
 { k: 'imo', nome: 'Total imobiliária', grupo: 'I', forte: true, v: (p) => n2(p.valorComissaoBruta) - (n2(p.corretor?.valorLiquido) + nfInfo(p).doCorretor + n2(p.corretor?.descontoMarketing) + n2(p.corretor?.descontoCampanha) + n2(p.corretor?.descontoLazaro) - n2(p.corretor?.extraIndicacoes) + n2(p.valorIndicacao)) },
 { k: 'inf', nome: 'Nota fiscal (imposto)', grupo: 'I', v: (p) => nfInfo(p).daImob },
 { k: 'ges', nome: 'Gestor', grupo: 'I', v: (p) => n2(p.imobiliaria?.descontoGestor) },
 { k: 'dir', nome: 'Direção Adm/Financeira', grupo: 'I', v: (p) => n2(p.imobiliaria?.descontoDirecao) },
 { k: 'itr', nome: 'Gestor de tráfego', grupo: 'I', v: (p) => n2(p.imobiliaria?.descontoCampanha) + n2(p.imobiliaria?.descontoLazaro) },
 { k: 'cas', nome: 'Grupo Pons (Imobiliária)', grupo: 'I', forte: true, v: (p) => n2((p.beneficiarios || []).find((b: any) => b.papel === 'CASA')?.valor ?? p.imobiliaria?.valorLiquido) },
 // Total do gestor de tráfego = parte do corretor + parte da imobiliária (Gláucia 11/11).
 { k: 'tgt', nome: 'Total gestor de tráfego', grupo: 'T' as any, forte: true, v: (p) => n2(p.corretor?.descontoCampanha) + n2(p.corretor?.descontoLazaro) + n2(p.imobiliaria?.descontoCampanha) + n2(p.imobiliaria?.descontoLazaro) },
 // Indicação (Gláucia 12/11): só aparece quando a venda tem.
 ...(ps.some((p: any) => n2(p.valorIndicacao) > 0) ? [{ k: 'ind', nome: 'Indicação', grupo: 'T' as any, forte: true, v: (p: any) => n2(p.valorIndicacao) }] : []),
 ];
 const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
 const divisa = { borderLeft: '2px solid var(--border, #ddd)' };
 return (
 <div style={{ marginTop: 12, overflowX: 'auto' }}>
 <div className="uppercase-tag" style={{ marginBottom: 6 }}>Rateio por parcela</div>
 <table className="table tabela-compacta" style={{ fontSize: 12, minWidth: 1100 }}>
 <thead>
 <tr>
 <th colSpan={podeConfirmar ? 3 : 2}></th>
 <th colSpan={4} style={{ textAlign: 'center', ...divisa }}>Parte do corretor</th>
 <th colSpan={6} style={{ textAlign: 'center', ...divisa }}>Parte da imobiliária</th>
 <th style={{ textAlign: 'center', ...divisa }}>Total</th>
 </tr>
 <tr>{podeConfirmar && <th title="Solicitação de nota fiscal já feita">NF</th>}<th>Parcela</th><th className="numeric">Comissão</th>{cols.map((c) => <th key={c.k} className="numeric" style={c.k === 'cor' || c.k === 'imo' || c.k === 'tgt' ? divisa : undefined}>{c.nome}</th>)}</tr>
 </thead>
 <tbody>
 {ps.map((p: any, i: number) => (
 <tr key={i}>
 {(() => {
 const pg = parcelas.find((x: any) => Number(x.numero) === Number(p.numero ?? i + 1));
 const temCom = !!pg && n2(p.valorComissaoBruta) > 0;
 const quando = pg?.nfSolicitadaEm ? new Date(pg.nfSolicitadaEm).toLocaleDateString('pt-BR') : '';
 return (
 <>
 {podeConfirmar && <td>{temCom && <input type="checkbox" style={{ width: 18, height: 18, cursor: 'pointer' }} checked={!!pg.nfSolicitadaEm} disabled={busy === pg.id} title={pg.nfSolicitadaEm ? `Nota solicitada em ${quando}` : 'Marcar: nota fiscal desta parcela já solicitada'} onChange={(e) => marcarNfSolicitada(pg.id, e.target.checked)} />}</td>}
 <td>{podeConfirmar && temCom
 ? <button type="button" className="btn btn--ghost btn--sm" style={{ padding: '0 4px', fontSize: 12, textDecoration: 'underline' }} disabled={gerandoNf === pg.id} title="Abrir a solicitação de nota fiscal (PDF)" onClick={() => solicitarNf(pg.id)}>{gerandoNf === pg.id ? '…' : `${i + 1}/${ps.length}`}</button>
 : `${i + 1}/${ps.length}`}
 {quando && <div className="text-xs text-secondary" style={{ whiteSpace: 'nowrap' }}>NF {quando}</div>}
 </td>
 </>
 );
 })()}
 <td className="numeric">{brl(n2(p.valorComissaoBruta))}</td>
 {cols.map((c) => <td key={c.k} className="numeric" style={{ ...(c.forte ? { fontWeight: 600 } : {}), ...(c.k === 'cor' || c.k === 'imo' || c.k === 'tgt' ? divisa : {}) }}>{brl(Math.round(c.v(p) * 100) / 100)}</td>)}
 </tr>
 ))}
 </tbody>
 </table>
 </div>
 );
 })()}
 </div>
 );
 })()}
 </div>
 );
}

function Shell({ children, onNew }: { children: React.ReactNode; onNew?: () => void }) {
 return (
 <>
 <Topbar
 title="Vendas"
 right={<button className="btn btn--primary btn--sm" onClick={onNew}>+ Nova Venda</button>}
 />
 <div className="main__content">
 <PageHeader breadcrumb="Comercial · Vendas" title="Vendas" />
 {children}
 </div>
 </>
 );
}
