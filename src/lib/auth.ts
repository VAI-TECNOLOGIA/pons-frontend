// Auth e User — preserva os mesmos shapes do shared/api.js original
// localStorage keys idênticas ao sistema antigo para compatibilidade quando o backend for plugado.
import { capStorageGet, capStorageSet, capStorageRemove } from './capStorage';

export type Role =
  | 'CEO'
  | 'DIRETOR_COMERCIAL'
  | 'DIRETOR_FINANCEIRO'
  | 'FINANCEIRO'
  | 'DIRETOR_JURIDICO'
  | 'MARKETING'
  | 'ASSESSORA'
  | 'ASSESSORA_MARKETING'
  | 'GESTOR_TRAFEGO'
  | 'GESTOR_MARKETING'
  | 'CORRETOR'
  | 'GERENTE_EQUIPE'
  | 'SOCIO_UNIDADE'
  | 'GESTOR'
  | 'ADMINISTRATIVO'
  | 'ANALISTA'
  | 'DEV';

export interface User {
  id?: number;
  name: string;
  email?: string;
  role: Role;
  initials?: string;
  phone?: string | null;
  dataNascimento?: string | null;
  dataInicioEmpresa?: string | null;
  avatarUrl?: string | null;
  creci?: string | null;
  pix?: string | null; // chave PIX onde recebe comissão (a própria pessoa troca no Perfil)
  onboardingStatus?: string | null; // null/ATIVO = sem gating; PENDENTE_DOCS, AGUARDANDO_* prendem em /onboarding
  statusCadastro?: string | null; // AGUARDANDO_APROVACAO = cadastro aberto pendente → só vê Academia Pons até um Analista liberar
  podeEnviarNotificacao?: boolean; // liberação da tela Enviar notificação (papel OU liberação individual — decide o backend)
  modalidade?: string | null; // ESTAGIARIO | CORRETOR
  unidade?: { id: number; nome: string } | null;
  corretor?: {
    id: number;
    creci?: string | null;
    pixKey?: string | null;
    scoreAtual?: number;
    scoreMes?: number;
    scoreAno?: number;
    lidera?: boolean; // é líder formal de alguma equipe (libera tela Equipes pro corretor)
    envioWhatsappBloqueado?: boolean; // marketing bloqueou o envio de WhatsApp pelo sistema (19/10)
    emiteNotaFiscal?: boolean; // corretor emite a própria nota fiscal (03/11)
  } | null;
}

const TOKEN_KEY = 'pons.token';
const USER_KEY = 'pons.user';

export const Auth = {
  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  },
  get user(): User | null {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null;
    }
  },
  set(token: string, user: User) {
    const userStr = JSON.stringify(user);
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, userStr);
    // Dual-write: espelha no storage nativo (sobrevive à limpeza da WebView).
    capStorageSet(TOKEN_KEY, token);
    capStorageSet(USER_KEY, userStr);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    capStorageRemove(TOKEN_KEY);
    capStorageRemove(USER_KEY);
  },
};

// ── Hidratação no boot ──────────────────────────────────────────────────────
// Se a WebView zerou o localStorage mas o token ainda está no Preferences nativo,
// re-popula o localStorage ANTES de qualquer decisão de auth (evita o relogin
// fantasma ao reabrir o app). Também faz backfill: sessão já logada que nunca
// gravou no Preferences passa a gravar agora (fica resiliente na 1ª reabertura).
// No navegador é no-op (capStorage* retorna null / não faz nada).
// NÃO usar `let x = (async () => { ... finally { x = null } })()`: com usuário
// já logado o corpo roda 100% síncrono (nenhum await) e o finally executa
// antes de `x` existir → TDZ ReferenceError + unhandledrejection em todo boot.
async function hydrate(): Promise<void> {
  try {
    for (const key of [TOKEN_KEY, USER_KEY]) {
      const ls = localStorage.getItem(key);
      if (!ls) {
        const cap = await capStorageGet(key);
        if (cap) localStorage.setItem(key, cap);
      } else {
        capStorageSet(key, ls);
      }
    }
  } catch {
    // hidratação é best-effort — nunca pode travar/rejeitar o boot
  }
}
const _hydrating: Promise<void> = hydrate();

// Todos os fluxos de boot devem aguardar isto antes de ler Auth.token.
export function awaitAuthHydration(): Promise<void> {
  return _hydrating;
}

export function formatRole(role: Role | string): string {
  const map: Record<string, string> = {
    CEO: 'CEO Executivo',
    DIRETOR_COMERCIAL: 'Diretor Comercial',
    DIRETOR_FINANCEIRO: 'Diretor Financeiro',
    FINANCEIRO: 'Financeiro',
    DIRETOR_JURIDICO: 'Diretor Jurídico/Admin',
    MARKETING: 'Diretor de Marketing',
    ASSESSORA: 'Assessora',
    ASSESSORA_MARKETING: 'Assessoria & Marketing',
    GESTOR_TRAFEGO: 'Gestor de Tráfego',
    GESTOR_MARKETING: 'Diretor de Marketing e Gestor Comercial da 2ª Avenida',
    CORRETOR: 'Corretor',
    GERENTE_EQUIPE: 'Gerente de Equipe',
    SOCIO_UNIDADE: 'Sócio de Filial',
    GESTOR: 'Gestor',
    ADMINISTRATIVO: 'Administrativo de Vendas',
    ANALISTA: 'Analista',
    DEV: 'Desenvolvedor',
  };
  return map[role] || role;
}

// Usuário vazio para o instante entre a sessão expirar (401 limpa o Auth) e o
// redirecionamento ao /login: evita a tela quebrar lendo "role" de null.
export const SEM_SESSAO: User = { id: 0, name: '', role: '' as Role };
