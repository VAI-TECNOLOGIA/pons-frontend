// Busca única do /versao.json (auditoria 22/12, E-02): dois componentes pediam o
// mesmo arquivo (54 KB com o histórico de novidades) 3 a 4 vezes por tela. Pedidos
// feitos em até 10 s reaproveitam a mesma resposta.
let ultima: { em: number; promessa: Promise<any | null> } | null = null;

export function buscarVersao(): Promise<any | null> {
  const agora = Date.now();
  if (ultima && agora - ultima.em < 10_000) return ultima.promessa;
  const promessa = fetch(`/versao.json?t=${agora}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  ultima = { em: agora, promessa };
  return promessa;
}
