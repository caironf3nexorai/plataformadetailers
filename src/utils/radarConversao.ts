export interface ServicoResumoCliente {
  nome: string;
  qtd: number;
}

export interface ClienteRadarConversao {
  cliente_id: string;
  cliente_nome: string;
  cliente_telefone: string | null;
  veiculo_id: string | null;
  veiculo_modelo: string | null;
  veiculo_placa: string | null;
  veiculo_cor: string | null;
  visitas_periodo: number;
  visitas_60d: number;
  visitas_90d: number;
  visitas_total: number;
  faturamento_periodo: number;
  lucro_liquido_periodo: number;
  faturamento_historico: number;
  ticket_medio: number;
  minutos_periodo: number;
  ultima_visita_em: string | null;
  dias_sem_voltar: number;
  servicos_periodo: ServicoResumoCliente[];
  flag_pronto_mensal: boolean;
  flag_upsell_combo: boolean;
  flag_esfriando: boolean;
  flag_pos_entrega: boolean;
}

export interface ServicoRentabilidadeRadar {
  servico_id: string | null;
  servico_nome: string;
  servico_codigo: string;
  quantidade: number;
  faturamento_total: number;
  custo_medio: number;
  lucro_liquido_total: number;
  lucro_liquido_medio: number;
  margem_percentual: number;
  tempo_medio_minutos: number;
  lucro_por_hora: number;
}

export interface ResumoRadarConversao {
  clientes_atendidos_periodo: number;
  execucoes_periodo: number;
  faturamento_periodo: number;
  lucro_liquido_periodo: number;
  prontos_mensal_count: number;
  potencial_mensal_valor: number;
  upsell_combo_count: number;
  esfriando_count: number;
  pos_entrega_count: number;
  custo_hora_operacao: number;
}

export interface RadarConversaoResponse {
  periodo: { inicio: string; fim: string };
  tenant_nome: string | null;
  google_avaliacao_url: string | null;
  resumo: ResumoRadarConversao;
  clientes: ClienteRadarConversao[];
  servicos: ServicoRentabilidadeRadar[];
}

export type SegmentoRadar = 'todos' | 'pronto_mensal' | 'upsell_combo' | 'esfriando' | 'pos_entrega';
export type OrdenacaoRadar = 'frequencia' | 'faturamento' | 'lucro' | 'recentes';
export type PeriodoRadar = 'este_mes' | 'ultimos_30d' | 'mes_passado' | 'ultimos_90d';

export interface InsightMargemRadar {
  servicoMaisRealizado: ServicoRentabilidadeRadar | null;
  servicoMaisLucrativoHora: ServicoRentabilidadeRadar | null;
  drenoDeBox: ServicoRentabilidadeRadar | null;
  joiaEscondida: ServicoRentabilidadeRadar | null;
  frases: string[];
}

/** Calcula range de datas YYYY-MM-DD (horário local) para os atalhos de período */
export function calcularPeriodoRadar(periodo: PeriodoRadar, referencia: Date = new Date()): {
  inicio: string;
  fim: string;
  label: string;
} {
  const fmt = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const hoje = new Date(referencia.getFullYear(), referencia.getMonth(), referencia.getDate());

  if (periodo === 'este_mes') {
    const ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
    return { inicio: fmt(ini), fim: fmt(fim), label: 'Este Mês' };
  }

  if (periodo === 'mes_passado') {
    const ini = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    const fim = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
    return { inicio: fmt(ini), fim: fmt(fim), label: 'Mês Passado' };
  }

  if (periodo === 'ultimos_90d') {
    const ini = new Date(hoje.getTime() - 89 * 86400000);
    return { inicio: fmt(ini), fim: fmt(hoje), label: 'Últimos 90 dias' };
  }

  // ultimos_30d
  const ini = new Date(hoje.getTime() - 29 * 86400000);
  return { inicio: fmt(ini), fim: fmt(hoje), label: 'Últimos 30 dias' };
}

/** Filtra e ordena clientes do radar */
export function filtrarEOrdenarClientesRadar(
  clientes: ClienteRadarConversao[],
  segmento: SegmentoRadar,
  ordenacao: OrdenacaoRadar,
  busca: string
): ClienteRadarConversao[] {
  const q = busca.trim().toLowerCase();

  const filtrados = clientes.filter((c) => {
    if (segmento === 'pronto_mensal' && !c.flag_pronto_mensal) return false;
    if (segmento === 'upsell_combo' && !c.flag_upsell_combo) return false;
    if (segmento === 'esfriando' && !c.flag_esfriando) return false;
    if (segmento === 'pos_entrega' && !c.flag_pos_entrega) return false;

    if (!q) return true;
    const servsStr = (c.servicos_periodo || []).map((s) => s.nome.toLowerCase()).join(' ');
    return (
      c.cliente_nome.toLowerCase().includes(q) ||
      (c.cliente_telefone || '').includes(q) ||
      (c.veiculo_modelo || '').toLowerCase().includes(q) ||
      (c.veiculo_placa || '').toLowerCase().includes(q) ||
      servsStr.includes(q)
    );
  });

  return [...filtrados].sort((a, b) => {
    if (ordenacao === 'faturamento') {
      return b.faturamento_periodo - a.faturamento_periodo || b.visitas_periodo - a.visitas_periodo;
    }
    if (ordenacao === 'lucro') {
      return b.lucro_liquido_periodo - a.lucro_liquido_periodo || b.faturamento_periodo - a.faturamento_periodo;
    }
    if (ordenacao === 'recentes') {
      return a.dias_sem_voltar - b.dias_sem_voltar || b.visitas_periodo - a.visitas_periodo;
    }
    // frequencia (padrão)
    return b.visitas_periodo - a.visitas_periodo || b.visitas_90d - a.visitas_90d || b.faturamento_periodo - a.faturamento_periodo;
  });
}

/**
 * Analisa Volume x Lucratividade (DRE) e gera diagnósticos práticos em linguagem simples
 * voltados para aumento de margem do detailer solo/dupla.
 */
export function analisarMargemServicosRadar(
  servicos: ServicoRentabilidadeRadar[],
  custoHoraOperacao: number
): InsightMargemRadar {
  if (!servicos || servicos.length === 0) {
    return {
      servicoMaisRealizado: null,
      servicoMaisLucrativoHora: null,
      drenoDeBox: null,
      joiaEscondida: null,
      frases: [],
    };
  }

  const porVolume = [...servicos].sort((a, b) => b.quantidade - a.quantidade || b.faturamento_total - a.faturamento_total);
  const porLucroHora = [...servicos].sort((a, b) => b.lucro_por_hora - a.lucro_por_hora);

  const servicoMaisRealizado = porVolume[0] || null;
  const servicoMaisLucrativoHora = porLucroHora[0] || null;

  const totalExecucoes = servicos.reduce((acc, s) => acc + (Number(s.quantidade) || 0), 0);

  // Dreno de box: serviço que rende prejuízo ou lucro/hora abaixo do custo/hora da operação
  const drenoDeBox =
    porVolume.find((s) => s.lucro_liquido_total < 0 || (custoHoraOperacao > 0 && s.lucro_por_hora < custoHoraOperacao * 0.5)) ||
    null;

  // Joia escondida: serviço de alto lucro/hora que representa menos de 25% do volume (diferente do mais realizado)
  const joiaEscondida =
    porLucroHora.find(
      (s) =>
        s.lucro_por_hora > 0 &&
        s.servico_nome !== servicoMaisRealizado?.servico_nome &&
        (totalExecucoes === 0 || s.quantidade / totalExecucoes <= 0.25)
    ) || null;

  const frases: string[] = [];

  if (servicoMaisRealizado && servicoMaisLucrativoHora) {
    if (servicoMaisRealizado.servico_nome === servicoMaisLucrativoHora.servico_nome) {
      frases.push(
        `Seu campeão de volume e de margem é o mesmo: ${servicoMaisRealizado.servico_nome} (${servicoMaisRealizado.quantidade}x no período, rendendo R$ ${servicoMaisRealizado.lucro_por_hora.toFixed(0)}/h). Transforme-o em âncora de Plano Mensal.`
      );
    } else {
      const pctVol = totalExecucoes > 0 ? Math.round((servicoMaisRealizado.quantidade / totalExecucoes) * 100) : 0;
      frases.push(
        `${servicoMaisRealizado.servico_nome} concentra ${pctVol}% dos atendimentos (R$ ${servicoMaisRealizado.lucro_por_hora.toFixed(0)}/h), enquanto ${servicoMaisLucrativoHora.servico_nome} entrega R$ ${servicoMaisLucrativoHora.lucro_por_hora.toFixed(0)}/h (${servicoMaisLucrativoHora.margem_percentual}% de margem).`
      );
    }
  }

  if (joiaEscondida) {
    frases.push(
      `Joia escondida: ${joiaEscondida.servico_nome} rende R$ ${joiaEscondida.lucro_por_hora.toFixed(0)}/h, mas saiu apenas ${joiaEscondida.quantidade}x. Ofereça como upgrade ou combo para clientes de 1 visita.`
    );
  }

  if (drenoDeBox) {
    frases.push(
      `Atenção à margem: ${drenoDeBox.servico_nome} está rendendo R$ ${drenoDeBox.lucro_por_hora.toFixed(0)}/h (${drenoDeBox.margem_percentual}%). Vale revisar o preço ou vender apenas em combo para proteger a hora do seu box.`
    );
  }

  return {
    servicoMaisRealizado,
    servicoMaisLucrativoHora,
    drenoDeBox,
    joiaEscondida,
    frases,
  };
}

export type TipoScriptWhatsappRadar = 'plano_mensal' | 'upsell_combo' | 'esfriando' | 'pos_entrega_google';
export type TipoBeneficioOferta = 'nenhum' | 'percentual' | 'valor_fixo' | 'cortesia';

export interface CalculoPrecoOferta {
  precoBase: number;
  precoFinal: number;
  economiaValor: number;
  economiaPct: number;
  alertaMargem: string | null;
}

/**
 * Calcula preço promocional da oferta e alerta caso o desconto corroa a margem real do serviço no DRE.
 */
export function calcularPrecoOferta(params: {
  precoBase: number;
  tipoBeneficio: TipoBeneficioOferta;
  descontoPct?: number;
  descontoFixo?: number;
  margemAtualPct?: number | null;
}): CalculoPrecoOferta {
  const base = Math.max(0, Number(params.precoBase) || 0);
  let economiaValor = 0;

  if (params.tipoBeneficio === 'percentual') {
    const pct = Math.min(90, Math.max(0, Number(params.descontoPct) || 0));
    economiaValor = Number(((base * pct) / 100).toFixed(2));
  } else if (params.tipoBeneficio === 'valor_fixo') {
    economiaValor = Math.min(base, Math.max(0, Number(params.descontoFixo) || 0));
  }

  const precoFinal = Math.max(0, Number((base - economiaValor).toFixed(2)));
  const economiaPct = base > 0 ? Math.round((economiaValor / base) * 100) : 0;

  let alertaMargem: string | null = null;
  if (
    economiaPct > 0 &&
    typeof params.margemAtualPct === 'number' &&
    Number.isFinite(params.margemAtualPct)
  ) {
    const margemEstimadaPosDesconto = params.margemAtualPct - economiaPct;
    if (margemEstimadaPosDesconto <= 15) {
      alertaMargem = `Atenção: este serviço tem margem atual de ${params.margemAtualPct}%. Um desconto de ${economiaPct}% reduz muito o seu lucro — prefira um brinde de baixo custo ou desconto menor.`;
    } else if (margemEstimadaPosDesconto <= 25) {
      alertaMargem = `Margem ajustada: com ${economiaPct}% OFF a margem estimada cai de ${params.margemAtualPct}% para ~${Math.max(0, Math.round(margemEstimadaPosDesconto))}%.`;
    }
  }

  return {
    precoBase: base,
    precoFinal,
    economiaValor,
    economiaPct,
    alertaMargem,
  };
}

/** Gera mensagem personalizada e humana de WhatsApp pronta para envio em 1 clique */
export function montarMensagemWhatsappRadar(params: {
  tipo: TipoScriptWhatsappRadar;
  cliente: ClienteRadarConversao;
  nomeOficina?: string | null;
  googleAvaliacaoUrl?: string | null;
  servicoSugeridoUpsell?: string | null;
  tipoBeneficio?: TipoBeneficioOferta;
  precoBase?: number | null;
  precoFinal?: number | null;
  descontoPct?: number | null;
  descontoFixo?: number | null;
  cortesiaTexto?: string | null;
}): string {
  const {
    tipo,
    cliente,
    nomeOficina,
    googleAvaliacaoUrl,
    servicoSugeridoUpsell,
    tipoBeneficio = 'nenhum',
    precoBase,
    precoFinal,
    descontoPct,
    descontoFixo,
    cortesiaTexto,
  } = params;

  const primeiroNome = (cliente.cliente_nome || 'amigo').trim().split(/\s+/)[0];
  const carro = cliente.veiculo_modelo ? `o seu ${cliente.veiculo_modelo}` : 'o seu carro';
  const oficina = nomeOficina?.trim() || 'nossa estética';
  const fmtBRL = (val: number) =>
    val.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const gastoFmt = fmtBRL(cliente.faturamento_periodo);

  const montarTrechoCondicao = (): string => {
    const base = Number(precoBase) || 0;
    const final = Number(precoFinal) || 0;

    if (tipoBeneficio === 'percentual' && (Number(descontoPct) || 0) > 0) {
      if (base > 0 && final >= 0 && final < base) {
        return `com ${descontoPct}% OFF (de R$ ${fmtBRL(base)} por R$ ${fmtBRL(final)})`;
      }
      return `com ${descontoPct}% de desconto exclusivo`;
    }

    if (tipoBeneficio === 'valor_fixo' && (Number(descontoFixo) || 0) > 0) {
      if (base > 0 && final >= 0 && final < base) {
        return `com R$ ${fmtBRL(Number(descontoFixo))} de desconto (de R$ ${fmtBRL(base)} por R$ ${fmtBRL(final)})`;
      }
      return `com R$ ${fmtBRL(Number(descontoFixo))} de desconto exclusivo`;
    }

    if (tipoBeneficio === 'cortesia') {
      const mimo = cortesiaTexto?.trim() || 'cristalização de para-brisa ou hidratação de plásticos';
      return base > 0
        ? `(R$ ${fmtBRL(base)}) levando uma cortesia de ${mimo} por nossa conta`
        : `levando uma cortesia de ${mimo} por nossa conta`;
    }

    return base > 0 ? `(valor especial de R$ ${fmtBRL(base)})` : 'em uma condição especial';
  };

  if (tipo === 'plano_mensal') {
    const usouPeriodoAtual = cliente.visitas_periodo >= 2;
    const qtd = usouPeriodoAtual
      ? cliente.visitas_periodo
      : Math.max(cliente.visitas_periodo, cliente.visitas_60d);
    const periodoTxt = usouPeriodoAtual ? 'esse mês' : 'nos últimos 60 dias';
    const extraServico = servicoSugeridoUpsell?.trim()
      ? ` Podemos inclusive incluir ${servicoSugeridoUpsell.trim()} ${montarTrechoCondicao()}.`
      : '';
    return (
      `Fala ${primeiroNome}, tudo certo? Aqui é da ${oficina}! ` +
      `Vi aqui que você já cuidou d${carro} ${qtd}x ${periodoTxt}` +
      (usouPeriodoAtual && cliente.faturamento_periodo > 0 ? ` (somando R$ ${gastoFmt} no avulso). ` : '. ') +
      `Como você é cliente frequente, queria te apresentar nosso Plano Mensal de Manutenção — você garante o carro sempre impecável pagando um valor fixo menor e ainda ganha condição VIP em serviços extras.${extraServico} Posso te mandar os detalhes?`
    );
  }

  if (tipo === 'upsell_combo') {
    const servicoAlvo = servicoSugeridoUpsell?.trim() || 'um pacote completo de proteção e higienização';
    const trechoCondicao = montarTrechoCondicao();
    return (
      `Oi ${primeiroNome}, tudo bem? Aqui é da ${oficina}! ` +
      `Lembrei d${carro} da sua última visita — pelo que vimos nele, fazer ${servicoAlvo} agora vai deixar o resultado muito superior e proteger por muito mais tempo. ` +
      `Consigo liberar pra você ${trechoCondicao} agendando nos próximos dias. Quer reservar um horário?`
    );
  }

  if (tipo === 'esfriando') {
    const servicoAlvo = servicoSugeridoUpsell?.trim();
    const mimo = cortesiaTexto?.trim() || 'cristalização de para-brisa ou hidratação de plásticos';
    if (servicoAlvo && tipoBeneficio !== 'nenhum') {
      return (
        `Fala ${primeiroNome}, tudo joia? Aqui é da ${oficina}! ` +
        `Notei que já faz ${cliente.dias_sem_voltar} dias desde a última vez que cuidamos d${carro} por aqui. ` +
        `Pra te receber de volta essa semana, consigo liberar ${servicoAlvo} ${montarTrechoCondicao()}. Qual dia fica melhor pra você?`
      );
    }
    return (
      `Fala ${primeiroNome}, tudo joia? Aqui é da ${oficina}! ` +
      `Notei que já faz ${cliente.dias_sem_voltar} dias desde a última vez que cuidamos d${carro} por aqui. ` +
      `Se quiser agendar essa semana, reservo um horário tranquilo pra você e ainda coloco uma cortesia especial (${mimo}) por nossa conta. Qual dia fica melhor?`
    );
  }

  // pos_entrega_google
  if (googleAvaliacaoUrl?.trim()) {
    return (
      `Oi ${primeiroNome}, tudo certo? Aqui é da ${oficina}! ` +
      `Passando só para saber se ficou tudo 100% com o resultado d${carro}. ` +
      `Se você curtiu o trabalho, levaria menos de 20 segundos para deixar uma avaliação pra gente no Google? Isso ajuda muito nosso trabalho local:\n${googleAvaliacaoUrl.trim()}\nMuito obrigado pela confiança!`
    );
  }

  return (
    `Oi ${primeiroNome}, tudo certo? Aqui é da ${oficina}! ` +
    `Passando só para saber se ficou tudo 100% com o resultado d${carro}. ` +
    `Qualquer detalhe que precisar, pode contar com a gente. E se quiser já deixar a próxima manutenção reservada, é só me avisar!`
  );
}
