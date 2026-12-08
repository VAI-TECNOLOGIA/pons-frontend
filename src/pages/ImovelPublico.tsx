// Página do imóvel pronto para o cliente (Gutiérri 01/12/2026), sem login.
// Só mostra o que é público: nada de notas internas, proprietário, documentos,
// endereço, unidade ou box. O contato é o corretor que enviou o link (?c=).
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Api } from '../lib/api';
import { formatCurrency } from '../lib/format';
import './imovel-publico.css';

type Publico = {
  codigo?: string | null; tipo: string; titulo: string; condominio: string | null; cidade: string; bairro: string | null; referencia: string | null;
  dormitorios: number | null; suites: number | null; vagas: number | null; vagaCoberta: boolean; areaPrivativa: number | null;
  mobilia: string; lazer: string | null; valor: number | null; descricao: string | null; status: string;
  fotos: { url: string }[];
  corretor: { name: string; phone: string | null; avatarUrl: string | null } | null;
};

const TIPOS: Record<string, string> = { APARTAMENTO: 'Apartamento', CASA: 'Casa', COBERTURA: 'Cobertura', TERRENO: 'Terreno', SALA_COMERCIAL: 'Sala comercial', OUTRO: 'Imóvel' };
const MOBILIAS: Record<string, string> = { SEM: 'Sem mobília', SEMI: 'Semi mobiliado', MOBILIADO: 'Mobiliado' };

function whats(phone: string | null, texto: string) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length <= 11) d = `55${d}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`;
}

export default function ImovelPublico() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const [im, setIm] = useState<Publico | null>(null);
  const [erro, setErro] = useState(false);
  const [atual, setAtual] = useState(0);

  useEffect(() => {
    Api.imovelProntoPublico(token, params.get('c') || '')
      .then((d) => { setIm(d); document.title = `${d.titulo} · Grupo Pons`; })
      .catch(() => setErro(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (erro) {
    return (
      <div className="imp imp--centro">
        <img src="/assets/logo_black.png" alt="Grupo Pons Imobiliário" className="imp__logo" />
        <p>Este imóvel não está mais disponível neste link.</p>
      </div>
    );
  }
  if (!im) return <div className="imp imp--centro"><div className="imp__carregando" aria-label="Carregando" /></div>;

  const local = [im.bairro, im.cidade].filter(Boolean).join(', ');
  const lazer = (im.lazer || '').split(',').map((s) => s.trim()).filter(Boolean);
  const foto = im.fotos[atual] || im.fotos[0];
  const wa = whats(im.corretor?.phone || null, `Olá, ${im.corretor?.name?.split(' ')[0] || ''}! Tenho interesse no imóvel "${im.titulo}".`);
  const itens: [string, string][] = [];
  if (im.dormitorios != null) itens.push(['Dormitórios', `${im.dormitorios}${im.suites ? ` (${im.suites} suíte${im.suites > 1 ? 's' : ''})` : ''}`]);
  if (im.vagas != null) itens.push(['Vagas', im.vagas === 0 ? 'Sem vaga' : `${im.vagas}${im.vagaCoberta ? ' coberta' + (im.vagas > 1 ? 's' : '') : ''}`]);
  if (im.areaPrivativa) itens.push(['Área privativa', `${im.areaPrivativa.toLocaleString('pt-BR')} m²`]);
  itens.push(['Mobília', MOBILIAS[im.mobilia] || im.mobilia]);
  if (im.condominio) itens.push(['Condomínio', im.condominio]);

  return (
    <div className="imp">
      <header className="imp__topo">
        <img src="/assets/logo_black.png" alt="Grupo Pons Imobiliário" className="imp__logo" />
      </header>

      <main className="imp__corpo">
        <section className="imp__galeria">
          {foto ? <img src={foto.url} alt={im.titulo} className="imp__foto" /> : <div className="imp__semfoto">Sem fotos</div>}
          {im.fotos.length > 1 && (
            <>
              <button type="button" className="imp__seta imp__seta--esq" aria-label="Foto anterior" onClick={() => setAtual((a) => (a - 1 + im.fotos.length) % im.fotos.length)}>‹</button>
              <button type="button" className="imp__seta imp__seta--dir" aria-label="Próxima foto" onClick={() => setAtual((a) => (a + 1) % im.fotos.length)}>›</button>
              <span className="imp__contador">{atual + 1} / {im.fotos.length}</span>
            </>
          )}
        </section>
        {im.fotos.length > 1 && (
          <div className="imp__miniaturas">
            {im.fotos.map((f, i) => (
              <button key={f.url} type="button" className={`imp__mini${i === atual ? ' imp__mini--ativa' : ''}`} onClick={() => setAtual(i)} aria-label={`Foto ${i + 1}`}>
                <img src={f.url} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        )}

        <section className="imp__info">
          <div className="imp__tipo">{TIPOS[im.tipo] || 'Imóvel'}{local ? ` · ${local}` : ''}{im.codigo ? ` · Cód. ${im.codigo}` : ''}</div>
          <h1 className="imp__titulo">{im.titulo}</h1>
          {im.referencia && <div className="imp__ref">{im.referencia}</div>}
          <div className="imp__valor">
            {im.valor ? formatCurrency(im.valor) : 'Valor sob consulta'}
            {im.status === 'RESERVADO' && <span className="imp__selo">Reservado</span>}
            {im.status === 'VENDIDO' && <span className="imp__selo">Vendido</span>}
          </div>

          <dl className="imp__lista">
            {itens.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>

          {lazer.length > 0 && (
            <div className="imp__bloco">
              <h2>Área de lazer</h2>
              <div className="imp__tags">{lazer.map((l) => <span key={l}>{l}</span>)}</div>
            </div>
          )}
          {im.descricao && (
            <div className="imp__bloco">
              <h2>Sobre o imóvel</h2>
              <p className="imp__descricao">{im.descricao}</p>
            </div>
          )}
        </section>
      </main>

      {im.corretor && (
        <footer className="imp__contato">
          <div className="imp__contato-nome">
            <span>Seu corretor</span>
            <strong>{im.corretor.name}</strong>
          </div>
          {wa && <a className="imp__botao" href={wa} target="_blank" rel="noopener noreferrer">Falar no WhatsApp</a>}
        </footer>
      )}
    </div>
  );
}
