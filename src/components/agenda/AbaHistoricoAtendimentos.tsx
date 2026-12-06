import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  X,
  FileText,
  Car,
  User,
  Calendar,
  Clock,
  ShieldCheck,
  Camera,
  ClipboardCheck,
  AlertTriangle,
  Star,
  ExternalLink,
  RotateCcw,
  CheckCircle2,
  Building2,
  Loader2,
  MessageSquare,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { usePermissao } from '../../hooks/usePermissao';
import { useToast } from '../../contexts/ToastContext';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { formatarData, formatarHora } from '../../utils/datas';
import { formatarMoeda, formatarOS } from '../../utils/formatters';
import { formatarDuracao } from '../../utils/agenda';
import { navegarParaAtendimento } from '../../utils/navegacaoAtendimento';
import {
  montarUrlAvaliacaoPublica,
  montarMensagemPedidoAvaliacao,
} from '../../utils/avaliacoes';
import { montarLinkWhatsapp } from '../../utils/whatsapp';
import {
  calcularIntervaloHistorico,
  obterBadgePagamentoHistorico,
  listarEvidenciasAtendimento,
  formatarPlacaExibicao,
  type HistoricoAtendimentoItem,
  type HistoricoAtendimentosResumo,
  type PeriodoHistoricoPreset,
  type FiltroStatusHistorico,
} from '../../utils/historicoAtendimentos';

const PAGE_SIZE = 25;

const PERIODO_OPTIONS: { id: PeriodoHistoricoPreset; label: string }[] = [
  { id: 'todos', label: 'Todo o histórico' },
  { id: 'mes_atual', label: 'Este mês' },
  { id: '30d', label: '30 dias' },
  { id: '90d', label: '90 dias' },
  { id: 'ano_atual', label: 'Este ano' },
  { id: 'personalizado', label: 'Período' },
];

const STATUS_OPTIONS: { id: FiltroStatusHistorico; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'pago', label: 'Pagos' },
  { id: 'em_aberto', label: 'Em aberto' },
  { id: 'sem_avaliacao', label: 'Sem avaliação' },
];

export const AbaHistoricoAtendimentos: React.FC = () => {
  const { tenant } = useAuth();
  const { podeVerValor } = usePermissao();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [busca, setBusca] = useState('');
  const [buscaDebounced, setBuscaDebounced] = useState('');
  const [periodo, setPeriodo] = useState<PeriodoHistoricoPreset>('todos');
  const [inicioCustom, setInicioCustom] = useState('');
  const [fimCustom, setFimCustom] = useState('');
  const [statusFiltro, setStatusFiltro] = useState<FiltroStatusHistorico>('todos');

  const [itens, setItens] = useState<HistoricoAtendimentoItem[]>([]);
  const [resumo, setResumo] = useState<HistoricoAtendimentosResumo>({
    total_encontrados: 0,
    valor_total_encontrado: null,
    com_garantia: 0,
    sem_avaliacao: 0,
  });
  const [temMais, setTemMais] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [pedindoAvaliacaoId, setPedindoAvaliacaoId] = useState<string | null>(null);

  const reqSeqRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setBuscaDebounced(busca.trim());
    }, 280);
    return () => clearTimeout(timer);
  }, [busca]);

  const carregarHistorico = useCallback(
    async (offset = 0, append = false) => {
      if (!tenant?.id) return;
      const reqId = ++reqSeqRef.current;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setErro(null);
      }

      try {
        const intervalo = calcularIntervaloHistorico(periodo, inicioCustom, fimCustom);

        const { data, error } = await supabase.rpc('listar_historico_atendimentos', {
          p_tenant: tenant.id,
          p_busca: buscaDebounced || null,
          p_inicio: intervalo.inicio,
          p_fim: intervalo.fim,
          p_status_pagamento: statusFiltro,
          p_limit: PAGE_SIZE,
          p_offset: offset,
        });

        if (reqId !== reqSeqRef.current) return;

        if (error) throw error;

        const payload = data as {
          resumo?: HistoricoAtendimentosResumo;
          itens?: HistoricoAtendimentoItem[];
          tem_mais?: boolean;
        };

        const novosItens = Array.isArray(payload?.itens) ? payload.itens : [];
        setItens((prev) => (append ? [...prev, ...novosItens] : novosItens));
        if (payload?.resumo) {
          setResumo(payload.resumo);
        }
        setTemMais(Boolean(payload?.tem_mais));
      } catch (err: any) {
        if (reqId !== reqSeqRef.current) return;
        console.error('[AbaHistoricoAtendimentos] Erro ao carregar histórico:', err);
        setErro(err?.message || 'Não foi possível carregar o histórico de atendimentos.');
      } finally {
        if (reqId === reqSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [tenant?.id, buscaDebounced, periodo, inicioCustom, fimCustom, statusFiltro]
  );

  useEffect(() => {
    carregarHistorico(0, false);
  }, [carregarHistorico]);

  const limparFiltros = () => {
    setBusca('');
    setBuscaDebounced('');
    setPeriodo('todos');
    setInicioCustom('');
    setFimCustom('');
    setStatusFiltro('todos');
  };

  const temFiltroAtivo =
    Boolean(buscaDebounced) || periodo !== 'todos' || statusFiltro !== 'todos';

  const handlePedirAvaliacao = async (item: HistoricoAtendimentoItem) => {
    setPedindoAvaliacaoId(item.execucao_id);
    try {
      const { data, error } = await supabase.rpc('gerar_link_avaliacao_execucao', {
        p_execucao_id: item.execucao_id,
      });
      if (error) throw error;

      const token = (data as any)?.token_publico;
      if (!token) throw new Error('Token de avaliação não retornado.');

      const link = montarUrlAvaliacaoPublica(token);
      const mensagem = montarMensagemPedidoAvaliacao({
        clienteNome: item.cliente_nome,
        veiculo: item.veiculo_modelo,
        oficinaNome: tenant?.nome,
        linkAvaliacao: link,
      });

      try {
        await navigator.clipboard.writeText(link);
      } catch {
        // Clipboard opcional em navegadores restritos
      }

      const waLink = montarLinkWhatsapp(item.cliente_telefone, mensagem);
      if (waLink) {
        window.open(waLink, '_blank', 'noopener,noreferrer');
        showToast('WhatsApp aberto com o pedido de avaliação e link copiado!', 'success');
      } else {
        showToast('Link de avaliação copiado! Envie ao cliente.', 'success');
      }

      setItens((prev) =>
        prev.map((row) =>
          row.execucao_id === item.execucao_id
            ? { ...row, avaliacao_token: token, avaliacao_status: row.avaliacao_status || 'pendente_envio' }
            : row
        )
      );
    } catch (err: any) {
      console.error('[AbaHistoricoAtendimentos] Erro ao pedir avaliação:', err);
      showToast(err?.message || 'Erro ao gerar link de avaliação.', 'error');
    } finally {
      setPedindoAvaliacaoId(null);
    }
  };

  return (
    <div className="flex flex-col gap-5 max-w-full overflow-x-hidden pb-12">
      {/* Cabeçalho Explicativo */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-display font-bold text-vapor-100">
            Histórico de Atendimentos Realizados
          </h2>
          <p className="text-sm text-vapor-400 leading-snug">
            Pesquise em todo o histórico por nome do cliente, placa, modelo, nº da OS ou serviço executado.
          </p>
        </div>
        {temFiltroAtivo && (
          <Button
            variant="ghost"
            size="sm"
            onClick={limparFiltros}
            className="self-start sm:self-auto min-h-[44px]"
          >
            <RotateCcw className="w-4 h-4 mr-1.5" />
            Limpar filtros
          </Button>
        )}
      </div>

      {/* Busca Principal + Filtros Rápidos */}
      <Card className="p-4 bg-graphite-800/80 border-graphite-700 flex flex-col gap-3.5">
        <div className="relative">
          <Search className="w-5 h-5 text-vapor-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar cliente, placa (ex: ABC1D23), modelo, OS #17 ou serviço..."
            aria-label="Buscar no histórico de atendimentos"
            className="w-full min-h-[48px] pl-11 pr-11 py-2.5 bg-graphite-900 border border-graphite-600 rounded-xl text-sm text-vapor-100 placeholder:text-vapor-500 focus:outline-none focus:border-amber-500 transition-colors"
          />
          {busca && (
            <button
              type="button"
              onClick={() => setBusca('')}
              aria-label="Limpar busca"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-lg text-vapor-400 hover:text-vapor-100 hover:bg-graphite-700 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Linha de Períodos */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
            {PERIODO_OPTIONS.map((opt) => {
              const active = periodo === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriodo(opt.id)}
                  className={`shrink-0 min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-amber-500/15 border-amber-500 text-amber-400'
                      : 'bg-graphite-900/70 border-graphite-700 text-vapor-300 hover:border-graphite-500'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Seletor de datas personalizadas */}
          {periodo === 'personalizado' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex flex-col gap-1 text-xs text-vapor-400">
                Data inicial
                <input
                  type="date"
                  value={inicioCustom}
                  onChange={(e) => setInicioCustom(e.target.value)}
                  className="min-h-[44px] px-3 py-2 bg-graphite-900 border border-graphite-600 rounded-lg text-sm text-vapor-100 focus:outline-none focus:border-amber-500"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-vapor-400">
                Data final
                <input
                  type="date"
                  value={fimCustom}
                  onChange={(e) => setFimCustom(e.target.value)}
                  className="min-h-[44px] px-3 py-2 bg-graphite-900 border border-graphite-600 rounded-lg text-sm text-vapor-100 focus:outline-none focus:border-amber-500"
                />
              </label>
            </div>
          )}

          {/* Filtros de status */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 border-t border-graphite-700/70 pt-2.5">
            <span className="text-[11px] font-mono uppercase tracking-wider text-vapor-500 mr-1 shrink-0">
              Situação:
            </span>
            {STATUS_OPTIONS.map((opt) => {
              const active = statusFiltro === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFiltro(opt.id)}
                  className={`shrink-0 min-h-[38px] px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-vapor-100 text-graphite-950 border-vapor-100 font-semibold'
                      : 'bg-graphite-900/50 border-graphite-700 text-vapor-300 hover:border-graphite-500'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Resumo do Filtro */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5 bg-graphite-800/60 border-graphite-700/80">
          <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-400">
            Atendimentos
          </div>
          <div className="text-xl font-display font-bold text-vapor-100 mt-1">
            {resumo.total_encontrados}
          </div>
        </Card>

        {podeVerValor() && (
          <Card className="p-3.5 bg-graphite-800/60 border-graphite-700/80">
            <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-400">
              Total no Filtro
            </div>
            <div className="text-xl font-display font-bold text-mint-400 mt-1 truncate">
              {formatarMoeda(resumo.valor_total_encontrado ?? 0)}
            </div>
          </Card>
        )}

        <Card className="p-3.5 bg-graphite-800/60 border-graphite-700/80">
          <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-400">
            Com Garantia
          </div>
          <div className="text-xl font-display font-bold text-vapor-100 mt-1">
            {resumo.com_garantia}
          </div>
        </Card>

        <button
          type="button"
          onClick={() =>
            setStatusFiltro((prev) => (prev === 'sem_avaliacao' ? 'todos' : 'sem_avaliacao'))
          }
          className={`text-left p-3.5 rounded-xl border transition-colors ${
            statusFiltro === 'sem_avaliacao'
              ? 'bg-amber-500/15 border-amber-500'
              : 'bg-graphite-800/60 border-graphite-700/80 hover:border-amber-500/50'
          }`}
        >
          <div className="text-[11px] font-mono uppercase tracking-wider text-amber-400">
            Sem Avaliação
          </div>
          <div className="text-xl font-display font-bold text-vapor-100 mt-1 flex items-center justify-between">
            <span>{resumo.sem_avaliacao}</span>
            <Star className="w-4 h-4 text-amber-400" />
          </div>
        </button>
      </div>

      {/* Estados de Carregamento / Erro / Vazio */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-vapor-400">
          <Loader2 className="w-7 h-7 animate-spin text-amber-500" />
          <span className="text-sm font-mono">Buscando atendimentos...</span>
        </div>
      ) : erro ? (
        <Card className="p-6 bg-flare-500/10 border-flare-500/30 text-center flex flex-col items-center gap-3">
          <AlertTriangle className="w-7 h-7 text-flare-400" />
          <p className="text-sm text-vapor-200">{erro}</p>
          <Button variant="secondary" size="sm" onClick={() => carregarHistorico(0, false)}>
            Tentar novamente
          </Button>
        </Card>
      ) : itens.length === 0 ? (
        <Card className="p-8 bg-graphite-800/50 border-graphite-700 text-center flex flex-col items-center gap-3">
          <FileText className="w-10 h-10 text-vapor-500" />
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-vapor-100">
              Nenhum atendimento encontrado
            </h3>
            <p className="text-sm text-vapor-400 max-w-md">
              {temFiltroAtivo
                ? 'Tente buscar por outra parte do nome, placa sem hífen ou amplie o período.'
                : 'Assim que você concluir o primeiro atendimento, todo o histórico aparecerá aqui.'}
            </p>
          </div>
          {temFiltroAtivo && (
            <Button variant="secondary" size="sm" onClick={limparFiltros} className="mt-1">
              Mostrar todo o histórico
            </Button>
          )}
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {itens.map((item) => {
            const pagBadge = obterBadgePagamentoHistorico(item.pagamento_status);
            const evidencias = listarEvidenciasAtendimento(item);
            const obsTexto = (item.observacoes_saida || item.agendamento_observacoes || '').trim();
            const placaFmt = formatarPlacaExibicao(item.veiculo_placa);

            return (
              <Card
                key={item.execucao_id}
                className="p-4 bg-graphite-800/80 border-graphite-700 hover:border-graphite-500 transition-colors flex flex-col gap-3.5"
              >
                {/* Linha 1: OS + Data/Hora + Badges de Valor/Pagamento/Avaliação */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 border-b border-graphite-700/70 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-400 font-mono text-xs font-bold">
                      {item.numero_os ? formatarOS(item.numero_os) : 'OS S/N'}
                    </span>

                    <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-vapor-200">
                      <Calendar className="w-3.5 h-3.5 text-vapor-400 shrink-0" />
                      {formatarData(item.data_referencia)}
                      <span className="text-vapor-500">•</span>
                      {formatarHora(item.data_referencia)}
                    </span>

                    {item.tempo_efetivo_minutos && item.tempo_efetivo_minutos > 0 ? (
                      <span className="inline-flex items-center gap-1 text-xs text-vapor-400">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        {formatarDuracao(item.tempo_efetivo_minutos)}
                      </span>
                    ) : null}

                    {item.origem === 'retroativo' && (
                      <Badge tone="vapor">Retroativo</Badge>
                    )}

                    {item.is_conta_parceira && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-glass-500/15 border border-glass-500/30 text-glass-300 text-[11px] font-medium">
                        <Building2 className="w-3 h-3" />
                        Garagem/Parceiro
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {podeVerValor() && item.valor_total !== null && (
                      <span className="font-mono text-sm sm:text-base font-bold text-vapor-100">
                        {formatarMoeda(item.valor_total)}
                      </span>
                    )}

                    <Badge tone={pagBadge.tone}>
                      {pagBadge.label}
                      {item.formas_resumo ? ` • ${item.formas_resumo}` : ''}
                    </Badge>

                    {item.avaliacao_nota !== null && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {item.avaliacao_nota}/5
                      </span>
                    )}
                  </div>
                </div>

                {/* Linha 2: Cliente e Veículo (Placa destacada) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-graphite-900 border border-graphite-700 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-500">
                        Cliente
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {item.cliente_id ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/clientes/${item.cliente_id}`)}
                            className="text-sm font-semibold text-vapor-100 hover:text-amber-400 transition-colors text-left break-words"
                          >
                            {item.cliente_nome}
                          </button>
                        ) : (
                          <span className="text-sm font-semibold text-vapor-100 break-words">
                            {item.cliente_nome}
                          </span>
                        )}
                        {item.cliente_telefone && (
                          <span className="text-xs font-mono text-vapor-400">
                            {item.cliente_telefone}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-graphite-900 border border-graphite-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Car className="w-4 h-4 text-glass-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-500">
                        Veículo
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-vapor-100 break-words">
                          {item.veiculo_modelo || 'Veículo não informado'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-graphite-950 border border-graphite-600 font-mono text-xs font-bold tracking-wider text-vapor-100">
                          {placaFmt}
                        </span>
                        {(item.veiculo_cor || item.veiculo_ano) && (
                          <span className="text-xs text-vapor-400">
                            {[item.veiculo_cor, item.veiculo_ano].filter(Boolean).join(' • ')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Linha 3: O que foi feito (Serviços executados) */}
                <div className="flex flex-col gap-1.5">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-500">
                    Serviços realizados
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {item.servicos.length > 0 ? (
                      item.servicos.map((srv, idx) => (
                        <span
                          key={`${item.execucao_id}-srv-${idx}`}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg bg-graphite-900 border border-graphite-700 text-xs font-medium text-vapor-200 break-words"
                        >
                          {srv}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-vapor-400 italic">
                        Serviço avulso sem item detalhado
                      </span>
                    )}
                  </div>
                </div>

                {/* Observações (se houver — útil para reclamações/detalhes específicos) */}
                {obsTexto && (
                  <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-graphite-900/80 border border-graphite-700/80 text-xs text-vapor-300">
                    <MessageSquare className="w-3.5 h-3.5 text-vapor-400 shrink-0 mt-0.5" />
                    <p className="line-clamp-2 break-words leading-snug">{obsTexto}</p>
                  </div>
                )}

                {/* Rodapé: Evidências registradas + Botões de ação */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-graphite-700/70">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {evidencias.length > 0 ? (
                      evidencias.map((ev) => (
                        <span
                          key={ev.id}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border ${
                            ev.destaque
                              ? 'bg-mint-500/10 border-mint-500/30 text-mint-300'
                              : 'bg-graphite-900 border-graphite-700 text-vapor-300'
                          }`}
                        >
                          {ev.id === 'checkin' && <ClipboardCheck className="w-3 h-3" />}
                          {ev.id === 'fotos' && <Camera className="w-3 h-3" />}
                          {ev.id === 'garantia' && <ShieldCheck className="w-3 h-3" />}
                          {ev.id === 'termo_risco' && <CheckCircle2 className="w-3 h-3" />}
                          {ev.label}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-vapor-500">
                        Sem vistoria, fotos ou garantia vinculados
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    {item.avaliacao_nota === null && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pedindoAvaliacaoId === item.execucao_id}
                        onClick={() => handlePedirAvaliacao(item)}
                        className="min-h-[48px] sm:min-h-[40px] border border-graphite-600"
                      >
                        {pedindoAvaliacaoId === item.execucao_id ? (
                          <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                        ) : (
                          <Star className="w-4 h-4 mr-1.5 text-amber-400" />
                        )}
                        {item.avaliacao_token ? 'Reenviar Avaliação' : 'Pedir Avaliação'}
                      </Button>
                    )}

                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        navegarParaAtendimento(navigate, item.execucao_id, item.agendamento_id)
                      }
                      className="min-h-[48px] sm:min-h-[40px]"
                    >
                      <ExternalLink className="w-4 h-4 mr-1.5" />
                      Abrir Ficha da OS
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}

          {temMais && (
            <div className="flex justify-center pt-2">
              <Button
                variant="secondary"
                disabled={loadingMore}
                onClick={() => carregarHistorico(itens.length, true)}
                className="w-full sm:w-auto min-h-[48px]"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Carregando mais...
                  </>
                ) : (
                  `Carregar mais (${resumo.total_encontrados - itens.length} restantes)`
                )}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
