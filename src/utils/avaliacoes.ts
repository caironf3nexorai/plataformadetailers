export interface AvaliacaoPublicaItem {
  id: string;
  nota: number;
  tags: string[];
  comentario: string | null;
  nome_exibicao: string;
  veiculo_exibicao: string | null;
  servicos_nomes: string[];
  destaque: boolean;
  resposta_oficina: string | null;
  avaliado_em: string | null;
  corresponde_servico?: boolean;
}

export interface ResumoAvaliacoesPublicas {
  total: number;
  media: number;
  por_servico: Record<string, { media: number; total: number }>;
  itens: AvaliacaoPublicaItem[];
}

export type StatusAvaliacaoCliente = 'pendente_envio' | 'aguardando_tratativa' | 'publicada' | 'oculta';

export const TAGS_AVALIACAO_POSITIVA = [
  'Brilho impecável',
  'Atendimento nota 10',
  'Pontualidade',
  'Cuidado nos detalhes',
  'Cheiro incrível',
  'Superou expectativas',
] as const;

export const TAGS_AVALIACAO_MELHORIA = [
  'Tempo de entrega',
  'Acabamento interno',
  'Acabamento externo',
  'Comunicação',
  'Custo-benefício',
] as const;

export const ROTULOS_NOTA: Record<number, string> = {
  1: 'Muito insatisfeito',
  2: 'Abaixo do esperado',
  3: 'Bom',
  4: 'Muito bom!',
  5: 'Excelente — Impecável!',
};

/**
 * Regra de negócio de moderação:
 * - Nota < 3 (1 ou 2 estrelas) fica retida em tratativa privada para o dono resolver antes do catálogo.
 * - Nota >= 3 (3, 4 ou 5 estrelas) vai para o catálogo automaticamente (se o cliente autorizar exibição).
 */
export function classificarModeracaoNota(nota: number, autorizaExibicao = true): {
  status: 'aguardando_tratativa' | 'publicada';
  visivelPublico: boolean;
  sugerirGoogle: boolean;
} {
  if (nota < 3) {
    return {
      status: 'aguardando_tratativa',
      visivelPublico: false,
      sugerirGoogle: false,
    };
  }

  return {
    status: 'publicada',
    visivelPublico: Boolean(autorizaExibicao),
    sugerirGoogle: nota >= 4,
  };
}

export function montarUrlAvaliacaoPublica(tokenPublico: string, origin?: string): string {
  const base =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://app.nuvemwash.com.br');
  return `${base.replace(/\/$/, '')}/avaliar/${tokenPublico.trim()}`;
}

export function montarMensagemPedidoAvaliacao(params: {
  clienteNome?: string | null;
  veiculo?: string | null;
  oficinaNome?: string | null;
  linkAvaliacao: string;
}): string {
  const primeiroNome = (params.clienteNome || 'amigo').trim().split(/\s+/)[0];
  const carro = params.veiculo?.trim() ? `o seu ${params.veiculo.trim()}` : 'o seu carro';
  const oficina = params.oficinaNome?.trim() || 'nossa estética';

  return (
    `Oi ${primeiroNome}, tudo certo? Aqui é da ${oficina}! ` +
    `Obrigado por confiar ${carro} aos nossos cuidados. ` +
    `Leva menos de 15 segundos para dar sua nota sobre o serviço — sua opinião ajuda muito nosso trabalho:\n` +
    `${params.linkAvaliacao}`
  );
}
