import { formatarDataIsoSP, parseDateInput } from './datas';

export type PeriodoHistoricoPreset =
  | 'todos'
  | 'mes_atual'
  | '30d'
  | '90d'
  | 'ano_atual'
  | 'personalizado';

export type FiltroStatusHistorico = 'todos' | 'pago' | 'em_aberto' | 'sem_avaliacao';

export type FiltroStatusOS = 'todas' | 'concluido' | 'nao_iniciadas' | 'em_andamento' | 'cancelado';

export type StatusPagamentoHistorico = 'pago' | 'parcial' | 'em_aberto' | 'sem_lancamento';

export interface ServicoDetalheOS {
  servico_id: string;
  nome: string;
  duracao_minutos: number;
  valor: number;
}

export interface HistoricoAtendimentoItem {
  execucao_id: string | null;
  agendamento_id: string;
  numero_os: number | null;
  status_os: string;
  data_referencia: string;
  agendado_em: string | null;
  iniciado_em: string | null;
  finalizado_em: string | null;
  tempo_efetivo_minutos: number | null;
  origem: string | null;
  agendamento_observacoes: string | null;
  observacoes_saida: string | null;
  termo_risco_assinado: boolean;
  vistoria_dispensada: boolean;
  cliente_id: string | null;
  cliente_nome: string;
  cliente_telefone: string | null;
  is_conta_parceira: boolean;
  veiculo_id: string | null;
  veiculo_placa: string | null;
  veiculo_modelo: string | null;
  veiculo_cor: string | null;
  veiculo_ano: number | null;
  valor_total: number | null;
  servicos: string[];
  servicos_detalhes?: ServicoDetalheOS[];
  tem_checkin: boolean;
  checkin_assinado: boolean;
  qtd_fotos: number;
  qtd_garantias: number;
  pagamento_status: StatusPagamentoHistorico;
  formas_resumo: string | null;
  avaliacao_nota: number | null;
  avaliacao_status: string | null;
  avaliacao_token: string | null;
}

export interface HistoricoAtendimentosResumo {
  total_encontrados: number;
  valor_total_encontrado: number | null;
  com_garantia: number;
  sem_avaliacao: number;
  nao_iniciadas?: number;
}

export function obterBadgeStatusOS(status?: string | null): {
  label: string;
  tone: 'mint' | 'amber' | 'glass' | 'flare' | 'vapor';
} {
  switch (status) {
    case 'concluido':
      return { label: 'Concluída', tone: 'mint' };
    case 'em_andamento':
      return { label: 'Em Andamento', tone: 'amber' };
    case 'confirmado':
      return { label: 'Confirmada', tone: 'glass' };
    case 'agendado':
    case 'aguardando_confirmacao':
      return { label: 'Agendada', tone: 'vapor' };
    case 'cancelado':
      return { label: 'Cancelada', tone: 'flare' };
    case 'nao_compareceu':
      return { label: 'Não Compareceu', tone: 'flare' };
    default:
      return { label: status || 'OS', tone: 'vapor' };
  }
}

export interface HistoricoAtendimentosResponse {
  resumo: HistoricoAtendimentosResumo;
  itens: HistoricoAtendimentoItem[];
  tem_mais: boolean;
}

/**
 * Calcula intervalo YYYY-MM-DD (America/Sao_Paulo) para os presets da aba Histórico.
 */
export function calcularIntervaloHistorico(
  preset: PeriodoHistoricoPreset,
  inicioCustom?: string,
  fimCustom?: string,
  referenciaHoje: Date = new Date()
): { inicio: string | null; fim: string | null } {
  if (preset === 'todos') {
    return { inicio: null, fim: null };
  }

  const hojeIso = formatarDataIsoSP(referenciaHoje);
  const baseSP = parseDateInput(hojeIso);

  if (preset === 'personalizado') {
    const ini = (inicioCustom || '').trim() || null;
    const fim = (fimCustom || '').trim() || null;
    if (ini && fim && ini > fim) {
      return { inicio: fim, fim: ini };
    }
    return { inicio: ini, fim: fim };
  }

  if (preset === 'mes_atual') {
    const primeiroDia = new Date(baseSP.getFullYear(), baseSP.getMonth(), 1, 12, 0, 0);
    return { inicio: formatarDataIsoSP(primeiroDia), fim: hojeIso };
  }

  if (preset === 'ano_atual') {
    const primeiroJan = new Date(baseSP.getFullYear(), 0, 1, 12, 0, 0);
    return { inicio: formatarDataIsoSP(primeiroJan), fim: hojeIso };
  }

  const dias = preset === '30d' ? 30 : 90;
  const inicioDate = new Date(baseSP);
  inicioDate.setDate(baseSP.getDate() - dias);
  return { inicio: formatarDataIsoSP(inicioDate), fim: hojeIso };
}

export function obterBadgePagamentoHistorico(status: StatusPagamentoHistorico): {
  label: string;
  tone: 'mint' | 'amber' | 'vapor';
} {
  switch (status) {
    case 'pago':
      return { label: 'Pago', tone: 'mint' };
    case 'parcial':
      return { label: 'Pago Parcial', tone: 'amber' };
    case 'em_aberto':
      return { label: 'Em Aberto', tone: 'amber' };
    default:
      return { label: 'Sem cobrança', tone: 'vapor' };
  }
}

export interface EvidenciaBadge {
  id: 'checkin' | 'fotos' | 'garantia' | 'termo_risco';
  label: string;
  destaque: boolean;
}

/**
 * Resume as provas/registros vinculados ao atendimento para consulta rápida
 * em casos de garantia, reclamação ou retorno do cliente.
 */
export function listarEvidenciasAtendimento(item: Pick<
  HistoricoAtendimentoItem,
  'tem_checkin' | 'checkin_assinado' | 'qtd_fotos' | 'qtd_garantias' | 'termo_risco_assinado'
>): EvidenciaBadge[] {
  const badges: EvidenciaBadge[] = [];

  if (item.tem_checkin) {
    badges.push({
      id: 'checkin',
      label: item.checkin_assinado ? 'Vistoria assinada' : 'Vistoria registrada',
      destaque: item.checkin_assinado,
    });
  }

  if (item.qtd_fotos > 0) {
    badges.push({
      id: 'fotos',
      label: item.qtd_fotos === 1 ? '1 foto' : `${item.qtd_fotos} fotos`,
      destaque: false,
    });
  }

  if (item.qtd_garantias > 0) {
    badges.push({
      id: 'garantia',
      label: item.qtd_garantias === 1 ? 'Garantia emitida' : `${item.qtd_garantias} garantias`,
      destaque: true,
    });
  }

  if (item.termo_risco_assinado) {
    badges.push({
      id: 'termo_risco',
      label: 'Termo de risco assinado',
      destaque: true,
    });
  }

  return badges;
}

export function formatarPlacaExibicao(placa?: string | null): string {
  const limpa = (placa || '').trim().toUpperCase();
  if (!limpa) return 'Sem placa';
  if (/^[A-Z]{3}[0-9]{4}$/.test(limpa)) {
    return `${limpa.slice(0, 3)}-${limpa.slice(3)}`;
  }
  return limpa;
}
