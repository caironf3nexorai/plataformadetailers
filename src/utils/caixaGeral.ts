export type TipoMovimentacaoCaixa = 'retirada_pessoal' | 'saida_oficina' | 'entrada_extra';

export interface MovimentacaoCaixaItem {
  id: string;
  tipo: TipoMovimentacaoCaixa;
  categoria: string;
  descricao: string;
  valor: number;
  data_movimentacao: string;
  forma_pagamento: string;
  observacao: string | null;
  created_at: string;
}

export interface CategoriaCaixaResumo {
  tipo: 'saida_oficina' | 'retirada_pessoal';
  categoria: string;
  total: number;
  qtd: number;
}

export interface ResumoCaixaGeralResponse {
  periodo: { inicio: string; fim: string };
  resumo: {
    entradas_servicos: number;
    entradas_extras: number;
    total_entradas: number;
    despesas_fixas_pagas: number;
    saidas_oficina_avulsas: number;
    total_saidas_oficina: number;
    lucro_caixa_estetica: number;
    retiradas_pessoais: number;
    saldo_livre_caixa: number;
    reserva_garagens_em_aberto: number;
  };
  por_categoria: CategoriaCaixaResumo[];
  movimentacoes: MovimentacaoCaixaItem[];
}

export const CATEGORIAS_RETIRADA_PESSOAL = [
  'Mercado & Alimentação',
  'Casa & Moradia',
  'Transporte & Combustível',
  'Saúde & Farmácia',
  'Lazer & Família',
  'Cartão Pessoal',
  'Outros Pessoais',
] as const;

export const CATEGORIAS_SAIDA_OFICINA = [
  'Insumos & Produtos Avulsos',
  'Ferramentas & Manutenção',
  'Água / Café / Recepção',
  'Combustível Busca-e-Leva',
  'Marketing & Anúncios',
  'Refeição no Trabalho',
  'Outros da Estética',
] as const;

export const CATEGORIAS_ENTRADA_EXTRA = [
  'Venda de Produto / Kit',
  'Aporte / Reserva',
  'Serviço Avulso Extra',
  'Outras Entradas',
] as const;

export const FORMAS_PAGAMENTO_CAIXA = [
  { id: 'pix', label: 'PIX' },
  { id: 'dinheiro', label: 'Dinheiro' },
  { id: 'debito', label: 'Cartão Débito' },
  { id: 'credito', label: 'Cartão Crédito' },
  { id: 'transferencia', label: 'Transferência' },
] as const;

export function obterCategoriasPorTipo(tipo: TipoMovimentacaoCaixa): readonly string[] {
  if (tipo === 'retirada_pessoal') return CATEGORIAS_RETIRADA_PESSOAL;
  if (tipo === 'saida_oficina') return CATEGORIAS_SAIDA_OFICINA;
  return CATEGORIAS_ENTRADA_EXTRA;
}

/** Calcula percentual de participação de cada categoria sobre o total de saídas */
export function calcularDistribuicaoSaidas(
  categorias: CategoriaCaixaResumo[]
): Array<CategoriaCaixaResumo & { percentual: number }> {
  const totalGeral = categorias.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
  if (totalGeral <= 0) return [];
  return [...categorias]
    .sort((a, b) => Number(b.total) - Number(a.total))
    .map((c) => ({
      ...c,
      percentual: Math.round((Number(c.total) / totalGeral) * 100),
    }));
}
