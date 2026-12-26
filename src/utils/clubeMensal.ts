export type PeriodicidadeClube = 'mensal' | 'trimestral' | 'semestral';

export interface PlanoRecorrentePreco {
  categoria_id: string;
  categoria_nome?: string;
  preco_mensal: number;
}

export interface PlanoRecorrente {
  id: string;
  nome: string;
  descricao: string | null;
  servico_id: string | null;
  servicos_ids?: string[];
  servicos_nomes?: string[];
  servico_nome: string | null;
  creditos_por_mes: number;
  desconto_extras_percentual: number;
  periodicidade: PeriodicidadeClube;
  vincular_veiculo: boolean;
  publico: boolean;
  ativo: boolean;
  assinantes_ativos: number;
  precos: PlanoRecorrentePreco[];
}

export interface CicloClubeResumo {
  id: string;
  competencia: string;
  creditos_totais: number;
  creditos_usados: number;
  creditos_restantes: number;
  valor_ciclo: number;
  status_pagamento: 'pago' | 'pendente' | 'cortesia';
  vencimento_em: string;
  pago_em: string | null;
  forma_nome: string | null;
  parcelas: number;
}

export interface AssinaturaClubeItem {
  id: string;
  plano_id: string;
  plano_nome: string;
  servico_id: string | null;
  servicos_ids?: string[];
  servicos_nomes?: string[];
  servico_nome: string | null;
  vincular_veiculo: boolean;
  cliente_id: string;
  cliente_nome: string;
  cliente_telefone: string | null;
  veiculo_id: string | null;
  veiculo_modelo: string | null;
  veiculo_placa: string | null;
  categoria_id: string | null;
  categoria_nome: string | null;
  valor_mensal: number;
  periodicidade: PeriodicidadeClube;
  creditos_por_mes: number;
  desconto_extras_percentual: number;
  dia_vencimento: number;
  status: 'ativo' | 'atrasado' | 'pausado' | 'cancelado';
  inicio_em: string;
  proxima_cobranca_em: string;
  observacoes: string | null;
  ciclo_atual: CicloClubeResumo | null;
  ciclos_pendentes: number;
}

export interface ResumoPainelClube {
  assinaturas_ativas: number;
  mrr_mensal: number;
  creditos_disponiveis_mes: number;
  ciclos_pendentes: number;
  valor_pendente: number;
}

export interface CreditoClubeDisponivel {
  possui_credito: boolean;
  assinatura_id?: string;
  ciclo_id?: string;
  plano_nome?: string;
  servico_id?: string | null;
  servicos_ids?: string[];
  servicos_nomes?: string[];
  servico_nome?: string | null;
  creditos_totais?: number;
  creditos_usados?: number;
  creditos_restantes?: number;
  desconto_extras_percentual?: number;
  status_pagamento?: string;
}

export function mesesPorPeriodicidade(periodicidade: PeriodicidadeClube): number {
  switch (periodicidade) {
    case 'trimestral':
      return 3;
    case 'semestral':
      return 6;
    default:
      return 1;
  }
}

export function rotuloPeriodicidade(periodicidade: PeriodicidadeClube): string {
  switch (periodicidade) {
    case 'trimestral':
      return 'Trimestral (3 meses)';
    case 'semestral':
      return 'Semestral (6 meses)';
    default:
      return 'Mensal';
  }
}

export function calcularValorTotalPacoteClube(
  valorMensal: number,
  periodicidade: PeriodicidadeClube
): number {
  const mensal = Number(valorMensal) || 0;
  if (mensal <= 0) return 0;
  return Math.round(mensal * mesesPorPeriodicidade(periodicidade) * 100) / 100;
}

export function formaEhCartao(tipo?: string | null): boolean {
  const t = (tipo || '').toLowerCase();
  return ['debito', 'credito', 'credito_avista', 'credito_parcelado', 'cartao_debito', 'cartao_credito'].includes(t);
}

export function estimarTaxaClube(params: {
  valorBruto: number;
  taxaPercentual?: number | null;
  taxaFixa?: number | null;
}): { taxaTotal: number; valorLiquido: number } {
  const bruto = Math.max(0, Number(params.valorBruto) || 0);
  const pct = Math.max(0, Number(params.taxaPercentual) || 0);
  const fixa = Math.max(0, Number(params.taxaFixa) || 0);
  const taxaTotal = Math.round(((bruto * pct) / 100 + fixa) * 100) / 100;
  const valorLiquido = Math.max(0, Math.round((bruto - taxaTotal) * 100) / 100);
  return { taxaTotal, valorLiquido };
}

export function montarMensagemCobrancaClube(params: {
  clienteNome: string;
  planoNome: string;
  valor: number;
  oficinaNome?: string | null;
  pixChave?: string | null;
  veiculo?: string | null;
}): string {
  const primeiroNome = (params.clienteNome || 'amigo').trim().split(/\s+/)[0];
  const oficina = params.oficinaNome?.trim() || 'nossa estética';
  const carroTxt = params.veiculo?.trim() ? ` do seu ${params.veiculo.trim()}` : '';
  const valorFmt = params.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const pixTxt = params.pixChave?.trim()
    ? `\n\nChave PIX: ${params.pixChave.trim()}`
    : '';

  return `Oi ${primeiroNome}, tudo bem? Aqui é da ${oficina}! Passando para lembrar da renovação do seu *${params.planoNome}*${carroTxt} (${valorFmt}), para manter seus créditos mensais liberados.${pixTxt}\n\nQualquer dúvida ou se já quiser agendar a próxima visita, é só responder por aqui!`;
}
