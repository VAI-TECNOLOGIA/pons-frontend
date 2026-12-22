import { lazy, Suspense, ComponentType } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AppLayout } from './components/Layout';
import { LoadingBlock } from './lib/useApi';
import { isNativeApp } from './lib/platform';
import { Auth } from './lib/auth';
import { AvisoAtualizacao } from './components/AvisoAtualizacao';
import { TourGuiado } from './components/TourGuiado';
import { BotaoReportarErro } from './components/BotaoReportarErro';

// Login fica eager — é o primeiro hit do usuário, evitamos qualquer flicker.
import Login from './pages/Login';
import RedefinirSenha from './pages/RedefinirSenha';
import { ehErroDeVersaoAntiga, recarregarParaVersaoNova } from './lib/versaoAntiga';

// Wrapper de lazy() com retry + force-reload em erro de chunk.
// Quando o frontend é redeployado, os hashes dos chunks mudam. Browsers com
// abas abertas tentam baixar um chunk antigo que não existe mais — Vercel SPA
// fallback responde index.html, daí React explode com "Failed to fetch
// dynamically imported module" / "'text/html' is not a valid JavaScript MIME
// type". A correção certa é dar `location.reload()` pra pegar o novo asset map.
function lazyRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  // O main.tsx segura o 'vite:preloadError' e o import volta VAZIO em vez de falhar;
  // o React lia `.default` do vazio e mostrava tela de erro antes de recarregar
  // (5 casos na semana de 16 a 22/12, todos no Safari/iPhone).
  const carregar = async () => {
    const m = await factory();
    if (!m?.default) throw new Error('Failed to fetch dynamically imported module (vazio)');
    return m;
  };
  return lazy(async () => {
    try {
      return await carregar();
    } catch (err: any) {
      if (ehErroDeVersaoAntiga(err)) {
        // Tenta uma vez de novo (rede instável), aí recarrega de fato
        try { return await carregar(); } catch {
          if (recarregarParaVersaoNova()) {
            return new Promise<{ default: T }>(() => {}); // nunca resolve: a página está recarregando
          }
        }
      }
      throw err;
    }
  });
}

// Demais páginas: lazy. Cada uma vira chunk separado, carregado só quando navega.
// Bundle inicial cai de ~787KB pra ~150KB; cada página posterior baixa só seu chunk
// (10-40KB) e fica em cache. Effect: navegação fica quase instantânea.
const CadastroColaborador = lazyRetry(() => import('./pages/CadastroColaborador'));
const NovaContratacao = lazyRetry(() => import('./pages/NovaContratacao'));
const OnboardingDocumentos = lazyRetry(() => import('./pages/OnboardingDocumentos'));
const OnboardingAprovacoes = lazyRetry(() => import('./pages/OnboardingAprovacoes'));
const Dashboard       = lazyRetry(() => import('./pages/Dashboard'));
const Leads           = lazyRetry(() => import('./pages/Leads'));
const MeusLeads       = lazyRetry(() => import('./pages/MeusLeads'));
const MinhaEsteira    = lazyRetry(() => import('./pages/MinhaEsteira'));
const Pipeline        = lazyRetry(() => import('./pages/Pipeline'));
const BasesLeads      = lazyRetry(() => import('./pages/BasesLeads'));
const Empreendimentos = lazyRetry(() => import('./pages/Empreendimentos'));
const ImoveisProntos = lazyRetry(() => import('./pages/ImoveisProntos'));
const Construtoras    = lazyRetry(() => import('./pages/Construtoras'));
const Vendas          = lazyRetry(() => import('./pages/Vendas'));
const MinhasComissoes = lazyRetry(() => import('./pages/MinhasComissoes'));
const MinhasFilas = lazyRetry(() => import('./pages/MinhasFilas'));
const LiberacoesPendentes = lazyRetry(() => import('./pages/LiberacoesPendentes'));
const MeuBolsao = lazyRetry(() => import('./pages/MeuBolsao'));
const TelefoneFormularios = lazyRetry(() => import('./pages/TelefoneFormularios'));
const AnaliseVendas   = lazyRetry(() => import('./pages/AnaliseVendas'));
const Corretores      = lazyRetry(() => import('./pages/Corretores'));
const Equipes         = lazyRetry(() => import('./pages/Equipes'));
const Gestores        = lazyRetry(() => import('./pages/Gestores'));
const Templates       = lazyRetry(() => import('./pages/Templates'));
const Roletas         = lazyRetry(() => import('./pages/Roletas'));
const FilaAoVivo      = lazyRetry(() => import('./pages/FilaAoVivo'));
const FilasAtendimento = lazyRetry(() => import('./pages/FilasAtendimento'));
const Biblioteca      = lazyRetry(() => import('./pages/Biblioteca'));
const Trafego         = lazyRetry(() => import('./pages/Trafego'));
const Tarefas         = lazyRetry(() => import('./pages/Tarefas'));
const Relatorios      = lazyRetry(() => import('./pages/Relatorios'));
const Financeiro      = lazyRetry(() => import('./pages/Financeiro'));
const FinanceiroFilial = lazyRetry(() => import('./pages/FinanceiroFilial'));
const Executivo       = lazyRetry(() => import('./pages/Executivo'));
const Avisos          = lazyRetry(() => import('./pages/Avisos'));
const Videos          = lazyRetry(() => import('./pages/Videos'));
const Chat            = lazyRetry(() => import('./pages/Chat'));
const PainelTV        = lazyRetry(() => import('./pages/PainelTV'));
const Configuracoes   = lazyRetry(() => import('./pages/Configuracoes'));
const Perfil          = lazyRetry(() => import('./pages/Perfil'));
const Ranking         = lazyRetry(() => import('./pages/Ranking'));
const BM              = lazyRetry(() => import('./pages/BM'));
const Distribuicao    = lazyRetry(() => import('./pages/Distribuicao'));
const InteligenciaLeads = lazyRetry(() => import('./pages/InteligenciaLeads'));
const Remarketing     = lazyRetry(() => import('./pages/Remarketing'));
const Campanhas       = lazyRetry(() => import('./pages/Campanhas'));
const CentralCampanhas = lazyRetry(() => import('./pages/CentralCampanhas'));
const MetaCustos      = lazyRetry(() => import('./pages/MetaCustos'));
const PainelExecutivo = lazyRetry(() => import('./pages/PainelExecutivo'));
const ImportarLeads   = lazyRetry(() => import('./pages/ImportarLeads'));
const CamposCustom    = lazyRetry(() => import('./pages/CamposCustom'));
const LPPublica       = lazyRetry(() => import('./pages/LPPublica'));
const ImovelPublico   = lazyRetry(() => import('./pages/ImovelPublico'));
const Transferencias  = lazyRetry(() => import('./pages/Transferencias'));
const Auditoria       = lazyRetry(() => import('./pages/Auditoria'));
const Bolsoes         = lazyRetry(() => import('./pages/Bolsoes'));
const BaseEquipe      = lazyRetry(() => import('./pages/BaseEquipe'));
const FinanceiroPons  = lazyRetry(() => import('./pages/FinanceiroPons'));
const Boletos         = lazyRetry(() => import('./pages/Boletos'));
const PainelFinanceiro = lazyRetry(() => import('./pages/PainelFinanceiro'));
const ContasBancarias = lazyRetry(() => import('./pages/ContasBancarias'));
const AdminVendas     = lazyRetry(() => import('./pages/AdminVendas'));
const AgenteIA        = lazyRetry(() => import('./pages/AgenteIA'));
const Assessor        = lazyRetry(() => import('./pages/Assessor'));
const Reuniao         = lazyRetry(() => import('./pages/Reuniao'));
const Equipe          = lazyRetry(() => import('./pages/Equipe'));
const Pessoal         = lazyRetry(() => import('./pages/Pessoal'));
// Academia Pons — vídeo aulas públicas/abertas (app e web)
const Treinamentos    = lazyRetry(() => import('./pages/Treinamentos'));
const AcessoPendente  = lazyRetry(() => import('./pages/AcessoPendente'));
const EnviarNotificacao = lazyRetry(() => import('./pages/EnviarNotificacao'));
// DEV panel
const DevMensagens    = lazyRetry(() => import('./pages/DevMensagens'));
const DevFeedback     = lazyRetry(() => import('./pages/DevFeedback'));
const DevLogs         = lazyRetry(() => import('./pages/DevLogs'));
const DevMetrics      = lazyRetry(() => import('./pages/DevMetrics'));
// Páginas públicas (Google/Facebook OAuth verification)
const Privacidade     = lazyRetry(() => import('./pages/Privacidade'));
const Termos          = lazyRetry(() => import('./pages/Termos'));
const ExcluirConta    = lazyRetry(() => import('./pages/ExcluirConta'));
const ExcluirDados    = lazyRetry(() => import('./pages/ExcluirDados'));
const FbCallback      = lazyRetry(() => import('./pages/FbCallback'));

export default function App() {
  return (
    <>
    <AvisoAtualizacao />
    <TourGuiado />
    <BotaoReportarErro />
    <Suspense fallback={<LoadingBlock />}>
      <Routes>
        {/* No app nativo a entrada é a Academia (pública); no site web, o login. */}
        <Route
          path="/"
          element={
            isNativeApp()
              ? <Navigate to={Auth.token ? '/dashboard' : '/treinamentos'} replace />
              : <Navigate to="/login" replace />
          }
        />
        <Route path="/login" element={<Login />} />
        <Route path="/redefinir-senha" element={<RedefinirSenha />} />
        {/* Academia Pons (vídeo aulas) — pública/aberta: existe no app E no web.
            É o destino do cadastro aberto pendente (só vê as aulas até um Analista
            liberar) e o conteúdo aberto que qualquer pessoa acessa após cadastrar. */}
        <Route path="/treinamentos" element={<Treinamentos />} />
        <Route path="/painel-tv" element={<PainelTV />} />
        <Route path="/lp/:slug" element={<LPPublica />} />
        <Route path="/imovel/:token" element={<ImovelPublico />} />
        <Route path="/atualizacao-cadastral" element={<CadastroColaborador />} />
        <Route path="/cadastro-grupo-pons" element={<CadastroColaborador />} />
        <Route path="/privacidade" element={<Privacidade />} />
        <Route path="/politica-de-seguranca" element={<Privacidade />} />
        <Route path="/excluir-conta" element={<ExcluirConta />} />
        <Route path="/excluir-dados" element={<ExcluirDados />} />
        <Route path="/termos" element={<Termos />} />
        <Route path="/integracoes/fb-callback" element={<FbCallback />} />
        <Route path="/contratacao" element={<NovaContratacao />} />
        <Route path="/nova-contratacao" element={<NovaContratacao />} />
        <Route path="/onboarding" element={<OnboardingDocumentos />} />

        <Route element={<AppLayout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/leads" element={<Leads />} />
          <Route path="/meus-leads" element={<MeusLeads />} />
          <Route path="/minha-esteira" element={<MinhaEsteira />} />
          <Route path="/pipeline" element={<Pipeline />} />
          <Route path="/bases-leads" element={<BasesLeads />} />
          <Route path="/empreendimentos" element={<Empreendimentos />} />
          <Route path="/imoveis-prontos" element={<ImoveisProntos />} />
          <Route path="/construtoras" element={<Construtoras />} />
          <Route path="/vendas" element={<Vendas />} />
          <Route path="/minhas-comissoes" element={<MinhasComissoes />} />
          <Route path="/minhas-filas" element={<MinhasFilas />} />
          <Route path="/liberacoes" element={<LiberacoesPendentes />} />
          <Route path="/meu-bolsao" element={<MeuBolsao />} />
          <Route path="/telefone-formularios" element={<TelefoneFormularios />} />
          <Route path="/analise-vendas" element={<AnaliseVendas />} />
          <Route path="/corretores" element={<Corretores />} />
          <Route path="/equipes" element={<Equipes />} />
          <Route path="/gestores" element={<Gestores />} />
          <Route path="/templates" element={<Templates />} />
          <Route path="/roletas" element={<Roletas />} />
          <Route path="/fila-ao-vivo" element={<FilaAoVivo />} />
          <Route path="/filas-atendimento" element={<FilasAtendimento />} />
          <Route path="/filas-disparo" element={<FilasAtendimento tipo="DISPARO" />} />
          <Route path="/biblioteca" element={<Biblioteca />} />
          <Route path="/trafego" element={<Trafego />} />
          <Route path="/tarefas" element={<Tarefas />} />
          <Route path="/relatorios" element={<Relatorios />} />
          <Route path="/financeiro" element={<Financeiro />} />
          <Route path="/financeiro-filial" element={<FinanceiroFilial />} />
          <Route path="/executivo" element={<Executivo />} />
          <Route path="/avisos" element={<Avisos />} />
          <Route path="/videos" element={<Videos />} />
          <Route path="/acesso-pendente" element={<AcessoPendente />} />
          <Route path="/enviar-notificacao" element={<EnviarNotificacao />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/configuracoes" element={<Configuracoes />} />
          <Route path="/perfil" element={<Perfil />} />
          <Route path="/ranking" element={<Ranking />} />
          <Route path="/bm" element={<BM />} />
          <Route path="/distribuicao" element={<Distribuicao />} />
          <Route path="/inteligencia-leads" element={<InteligenciaLeads />} />
          <Route path="/remarketing" element={<Remarketing />} />
          <Route path="/campanhas" element={<Campanhas />} />
          <Route path="/central-campanhas" element={<CentralCampanhas />} />
          <Route path="/meta-custos" element={<MetaCustos />} />
          <Route path="/painel-executivo" element={<PainelExecutivo />} />
          <Route path="/importar" element={<ImportarLeads />} />
          <Route path="/campos-custom" element={<CamposCustom />} />
          <Route path="/transferencias" element={<Transferencias />} />
          <Route path="/auditoria" element={<Auditoria />} />
          <Route path="/bolsoes" element={<Bolsoes />} />
          <Route path="/base-equipe" element={<BaseEquipe />} />
          <Route path="/financeiro-pons" element={<FinanceiroPons />} />
          <Route path="/boletos" element={<Boletos />} />
          {/* Aba "Sem Fila" removida — Base Imobiliária cumpre o papel. Rota redireciona pra base. */}
          <Route path="/sem-fila" element={<Navigate to="/leads?base=3" replace />} />
          <Route path="/painel-financeiro" element={<PainelFinanceiro />} />
          <Route path="/contas-bancarias" element={<ContasBancarias />} />
          <Route path="/admin-vendas" element={<AdminVendas />} />
          <Route path="/onboarding-aprovacoes" element={<OnboardingAprovacoes />} />
          <Route path="/agente-ia" element={<AgenteIA />} />
          <Route path="/assessor" element={<Assessor />} />
          <Route path="/reuniao" element={<Reuniao />} />
          <Route path="/equipe" element={<Equipe />} />
          <Route path="/pessoal" element={<Pessoal />} />
          {/* DEV panel — CEO + DEV */}
          <Route path="/dev/mensagens" element={<DevMensagens />} />
          <Route path="/dev/feedback" element={<DevFeedback />} />
          <Route path="/dev/logs" element={<DevLogs />} />
          <Route path="/dev/metrics" element={<DevMetrics />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
    </>
  );
}
