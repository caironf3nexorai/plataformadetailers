export interface PrecoCategoriaRef {
  categoria_id: string;
  preco_base?: number | string | null;
  preco?: number | string | null;
  duracao_minutos?: number | null;
}

export interface ServicoParaComboCalc {
  id: string;
  nome?: string;
  duracao_minutos?: number | null;
  preco_base?: number | null;
  servico_precos?: PrecoCategoriaRef[];
  precos?: PrecoCategoriaRef[];
}

export type NivelAlertaMargemCombo = 'ok' | 'atencao' | 'critico';

export interface ResumoComboCategoria {
  precoAvulsoTotal: number;
  precoFinal: number;
  economiaReais: number;
  economiaPercentual: number;
  duracaoTotalMinutos: number;
  valorPorHora: number;
  temPrecoAvulsoCompleto: boolean;
  usandoPrecoPromocional: boolean;
  alertaMargem: NivelAlertaMargemCombo;
  mensagemAlerta: string | null;
}

function parseNumeroSeguro(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  const num = Number(typeof val === 'string' ? val.replace(',', '.') : val);
  return Number.isFinite(num) ? num : 0;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Obtém o preço cadastrado do combo para uma categoria (compatível com preco_base e preco legado).
 */
export function obterPrecoComboNaCategoria(
  comboPrecos: PrecoCategoriaRef[] | undefined | null,
  categoriaId?: string | null
): number | null {
  if (!comboPrecos || comboPrecos.length === 0) return null;
  const match = categoriaId
    ? comboPrecos.find((p) => p.categoria_id === categoriaId)
    : null;
  if (!match) return null;
  const valor = parseNumeroSeguro(match.preco_base ?? match.preco);
  return valor > 0 ? round2(valor) : null;
}

/**
 * Obtém preço e duração avulsa de um serviço para uma categoria específica.
 */
export function obterPrecoEDuracaoServicoNaCategoria(
  servico: ServicoParaComboCalc,
  categoriaId?: string | null
): { preco: number; duracaoMinutos: number; temPreco: boolean } {
  const listaPrecos = servico.servico_precos || servico.precos || [];
  const match = categoriaId
    ? listaPrecos.find((p) => p.categoria_id === categoriaId)
    : listaPrecos[0];

  const precoMatch = parseNumeroSeguro(match?.preco_base ?? match?.preco);
  const precoFallback = parseNumeroSeguro(servico.preco_base);
  const preco = precoMatch > 0 ? precoMatch : !categoriaId && precoFallback > 0 ? precoFallback : 0;

  const duracaoMatch = parseNumeroSeguro(match?.duracao_minutos);
  const duracaoFallback = parseNumeroSeguro(servico.duracao_minutos);
  const duracaoMinutos = duracaoMatch > 0 ? duracaoMatch : duracaoFallback > 0 ? duracaoFallback : 60;

  return {
    preco: round2(preco),
    duracaoMinutos: Math.round(duracaoMinutos),
    temPreco: preco > 0,
  };
}

/**
 * Calcula ancoragem "De / Por", economia em R$ e %, duração total estimada
 * e diagnóstico de margem para um combo em uma categoria de veículo.
 */
export function calcularResumoComboCategoria(params: {
  servicos: ServicoParaComboCalc[];
  categoriaId?: string | null;
  precoCombo?: number | null;
  custoHoraOperacao?: number | null;
}): ResumoComboCategoria {
  const { servicos, categoriaId, precoCombo, custoHoraOperacao } = params;

  let precoAvulsoTotal = 0;
  let duracaoTotalMinutos = 0;
  let todosTemPreco = servicos.length > 0;

  for (const s of servicos) {
    const info = obterPrecoEDuracaoServicoNaCategoria(s, categoriaId);
    precoAvulsoTotal += info.preco;
    duracaoTotalMinutos += info.duracaoMinutos;
    if (!info.temPreco) {
      todosTemPreco = false;
    }
  }

  precoAvulsoTotal = round2(precoAvulsoTotal);
  const precoComboNum = parseNumeroSeguro(precoCombo);
  const usandoPrecoPromocional = precoComboNum > 0;
  const precoFinal = usandoPrecoPromocional ? round2(precoComboNum) : precoAvulsoTotal;

  const economiaReais =
    precoAvulsoTotal > 0 && precoFinal > 0 && precoFinal < precoAvulsoTotal
      ? round2(precoAvulsoTotal - precoFinal)
      : 0;

  const economiaPercentual =
    precoAvulsoTotal > 0 && economiaReais > 0
      ? Math.round((economiaReais / precoAvulsoTotal) * 1000) / 10
      : 0;

  const valorPorHora =
    duracaoTotalMinutos > 0 && precoFinal > 0
      ? round2(precoFinal / (duracaoTotalMinutos / 60))
      : 0;

  const custoHora = parseNumeroSeguro(custoHoraOperacao);
  let alertaMargem: NivelAlertaMargemCombo = 'ok';
  let mensagemAlerta: string | null = null;

  if (custoHora > 0 && valorPorHora > 0 && valorPorHora < custoHora) {
    alertaMargem = 'critico';
    mensagemAlerta = `Rende R$ ${valorPorHora.toFixed(2).replace('.', ',')}/h — abaixo do custo/hora da oficina (R$ ${custoHora.toFixed(2).replace('.', ',')}/h).`;
  } else if (economiaPercentual >= 35) {
    alertaMargem = 'critico';
    mensagemAlerta = `Desconto muito alto (${economiaPercentual.toFixed(0)}% OFF) — risco de queimar margem.`;
  } else if (economiaPercentual >= 25) {
    alertaMargem = 'atencao';
    mensagemAlerta = `Desconto agressivo (${economiaPercentual.toFixed(0)}% OFF) — confira o custo de produtos.`;
  } else if (usandoPrecoPromocional && precoAvulsoTotal > 0 && precoFinal > precoAvulsoTotal) {
    alertaMargem = 'atencao';
    mensagemAlerta = 'O preço do combo está maior que a soma dos serviços avulsos.';
  }

  return {
    precoAvulsoTotal,
    precoFinal,
    economiaReais,
    economiaPercentual,
    duracaoTotalMinutos,
    valorPorHora,
    temPrecoAvulsoCompleto: todosTemPreco,
    usandoPrecoPromocional,
    alertaMargem,
    mensagemAlerta,
  };
}

/**
 * Aplica um percentual de desconto sobre a soma avulsa, arredondando para valor comercial limpo.
 */
export function aplicarDescontoPercentualNoCombo(
  precoAvulsoTotal: number,
  percentualOff: number
): number {
  if (precoAvulsoTotal <= 0) return 0;
  const pct = Math.min(Math.max(percentualOff, 0), 80);
  const bruto = precoAvulsoTotal * (1 - pct / 100);
  // Arredonda para inteiro mais próximo quando valor >= 50 (mais limpo comercialmente)
  return bruto >= 50 ? Math.round(bruto) : round2(bruto);
}

/**
 * Rateia o preço promocional do combo proporcionalmente entre os serviços inclusos,
 * garantindo que a soma exata dos itens bata ao centavo com `precoCombo`.
 */
export function ratearPrecoComboNosServicos(
  servicos: { id: string; precoAvulso: number }[],
  precoCombo: number
): Record<string, number> {
  const resultado: Record<string, number> = {};
  if (servicos.length === 0) return resultado;

  const totalAlvo = round2(Math.max(0, precoCombo));
  const somaAvulsa = servicos.reduce((acc, s) => acc + Math.max(0, s.precoAvulso), 0);

  if (totalAlvo <= 0) {
    servicos.forEach((s) => {
      resultado[s.id] = round2(Math.max(0, s.precoAvulso));
    });
    return resultado;
  }

  let acumulado = 0;
  let maiorIdx = 0;
  let maiorPeso = -1;

  servicos.forEach((s, idx) => {
    const peso = somaAvulsa > 0 ? Math.max(0, s.precoAvulso) / somaAvulsa : 1 / servicos.length;
    if (peso > maiorPeso) {
      maiorPeso = peso;
      maiorIdx = idx;
    }
    const valorItem = round2(totalAlvo * peso);
    resultado[s.id] = valorItem;
    acumulado = round2(acumulado + valorItem);
  });

  // Ajusta eventual diferença de centavos no item de maior peso
  const diff = round2(totalAlvo - acumulado);
  if (diff !== 0 && servicos[maiorIdx]) {
    const idAlvo = servicos[maiorIdx].id;
    resultado[idAlvo] = round2(Math.max(0, resultado[idAlvo] + diff));
  }

  return resultado;
}
