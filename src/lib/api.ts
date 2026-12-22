import { Capacitor } from '@capacitor/core';
import { Auth } from './auth';

// API base. Default = chama Railway DIRETO (sem passar por Vercel rewrite que
// adiciona 1-12s de overhead inconsistente). Em dev local o proxy do Vite
// (vite.config.ts) cuida do /api → :3030 quando rodando em localhost.
//
// Override via env: VITE_API_BASE_URL pra apontar pra outro backend.
const PROD_API = 'https://pons-api.vai-sistema.com';
const envBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
const isLocalDev =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const BASE = envBase
  ? `${envBase}/api`
  : isLocalDev
    ? '/api'         // dev: Vite proxy /api → :3030
    : `${PROD_API}/api`; // prod: direto no servidor da VAI (skip Vercel rewrite)

// Recursos que o servidor publicado já aceita (/api/version.recursos). Serve para
// o front só mostrar uma opção nova depois que o servidor dela estiver no ar.
let recursosServidor: Promise<string[]> | null = null;
export function recursosDoServidor(): Promise<string[]> {
  recursosServidor ??= fetch(`${BASE}/version`).then((r) => r.json()).then((j) => (Array.isArray(j?.recursos) ? j.recursos : [])).catch(() => { recursosServidor = null; return []; });
  return recursosServidor;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface RequestOptions {
  method?: Method;
  body?: unknown;
  auth?: boolean;
}

export class ApiError extends Error {
  status: number;
  details: unknown;
  constructor(message: string, status: number, details: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const qs = (params: Record<string, unknown> = {}) => {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== ''),
  ) as Record<string, string>;
  const s = new URLSearchParams(clean).toString();
  return s ? '?' + s : '';
};

// Traduz os códigos de erro do backend em mensagens claras pro usuário — sem
// expor rota, status HTTP ou detalhe técnico. Código não mapeado cai no fallback
// por status (também sem número). Cobre TODAS as respostas de erro da API num só ponto.
const ERROS: Record<string, string> = {
  // Validação / entrada
  invalid_input: 'Confira os campos — há informação obrigatória faltando ou inválida.',
  // Envio manual de notificação
  push_desligado: 'O envio manual de notificação está desligado no catálogo de push — o CEO precisa ligar em Configurações de notificação.',
  push_sem_catalogo: 'O evento de envio manual ainda não está no catálogo de push do servidor. Avise a VAI.',
  sem_destinatarios: 'Nenhum destinatário elegível — confira a seleção.',
  usuarios_vazio: 'Selecione pelo menos um usuário.',
  papeis_vazio: 'Selecione pelo menos um papel.',
  invalid_id: 'Registro inválido.',
  id_invalido: 'Registro inválido.',
  nome_obrigatorio: 'Informe o nome.',
  url_obrigatoria: 'Informe a URL.',
  texto_vazio: 'Escreva uma mensagem antes de enviar.',
  token_vazio: 'Informe o token.',
  status_invalido: 'Status inválido para essa operação.',
  tipo_invalido: 'Tipo de arquivo não suportado.',
  invalid_json: 'Não foi possível ler os dados enviados.',
  template_required: 'Selecione um template.',
  telefone_e_template_obrigatorios: 'Informe o telefone e o template.',
  confirm_required: 'Confirme a ação para continuar.',
  rateio_invalido: 'A soma do rateio precisa fechar 100%.',
  // Não encontrado
  not_found: 'Não encontramos esse registro.',
  nao_encontrado: 'Não encontramos esse registro.',
  lead_nao_encontrado: 'Lead não encontrado.',
  corretor_nao_encontrado: 'Corretor não encontrado.',
  sem_corretor: 'Corretor não encontrado.',
  user_not_found: 'Usuário não encontrado.',
  unidade_not_found: 'Filial não encontrada.',
  empreendimento_not_found: 'Empreendimento não encontrado.',
  venda_not_found: 'Venda não encontrada.',
  foto_not_found: 'Imagem não encontrada.',
  bm_nao_encontrada: 'Business Manager não encontrada.',
  cnpj_nao_encontrado: 'CNPJ não encontrado.',
  // Permissão / sessão
  forbidden: 'Você não tem permissão para isso.',
  sem_permissao: 'Você não tem permissão para isso.',
  unauthorized: 'Sessão expirada — entre de novo.',
  token_invalido: 'Sessão inválida — entre de novo.',
  credenciais_invalidas: 'E-mail ou senha incorretos.',
  somente_ceo_ou_diretor_configura_integracoes: 'Só o CEO ou um diretor pode configurar integrações.',
  // Conflito / vínculos
  ja_existe: 'Já existe um registro com esses dados.',
  unidade_ja_cadastrada: 'Essa filial já está cadastrada.',
  codigo_duplicado: 'Já existe um registro com esse código.',
  tem_vendas: 'Não dá para excluir: há vendas vinculadas.',
  tem_leads: 'Não dá para excluir: há leads vinculados.',
  // Arquivo / upload
  upload_failed: 'Não foi possível enviar o arquivo. Tente de novo.',
  delete_failed: 'Não foi possível excluir. Tente de novo.',
  no_file: 'Selecione um arquivo.',
  sem_arquivo: 'Selecione um arquivo.',
  no_files: 'Selecione ao menos um arquivo.',
  r2_nao_configurado: 'O envio de arquivos está indisponível no momento.',
  // Integrações
  whatsapp_nao_configurado: 'O WhatsApp ainda não está configurado. Fale com o administrador.',
  vai_nao_configurado: 'A integração de mensagens não está configurada.',
  meta_app_nao_configurado: 'A integração com a Meta não está configurada.',
  app_secret_nao_configurado: 'A integração com a Meta não está configurada.',
  verify_token_nao_configurado: 'A integração com a Meta não está configurada.',
  webhook_secret_nao_configurado: 'A integração não está configurada.',
  consulta_indisponivel: 'Consulta indisponível no momento. Tente mais tarde.',
  // Fluxos
  sem_leads: 'Nenhum lead disponível para essa ação.',
  network_error: 'Sem conexão. Verifique a internet e tente de novo.',
};

// Mensagem clara a partir do corpo de erro do backend, sem vazar código/status/rota.
function mensagemDeErro(status: number, details: { error?: string; message?: string }): string {
  const statusFallback =
    status === 403 ? 'Você não tem permissão para acessar isso.' :
    status === 404 ? 'Não encontramos o que você procurava.' :
    status === 401 ? 'Sessão expirada — entre de novo.' :
    status >= 500 ? 'Tivemos um problema no servidor. Tente de novo em instantes.' :
    'Não foi possível completar a ação. Tente novamente.';
  const code = details?.error || '';
  // Ordem: código mapeado > mensagem amigável do backend (já sanitizada em prod) > fallback por status.
  return ERROS[code] || details?.message || statusFallback;
}

// Encerra a sessão expirada uma única vez: limpa credenciais, guarda um aviso
// amigável pro Login mostrar e redireciona. Guard evita múltiplos redirects
// quando várias chamadas estouram 401 ao mesmo tempo.
let encerrandoSessao = false;
function encerrarSessaoExpirada() {
  if (encerrandoSessao) return;
  encerrandoSessao = true;
  try { Auth.clear(); } catch { /* storage indisponível */ }
  try { sessionStorage.setItem('auth.aviso', 'Sua sessão expirou. Entre novamente para continuar.'); } catch { /* noop */ }
  // replace (não href): não deixa "voltar" pra tela quebrada; força reload do app.
  try { window.location.replace('/login'); } catch { window.location.href = '/login'; }
}

// True quando o erro é de sessão expirada (401 já tratado com redirect) — os
// catches das telas usam isto pra NÃO mostrar mensagem de erro genérica.
export function isSessaoExpirada(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401
    && !!(err.details as { sessionExpired?: boolean } | null)?.sessionExpired;
}

async function request<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true } = opts;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const tokenUsado = auth ? Auth.token : null;
  if (tokenUsado) headers.Authorization = `Bearer ${tokenUsado}`;

  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiError(ERROS.network_error, 0, err);
  }

  // Sessão deslizante: o servidor manda um token novo (X-Renew-Token) quando o
  // atual tem mais de 1 dia. Gravamos e seguimos — a pessoa nunca é deslogada
  // enquanto usa o app (antes: 7 dias fixos e cair no login toda semana).
  const renovado = res.headers.get('x-renew-token');
  if (renovado && tokenUsado && tokenUsado === Auth.token && Auth.user) {
    try { Auth.set(renovado, Auth.user); } catch { /* storage indisponível: fica o token atual */ }
  }

  if (res.status === 401) {
    // Na tela de login um 401 é credencial errada — repassa o código cru pro
    // Login.tsx traduzir, sem derrubar/redirecionar. Fora dela, 401 = sessão expirada.
    if (window.location.pathname.startsWith('/login')) {
      const details = await res.json().catch(() => ({}));
      throw new ApiError(details.error || 'credenciais_invalidas', 401, details);
    }
    // Sessão expirada em qualquer outra tela: desloga e manda pro login com aviso
    // claro — SEM deixar o erro genérico ("Falha ao liberar…") pipocar na tela.
    // Guard: várias chamadas podem estourar 401 juntas; só a 1ª redireciona.
    // Resposta atrasada de um token já trocado (renovado ou login novo) não derruba
    // a sessão atual.
    if (!tokenUsado || tokenUsado === Auth.token) encerrarSessaoExpirada();
    // Erro marcado como sessão expirada — os catches das telas checam isso e
    // ignoram (não mostram "erro aleatório"); quem não checar, a navegação some.
    throw new ApiError('sessao_expirada', 401, { sessionExpired: true });
  }

  if (!res.ok) {
    const details = await res.json().catch(() => ({}));
    // Mensagem clara e concreta, sem expor código de erro, status HTTP nem rota.
    throw new ApiError(mensagemDeErro(res.status, details), res.status, details);
  }

  if (res.status === 204) return null as T;
  return (await res.json()) as T;
}

export const Api = {
  // Auth
  login: (email: string, password: string) =>
    request<{ token: string; user: import('./auth').User }>('/auth/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    }),
  me: () => request<{ user: import('./auth').User }>('/auth/me'),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  verifyPassword: (password: string) =>
    request<{ ok: boolean }>('/auth/verify-password', { method: 'POST', body: { password } }),

  // Warmup (acorda Neon)
  warmup: () => request<{ ok: boolean; ms: number }>('/warmup', { auth: false }),

  // LP pública de nova contratação → cria login já em onboarding.
  novaContratacao: (data: any) =>
    request<{ ok: boolean; token: string; user: import('./auth').User }>('/contratacao', { method: 'POST', body: data, auth: false }),

  // Solicitação de acesso pública (site) → cria conta inativa até aprovação.
  solicitarAcesso: (data: { nome: string; email: string; senha: string; telefone?: string }) =>
    request<{ ok: boolean; message: string }>('/solicitar-acesso', { method: 'POST', body: data, auth: false }),

  // "Criar conta" do login → CORRETOR já aprovado, loga direto (conta marcada como teste).
  esqueciSenha: (email: string) => request<any>('/auth/esqueci-senha', { method: 'POST', body: { email }, auth: false }),
  contaPorTelefone: (telefone: string) => request<any>('/auth/conta-por-telefone', { method: 'POST', body: { telefone }, auth: false }),
  esqueciSenhaWhats: (telefone: string) => request<any>('/auth/esqueci-senha-whats', { method: 'POST', body: { telefone }, auth: false }),
  redefinirSenhaCodigo: (telefone: string, codigo: string, password: string) =>
    request<any>('/auth/redefinir-senha-codigo', { method: 'POST', body: { telefone, codigo, password }, auth: false }),
  redefinirSenha: (token: string, password: string) => request<any>('/auth/redefinir-senha', { method: 'POST', body: { token, password }, auth: false }),
  registrar: (data: { name: string; email: string; password: string; phone?: string; equipeId?: number | null }) =>
    request<{ token: string; user: import('./auth').User }>('/auth/registrar', { method: 'POST', body: data, auth: false }),
  // Lista pública de equipes pro dropdown do "Criar conta"
  equipesPublicas: () =>
    request<{ equipes: Array<{ id: number; nome: string }> }>('/auth/equipes-publicas', { auth: false }),

  // Push nativa: registra o device token do aparelho + dispara push de teste.
  registerDevice: (token: string, platform: 'ios' | 'android') =>
    request<{ id: number; platform: string }>('/notifications/device-token', { method: 'POST', body: { token, platform } }),
  pushTest: () => request<{ ok: boolean; devicesRegistrados: number }>('/notifications/test', { method: 'POST' }),
  // Gestão dispara um push de teste pro aparelho de UM corretor (clicar no corretor → testar pra ele).
  pushTestCorretor: (corretorId: number) =>
    request<{ ok: boolean; corretor: string | null; devicesRegistrados: number }>(`/notifications/test-corretor/${corretorId}`, { method: 'POST' }),
  // Reporta ao backend o resultado do registro de push (sucesso/erro/permissão negada).
  // Torna visível quem está SEM push, em vez de falhar em silêncio.
  pushLog: (payload: { ok: boolean; platform?: 'ios' | 'android'; error?: string; appVersion?: string }) =>
    request<{ ok: boolean }>('/notifications/push-log', { method: 'POST', body: payload }),
  // Envio manual de notificação (diretoria/marketing): escolher destinatários e mandar.
  notificacaoDestinatarios: () =>
    request<Array<{ id: number; name: string; role: string; unidade: string | null; plataformas: string[] }>>('/notifications/destinatarios'),
  notificacaoEnviar: (payload: { titulo: string; texto: string; alvo: 'usuarios' | 'papeis' | 'todos'; userIds?: number[]; roles?: string[]; link?: string }) =>
    request<{
      ok: boolean; destinatarios: number; comDevice: number; semDevice: number; porPlataforma: Record<string, number>;
      sinoOk: boolean; modo: 'real' | 'simulado';
      push: { status: 'enviado' | 'desligado' | 'sem_destinatarios' | 'sem_tokens' | 'simulado' | 'erro'; success: number; failure: number; tokens: number };
    }>('/notifications/enviar', { method: 'POST', body: payload }),

  // ─── Onboarding de contratação (gating Documentos/Contrato) ──────────────
  onbMe: () => request<any>('/onboarding-colaborador/me'),
  onbSaveCadastro: (data: any) =>
    request<any>('/onboarding-colaborador/me/cadastro', { method: 'PUT', body: data }),
  onbAddDoc: (data: any) =>
    request<{ ok: boolean; id: number }>('/onboarding-colaborador/me/documentos', { method: 'POST', body: data }),
  onbDeleteDoc: (id: number) =>
    request<{ ok: boolean }>(`/onboarding-colaborador/me/documentos/${id}`, { method: 'DELETE' }),
  onbEnviar: () => request<any>('/onboarding-colaborador/me/enviar', { method: 'POST' }),
  onbContratoAssinado: (data: any) =>
    request<any>('/onboarding-colaborador/me/contrato-assinado', { method: 'POST', body: data }),
  // Financeiro
  onbPendentes: () => request<any[]>('/onboarding-colaborador/pendentes'),
  onbDetalhe: (userId: number) => request<any>(`/onboarding-colaborador/${userId}`),
  onbDecisaoDocs: (userId: number, body: any) =>
    request<any>(`/onboarding-colaborador/${userId}/docs/decisao`, { method: 'POST', body }),
  onbDecisaoContrato: (userId: number, body: any) =>
    request<any>(`/onboarding-colaborador/${userId}/contrato/decisao`, { method: 'POST', body }),
  // Upload genérico → R2 com prefixo escolhido. Erro vem traduzido (mensagemDeErro).
  upload: async (file: File, prefix = 'uploads') => {
    const form = new FormData();
    form.append('file', file);
    const r = await fetch(`${BASE}/uploads?prefix=${encodeURIComponent(prefix)}`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    if (!r.ok) {
      const details = await r.json().catch(() => ({}));
      throw new ApiError(mensagemDeErro(r.status, details), r.status, details);
    }
    return r.json() as Promise<{ url: string; key?: string; size?: number; contentType?: string }>;
  },
  // Upload genérico → R2 (prefixo documentos). Retorna { url, key, size, contentType }.
  uploadDocumento: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const r = await fetch(`${BASE}/uploads?prefix=documentos`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || j.message || 'upload_failed');
    }
    return r.json() as Promise<{ url: string; key: string; size: number; contentType: string }>;
  },

  // Dashboard
  dashboard: () => request<any>('/dashboard'),
  dashboardGestao: (params: Record<string, unknown> = {}) => request<any>(`/dashboard/gestao${qs(params)}`),
  dashboardGestaoOpcoes: () => request<any>('/dashboard/gestao/opcoes'),
  // Assessor no WhatsApp (CEO e diretoria): conexão, quem usa e conversas.
  assessorSituacao: () => request<any>('/assessor/situacao'),
  assessorConectar: (numero?: string) => request<{ qr: string | null; codigo: string | null; estado: string | null }>('/assessor/conectar', { method: 'POST', body: numero ? { numero } : {} }),
  assessorDesconectar: () => request<{ ok: boolean }>('/assessor/desconectar', { method: 'POST' }),
  assessorLiberar: (userId: number) => request<{ ok: boolean; boasVindas: boolean }>(`/assessor/pessoas/${userId}`, { method: 'POST', body: {} }),
  assessorRemover: (userId: number) => request<{ ok: boolean }>(`/assessor/pessoas/${userId}`, { method: 'DELETE' }),
  assessorConversas: () => request<any[]>('/assessor/conversas'),
  assessorTestar: (texto: string) => request<{ resposta: string }>('/assessor/testar', { method: 'POST', body: { texto } }),
  // Clara no app (chat com texto e voz)
  claraStatus: () => request<{ permitido: boolean; nome: string }>('/assessor/app/status'),
  claraConversa: () => request<{ id: number; direcao: 'IN' | 'OUT'; tipo: string; texto: string; createdAt: string }[]>('/assessor/app/conversa'),
  claraNova: () => request<{ ok: boolean }>('/assessor/app/nova', { method: 'POST' }),
  claraMensagem: (texto: string) => request<{ resposta: string; audio?: string | null }>('/assessor/app/mensagem', { method: 'POST', body: { texto } }),
  claraOuvir: (texto: string) => request<{ audio: string }>('/assessor/app/ouvir', { method: 'POST', body: { texto } }),
  claraAudio: async (blob: Blob, nome: string) => {
    const fd = new FormData();
    fd.append('audio', blob, nome);
    const r = await fetch(`${BASE}/assessor/app/audio`, { method: 'POST', headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined, body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(j?.message || 'Não consegui enviar o áudio.', r.status, j);
    return j as { transcricao?: string; resposta: string; audio?: string | null };
  },
  // Visão 360 do dashboard de gestão (painel lateral ao clicar no corretor ou no lead).
  dashboardCorretor360: (id: number, params: Record<string, unknown> = {}) => request<any>(`/dashboard/gestao/corretor/${id}${qs(params)}`),
  dashboardLead360: (id: number) => request<any>(`/dashboard/gestao/lead/${id}`),
  dashboardMensagemCorretor: (id: number, texto: string, leadId?: number | null) =>
    request<{ ok: boolean; sinoOk: boolean; push: { status: string; success: number } }>(`/dashboard/gestao/corretor/${id}/mensagem`, { method: 'POST', body: { texto, leadId: leadId || null } }),

  // Equipes
  equipes: (todas = false) => request<any[]>(`/equipes${todas ? '?todas=1' : ''}`),
  equipeCreate: (data: any) => request<any>('/equipes', { method: 'POST', body: data }),
  // Transferência de corretor entre equipes (gestores): direta entre equipes do
  // mesmo gestor; senão pende aprovação do gestor da equipe de destino.
  equipeTransferir: (data: { corretorId: number; equipeDestinoId: number; motivo?: string }) =>
    request<{ ok: boolean; efetivada: boolean; pendente?: boolean }>('/equipes/transferencias', { method: 'POST', body: data }),
  equipeTransferencias: (params: any = {}) => request<any[]>(`/equipes/transferencias${qs(params)}`),
  equipeTransfDecidir: (id: number, aprovar: boolean) =>
    request<{ ok: boolean; status: string }>(`/equipes/transferencias/${id}/decidir`, { method: 'POST', body: { aprovar } }),
  equipesMinhas: () => request<{ admin: boolean; equipeIds: number[] }>('/equipes/minhas'),
  equipeAtribuirLider: (equipeId: number, userId: number) =>
    request<{ ok: boolean }>(`/equipes/${equipeId}/lider`, { method: 'POST', body: { userId } }),
  // Painel admin: quais equipes cada gestor enxerga (relação Equipe.gestores)
  gestoresEquipes: () => request<any[]>('/equipes/gestores'),
  // % do gestor (líder de sala) nas vendas novas; null = padrão 10%.
  gestorVendas: (userId: number) => request<{ gestor: string; percentualGestor: number; vendas: any[] }>(`/equipes/gestores/${userId}/vendas`),
  gestorAplicarVendas: (userId: number) => request<{ ok: boolean; ajustadas: number; vendas: any[] }>(`/equipes/gestores/${userId}/aplicar-vendas`, { method: 'POST' }),
  gestorPercentual: (userId: number, percentualGestor: number | null) =>
    request<{ ok: boolean; percentualGestor: number | null }>(`/equipes/gestores/${userId}/percentual`, { method: 'PATCH', body: { percentualGestor } }),
  gestorEquipesSalvar: (userId: number, equipeIds: number[]) =>
    request<{ ok: boolean; equipeIds: number[] }>(`/equipes/gestores/${userId}`, { method: 'PUT', body: { equipeIds } }),
  equipeUpdate: (id: number, data: any) => request<any>(`/equipes/${id}`, { method: 'PATCH', body: data }),
  equipeMeta: (id: number, metaMensal: number | null) => request<{ id: number; metaMensal: number | null }>(`/equipes/${id}/meta`, { method: 'PATCH', body: { metaMensal } }),
  equipeDelete: (id: number) => request<{ ok: boolean }>(`/equipes/${id}`, { method: 'DELETE' }),
  equipesResultados: (params: any = {}) => request<any>(`/equipes/resultados${qs(params)}`),

  // Corretores
  corretores: () => request<any[]>('/corretores'),
  corretoresEnvioWhatsapp: (corretorIds: number[], bloqueado: boolean) => request<{ ok: boolean; alterados: number; bloqueado: boolean }>('/corretores/envio-whatsapp', { method: 'PATCH', body: { corretorIds, bloqueado } }),
  corretor: (id: number) => request<any>(`/corretores/${id}`),
  corretorCreate: (data: any) => request<any>('/corretores', { method: 'POST', body: data }),
  corretorUpdate: (id: number, data: any) => request<any>(`/corretores/${id}`, { method: 'PATCH', body: data }),
  corretorDataInicio: (id: number, data: string) => request<any>(`/corretores/${id}/data-inicio`, { method: 'PATCH', body: { data } }),
  corretorDesativar: (id: number) => request<any>(`/corretores/${id}/desativar`, { method: 'POST' }),
  // Gestor troca a senha de corretor da(s) equipe(s) que comanda (backend escopa).
  corretorTrocarSenha: (id: number, password: string) =>
    request<{ ok: boolean; nome: string }>(`/corretores/${id}/senha`, { method: 'PATCH', body: { password } }),
  // Exclui DO BANCO todos os corretores inativos (CEO). Quem tem venda fica.
  corretoresExcluirInativos: () =>
    request<{ excluidos: any[]; mantidos: any[]; leadsDevolvidos: number }>('/corretores/inativos', { method: 'DELETE' }),
  corretorReativar: (id: number) => request<any>(`/corretores/${id}/reativar`, { method: 'POST' }),
  corretorJornada: (id: number) => request<any>(`/corretores/${id}/jornada`),
  corretorScoreEventos: (id: number) => request<{ eventos: any[]; porTipo: Record<string, number> }>(`/corretores/${id}/score-eventos`),
  corretorLeads: (id: number) => request<{ id: number; nome: string; telefone: string; produto: string | null; status: string; data: string }[]>(`/corretores/${id}/leads`),

  // Leads
  leads: (params: any = {}) => request<any[]>(`/leads${qs(params)}`),
  // Com `page` a resposta vira { total, page, limit, leads } (filtros server-side)
  leadsPaginado: (params: any = {}) => request<{ total: number; page: number; limit: number; leads: any[] }>(`/leads${qs(params)}`),
  leadFiltrosOpcoes: () => request<{ origens: string[]; campanhas: string[] }>('/leads/filtros-opcoes'),
  leadsBuscar: (q: string) => request<any[]>(`/leads/buscar${qs({ q })}`),
  lead: (id: number) => request<any>(`/leads/${id}`), // ficha completa (form + anúncio + corretor)
  leadStats: (params: any = {}) => request<any>(`/leads/stats${qs(params)}`),
  leadCreate: (data: any) => request<any>('/leads', { method: 'POST', body: data }),
  leadUpdate: (id: number, data: any) => request<any>(`/leads/${id}`, { method: 'PATCH', body: data }),
  leadConversas: (id: number) => request<any>(`/leads/${id}/conversas`),
  inbox: () => request<any>('/leads/inbox'),
  tracking: (params?: { from?: string; to?: string }) => {
    const qs = new URLSearchParams(params as Record<string, string>).toString();
    return request<any>(`/leads/tracking${qs ? `?${qs}` : ''}`);
  },
  leadsSourcesStats: () =>
    request<{
      total: number;
      ultimoLead: { createdAt: string; origem: string; nome: string } | null;
      origens: Array<{ origem: string; total: number; ultimos30d: number; ultimoEm: string | null }>;
      tokenStatus: { configurado: boolean; preview?: string };
    }>('/leads/sources-stats'),
  leadEnviarMensagem: (id: number, texto: string, autor = 'CORRETOR') =>
    request<any>(`/leads/${id}/mensagens`, { method: 'POST', body: { texto, autor } }),
  leadIaResponder: (id: number) => request<any>(`/leads/${id}/ia-responder`, { method: 'POST' }),
  leadAtivarNegociacao: (id: number) => request<any>(`/leads/${id}/ativar-negociacao`, { method: 'POST' }),
  leadObservacao: (id: number, texto: string) =>
    request<any>(`/leads/${id}/observacao`, { method: 'POST', body: { texto } }),
  tabulacaoMotivos: () =>
    request<Array<{ codigo: string; label: string; devolveBase?: boolean }>>('/leads/tabulacao-motivos'),
  leadTabular: (id: number, motivo: string, observacao?: string) =>
    request<any>(`/leads/${id}/tabular`, { method: 'POST', body: { motivo, observacao } }),

  // Empreendimentos
  empreendimentos: () => request<any[]>('/empreendimentos'),
  empreendimento: (id: number) => request<any>(`/empreendimentos/${id}`),
  empreendimentoCreate: (data: any) => request<any>('/empreendimentos', { method: 'POST', body: data }),
  empreendimentoUpdate: (id: number, data: any) =>
    request<any>(`/empreendimentos/${id}`, { method: 'PATCH', body: data }),
  empreendimentoDelete: (id: number) =>
    request<any>(`/empreendimentos/${id}`, { method: 'DELETE' }),
  // ── Imóveis prontos (Jú Beal 27/11) ──
  imoveisProntos: (params: Record<string, string>) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request<any[]>(`/imoveis-prontos${qs ? `?${qs}` : ''}`);
  },
  imoveisProntosOpcoes: () =>
    request<{ cidades: string[]; bairros: string[]; agenciadores: { id: number; name: string }[] }>('/imoveis-prontos/opcoes'),
  imovelPronto: (id: number) => request<any>(`/imoveis-prontos/${id}`),
  imovelProntoCreate: (data: any) => request<any>('/imoveis-prontos', { method: 'POST', body: data }),
  imovelProntoUpdate: (id: number, data: any) => request<any>(`/imoveis-prontos/${id}`, { method: 'PATCH', body: data }),
  imovelProntoDelete: (id: number) => request<any>(`/imoveis-prontos/${id}`, { method: 'DELETE' }),
  imovelProntoFotoDelete: (id: number, fotoId: number) =>
    request<any>(`/imoveis-prontos/${id}/fotos/${fotoId}`, { method: 'DELETE' }),
  imovelProntoFotoCapa: (id: number, fotoId: number) =>
    request<any>(`/imoveis-prontos/${id}/fotos/${fotoId}/capa`, { method: 'POST' }),
  imovelProntoFotoOrdem: (id: number, ids: number[]) =>
    request<any>(`/imoveis-prontos/${id}/fotos/ordem`, { method: 'POST', body: { ids } }),
  imovelProntoLink: (id: number) =>
    request<{ token: string; caminho: string }>(`/imoveis-prontos/${id}/link`, { method: 'POST' }),
  imovelProntoPublico: async (token: string, c: string) => {
    const r = await fetch(`${BASE}/imoveis-prontos/publico/${encodeURIComponent(token)}${c ? `?c=${encodeURIComponent(c)}` : ''}`);
    if (!r.ok) throw new Error('nao_encontrado');
    return r.json();
  },
  imovelProntoDocDelete: (id: number, docId: number) =>
    request<any>(`/imoveis-prontos/${id}/documentos/${docId}`, { method: 'DELETE' }),
  imovelProntoDocUpload: async (id: number, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    const r = await fetch(`${BASE}/imoveis-prontos/${id}/documentos`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error === 'limite_documentos' ? 'Limite de 15 documentos por imóvel.' : 'Não foi possível enviar os documentos. Tente de novo.');
    return j;
  },
  imovelProntoFotoUpload: async (id: number, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    const r = await fetch(`${BASE}/imoveis-prontos/${id}/fotos`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error === 'limite_fotos' ? 'Limite de 20 fotos por imóvel.' : 'Não foi possível enviar as fotos. Tente de novo.');
    return j as { ok: boolean; fotos: any[]; ignoradas: number };
  },
  empreendimentoFotoUpload: async (id: number, files: File[]) => {
    // Sem teto de fotos: envia em lotes de 40 (limite por requisição do backend).
    const todas: any[] = [];
    for (let i = 0; i < files.length; i += 40) {
      const form = new FormData();
      for (const f of files.slice(i, i + 40)) form.append('files', f);
      const r = await fetch(`${BASE}/empreendimentos/${id}/fotos`, {
        method: 'POST',
        headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
        body: form,
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || j.message || 'upload_failed');
      }
      const j = await r.json();
      todas.push(...(j.fotos || []));
    }
    return { ok: true, fotos: todas };
  },
  empreendimentoDocUpload: async (id: number, files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    const r = await fetch(`${BASE}/empreendimentos/${id}/documentos`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || j.message || 'upload_failed');
    }
    return r.json();
  },
  empreendimentoDocDelete: (id: number, docId: number) =>
    request<any>(`/empreendimentos/${id}/documentos/${docId}`, { method: 'DELETE' }),
  // Baixa via backend (Content-Disposition attachment) e dispara o save no browser
  empreendimentoDocDownload: async (id: number, docId: number, nome: string) => {
    const r = await fetch(`${BASE}/empreendimentos/${id}/documentos/${docId}/download`, {
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
    });
    if (!r.ok) throw new Error('download_failed');
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome || 'documento.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  },
  // Baixa o Excel dos corretores que se cadastraram pelo app
  corretoresAutoCadastroExport: async () => {
    const r = await fetch(`${BASE}/corretores/auto-cadastro/export`, {
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
    });
    if (!r.ok) throw new Error('export_failed');
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'corretores-cadastrados-app.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  },
  empreendimentoFotoDelete: (id: number, fotoId: number) =>
    request<any>(`/empreendimentos/${id}/fotos/${fotoId}`, { method: 'DELETE' }),
  empreendimentoFotoCapa: (id: number, fotoId: number) =>
    request<any>(`/empreendimentos/${id}/fotos/${fotoId}/capa`, { method: 'POST' }),
  empreendimentoFotoToggleIA: (id: number, fotoId: number, iaEnvia: boolean) =>
    request<{ ok: boolean; iaEnvia: boolean }>(`/empreendimentos/${id}/fotos/${fotoId}/ia`, { method: 'POST', body: { iaEnvia } }),
  empreendimentoFotoComentario: (id: number, fotoId: number, comentario: string) =>
    request<{ ok: boolean; iaEnvia: boolean; iaComentario: string | null }>(`/empreendimentos/${id}/fotos/${fotoId}/ia`, { method: 'POST', body: { comentario } }),
  empreendimentoUnidades: (id: number) => request<any>(`/empreendimentos/${id}/unidades`),
  empreendimentoUnidadeCreate: (id: number, data: any) =>
    request<any>(`/empreendimentos/${id}/unidades`, { method: 'POST', body: data }),
  empreendimentoUnidadesBulk: (id: number, data: any) =>
    request<any>(`/empreendimentos/${id}/unidades/bulk`, { method: 'POST', body: data }),
  empreendimentoUnidadeUpdate: (id: number, unidadeId: number, data: any) =>
    request<any>(`/empreendimentos/${id}/unidades/${unidadeId}`, { method: 'PATCH', body: data }),
  empreendimentoUnidadeDelete: (id: number, unidadeId: number) =>
    request<any>(`/empreendimentos/${id}/unidades/${unidadeId}`, { method: 'DELETE' }),
  construtoras: () => request<any[]>('/empreendimentos/construtoras'),
  construtora: (id: number) => request<any>(`/empreendimentos/construtoras/${id}`),
  // Construtora fica com X% do VGV antes de repassar a comissão (Tetto: 1%, 03/11).
  construtoraRetencao: (id: number, retencaoInicialPctVgv: number | null, comissaoProporcional?: boolean, acordo?: { comissaoEntradaPct: number | null; comissaoAcordoPct: number | null }) =>
    request<any>(`/empreendimentos/construtoras/${id}/retencao`, { method: 'PATCH', body: { retencaoInicialPctVgv, ...(typeof comissaoProporcional === 'boolean' ? { comissaoProporcional } : {}), ...(acordo || {}) } }),
  // CNPJ da construtora e de cada empreendimento (SPE) para a nota fiscal (Gláucia 06/11).
  construtoraCnpjs: (id: number, body: { cnpj?: string | null; empreendimentos?: Array<{ id: number; cnpj: string | null }> }) =>
    request<any>(`/empreendimentos/construtoras/${id}/cnpjs`, { method: 'PATCH', body }),
  // Cadastro rápido de construtora no próprio formulário de empreendimento
  // (idempotente por nome; mesma permissão de quem cadastra empreendimento).
  construtoraQuickCreate: (nome: string) =>
    request<{ id: number; nome: string; criada?: boolean }>('/empreendimentos/construtoras', { method: 'POST', body: { nome } }),
  // Cadastro/edição completa da construtora (parceria, políticas, história, entregas…)
  // Nome "Full" p/ não colidir com o construtoraCreate legado (→ /config/construtoras).
  construtoraCreateFull: (data: any) =>
    request<any>('/empreendimentos/construtoras', { method: 'POST', body: data }),
  construtoraUpdate: (id: number, data: any) =>
    request<any>(`/empreendimentos/construtoras/${id}`, { method: 'PATCH', body: data }),
  construtoraLogoUpload: async (id: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    const r = await fetch(`${BASE}/empreendimentos/construtoras/${id}/logo`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || j.message || 'upload_failed');
    }
    return r.json();
  },
  construtoraFotosUpload: async (id: number, files: File[]) => {
    const form = new FormData();
    for (const f of files.slice(0, 12)) form.append('files', f);
    const r = await fetch(`${BASE}/empreendimentos/construtoras/${id}/fotos`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || j.message || 'upload_failed');
    }
    return r.json();
  },
  construtoraFotoDelete: (id: number, fotoId: number) =>
    request<{ ok: boolean }>(`/empreendimentos/construtoras/${id}/fotos/${fotoId}`, { method: 'DELETE' }),

  // Vendas
  vendas: () => request<any[]>('/vendas'),
  minhasComissoes: () => request<any>('/vendas/minhas-comissoes'),
  vendasAnalytics: (params?: Record<string, any>) => request<any>('/vendas/analytics' + qs(params)),
  vendaKanban: () => request<{ colunas: any[] }>('/vendas/kanban'),
  venda: (id: number) => request<any>(`/vendas/${id}`),
  vendaCreate: (data: any) => request<any>('/vendas', { method: 'POST', body: data }),
  contasBancarias: () => request<any[]>('/contas-bancarias'),
  contaBancariaSave: (empresaKey: string, data: any) => request<any>(`/contas-bancarias/${empresaKey}`, { method: 'PATCH', body: data }),
  contaBancariaResolver: (corretorId: number) => request<{ conta: any; empresaKey?: string; unidade?: string; motivo?: string }>(`/contas-bancarias/resolver/${corretorId}`),
  vendaUpdateStatus: (id: number, status: string) =>
    request<any>(`/vendas/${id}`, { method: 'PATCH', body: { status } }),
  vendaCancelar: (id: number, motivo?: string) => request<any>(`/vendas/${id}/cancelar`, { method: 'POST', body: { motivo } }),
  vendaReativar: (id: number) => request<{ id: number; status: string }>(`/vendas/${id}/reativar`, { method: 'POST' }),
  vendaDistratoConstrutora: (id: number, opts: { motivo?: string; desfazer?: boolean } = {}) => request<{ id: number; distratoConstrutoraEm: string | null }>(`/vendas/${id}/distrato-construtora`, { method: 'POST', body: opts }),
  vendaAprovar: (id: number) => request<any>(`/vendas/${id}/aprovar`, { method: 'POST' }),
  vendaConfirmar: (id: number) => request<{ ok: boolean; whatsapp?: { enviado?: boolean; canal?: 'qr' | 'oficial'; motivo?: string; erro?: string; metaCode?: number } }>(`/vendas/${id}/confirmar`, { method: 'POST' }),
  // Protocolo pelo WhatsApp do próprio Adm (sem a API da Meta): link do PDF + texto pronto.
  vendaProtocoloLink: (id: number) => request<{ ok: boolean; url: string; numero: string | null; texto: string }>(`/vendas/${id}/protocolo-link`, { method: 'POST' }),
  vendaArras: (id: number, pago: boolean) => request<{ ok: boolean; arrasPagoEm: string | null }>(`/vendas/${id}/arras`, { method: 'PATCH', body: { pago } }),
  vendaAprovarTrafego: (id: number) => request<any>(`/vendas/${id}/aprovar-trafego`, { method: 'POST' }),
  vendaDecidirTrafego: (id: number, decisao: 'TRAFEGO' | 'NETWORK') => request<any>(`/vendas/${id}/decidir-trafego`, { method: 'POST', body: { decisao } }),
  vendaEditarNegociacao: (id: number, data: any) => request<any>(`/vendas/${id}/negociacao`, { method: 'PUT', body: data }),
  // Dados da venda (cliente, cônjuge, sócio, unidade, empreendimento…) — toda edição vai pro histórico.
  vendaEditarDados: (id: number, data: any) => request<{ id: number; ok: boolean; alterados: number }>(`/vendas/${id}/dados`, { method: 'PUT', body: data }),
  // Histórico de edições da venda (quem, quando, antes → depois). Somente leitura.
  vendaHistorico: (id: number) => request<Array<{ id: number; acao: string; em: string; quem: string; papel: string | null; campos: Array<{ campo: string; rotulo: string; antes: any; depois: any }>; detalhe: string | null }>>(`/vendas/${id}/historico`),
  unidadeStatus: (empreendimentoId: number, unidade: string) =>
    request<{ ocupada: boolean; codigo: string | null }>(`/vendas/unidade-status${qs({ empreendimentoId, unidade })}`),
  vendaSalaSugerida: (corretorId?: number | string) =>
    request<{ salaGpi: string | null }>(`/vendas/sala-sugerida${qs(corretorId ? { corretorId } : {})}`),
  parcelasAtrasadas: () => request<any[]>('/vendas/parcelas/atrasadas'),
  vendaParcelaStatus: (vendaId: number, pagamentoId: number, status: string) =>
    request<any>(`/vendas/${vendaId}/pagamentos/${pagamentoId}`, { method: 'PATCH', body: { status } }),
  // Comissão da imobiliária recebida na parcela (separado do cliente pagar a construtora).
  // valor: recebimento parcial (Gláucia 30/10); sem valor = a comissão inteira da parcela.
  vendaComissaoRecebida: (vendaId: number, pagamentoId: number, recebida: boolean, valor?: number) =>
    request<any>(`/vendas/${vendaId}/pagamentos/${pagamentoId}/comissao`, { method: 'PATCH', body: { recebida, ...(valor != null ? { valor } : {}) } }),
  // Comissão digitada na parcela (Gláucia 03/11); null volta ao cálculo automático.
  vendaComissaoValor: (vendaId: number, pagamentoId: number, valor: number | null) =>
    request<any>(`/vendas/${vendaId}/pagamentos/${pagamentoId}/comissao-valor`, { method: 'PATCH', body: { valor } }),
  // Quem emite a nota NESTA parcela (Gláucia 06/11); null segue a venda.
  vendaParcelaNf: (vendaId: number, pagamentoId: number, nfEmitidaPor: 'IMOBILIARIA' | 'CORRETOR' | null) =>
    request<any>(`/vendas/${vendaId}/pagamentos/${pagamentoId}/nf`, { method: 'PATCH', body: { nfEmitidaPor } }),
  // Corretor abriu mão da comissão (Gláucia 18/11): a parte dele vai para o Grupo Pons.
  vendaCorretorAbriuMao: (vendaId: number, abriuMao: boolean) =>
    request<any>(`/vendas/${vendaId}/corretor-abriu-mao`, { method: 'PATCH', body: { abriuMao } }),
  vendaNfSolicitada: (vendaId: number, pagamentoId: number, solicitada: boolean) =>
    request<any>(`/vendas/${vendaId}/pagamentos/${pagamentoId}/nf-solicitada`, { method: 'PATCH', body: { solicitada } }),
  // Abre o PDF de solicitação de nota numa aba nova, para copiar e colar.
  vendaSolicitacaoNfAbrir: async (vendaId: number, pagamentoId: number) => {
    // Celular (app ou navegador): PDF em blob abria em branco. Vai por link (Gláucia 18/12).
    const celular = Capacitor.isNativePlatform() || window.matchMedia?.('(pointer: coarse)').matches;
    if (celular) {
      const r = await fetch(`${BASE}/vendas/${vendaId}/pagamentos/${pagamentoId}/solicitacao-nf?link=1`, { headers: { Authorization: `Bearer ${Auth.token || ''}` } });
      if (!r.ok) throw new Error(`Falha ao gerar a solicitação de nota (HTTP ${r.status})`);
      const { url } = await r.json();
      window.open(url, '_blank');
      return;
    }
    const aba = window.open('', '_blank');
    const r = await fetch(`${BASE}/vendas/${vendaId}/pagamentos/${pagamentoId}/solicitacao-nf`, { headers: { Authorization: `Bearer ${Auth.token || ''}` } });
    if (!r.ok) { aba?.close(); throw new Error(`Falha ao gerar a solicitação de nota (HTTP ${r.status})`); }
    const url = URL.createObjectURL(await r.blob());
    if (aba) aba.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  },
  vendaNotas: (vendaId: number) => request<Array<{ id: number; texto: string; autorNome: string; autorPapel: string | null; createdAt: string }>>(`/vendas/${vendaId}/notas`),
  vendaNotaCriar: (vendaId: number, texto: string) => request<any>(`/vendas/${vendaId}/notas`, { method: 'POST', body: { texto } }),
  // Tour guiado das novidades — registra cada "confirmei" e lê o progresso (gestão).
  tourConfirmar: (passoId: string, versao?: string) =>
    request<{ ok: boolean }>(`/tour/confirmar`, { method: 'POST', body: { passoId, versao } }),
  tourProgresso: () =>
    request<{ confirmacoes: { userId: number; nome: string; email: string; papel: string; passo: string; em: string }[] }>(`/tour/progresso`),
  vendaDocumentos: (id: number) => request<any[]>(`/vendas/${id}/documentos`),
  vendaDocumentoDelete: (id: number, docId: number) =>
    request<any>(`/vendas/${id}/documentos/${docId}`, { method: 'DELETE' }),
  vendaDocumentoUpload: async (id: number, files: File[]) => {
    const form = new FormData();
    for (const f of files.slice(0, 12)) form.append('files', f);
    const r = await fetch(`${BASE}/vendas/${id}/documentos`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || j.message || 'upload_failed');
    }
    return r.json();
  },

  // Tarefas
  tarefas: (params: any = {}) => request<any[]>(`/tarefas${qs(params)}`),
  tarefaCreate: (data: any) => request<any>('/tarefas', { method: 'POST', body: data }),
  tarefaUpdate: (id: number, data: any) => request<any>(`/tarefas/${id}`, { method: 'PATCH', body: data }),
  tarefaAnexoAdd: (id: number, data: any) => request<any>(`/tarefas/${id}/anexos`, { method: 'POST', body: data }),
  tarefaAnexoDelete: (id: number, anexoId: number) => request<{ ok: boolean }>(`/tarefas/${id}/anexos/${anexoId}`, { method: 'DELETE' }),

  // Roletas
  roletas: (tipo?: 'ATENDIMENTO' | 'DISPARO') => request<any[]>(`/roletas${tipo ? `?tipo=${tipo}` : ''}`),
  roletaCreate: (data: any) => request<any>('/roletas', { method: 'POST', body: data }),
  roletaUpdate: (id: number, data: any) => request<any>(`/roletas/${id}`, { method: 'PATCH', body: data }),
  roletaDelete: (id: number) => request<any>(`/roletas/${id}`, { method: 'DELETE' }),
  roletaAddParticipante: (id: number, corretorId: number, peso = 1) =>
    request<any>(`/roletas/${id}/participantes`, { method: 'POST', body: { corretorId, peso } }),
  roletaParticipanteUpdate: (pid: number, data: any) =>
    request<any>(`/roletas/participantes/${pid}`, { method: 'PATCH', body: data }),
  roletaParticipanteRemove: (pid: number) =>
    request<any>(`/roletas/participantes/${pid}`, { method: 'DELETE' }),
  // Preenche a roleta com corretores ativos de uma vez (opcional: unidadeId/equipeId)
  roletaPreencherCorretores: (id: number, filtro: { unidadeId?: number; equipeId?: number } = {}) =>
    request<{ ok: boolean; adicionados: number; jaExistiam: number; elegiveis: number; totalNaRoleta: number }>(`/roletas/${id}/preencher-corretores`, { method: 'POST', body: filtro }),
  // Redistribui o bolsão (leads sem corretor) pela roleta
  roletaRedistribuirBolsao: (filtro: { origem?: string; limite?: number } = {}) =>
    request<{ ok: boolean; avaliados: number; distribuidos: number; semCorretor: number }>('/roletas/redistribuir-bolsao', { method: 'POST', body: filtro }),
  roletaBolsao: (params: { limit?: number; origem?: string } = {}) => request<{ total: number; leads: any[] }>(`/roletas/bolsao${qs(params)}`),
  // Transferência manual em massa de leads pra um corretor
  roletaTransferirMassa: (leadIds: number[], corretorId: number) =>
    request<{ ok: boolean; transferidos: number; corretor: string }>('/roletas/transferir-massa', { method: 'POST', body: { leadIds, corretorId } }),
  // Bolsões nomeados configuráveis
  bolsoes: () => request<any[]>('/bolsoes'),
  bolsaoCapturar: (id: number, leadId: number) => request<any>(`/bolsoes/${id}/capturar`, { method: 'POST', body: { leadId } }),
  // ── Visão do CORRETOR: minhas filas (posição), pausar recebimento, meus bolsões ──
  roletasMinhas: () => request<{ filas: any[]; recebendoLeads: boolean }>('/roletas/minhas'),
  // Visão ao vivo da fila pro gestor (3 painéis: próximos, pausados, leads recebidos).
  roletaAoVivo: (id: number) => request<{
    id: number; nome: string; ativa: boolean; ts: string; totalElegiveis: number; totalPausados: number;
    comoFunciona: { oQueEntra: string; modo: string; prioridade: number; pulo: string; expediente: string; extras: string[] };
    fluxo: string[];
    proximos: Array<{ posicao: number; corretorId: number; nome: string; sala: string; ultimaAtribuicao: string | null; totalRecebidos: number }>;
    pausados: Array<{ corretorId: number; nome: string; sala: string; ultimaAtribuicao: string | null; totalRecebidos: number; posicaoRetoma: number }>;
    recebidos: Array<{ lead: string; corretor: string; sala: string; quando: string }>;
  }>(`/roletas/${id}/ao-vivo`),
  roletaReceber: (receber: boolean) => request<{ ok: boolean; recebendoLeads: boolean }>('/roletas/minhas/receber', { method: 'POST', body: { receber } }),
  bolsoesMeus: () => request<any[]>('/bolsoes/meus'),
  bolsaoMeusLeads: (id: number) => request<any[]>(`/bolsoes/meus/${id}/leads`),
  // Bases de Leads (categorias do marketing)
  basesLead: () => request<any[]>('/bases-lead'),
  baseLeadCreate: (body: any) => request<any>('/bases-lead', { method: 'POST', body }),
  baseLeadUpdate: (id: number, body: any) => request<any>(`/bases-lead/${id}`, { method: 'PATCH', body }),
  baseLeadDelete: (id: number) => request<any>(`/bases-lead/${id}`, { method: 'DELETE' }),
  // Transferência em massa pra qualquer destino: corretor, equipe, fila ou bolsão
  leadsTransferirDestino: (leadIds: number[], destino: { tipo: string; id?: number }, telefoneVisivel?: boolean) =>
    request<{ ok: boolean; transferidos: number; corretor: string }>('/roletas/transferir-massa', {
      method: 'POST',
      body: {
        leadIds,
        ...(destino.tipo === 'CORRETOR' && { corretorId: destino.id }),
        ...(destino.tipo === 'EQUIPE' && { equipeId: destino.id }),
        ...(destino.tipo === 'FILA' && { roletaId: destino.id }),
        ...(destino.tipo === 'BOLSAO' && !destino.id && { bolsao: true }),
        ...(destino.tipo === 'BOLSAO' && destino.id && { bolsaoDestinoId: destino.id }),
        ...(destino.tipo === 'BASE' && { baseId: destino.id }),
        ...(typeof telefoneVisivel === 'boolean' && { telefoneVisivel }),
      },
    }),
  // Arquivar leads em massa (somem das telas/distribuição, preservados no banco)
  leadsArquivar: (leadIds: number[]) =>
    request<{ ok: boolean; arquivados: number }>('/leads/arquivar', { method: 'POST', body: { leadIds } }),
  leadsLiberarTelefone: (leadIds: number[]) =>
    request<{ ok: boolean; liberados: number }>('/leads/liberar-telefone', { method: 'POST', body: { leadIds } }),
  // Formulários FB existentes nos leads (distinct + contagem) — popula o multi-select do modal
  // Tolera os dois formatos: o backend NOVO devolve { formularios, erros }; o
  // ANTIGO (durante a janela de deploy front-antes-de-back) devolve só o array.
  // Normaliza pra sempre { formularios, erros } — assim os forms não somem no meio.
  roletaFormularios: async (sincronizarPaginas = false): Promise<{ formularios: { nome: string; leads: number; formId?: string; sub?: string }[]; erros: { bm: string; pagina: string; motivo: string; tipo?: string }[] }> => {
    const r = await request<any>(`/roletas/formularios${sincronizarPaginas ? '?paginas=1' : ''}`);
    return Array.isArray(r) ? { formularios: r, erros: [] } : { formularios: r?.formularios || [], erros: r?.erros || [] };
  },
  // Apelido do formulário (renomear "Formulário 964…" → nome legível).
  renomearFormulario: (formId: string, de: string, para: string) =>
    request<{ ok: boolean; nome: string }>('/roletas/formularios/renomear', { method: 'POST', body: { formId, de, para } }),
  roletaCampanhas: () => request<{ nome: string; id: string | null; leads: number }[]>('/roletas/campanhas'),
  // Anúncios ATIVOS direto do Meta (pra configurar a fila antes de entrar lead).
  anunciosMeta: () => request<{ anuncios: { id: string; anuncio: string; campanha: string | null }[]; erro?: string }>('/roletas/anuncios-meta'),
  // Histórico de alterações das filas (auditoria antes/depois)
  roletaHistorico: () => request<{ id: number; roletaId: number | null; roletaNome: string; acao: string; userNome: string | null; antes: any; depois: any; createdAt: string }[]>('/roletas/historico'),
  roletaSimular: (data: any) => request<any>('/roletas/simular', { method: 'POST', body: data }),
  roletaRedistribuirSla: () => request<any>('/roletas/redistribuir-sla', { method: 'POST' }),
  funilEmpresa: () => request<any>('/roletas/funil-empresa'),

  // Vídeos
  videos: (categoria?: string) => request<any[]>(`/videos${categoria ? '?categoria=' + categoria : ''}`),
  videoCreate: (data: any) => request<any>('/videos', { method: 'POST', body: data }),
  videoDelete: (id: number) => request<any>(`/videos/${id}`, { method: 'DELETE' }),

  // Avisos
  avisos: () => request<any[]>('/avisos'),
  avisoCreate: (data: any) => request<any>('/avisos', { method: 'POST', body: data }),
  avisoDelete: (id: number) => request<any>(`/avisos/${id}`, { method: 'DELETE' }),

  // Configurações
  settings: () => request<Record<string, string>>('/config/settings'),
  settingsSave: (obj: Record<string, string>) => request<any>('/config/settings', { method: 'PUT', body: obj }),
  // WhatsApp que recebe o protocolo da venda aprovada (vazio = vai pro corretor)
  protocoloWhatsapp: () => request<{ numero: string; qr?: { conectado: boolean; numero: string } | null }>('/config/protocolo-whatsapp'),
  protocoloWhatsappSave: (numero: string) => request<{ numero: string }>('/config/protocolo-whatsapp', { method: 'PUT', body: { numero } }),
  nfAliquota: () => request<{ pct: number }>('/config/nf-aliquota'),
  nfAliquotaSave: (pct: number) => request<{ pct: number }>('/config/nf-aliquota', { method: 'PUT', body: { pct } }),
  // Score: pontos por ação (editável)
  scoreRegras: () => request<{ regras: { tipo: string; pontos: number; padrao: number; label: string; gatilho: string; sinal: string }[] }>('/config/score-regras'),
  scoreRegrasSave: (regras: Record<string, number>) => request<any>('/config/score-regras', { method: 'PUT', body: { regras } }),
  construtoraCreate: (data: any) => request<any>('/config/construtoras', { method: 'POST', body: data }),
  politicas: () => request<any[]>('/config/politicas'),
  politicaCreate: (data: any) => request<any>('/config/politicas', { method: 'POST', body: data }),

  // Financeiro
  finLancamentos: (params: any = {}) => request<any[]>(`/financeiro/lancamentos${qs(params)}`),
  finLancamentoCreate: (data: any) => request<any>('/financeiro/lancamentos', { method: 'POST', body: data }),
  finLancamentoUpdate: (id: number, data: any) =>
    request<any>(`/financeiro/lancamentos/${id}`, { method: 'PATCH', body: data }),
  finAprovar: (id: number) => request<any>(`/financeiro/lancamentos/${id}/aprovar`, { method: 'POST' }),
  finResumo: () => request<any>('/financeiro/resumo'),
  finDre: (params: any = {}) => request<any>(`/financeiro/dre${qs(params)}`),
  finFluxoCaixa: (meses = 6) => request<any>(`/financeiro/fluxo-caixa?meses=${meses}`),
  finContas: (params: { tipo?: string; categoria?: string; unidadeId?: number; from?: string; to?: string } = {}) =>
    request<any>(`/financeiro/contas${qs({ tipo: 'PAGAR', ...params })}`),
  finComissoesPorCorretor: (params: any = {}) => request<any>(`/financeiro/comissoes-por-corretor${qs(params)}`),
  finComissoesPorContrato: (q: string) => request<any[]>(`/financeiro/comissoes-por-contrato${qs(q ? { q } : {})}`),
  finComissaoEnviarSicredi: (refs: string[]) => request<{ enviados: number; resultado: { ref: string; nome?: string; valor?: number; ok: boolean; motivo?: string }[] }>('/financeiro/comissoes/enviar-sicredi', { method: 'POST', body: { refs } }),
  finComissaoRegistrar: (refs: string[]) => request<any>('/financeiro/comissoes/registrar', { method: 'POST', body: { refs } }),
  finComissaoDesfazer: (refs: string[]) => request<any>('/financeiro/comissoes/desfazer', { method: 'POST', body: { refs } }),
  finComissaoPessoas: () => request<{ id: number; nome: string; lider: boolean }[]>('/financeiro/comissoes/pessoas'),
  finComissaoGestorVenda: (pagamentoId: number, corretorId: number) => request<any>('/financeiro/comissoes/gestor-venda', { method: 'PATCH', body: { pagamentoId, corretorId } }),
  finCorretorPix: (corretorId: number, dados: { pix: string; titular?: string | null; documento?: string | null }) => request<any>(`/financeiro/corretores/${corretorId}/pix`, { method: 'PATCH', body: dados }),
  finComissaoDestino: (papel: string, dados: { nome: string; pix: string; documento?: string | null }) => request<any>(`/financeiro/comissoes/destino/${papel}`, { method: 'PATCH', body: dados }),
  finComissaoPagar: (body: { corretorId: number; from?: string; to?: string; metodo?: string; observacao?: string }) =>
    request<{ pagos: number; valorTotal: number; corretor?: string; message?: string }>('/financeiro/comissoes/pagar', { method: 'POST', body }),
  finComissaoEstornar: (body: { corretorId: number; from?: string; to?: string }) =>
    request<{ estornados: number; lancamentosCancelados?: number; corretor?: string; message?: string }>('/financeiro/comissoes/estornar', { method: 'POST', body }),
  finComissoesPlano: () => request<any>('/financeiro/comissoes-plano'),
  // Levantamento das vendas gravadas sem nota fiscal de 14/07 a 31/10 (só leitura, 02/11).
  rateioVendasSemNf: () => request<any>('/rateio/auditoria/vendas-sem-nf'),
  finPrevisaoEntrada: (params: { mes?: string; equipeId?: number; sala?: string } = {}) =>
    request<any>(`/financeiro/previsao-entrada${qs(params)}`),
  finPlanejamento: () => request<any>('/financeiro/planejamento'),
  finPagamentosSemana: (semana = 0) => request<any>(`/financeiro/pagamentos-semana?semana=${semana}`),
  finPainelDiretor: () => request<any>('/financeiro/painel-diretor'),
  finImportar: (lancamentos: any[]) => request<any>('/financeiro/importar', { method: 'POST', body: { lancamentos } }),
  finSicrediStatus: () => request<any>('/financeiro/sicredi/status'),
  finCancelarSicredi: (id: number) => request<{ ok: boolean }>(`/financeiro/lancamentos/${id}/cancelar-sicredi`, { method: 'POST' }),
  finPagarSicredi: (id: number) => request<{ ok: boolean }>(`/financeiro/lancamentos/${id}/pagar-sicredi`, { method: 'POST' }),
  finSicrediEnviar: () => request<any>('/financeiro/sicredi/enviar', { method: 'POST' }),
  finComprovantePdf: async (corretorId: number, params: any = {}) => {
    const r = await fetch(`${BASE}/financeiro/comissoes-por-corretor/${corretorId}/comprovante.pdf${qs(params)}`, {
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
    });
    if (!r.ok) throw new Error(`Falha ao gerar comprovante (${r.status})`);
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  finPdf: async (path: string, params: any = {}) => {
    const r = await fetch(`${BASE}${path}${qs(params)}`, {
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
    });
    if (!r.ok) throw new Error(`Falha ao gerar PDF (${r.status})`);
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },

  // Relatórios
  relKpis: (params: any = {}) => request<any>(`/relatorios/kpis${qs(params)}`),
  relSeries: (meses = 6) => request<any>(`/relatorios/series?meses=${meses}`),
  relFunil: (params: any = {}) => request<any>(`/relatorios/funil${qs(params)}`),
  relOrigem: (params: any = {}) => request<any>(`/relatorios/origem${qs(params)}`),
  relRanking: (params: any = {}) => request<any>(`/relatorios/ranking${qs(params)}`),
  relEmpreendimentos: () => request<any[]>('/relatorios/empreendimentos'),

  // Ranking mensal (fechamento dia 30/31 + confirmação 5º dia útil)
  rankMensalLista: () => request<any[]>('/ranking-mensal'),
  rankMensalGet: (ano: number, mes: number) => request<any>(`/ranking-mensal/${ano}/${mes}`),
  rankMensalFechar: (ano: number, mes: number) => request<any>(`/ranking-mensal/${ano}/${mes}/fechar`, { method: 'POST' }),
  rankMensalConfirmar: (ano: number, mes: number) => request<any>(`/ranking-mensal/${ano}/${mes}/confirmar`, { method: 'POST' }),

  // Acessos
  acessosResumo: () => request<any>('/acessos/resumo'),

  // Agenda
  agenda: (params: any = {}) => request<any[]>(`/agenda${qs(params)}`),
  agendaExecutivos: () => request<any[]>('/agenda/executivos'),
  agendaCreate: (data: any) => request<any>('/agenda', { method: 'POST', body: data }),
  agendaUpdate: (id: number, data: any) => request<any>(`/agenda/${id}`, { method: 'PATCH', body: data }),
  agendaDelete: (id: number) => request<any>(`/agenda/${id}`, { method: 'DELETE' }),
  agendaLimparConcluidos: () => request<{ removidos: number }>('/agenda/limpar-concluidos', { method: 'POST' }),

  // IA
  iaStatus: () => request<any>('/ia/status'),
  iaAssistente: (pergunta: string) => request<any>('/ia/assistente', { method: 'POST', body: { pergunta } }),

  // Biblioteca dos gestores
  bibliotecaItens: () => request<any[]>('/biblioteca'),
  bibliotecaCriar: (data: any) => request<any>('/biblioteca', { method: 'POST', body: data }),
  bibliotecaRemover: (id: number) => request<{ ok: boolean }>(`/biblioteca/${id}`, { method: 'DELETE' }),

  // Users
  users: () => request<any[]>('/users'),
  meProfile: () => request<import('./auth').User & { aniversarioHoje?: boolean }>('/users/me'),
  meUpdate: (data: { name?: string; phone?: string | null; dataNascimento?: string | null; avatarUrl?: string | null; creci?: string | null; emiteNotaFiscal?: boolean }) =>
    request<any>('/users/me', { method: 'PATCH', body: data }),
  mePassword: (senhaAtual: string, novaSenha: string) =>
    request<{ ok: boolean }>('/users/me/password', { method: 'POST', body: { senhaAtual, novaSenha } }),
  meAniversarioSaudado: () =>
    request<{ ok: boolean }>('/users/me/aniversario-saudado', { method: 'POST' }),

  // Google Calendar
  googleCalendarStart: () =>
    request<{ authUrl?: string; faltaConfig?: boolean }>('/integracoes/google/start'),
  googleCalendarStatus: () =>
    request<{ conectado: boolean; email?: string; calendarioId?: string }>('/integracoes/google/status'),
  googleCalendarDisconnect: () =>
    request<{ ok: boolean }>('/integracoes/google/disconnect', { method: 'POST' }),
  googleCalendarSync: () =>
    request<{ importados: number; enviados: number }>('/integracoes/google/sync', { method: 'POST' }),

  // Conversations (VAI WhatsApp)
  conversations: (params: { q?: string; limit?: number; classificacao?: string; corretorId?: number; equipeId?: number; filtro?: string } = {}) =>
    request<{ pendente: any[]; atendendo: any[]; totalConversas?: number; carregadas?: number; countAguardando?: number; countParados?: number; busca?: string | null; vaiConfigured: boolean; metaConfigured: boolean }>(
      `/conversations${qs(params)}`,
    ),
  // "Me lembra de falar com esse lead depois" — cria tarefa c/ lembrete WhatsApp.
  // `quando` (ISO) tem prioridade; `horas` fica só pros atalhos rápidos.
  agendarRetorno: (leadId: number, arg: number | { quando: string }) =>
    request<{ ok: boolean; tarefaId: number; eventoId: number | null; quando: string }>(
      `/conversations/${leadId}/agendar-retorno`,
      { method: 'POST', body: typeof arg === 'number' ? { horas: arg } : arg },
    ),
  conversationGet: (leadId: number) => request<any>(`/conversations/${leadId}`),
  // Etiqueta de temperatura do lead (Quente/Morno/Frio) no Atendimento.
  setClassificacao: (leadId: number, classificacao: 'NOVO' | 'QUENTE' | 'MORNO' | 'FRIO') =>
    request<{ ok: boolean; classificacao: string }>(`/conversations/${leadId}/classificacao`, { method: 'PATCH', body: { classificacao } }),
  conversationSend: (
    leadId: number,
    texto: string,
    autor: 'CORRETOR' | 'IA' = 'CORRETOR',
    media?: { mediaUrl: string; mediaType: 'image' | 'video' | 'audio' | 'document'; fileName?: string },
  ) =>
    request<{
      mensagem: any;
      delivery: 'enviado' | 'simulado' | 'falha';
      canal: 'meta' | 'vai' | 'simulado';
      meta?: any;
      vai?: any;
    }>(`/conversations/${leadId}/messages`, { method: 'POST', body: { texto, autor, ...(media || {}) } }),
  // Nota interna na conversa — NÃO é enviada pro lead (registro roxo no thread)
  conversationNota: (leadId: number, texto: string) =>
    request<{ ok: boolean; id: number }>(`/conversations/${leadId}/nota`, { method: 'POST', body: { texto } }),
  // Tradutor do corretor: PT→en/es (mensagem a enviar) ou →pt (mensagem recebida).
  traduzir: (texto: string, idioma: 'en' | 'es' | 'pt') =>
    request<{ traducao: string; idioma: string }>(`/conversations/traduzir`, { method: 'POST', body: { texto, idioma } }),
  // IA do corretor no composer: corrigir escrita / melhorar mensagem. Só devolve
  // 2 opções — NÃO envia; o envio segue o fluxo normal (conversationSend).
  iaTexto: (texto: string, modo: 'corrigir' | 'melhorar', leadId?: number | null) =>
    request<{ modo: string; opcoes: Array<{ rotulo: string; texto: string }> }>(`/conversations/ia-texto`, { method: 'POST', body: { texto, modo, leadId } }),
  // Resumo da conversa pela IA (só leitura).
  conversationResumo: (leadId: number) =>
    request<{ itens: string[]; proximo: string }>(`/conversations/${leadId}/resumo`, { method: 'POST', body: {} }),
  // Transcrição de áudio (Whisper/OpenAI). Passa o messageId → o backend cacheia
  // na mensagem e não re-transcreve (nem re-cobra) nas próximas.
  transcreverAudio: (messageId: number) =>
    request<{ texto: string; cache?: boolean }>(`/conversations/transcrever`, { method: 'POST', body: { messageId } }),
  // Upload de mídia do chat → R2 (prefixo uploads). Retorna { url, key, size, contentType }.
  conversationUploadMedia: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const r = await fetch(`${BASE}/uploads?prefix=uploads`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: form,
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.error || j.message || 'upload_failed');
    }
    return r.json() as Promise<{ url: string; key: string; size: number; contentType: string }>;
  },
  conversationSync: (leadId: number) =>
    request<{ importados: number }>(`/conversations/${leadId}/sync`, { method: 'POST' }),
  vaiHealth: () =>
    request<{ ok: boolean; configured: boolean; reason?: string; apiBaseUrl?: string }>(
      '/conversations/_vai/health',
    ),
  metaHealth: () =>
    request<{
      ok: boolean;
      configured: boolean;
      reason?: string;
      phoneId?: string;
      displayNumber?: string;
      verifiedName?: string;
      qualityRating?: string;
      wabaId?: string;
    }>('/conversations/_meta/health'),
  metaNumbers: () =>
    request<{
      ok: boolean;
      configured: boolean;
      reason?: string;
      wabaId?: string;
      defaultPhoneId?: string;
      numbers: Array<{
        id: string;
        displayNumber?: string;
        verifiedName?: string;
        platformType?: string | null;
        codeVerification?: string | null;
        nameStatus?: string | null;
        qualityRating?: string | null;
        status?: string | null;
        cloudApi: boolean;
        ehDefault: boolean;
      }>;
    }>('/conversations/_meta/numbers'),
  metaRegister: (phoneId: string, pin: string) =>
    request<{ ok: boolean; error?: string; metaCode?: number }>(
      '/conversations/_meta/register',
      { method: 'POST', body: { phoneId, pin } },
    ),

  // ─── Fase A — BM (Business Managers) ─────────────────────────────
  bmList:    () => request<any[]>('/bm'),
  bmGet:     (id: number) => request<any>(`/bm/${id}`),
  bmCreate:  (data: any) => request<any>('/bm', { method: 'POST', body: data }),
  bmUpdate:  (id: number, data: any) => request<any>(`/bm/${id}`, { method: 'PATCH', body: data }),
  bmDelete:  (id: number) => request<{ ok: boolean }>(`/bm/${id}`, { method: 'DELETE' }),
  bmDeletePermanente: (id: number) => request<{ ok: boolean }>(`/bm/${id}/permanente`, { method: 'DELETE' }),
  bmDashboard: (id: number) => request<any>(`/bm/${id}/dashboard`),

  // ─── Fase A — Ranking ────────────────────────────────────────────
  ranking:       (params: any = {}) => request<any>(`/ranking${qs(params)}`),
  rankingFiliais: (params: any = {}) => request<any>(`/ranking/filiais${qs(params)}`),
  rankingEquipes: (params: any = {}) => request<any>(`/ranking/equipes${qs(params)}`),
  rankingMe:     (params: any = {}) => request<any>(`/ranking/me${qs(params)}`),

  // ─── Fase A — Painel TV ──────────────────────────────────────────
  painelTvState:   (params: any = {}) => request<any>(`/painel-tv/state${qs(params)}`),
  painelTvEventos: (params: any = {}) => request<any[]>(`/painel-tv/eventos${qs(params)}`),
  painelTvEquipes: () => request<any[]>('/painel-tv/equipes'),
  painelTvUnidades: () => request<any[]>('/painel-tv/unidades'),
  painelTvTeste:   (data: any) => request<any>('/painel-tv/teste', { method: 'POST', body: data }),

  // ─── Fase B — Distribuição Agendada ──────────────────────────────
  distribuicaoList:    () => request<any[]>('/distribuicao'),
  distribuicaoCreate:  (data: any) => request<any>('/distribuicao', { method: 'POST', body: data }),
  distribuicaoUpdate:  (id: number, data: any) => request<any>(`/distribuicao/${id}`, { method: 'PATCH', body: data }),
  distribuicaoDelete:  (id: number) => request<{ ok: boolean }>(`/distribuicao/${id}`, { method: 'DELETE' }),
  distribuicaoExecutar:(id: number) => request<any>(`/distribuicao/${id}/executar`, { method: 'POST' }),
  // Inteligência de Leads (painel marketing)
  inteligenciaLeads:      (params: Record<string, unknown> = {}) => request<any>(`/distribuicao/inteligencia${qs(params)}`),
  inteligenciaMapa:       () => request<{ mapa: any; exemplo: any }>('/distribuicao/inteligencia/mapa'),
  inteligenciaMapaSalvar: (mapa: any) => request<any>('/distribuicao/inteligencia/mapa', { method: 'PUT', body: { mapa } }),

  // ─── Fase B — Import Big Data ────────────────────────────────────
  importLeadsPreview:  (file: File) => {
    const fd = new FormData(); fd.append('arquivo', file);
    return fetch(`${BASE}/import-leads/preview`, { method: 'POST', headers: { Authorization: `Bearer ${Auth.token}` }, body: fd }).then((r) => r.json());
  },
  importLeadsExecutar: (file: File) => {
    const fd = new FormData(); fd.append('arquivo', file);
    return fetch(`${BASE}/import-leads/executar`, { method: 'POST', headers: { Authorization: `Bearer ${Auth.token}` }, body: fd }).then((r) => r.json());
  },
  importLeadsFiltrar:  (params: any = {}) => request<any>(`/import-leads/filtrar${qs(params)}`),
  // Heal: leads já importados que ficaram sem mensagem (sumiram do Atendimento/bolsão).
  importLeadsReparar:  () => request<{ normalizados: number; reparados: number; bolsaoSemMensagem: number }>('/import-leads/reparar-bolsao', { method: 'POST' }),
  // Histórico de planilhas importadas — sempre disponível pra repuxar o original.
  importLeadsArquivos: () => request<{ id: number; nomeArquivo: string; tamanho: number | null; totalLinhas: number | null; stats: any; userNome: string | null; createdAt: string; temArquivo: boolean }[]>('/import-leads/arquivos'),
  // Lotes de importação (pra limpar um import inteiro) + limpeza (dry-run por padrão).
  importLeadsLotes: () => request<{ lote: string; qtd: number; semProduto: number; comCorretor: number }[]>('/import-leads/lotes'),
  importLeadsLimparLote: (lote: string, confirmar: boolean) =>
    request<{ dryRun: boolean; lote: string; noLote: number; apagaveis: number; protegidos: number; apagados?: number }>('/import-leads/limpar-lote', { method: 'POST', body: { lote, confirmar } }),
  // Baixa o arquivo original (bucket privado → busca autenticada + força download).
  importLeadsBaixar: async (id: number, nome: string) => {
    const r = await fetch(`${BASE}/import-leads/arquivos/${id}/download`, { headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined });
    if (!r.ok) throw new Error('falha_ao_baixar');
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nome || `import-${id}`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  },

  // ─── Fase C — Remarketing ────────────────────────────────────────
  remarketingList:    () => request<any[]>('/remarketing'),
  remarketingGet:     (id: number) => request<any>(`/remarketing/${id}`),
  remarketingCreate:  (data: any) => request<any>('/remarketing', { method: 'POST', body: data }),
  remarketingUpdate:  (id: number, data: any) => request<any>(`/remarketing/${id}`, { method: 'PATCH', body: data }),
  remarketingAgendar: (id: number, quando?: string) => request<any>(`/remarketing/${id}/agendar`, { method: 'POST', body: { quando } }),
  remarketingCancelar:(id: number) => request<any>(`/remarketing/${id}/cancelar`, { method: 'POST' }),
  remarketingPreview: (id: number) => request<{ total: number; custoEstimado: number }>(`/remarketing/${id}/preview-segmento`),
  remarketingEnvios:  (id: number) => request<any[]>(`/remarketing/${id}/envios`),

  // Régua de cadência (NAO_RESPONDEU / RESPONDEU_24H)
  reguaList:            () => request<any[]>('/reguas'),
  reguaGet:             (id: number) => request<any>(`/reguas/${id}`),
  reguaCreate:          (data: any) => request<any>('/reguas', { method: 'POST', body: data }),
  reguaUpdate:          (id: number, data: any) => request<any>(`/reguas/${id}`, { method: 'PATCH', body: data }),
  reguaSetPassos:       (id: number, passos: any[]) => request<any[]>(`/reguas/${id}/passos`, { method: 'PUT', body: { passos } }),
  reguaExecucoes:       (id: number, params: { status?: string; limit?: number; offset?: number } = {}) =>
    request<{ itens: any[]; total: number }>(`/reguas/${id}/execucoes${qs(params)}`),
  reguaIniciar:         (reguaId: number, leadId: number) => request<any>(`/reguas/${reguaId}/leads/${leadId}/iniciar`, { method: 'POST' }),
  reguaCancelarExecucao:(execId: number) => request<any>(`/reguas/execucoes/${execId}/cancelar`, { method: 'POST' }),

  // ─── Fase C — Custos Meta ────────────────────────────────────────
  metaCustosResumo: (dias = 30) => request<any>(`/meta-custos/resumo?dias=${dias}`),
  metaCustosSerie:  (dias = 30) => request<any[]>(`/meta-custos/serie?dias=${dias}`),

  // ─── Consulta CNPJ (Receita via BrasilAPI/Minha Receita, cache 24h) ─
  consultaCnpj: (cnpj: string) => request<any>(`/consulta-cnpj/${cnpj}`),

  // ─── Protocolo de venda (PDF p/ construtora — Administrativo de Vendas) ─
  vendaProtocoloAbrir: async (id: number) => {
    const r = await fetch(`${BASE}/vendas/${id}/protocolo`, {
      headers: { Authorization: `Bearer ${Auth.token || ''}` },
    });
    if (!r.ok) throw new Error(`Falha ao gerar protocolo (HTTP ${r.status})`);
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },

  // ─── Fase D — Landing Pages ──────────────────────────────────────
  lpList:    () => request<any[]>('/lp'),
  lpCreate:  (data: any) => request<any>('/lp', { method: 'POST', body: data }),
  lpUpdate:  (id: number, data: any) => request<any>(`/lp/${id}`, { method: 'PATCH', body: data }),
  lpDelete:  (id: number) => request<{ ok: boolean }>(`/lp/${id}`, { method: 'DELETE' }),

  // ─── Fase E — Painel Executivo ───────────────────────────────────
  execEmpresa:    (params: any = {}) => request<any>(`/executivo/empresa${qs(params)}`),
  execCorretores: (params: any = {}) => request<any>(`/executivo/corretores${qs(params)}`),
  execFiliais:    (params: any = {}) => request<any>(`/executivo/filiais${qs(params)}`),
  execCidades:    (params: any = {}) => request<any>(`/executivo/cidades${qs(params)}`),

  // ─── Fase F — Verificação Meta ───────────────────────────────────
  metaAuditar: (url: string, cnpjEsperado?: string, razaoSocialEsperada?: string) =>
    request<any>('/meta-verificacao/auditar', { method: 'POST', body: { url, cnpjEsperado, razaoSocialEsperada } }),
  metaAuditoriaUltima: () => request<any>('/meta-verificacao/ultima'),

  // ─── Fase B — SLA visibility ─────────────────────────────────────
  slaStatus: () => request<{
    alerta: any[]; fila: any[]; redistribuir: any[]; historico: any[];
  }>('/roletas/sla'),

  // ─── Fase D — Heatmap viewer ─────────────────────────────────────
  heatmapPagina: (pagina: string, dias = 7) => request<any>(`/heatmap/pagina/${encodeURIComponent(pagina)}?dias=${dias}`),

  // ─── Sprint 1 (Imobilead parity) ──────────────────────────────────
  // M15: Transferências
  transferenciasList: (params: any = {}) => request<any[]>(`/transferencias${qs(params)}`),
  transferenciaReverterGrupo: (transferenciaId: number) =>
    request<{ ok: boolean; revertidos: number; pulados: number }>('/transferencias/reverter-grupo', { method: 'POST', body: { transferenciaId } }),
  transferenciasLead: (leadId: number) => request<any[]>(`/transferencias/lead/${leadId}`),
  transferenciasCorretor: (corretorId: number) => request<any[]>(`/transferencias/corretor/${corretorId}`),
  transferir: (data: { leadId: number; paraCorretorId?: number | null; motivo?: string; observacao?: string | null }) =>
    request<any>('/transferencias', { method: 'POST', body: data }),
  // M16: KPIs Agendamento
  agendaKpis: (params: any = {}) => request<{ hoje: number; semana: number; atrasados: number; concluidos: number; proximos: number }>(`/agenda/kpis${qs(params)}`),
  // M21: Preferences
  preferencesMe: () => request<any>('/preferences/me'),
  preferencesUpdate: (data: any) => request<any>('/preferences/me', { method: 'PUT', body: data }),
  // ─── Sprint 2 ─────────────────────────────────────────────────────
  // M7: Mappings
  mappingsList:   (params: any = {}) => request<any[]>(`/mappings${qs(params)}`),
  mappingCreate:  (data: any) => request<any>('/mappings', { method: 'POST', body: data }),
  mappingUpdate:  (id: number, data: any) => request<any>(`/mappings/${id}`, { method: 'PATCH', body: data }),
  mappingDelete:  (id: number) => request<{ ok: boolean }>(`/mappings/${id}`, { method: 'DELETE' }),
  // M17: Hierarquia diretor→corretor
  corretorAtribuirDiretor: (id: number, diretorId: number | null) =>
    request<any>(`/corretores/${id}/diretor`, { method: 'PATCH', body: { diretorId } }),
  meusCorretores: () => request<any[]>('/corretores/meus-corretores'),
  // M19: Auditoria de exclusões
  auditoriaExclusoes: (params: any = {}) => request<any[]>(`/auditoria/exclusoes${qs(params)}`),
  auditoriaEntidades: () => request<{ entidade: string; total: number }[]>('/auditoria/entidades'),

  // ─── Sprint 3-5 ───────────────────────────────────────────────────
  // H1: FB OAuth
  fbHealth:   () => request<{ configured: boolean }>('/fb-oauth/health'),
  fbAuthUrl:  () => request<{ url: string }>('/fb-oauth/auth-url'),
  fbCallback: (code: string) => request<any>('/fb-oauth/callback', { method: 'POST', body: { code } }),
  fbLinkBM:   (data: any) => request<any>('/fb-oauth/link-bm', { method: 'POST', body: data }),
  fbForms:    (bmId: number) => request<any[]>(`/fb-oauth/forms/${bmId}`),
  fbSync:     (bmId: number, formId: string) => request<any>(`/fb-oauth/sync/${bmId}`, { method: 'POST', body: { formId } }),
  // M8: CAPI
  capiList:   () => request<any[]>('/capi'),
  capiCreate: (data: any) => request<any>('/capi', { method: 'POST', body: data }),
  capiUpdate: (id: number, data: any) => request<any>(`/capi/${id}`, { method: 'PATCH', body: data }),
  capiDelete: (id: number) => request<{ ok: boolean }>(`/capi/${id}`, { method: 'DELETE' }),
  // Bolsão de Oportunidades (leads sem corretor) + direcionamento
  bolsaoOportunidades: (params: any = {}) => request<{ total: number; page: number; pageSize: number; leads: any[] }>(`/bolsoes/oportunidades${qs(params)}`),
  bolsaoOportunidadesIds: (params: any = {}) => request<{ ids: number[] }>(`/bolsoes/oportunidades/ids${qs(params)}`),
  bolsaoDirecionar: (body: { leadIds: number[]; corretorId?: number; corretorIds?: number[]; equipeId?: number; telefoneVisivel?: boolean; assumir?: boolean }) =>
    request<{ direcionados: number; jaAtribuidos: number; porCorretor: Record<string, number> }>('/bolsoes/direcionar', { method: 'POST', body }),
  // Base de leads da equipe (leads de corretores desativados; o gestor redistribui).
  baseEquipe: (params: { equipeId?: number; classificacao?: string } = {}) =>
    request<{ bases: Array<{ id: number; equipeId: number | null; equipe: string | null }>; leads: any[] }>(`/bolsoes/base-equipe${qs(params)}`),
  // Config: telefone visível por formulário
  configTelefoneFormularios: () => request<{ formularios: { nome: string; leads: number; visivel: boolean }[]; visiveis: string[] }>('/leads/config/telefone-formularios'),
  salvarConfigTelefoneFormularios: (visiveis: string[]) => request<{ ok: boolean }>('/leads/config/telefone-formularios', { method: 'PUT', body: { visiveis } }),
  // Campos personalizados
  camposCustom: () => request<any[]>('/campos-custom'),
  campoCustomCreate: (data: any) => request<any>('/campos-custom', { method: 'POST', body: data }),
  campoCustomUpdate: (id: number, data: any) => request<any>(`/campos-custom/${id}`, { method: 'PATCH', body: data }),
  campoCustomDelete: (id: number) => request<{ ok: boolean }>(`/campos-custom/${id}`, { method: 'DELETE' }),
  leadCamposCustom: (leadId: number) => request<any[]>(`/campos-custom/lead/${leadId}`),
  leadCamposCustomSet: (leadId: number, valores: Record<number, string>) =>
    request<{ ok: boolean }>(`/campos-custom/lead/${leadId}`, { method: 'PUT', body: { valores } }),
  // M4: Bolsões múltiplos (legado)
  bolsoesList:   () => request<any[]>('/bolsoes'),
  bolsaoCreate:  (data: any) => request<any>('/bolsoes', { method: 'POST', body: data }),
  bolsaoUpdate:  (id: number, data: any) => request<any>(`/bolsoes/${id}`, { method: 'PATCH', body: data }),
  bolsaoDelete:  (id: number) => request<{ ok: boolean }>(`/bolsoes/${id}`, { method: 'DELETE' }),
  // M22: Onboarding
  onboardingStatus: () => request<any>('/onboarding/status'),

  // ─── Financeiro Pons (rateio + sócios + fechamento + lote Sicredi) ───
  rateioSimular: (data: any) => request<any>('/rateio/simular', { method: 'POST', body: data }),
  rateioVenda:   (id: number) => request<any>(`/rateio/venda/${id}`),
  rateioAplicar: (id: number) => request<any>(`/rateio/aplicar/${id}`, { method: 'POST' }),
  rateioPoliticaDefault: (unidadeId?: number) =>
    request<any>(`/rateio/politica-default${unidadeId ? `?unidadeId=${unidadeId}` : ''}`),
  rateioPoliticas: (unidadeId?: number) =>
    request<any[]>(`/rateio/politica${unidadeId ? `?unidadeId=${unidadeId}` : ''}`),
  rateioPoliticaCreate: (data: any) => request<any>('/rateio/politica', { method: 'POST', body: data }),
  rateioPoliticaUpdate: (id: number, data: any) => request<any>(`/rateio/politica/${id}`, { method: 'PATCH', body: data }),

  sociosList: () => request<{ socios: any[]; somaParticipacaoAtivos: number }>('/socios'),
  socioCreate: (data: any) => request<any>('/socios', { method: 'POST', body: data }),
  socioUpdate: (id: number, data: any) => request<any>(`/socios/${id}`, { method: 'PATCH', body: data }),
  socioDelete: (id: number) => request<{ ok: boolean }>(`/socios/${id}`, { method: 'DELETE' }),

  unidadesList: () => request<any[]>('/unidades'),
  unidadeEmpresas: () => request<{ key: string; razaoSocial: string; cnpj: string; creci: string; endereco: string }[]>('/unidades/empresas'),
  empresaUpdate: (key: string, data: any) => request<any>(`/unidades/empresas/${key}`, { method: 'PATCH', body: data }),
  participacaoGet: (unidadeId: number) => request<{ itens: any[]; soma: number; ok: boolean }>(`/unidades/${unidadeId}/participacao`),
  participacaoSet: (unidadeId: number, itens: any[]) => request<{ itens: any[] }>(`/unidades/${unidadeId}/participacao`, { method: 'PUT', body: { itens } }),
  unidadeCreate: (data: any) => request<any>('/unidades', { method: 'POST', body: data }),
  unidadeUpdate: (id: number, data: any) => request<any>(`/unidades/${id}`, { method: 'PATCH', body: data }),
  // Filial sem gestor: vendas já lançadas que ainda têm parcela de gestor (prévia) e o ajuste.
  semGestorPrevia: (unidadeId: number) => request<{ unidade: any; vendas: any[] }>(`/rateio/sem-gestor/${unidadeId}/previa`),
  semGestorAplicar: (unidadeId: number) => request<{ ok: boolean; ajustadas: number; vendas: any[] }>(`/rateio/sem-gestor/${unidadeId}/aplicar`, { method: 'POST' }),
  unidadeDelete: (id: number) => request<{ ok: boolean }>(`/unidades/${id}`, { method: 'DELETE' }),

  fechamentoList: () => request<any[]>('/fechamento'),
  fechamentoMes:  (ano: number, mes: number) => request<any>(`/fechamento/${ano}/${mes}`),
  fechamentoGerar:  (ano: number, mes: number) => request<any>(`/fechamento/${ano}/${mes}/gerar`, { method: 'POST' }),
  fechamentoFechar: (id: number) => request<any>(`/fechamento/${id}/fechar`, { method: 'POST' }),
  fechamentoPagarRateio: (rateioId: number) => request<any>(`/fechamento/rateio/${rateioId}/pagar`, { method: 'POST' }),

  // Impostos (Lucro Presumido)
  impostosAno: (ano: number) => request<any>(`/impostos/${ano}`),
  impostosAliquotas: () => request<any>('/impostos/aliquotas'),
  impostosSetAliquotas: (parcial: any) => request<any>('/impostos/aliquotas', { method: 'PUT', body: parcial }),

  multipagEmpresas: () => request<{ empresa: string; nome: string; cnpj: string | null; disponivel: boolean; ambiente: string; temCredenciais: boolean; temCertificado: boolean; temConta: boolean }[]>('/sicredi-multipag/empresas'),
  multipagConfig: (empresa = 'MATRIZ') => request<{ empresa: string; nome: string; cnpj: string | null; temConta: boolean; disponivel: boolean; ambiente: string; temCredenciais: boolean; temCertificado: boolean; clientIdFinal: string | null; conta: string | null; cooperativa: string | null; modoLote?: 'api' | 'socio' }>(`/sicredi-multipag/config?empresa=${empresa}`),
  multipagSalvarCredenciais: (dados: { empresa: string; clientId: string; clientSecret: string; cooperativa?: string; conta?: string }) => request<{ ok: boolean; ambiente: string; clientIdFinal: string }>('/sicredi-multipag/credenciais', { method: 'PUT', body: dados }),
  multipagWebhookStatus: (empresa = 'MATRIZ') => request<{ disponivel: boolean; cadastrado?: boolean; confere?: boolean; erro?: string; motivo?: string }>(`/sicredi-multipag/webhook-status?empresa=${empresa}`),
  multipagWebhookRegistrar: (empresa = 'MATRIZ') => request<{ ok: boolean; urlCallback: string }>('/sicredi-multipag/webhook/registrar', { method: 'POST', body: { empresa } }),
  multipagModoAutomatico: (ligar: boolean) => request<{ ok: boolean; modoLote: 'api' | 'socio' }>('/sicredi-multipag/modo-automatico', { method: 'PUT', body: { ligar } }),
  multipagTestarConexao: (empresa = 'MATRIZ') => request<{ ok: boolean; etapa: string; ambiente: string; mensagem: string }>(`/sicredi-multipag/testar-conexao?empresa=${empresa}`),
  loteSicrediList: () => request<any[]>('/sicredi-lote'),
  loteSicrediProxima: () => request<{ dataExecucao: string; total: number; valor: number; lancamentos: any[] }>('/sicredi-lote/proxima'),
  loteSicrediPreparar: () => request<any>('/sicredi-lote/preparar', { method: 'POST' }),
  loteSicrediEnviar: (id: number) => request<any>(`/sicredi-lote/${id}/enviar`, { method: 'POST' }),
  loteSicrediLancamentos: (id: number) => request<any[]>(`/sicredi-lote/${id}/lancamentos`),
  loteSicrediCancelar: (id: number) => request<{ ok: boolean }>(`/sicredi-lote/${id}/cancelar`, { method: 'POST' }),

  // ─── Sem Fila — vitrine de leads sem distribuição ────────────────
  semFilaList: () => request<any[]>('/sem-fila'),
  semFilaPegar: (id: number) => request<{ ok: boolean }>(`/sem-fila/${id}/pegar`, { method: 'POST' }),

  // ─── Cobrança — emissão de boletos + remessa (Sicredi) ───────────
  boletosList: (status?: string) => request<any[]>(`/boletos${status ? `?status=${status}` : ''}`),
  boletosPendentes: () => request<{ total: number; valorCentavos: number; ids: number[] }>('/boletos/remessa/pendentes'),
  boletoEmitir: (data: any) => request<any>('/boletos', { method: 'POST', body: data }),
  boletoStatus: (id: number, status: string) => request<any>(`/boletos/${id}`, { method: 'PATCH', body: { status } }),
  boletoCobrancaConfig: () => request<any>('/boletos/config'),
  boletoCobrancaConfigSet: (data: any) => request<any>('/boletos/config', { method: 'PUT', body: data }),
  // Abre o PDF do boleto numa nova aba (precisa do header de auth → via blob).
  boletoPdf: async (id: number) => {
    const r = await fetch(`${BASE}/boletos/${id}/pdf`, { headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined });
    if (!r.ok) throw new Error('pdf_failed');
    const url = URL.createObjectURL(await r.blob());
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  },
  // Gera e baixa o arquivo de remessa (.rem) dos boletos pendentes.
  boletoRemessaBaixar: async (ids?: number[]) => {
    const r = await fetch(`${BASE}/boletos/remessa`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(Auth.token ? { Authorization: `Bearer ${Auth.token}` } : {}) },
      body: JSON.stringify({ ids }),
    });
    if (r.status === 409) throw new Error('sem_boletos_pendentes');
    if (!r.ok) throw new Error('remessa_failed');
    const nome = r.headers.get('X-Remessa-Arquivo') || 'remessa.rem';
    const total = r.headers.get('X-Remessa-Total') || '0';
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return { nome, total: Number(total) };
  },

  // ─── Fase G — Insights IA do Corretor ────────────────────────────
  insightsMe:        () => request<any[]>('/insights/me'),
  insightsCorretor:  (id: number) => request<any[]>(`/insights/corretor/${id}`),
  insightVisualizado:(id: number) => request<{ ok: boolean }>(`/insights/${id}/visualizado`, { method: 'POST' }),
  insightsRodar:     () => request<{ ok: boolean }>('/insights/rodar', { method: 'POST' }),

  // ─── Agente IA (atendimento de lead) ─────────────────────────────
  agenteIaStatus: () => request<{ configurado: boolean; provider: string; model: string; tom: string; temBaseConhecimento: boolean }>('/ia/agente/status'),
  agenteIaConfig:  () => request<Record<string, string>>('/ia/agente/config'),
  agenteIaSave:    (data: Record<string, string>) => request<{ ok: boolean }>('/ia/agente/config', { method: 'PUT', body: data }),

  // ─── Agente IA (resumidor de reuniões) ───────────────────────────
  agenteReuniaoStatus: () => request<{ configurado: boolean; provider: string; model: string; tom: string; temBaseConhecimento: boolean }>('/ia/agente/reuniao/status'),
  agenteReuniaoConfig: () => request<Record<string, string>>('/ia/agente/reuniao/config'),
  agenteReuniaoSave:   (data: Record<string, string>) => request<{ ok: boolean }>('/ia/agente/reuniao/config', { method: 'PUT', body: data }),

  // ─── Reuniões (upload .mp4 → transcrição + resumo) ───────────────
  reunioes:       () => request<any[]>('/reunioes'),
  reuniao:        (id: number) => request<any>(`/reunioes/${id}`),
  reuniaoRenomear:(id: number, titulo: string) => request<any>(`/reunioes/${id}`, { method: 'PATCH', body: { titulo } }),
  reuniaoDelete:  (id: number) => request<{ ok: boolean }>(`/reunioes/${id}`, { method: 'DELETE' }),
  reuniaoUpload:  async (file: File, titulo: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (titulo) fd.append('titulo', titulo);
    const r = await fetch(`${BASE}/reunioes/upload`, {
      method: 'POST',
      headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined,
      body: fd,
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || `upload_${r.status}`);
    return r.json();
  },

  // ─── Equipe (hierarquia, departamentos, usuários, níveis) ───────
  equipeUsers:         (q = '') => request<any[]>(`/equipe/users${q ? '?q=' + encodeURIComponent(q) : ''}`),
  equipeUserCreate:    (data: any) => request<any>('/equipe/users', { method: 'POST', body: data }),
  equipeUserUpdate:    (id: number, data: any) => request<any>(`/equipe/users/${id}`, { method: 'PATCH', body: data }),
  equipeUserDelete:    (id: number) => request<{ ok: boolean }>(`/equipe/users/${id}`, { method: 'DELETE' }),
  equipeUserToggleActive: (id: number) => request<{ ok: boolean; active: boolean }>(`/equipe/users/${id}/toggle-active`, { method: 'POST' }),

  // Liberação de cadastro aberto (papel ANALISTA + diretoria).
  acessoPendentes:     () => request<{ pendentes: any[]; atribuiveis: string[] }>('/acesso-pendente'),
  acessoAprovar:       (id: number, role: string) => request<{ ok: boolean; user: any }>(`/acesso-pendente/${id}/aprovar`, { method: 'POST', body: { role } }),
  acessoRecusar:       (id: number) => request<{ ok: boolean }>(`/acesso-pendente/${id}/recusar`, { method: 'POST' }),

  equipeDepartments:   () => request<any[]>('/equipe/departments'),
  equipeDepartmentCreate: (data: any) => request<any>('/equipe/departments', { method: 'POST', body: data }),
  equipeDepartmentUpdate: (id: number, data: any) => request<any>(`/equipe/departments/${id}`, { method: 'PATCH', body: data }),
  equipeDepartmentDelete: (id: number) => request<{ ok: boolean }>(`/equipe/departments/${id}`, { method: 'DELETE' }),

  equipeLevels:        () => request<any[]>('/equipe/hierarchy/levels'),
  equipeLevelCreate:   (data: any) => request<any>('/equipe/hierarchy/levels', { method: 'POST', body: data }),
  equipeLevelUpdate:   (id: number, data: any) => request<any>(`/equipe/hierarchy/levels/${id}`, { method: 'PATCH', body: data }),
  equipeLevelDelete:   (id: number) => request<{ ok: boolean }>(`/equipe/hierarchy/levels/${id}`, { method: 'DELETE' }),

  equipeEquipesList:   () => request<any[]>('/equipe/equipes'),
  equipeHierarchyTree: () => request<{ roots: any[]; totalUsers: number }>('/equipe/hierarchy/tree'),

  // ─── Lead — aceitar / liberar contato ────────────────────────────
  leadAceitar: (id: number) => request<{ ok: boolean; nome: string; estadoAtendimento: string }>(`/leads/${id}/aceitar`, { method: 'POST' }),
  leadLiberarContato: (id: number, justificativa?: string) =>
    request<{ ok: boolean; telefone?: string; jaLiberado?: boolean; pendente?: boolean; message?: string }>(
      `/leads/${id}/liberar-contato`,
      { method: 'POST', body: { justificativa: justificativa || null } },
    ),
  // Gestor: lista solicitações pendentes de liberação de contato
  liberacoesPendentes: () =>
    request<{ pendentes: Array<{ id: number; leadNome: string; solicitante: string; motivo: string; solicitadaEm: string }> }>(
      '/leads/liberacoes-pendentes',
    ),
  // Gestor: aprova ou reprova a solicitação de liberação
  liberacaoDecidir: (id: number, aprovar: boolean) =>
    request<{ ok: boolean; aprovado: boolean }>(
      `/leads/${id}/liberar-contato/decidir`,
      { method: 'POST', body: { aprovar } },
    ),

  // ─── WhatsApp templates (Meta Cloud) ────────────────────────────
  whatsappTemplates: (refresh = false) =>
    request<{ items: Array<{
      name: string;
      language: string;
      status: string;
      category: string;
      components: any[];
      bodyText: string;
      varCount: number;
    }>; cached: boolean; reason?: string }>(`/whatsapp/templates${refresh ? '?refresh=1' : ''}`),
  // Gestão de templates (tela Templates): lista TODOS os status, exclui e testa
  whatsappTemplatesAll: () => request<{ items: any[]; reason?: string }>('/whatsapp/templates?all=1'),
  whatsappTemplateDelete: (name: string) => request<{ ok: boolean }>(`/whatsapp/templates/${name}`, { method: 'DELETE' }),
  whatsappTemplateTestSend: (body: { name: string; telefone: string; bodyParams?: string[]; headerDocumentUrl?: string }) =>
    request<{ ok: boolean }>('/whatsapp/templates/test-send', { method: 'POST', body }),
  whatsappSendTemplate: (leadId: number, body: { name: string; language?: string; bodyParams: string[] }) =>
    request<{ ok: boolean; messageId: number; externalId?: string }>(
      `/whatsapp/leads/${leadId}/send-template`,
      { method: 'POST', body },
    ),
  // Cria/submete um template à Meta (entra PENDING, aprova em minutos/horas).
  whatsappTemplateCreate: (body: {
    name: string; category?: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
    language?: string; bodyText: string; footer?: string; example?: string[];
    comLogo?: boolean; headerDocument?: boolean; botao?: { text: string; url: string };
  }) =>
    request<{ ok: boolean; id: string; status: string; name: string; category: string; language: string }>(
      '/whatsapp/templates',
      { method: 'POST', body },
    ),

  // ─── DEV panel ───────────────────────────────────────────────────
  devFeedback:        (limit = 200) => request<{ data: any[]; total: number }>(`/dev/feedback?limit=${limit}`),
  devFeedbackAnalyze: (body: { description: string; type?: string; currentUrl?: string; userAgent?: string }) =>
    request<{ analysis: string }>('/dev/feedback/analyze', { method: 'POST', body }),
  devAudit: (params: { action?: string; userId?: number; since?: string; limit?: number } = {}) =>
    request<{ data: any[]; total: number }>(`/dev/audit${qs(params)}`),
  devDeliveryStats: () =>
    request<{ rows: Array<{ period: string; total: number }>; meta?: { generatedAt: string } }>(
      '/dev/messages/delivery-stats',
    ),
  devNotifications: () => request<{ data: any[]; unread: number }>('/dev/notifications'),
  devNotificationsReadAll: () => request<{ ok: boolean }>('/dev/notifications/read-all', { method: 'POST' }),

  // ─── Notificações in-app (sino da topbar — próprias do usuário) ──
  notifications: () => request<{ data: any[]; unread: number }>('/notifications'),
  notificationsReadAll: () => request<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }),
  metricsSnapshot: (slow = false) => request<any>(`/_metrics${slow ? '?slow=1' : ''}`),

  // ─── Bug report ──────────────────────────────────────────────────
  // Multipart — usa fetch direto pra preservar Content-Type boundary
  feedbackSubmit: async (form: FormData) => {
    const headers: Record<string, string> = {};
    if (Auth.token) headers.Authorization = `Bearer ${Auth.token}`;
    const res = await fetch(BASE + '/feedback', { method: 'POST', headers, body: form });
    if (!res.ok) {
      const details = await res.json().catch(() => ({}));
      throw new ApiError(details.message || details.error || `Erro HTTP ${res.status}`, res.status, details);
    }
    return res.json() as Promise<{ ok: boolean; adminsNotified: number; screenshotUrl: string | null }>;
  },

  // Área pessoal (privada — gate por e-mail no backend)
  pessoalFinancas: () =>
    request<{ categorias: any[]; meses: { ano: number; mes: number }[] }>('/pessoal/financas'),
  pessoalCategoriaCreate: (data: { nome: string; grupo?: string | null; ordem?: number }) =>
    request<any>('/pessoal/financas/categorias', { method: 'POST', body: data }),
  pessoalCategoriaUpdate: (id: number, data: { nome?: string; grupo?: string | null; ordem?: number }) =>
    request<any>(`/pessoal/financas/categorias/${id}`, { method: 'PATCH', body: data }),
  pessoalCategoriaDelete: (id: number) =>
    request<any>(`/pessoal/financas/categorias/${id}`, { method: 'DELETE' }),
  pessoalValorSet: (data: { categoriaId: number; ano: number; mes: number; valor: number | null }) =>
    request<any>('/pessoal/financas/valores', { method: 'PUT', body: data }),

  // ── Campanhas (Broadcast WhatsApp) ──
  campanhas: () => request<{ campanhas: any[]; kpis: any }>('/campanhas'),
  campanha: (id: number) => request<any>(`/campanhas/${id}`),
  campanhaAudienciaPreview: (data: any) =>
    request<{ total: number; amostra: string[] }>('/campanhas/audiencia/preview', { method: 'POST', body: data }),
  campanhaCreate: (data: any) => request<any>('/campanhas', { method: 'POST', body: data }),
  // ─── Central de Campanhas (Pons 10/11) ───
  centralPainel: () => request<any>('/central-campanhas/painel'),
  centralOpcoes: () => request<any>('/central-campanhas/publico/opcoes'),
  centralPublicoPreview: (filtro: any) => request<any>('/central-campanhas/publico/preview', { method: 'POST', body: { filtro } }),
  centralPublicoMarcar: (body: any) => request<any>('/central-campanhas/publico/marcar', { method: 'POST', body }),
  centralTags: () => request<any[]>('/central-campanhas/tags'),
  centralTagCriar: (nome: string, cor?: string) => request<any>('/central-campanhas/tags', { method: 'POST', body: { nome, cor } }),
  centralTagApagar: (id: number) => request<any>(`/central-campanhas/tags/${id}`, { method: 'DELETE' }),
  centralListas: () => request<any[]>('/central-campanhas/listas'),
  centralListaDoFiltro: (nome: string, filtro: any) => request<any>('/central-campanhas/listas/do-filtro', { method: 'POST', body: { nome, filtro } }),
  centralLerPlanilha: async (file: File) => {
    const form = new FormData();
    form.append('arquivo', file);
    const r = await fetch(`${BASE}/central-campanhas/listas/ler`, { method: 'POST', headers: Auth.token ? { Authorization: `Bearer ${Auth.token}` } : undefined, body: form });
    if (!r.ok) { const details = await r.json().catch(() => ({})); throw new ApiError(mensagemDeErro(r.status, details), r.status, details); }
    return r.json() as Promise<{ total: number; cabecalhos: string[]; mapa: Record<string, string | null>; linhas: any[] }>;
  },
  centralListaImportar: (body: any) => request<any>('/central-campanhas/listas/importar', { method: 'POST', body }),
  centralListaApagar: (id: number) => request<any>(`/central-campanhas/listas/${id}`, { method: 'DELETE' }),
  centralFollowups: () => request<any[]>('/central-campanhas/followups'),
  centralFollowupModelo: () => request<any>('/central-campanhas/followups/modelo'),
  centralFollowupSalvar: (id: number | null, body: any) => request<any>(id ? `/central-campanhas/followups/${id}` : '/central-campanhas/followups', { method: id ? 'PUT' : 'POST', body }),
  centralFollowupApagar: (id: number) => request<any>(`/central-campanhas/followups/${id}`, { method: 'DELETE' }),
  centralEtapas: () => request<any[]>('/central-campanhas/etapas'),
  centralEtapasSalvar: (etapas: any[]) => request<any[]>('/central-campanhas/etapas', { method: 'PUT', body: { etapas } }),
  centralKanban: (params: { campanhaId?: number | ''; busca?: string } = {}) => request<any>(`/central-campanhas/kanban?campanhaId=${params.campanhaId || ''}&busca=${encodeURIComponent(params.busca || '')}`),
  centralKanbanAnteriores: () => request<any>('/central-campanhas/kanban/importar-anteriores', { method: 'POST' }),
  centralKanbanMover: (destId: number, etapaId: number) => request<any>(`/central-campanhas/kanban/${destId}`, { method: 'PATCH', body: { etapaId } }),
  centralRelatorio: (params: { campanhaId?: number | ''; de?: string; ate?: string } = {}) => request<any>(`/central-campanhas/relatorio?campanhaId=${params.campanhaId || ''}&de=${params.de || ''}&ate=${params.ate || ''}`),
  centralRelatorioLeads: (campanhaId: number) => request<any[]>(`/central-campanhas/relatorio/${campanhaId}/leads`),
  centralIaConfig: () => request<any>('/central-campanhas/ia/config'),
  centralIaSalvar: (body: any) => request<any>('/central-campanhas/ia/config', { method: 'PUT', body }),
  centralIaTestar: (body: any) => request<any>('/central-campanhas/ia/testar', { method: 'POST', body }),
  centralIaAjuste: (body: any) => request<any>('/central-campanhas/ia/ajustes', { method: 'POST', body }),
  centralIaAjusteApagar: (i: number) => request<any>(`/central-campanhas/ia/ajustes/${i}`, { method: 'DELETE' }),
  centralIaVozTestar: async () => {
    const r = await fetch(`${BASE}/central-campanhas/ia/voz/testar`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(Auth.token ? { Authorization: `Bearer ${Auth.token}` } : {}) }, body: '{}' });
    if (!r.ok) { const details = await r.json().catch(() => ({})); throw new ApiError(mensagemDeErro(r.status, details), r.status, details); }
    return URL.createObjectURL(await r.blob());
  },
  centralJornada: (destId: number) => request<any>(`/central-campanhas/jornada/${destId}`),
  campanhaEditar: (id: number, data: any) => request<any>(`/campanhas/${id}`, { method: 'PATCH', body: data }),
  campanhaEnviar: (id: number) => request<any>(`/campanhas/${id}/enviar`, { method: 'POST' }),
  campanhaDelete: (id: number) => request<{ ok: boolean }>(`/campanhas/${id}`, { method: 'DELETE' }),
  campanhaRelatorio: (id: number) => request<any>(`/campanhas/${id}/relatorio`),
};

/**
 * Stream URL para o EventSource. Inclui o JWT como query string porque
 * EventSource não permite headers customizados.
 */
export function streamUrl(token: string) {
  return `${BASE}/stream?access_token=${encodeURIComponent(token)}`;
}
