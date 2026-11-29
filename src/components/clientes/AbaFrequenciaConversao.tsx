import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  TrendingUp,
  Repeat,
  Flame,
  Star,
  Clock,
  MessageCircle,
  Search,
  RefreshCw,
  ArrowUpRight,
  AlertTriangle,
  Gem,
  Car,
  CheckCircle2,
  ExternalLink,
  SlidersHorizontal,
  Save,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { usePermissao } from '../../hooks/usePermissao';
import { usePlano } from '../../hooks/usePlano';
import { useToast } from '../../contexts/ToastContext';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { BloqueioRecursoPlano } from '../planos/BloqueioRecursoPlano';
import {
  ModalOfertaWhatsappRadar,
  type ServicoCatalogoRadar,
} from './ModalOfertaWhatsappRadar';
import { formatarMoeda } from '../../utils/formatters';
import {
  type ClienteRadarConversao,
  type OrdenacaoRadar,
  type PeriodoRadar,
  type RadarConversaoResponse,
  type SegmentoRadar,
  type TipoScriptWhatsappRadar,
  analisarMargemServicosRadar,
  calcularPeriodoRadar,
  filtrarEOrdenarClientesRadar,
} from '../../utils/radarConversao';

interface AbaFrequenciaConversaoProps {
  onResumoChange?: (resumo: { prontosMensal: number; posEntrega: number }) => void;
}

export const AbaFrequenciaConversao: React.FC<AbaFrequenciaConversaoProps> = ({ onResumoChange }) => {
  const navigate = useNavigate();
  const { tenant, refetchTenantData } = useAuth();
  const { isDono, isGerente } = usePermissao();
  const { temFeature, carregandoPermissoes } = usePlano();
  const { showSuccess, showError } = useToast();

  const podeVer = isDono || isGerente;
  const temAcessoPlano = temFeature('relatorios_dre');

  const [periodo, setPeriodo] = useState<PeriodoRadar>('este_mes');
  const [segmento, setSegmento] = useState<SegmentoRadar>('todos');
  const [ordenacao, setOrdenacao] = useState<OrdenacaoRadar>('frequencia');
  const [busca, setBusca] = useState('');
  const [loading, setLoading] = useState(true);
  const [dados, setDados] = useState<RadarConversaoResponse | null>(null);
  const [servicosCatalogo, setServicosCatalogo] = useState<ServicoCatalogoRadar[]>([]);
  const [contatadosHoje, setContatadosHoje] = useState<Record<string, boolean>>({});
  const [modalOfertaState, setModalOfertaState] = useState<{
    cliente: ClienteRadarConversao;
    tipoInicial: TipoScriptWhatsappRadar;
  } | null>(null);

  // Edição rápida do link de Avaliação Google Maps
  const [editandoGoogleUrl, setEditandoGoogleUrl] = useState(false);
  const [googleUrlInput, setGoogleUrlInput] = useState('');
  const [salvandoGoogleUrl, setSalvandoGoogleUrl] = useState(false);

  const carregarRadar = async () => {
    if (!tenant?.id || !podeVer) return;
    setLoading(true);
    try {
      const { inicio, fim } = calcularPeriodoRadar(periodo);
      const [{ data, error }, { data: servsData }] = await Promise.all([
        supabase.rpc('obter_radar_conversao_clientes', {
          p_tenant: tenant.id,
          p_inicio: inicio,
          p_fim: fim,
        }),
        supabase
          .from('servicos')
          .select('id, nome, grupo, servico_precos(categoria_id, preco_base)')
          .eq('tenant_id', tenant.id)
          .eq('ativo', true)
          .order('nome', { ascending: true }),
      ]);

      if (error) throw error;
      const parsed = data as RadarConversaoResponse;
      setDados(parsed);
      setServicosCatalogo((servsData as ServicoCatalogoRadar[]) || []);
      setGoogleUrlInput(parsed?.google_avaliacao_url || tenant.google_avaliacao_url || '');

      if (onResumoChange && parsed?.resumo) {
        onResumoChange({
          prontosMensal: Number(parsed.resumo.prontos_mensal_count || 0),
          posEntrega: Number(parsed.resumo.pos_entrega_count || 0),
        });
      }
    } catch (err: any) {
      console.error('[AbaFrequenciaConversao] Erro:', err);
      showError(err.message || 'Não foi possível carregar o Radar de Conversão.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!carregandoPermissoes && temAcessoPlano && podeVer) {
      carregarRadar();
    } else if (!carregandoPermissoes) {
      setLoading(false);
    }
  }, [tenant?.id, periodo, podeVer, temAcessoPlano, carregandoPermissoes]);

  const insightMargem = useMemo(() => {
    return analisarMargemServicosRadar(
      dados?.servicos || [],
      Number(dados?.resumo?.custo_hora_operacao || 0)
    );
  }, [dados]);

  const clientesFiltrados = useMemo(() => {
    return filtrarEOrdenarClientesRadar(dados?.clientes || [], segmento, ordenacao, busca);
  }, [dados?.clientes, segmento, ordenacao, busca]);

  const topPorVolume = useMemo(() => {
    return [...(dados?.servicos || [])]
      .sort((a, b) => b.quantidade - a.quantidade || b.faturamento_total - a.faturamento_total)
      .slice(0, 5);
  }, [dados?.servicos]);

  const topPorLucroHora = useMemo(() => {
    return [...(dados?.servicos || [])]
      .sort((a, b) => b.lucro_por_hora - a.lucro_por_hora)
      .slice(0, 5);
  }, [dados?.servicos]);

  const maxQtdVolume = Math.max(1, ...topPorVolume.map((s) => s.quantidade));
  const maxLucroHora = Math.max(1, ...topPorLucroHora.map((s) => Math.max(0, s.lucro_por_hora)));

  const resolverTipoScript = (cli: ClienteRadarConversao): TipoScriptWhatsappRadar => {
    if (segmento === 'pronto_mensal') return 'plano_mensal';
    if (segmento === 'upsell_combo') return 'upsell_combo';
    if (segmento === 'esfriando') return 'esfriando';
    if (segmento === 'pos_entrega') return 'pos_entrega_google';

    if (cli.flag_pos_entrega) return 'pos_entrega_google';
    if (cli.flag_pronto_mensal) return 'plano_mensal';
    if (cli.flag_esfriando) return 'esfriando';
    return 'upsell_combo';
  };

  const labelBotaoWhatsapp = (tipo: TipoScriptWhatsappRadar) => {
    switch (tipo) {
      case 'plano_mensal':
        return 'Oferecer Plano Mensal';
      case 'upsell_combo':
        return 'Oferecer Combo / 2ª Visita';
      case 'esfriando':
        return 'Resgatar c/ Cortesia';
      case 'pos_entrega_google':
        return dados?.google_avaliacao_url ? 'Pedir Avaliação Google' : 'Pós-Entrega WhatsApp';
    }
  };

  const handleEnviarWhatsapp = (cli: ClienteRadarConversao, tipoOverride?: TipoScriptWhatsappRadar) => {
    if (!cli.cliente_telefone) {
      showError('Este cliente não possui WhatsApp/telefone cadastrado.');
      return;
    }

    const tipo = tipoOverride || resolverTipoScript(cli);
    setModalOfertaState({
      cliente: cli,
      tipoInicial: tipo,
    });
  };

  const handleSalvarGoogleUrl = async () => {
    if (!tenant?.id) return;
    const urlLimpa = googleUrlInput.trim();
    if (urlLimpa && !/^https?:\/\//i.test(urlLimpa)) {
      showError('Informe um link válido começando com https:// (ex: https://g.page/r/.../review)');
      return;
    }

    setSalvandoGoogleUrl(true);
    try {
      const { error } = await supabase
        .from('tenants')
        .update({
          google_avaliacao_url: urlLimpa || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', tenant.id);

      if (error) throw error;

      setDados((prev) => (prev ? { ...prev, google_avaliacao_url: urlLimpa || null } : prev));
      setEditandoGoogleUrl(false);
      await refetchTenantData();
      showSuccess('Link de avaliação no Google salvo! Já está ativo nos botões de Pós-Entrega.');
    } catch (err: any) {
      showError(err.message || 'Erro ao salvar link do Google.');
    } finally {
      setSalvandoGoogleUrl(false);
    }
  };

  if (!podeVer) {
    return (
      <Card className="p-8 bg-graphite-900 border-graphite-800 text-center text-sm text-vapor-400">
        Apenas proprietários e gerentes podem visualizar a inteligência de frequência e margem.
      </Card>
    );
  }

  if (!carregandoPermissoes && !temAcessoPlano) {
    return (
      <BloqueioRecursoPlano
        recurso="Radar de Frequência, Conversão & Margem"
        descricao="Veja em 5 minutos no final do dia quais clientes vieram 2+ vezes no mês (prontos para Plano Mensal), quais serviços dão mais lucro por hora no seu box e dispare mensagens de conversão no WhatsApp em 1 clique."
        planoMinimo="Pro"
        beneficios={[
          'Ranking automático de clientes por frequência, faturamento e lucro real no mês',
          'Comparativo Volume × Lucratividade validado direto com seu DRE',
          'Mensagens prontas de WhatsApp para Plano Mensal, Combos, Resgate e Avaliação Google',
          'Identificação automática de serviços "Dreno de Box" e "Joias Escondidas"',
        ]}
      />
    );
  }

  const resumo = dados?.resumo;
  const googleUrlAtiva = dados?.google_avaliacao_url || tenant?.google_avaliacao_url;

  return (
    <div className="space-y-5">
      {/* 1. CABEÇALHO ENXUTO: ROTINA DE 5 MINUTOS NO FIM DO DIA */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-graphite-900/90 border border-graphite-700 rounded-xl p-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles size={17} className="text-amber-400" />
            <h2 className="font-display text-sm sm:text-base font-bold uppercase tracking-wider text-vapor-100">
              Radar de Frequência & Conversão
            </h2>
            <Badge tone="mint">100% Integrado ao DRE</Badge>
          </div>
          <p className="text-xs text-vapor-400">
            Rotina de 5 min no fim do dia: descubra quem converter em mensalidade, quem subir de ticket e qual serviço realmente põe lucro no seu bolso.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-graphite-950 border border-graphite-700 rounded-lg p-1 gap-1">
            {(
              [
                { id: 'este_mes', label: 'Este Mês' },
                { id: 'ultimos_30d', label: '30d' },
                { id: 'mes_passado', label: 'Mês Passado' },
                { id: 'ultimos_90d', label: '90d' },
              ] as Array<{ id: PeriodoRadar; label: string }>
            ).map((op) => (
              <button
                key={op.id}
                type="button"
                onClick={() => setPeriodo(op.id)}
                className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                  periodo === op.id
                    ? 'bg-amber-500 text-graphite-950 font-bold'
                    : 'text-vapor-400 hover:text-vapor-100'
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={carregarRadar}
            disabled={loading}
            className="px-3 py-2 rounded-lg bg-graphite-800 hover:bg-graphite-700 text-vapor-200 border border-graphite-600 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Atualizar dados"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">Atualizar</span>
          </button>
        </div>
      </div>

      {/* 2. CONFIGURAÇÃO RÁPIDA DO LINK DE AVALIAÇÃO GOOGLE MAPS */}
      <div className="p-3.5 rounded-xl bg-graphite-900/70 border border-graphite-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Star size={17} className="text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <div className="font-semibold text-vapor-100 flex items-center gap-2 flex-wrap">
              <span>Link de Avaliação no Google Maps</span>
              {googleUrlAtiva ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                  Configurado
                </span>
              ) : (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono">
                  Puxa clientes orgânicos
                </span>
              )}
            </div>
            <p className="text-[11px] text-vapor-400">
              {googleUrlAtiva
                ? 'Já entra automaticamente na mensagem de Pós-Entrega (48h) para trazer avaliações 5 estrelas.'
                : 'Cole o link de avaliações do seu Google Meu Negócio para enviar aos clientes entregues nas últimas 48h.'}
            </p>
          </div>
        </div>

        {editandoGoogleUrl ? (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <input
              type="url"
              value={googleUrlInput}
              onChange={(e) => setGoogleUrlInput(e.target.value)}
              placeholder="https://g.page/r/sua-oficina/review"
              className="flex-1 sm:w-72 px-3 py-2 bg-graphite-950 border border-graphite-600 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500"
            />
            <button
              type="button"
              onClick={handleSalvarGoogleUrl}
              disabled={salvandoGoogleUrl}
              className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-graphite-950 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Save size={13} />
              Salvar
            </button>
            <button
              type="button"
              onClick={() => setEditandoGoogleUrl(false)}
              className="p-2 rounded-lg text-vapor-400 hover:text-vapor-100 hover:bg-graphite-800 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setGoogleUrlInput(googleUrlAtiva || '');
              setEditandoGoogleUrl(true);
            }}
            className="px-3 py-1.5 rounded-lg bg-graphite-800 hover:bg-graphite-700 text-amber-300 border border-amber-500/30 text-xs font-semibold shrink-0 cursor-pointer self-start sm:self-center"
          >
            {googleUrlAtiva ? 'Alterar Link Google' : '+ Colar Link do Google'}
          </button>
        )}
      </div>

      {/* 3. 4 CARDS-FILTRO ACIONÁVEIS (DINHEIRO NA MESA) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setSegmento(segmento === 'pronto_mensal' ? 'todos' : 'pronto_mensal')}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            segmento === 'pronto_mensal'
              ? 'bg-emerald-500/15 border-emerald-400 ring-1 ring-emerald-400/50'
              : 'bg-graphite-900 border-emerald-500/25 hover:border-emerald-500/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Repeat size={13} />
              Prontos p/ Mensal
            </span>
            <span className="font-mono text-2xl font-black text-white">
              {loading ? '—' : resumo?.prontos_mensal_count || 0}
            </span>
          </div>
          <p className="text-[11px] text-vapor-300 mt-1.5">
            Fizeram <strong>2+ serviços</strong> no período
          </p>
          <p className="text-[11px] font-mono text-emerald-300 mt-1">
            {formatarMoeda(resumo?.potencial_mensal_valor || 0)} já gasto no avulso
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSegmento(segmento === 'upsell_combo' ? 'todos' : 'upsell_combo')}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            segmento === 'upsell_combo'
              ? 'bg-amber-500/15 border-amber-400 ring-1 ring-amber-400/50'
              : 'bg-graphite-900 border-amber-500/25 hover:border-amber-500/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Flame size={13} />
              Subir Ticket (1x)
            </span>
            <span className="font-mono text-2xl font-black text-white">
              {loading ? '—' : resumo?.upsell_combo_count || 0}
            </span>
          </div>
          <p className="text-[11px] text-vapor-300 mt-1.5">
            Fizeram apenas <strong>1 visita</strong> no período
          </p>
          <p className="text-[11px] text-vapor-400 mt-1">
            Ideais para oferecer Combo ou 2ª visita
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSegmento(segmento === 'esfriando' ? 'todos' : 'esfriando')}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            segmento === 'esfriando'
              ? 'bg-rose-500/15 border-rose-400 ring-1 ring-rose-400/50'
              : 'bg-graphite-900 border-rose-500/25 hover:border-rose-500/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
              <Clock size={13} />
              Recorrentes Esfriando
            </span>
            <span className="font-mono text-2xl font-black text-white">
              {loading ? '—' : resumo?.esfriando_count || 0}
            </span>
          </div>
          <p className="text-[11px] text-vapor-300 mt-1.5">
            Já voltaram antes, mas estão <strong>35+ dias</strong> fora
          </p>
          <p className="text-[11px] text-vapor-400 mt-1">
            Resgate com mimo de baixo custo
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSegmento(segmento === 'pos_entrega' ? 'todos' : 'pos_entrega')}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            segmento === 'pos_entrega'
              ? 'bg-cyan-500/15 border-cyan-400 ring-1 ring-cyan-400/50'
              : 'bg-graphite-900 border-cyan-500/25 hover:border-cyan-500/60'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
              <Star size={13} />
              Pós-Entrega 48h
            </span>
            <span className="font-mono text-2xl font-black text-white">
              {loading ? '—' : resumo?.pos_entrega_count || 0}
            </span>
          </div>
          <p className="text-[11px] text-vapor-300 mt-1.5">
            Carros entregues <strong>hoje ou ontem</strong>
          </p>
          <p className="text-[11px] text-cyan-300 mt-1">
            Momento perfeito p/ Avaliação Google
          </p>
        </button>
      </div>

      {/* 4. TERMÔMETRO DE MARGEM: MAIS REALIZADOS × MAIS LUCRATIVOS (DRE REAL) */}
      <Card className="p-4 sm:p-5 bg-graphite-900 border-graphite-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold text-vapor-100 uppercase tracking-wide flex items-center gap-2">
              <TrendingUp size={17} className="text-mint-400" />
              <span>Mais Realizados × Mais Lucrativos (Lucro / Hora do Box)</span>
            </h3>
            <p className="text-[11px] text-vapor-400">
              Custo operacional atual da hora de box:{' '}
              <strong className="font-mono text-amber-300">
                {formatarMoeda(resumo?.custo_hora_operacao || 0)}/h
              </strong>{' '}
              — compare onde seu tempo está indo versus onde está seu lucro líquido.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => navigate('/financeiro')}
            className="text-xs px-3 py-1.5 self-start sm:self-center"
          >
            <span>Abrir DRE Completo</span>
            <ArrowUpRight size={14} />
          </Button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 animate-pulse">
            <div className="h-36 bg-graphite-800 rounded-xl" />
            <div className="h-36 bg-graphite-800 rounded-xl" />
          </div>
        ) : topPorVolume.length === 0 ? (
          <div className="p-6 rounded-xl bg-graphite-950 border border-graphite-800 text-center text-xs text-vapor-400">
            Nenhum atendimento finalizado no período selecionado. Assim que finalizar ou lançar um atendimento retroativo, o comparativo aparece aqui.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Esquerda: Mais Realizados (Volume) */}
              <div className="p-4 rounded-xl bg-graphite-950/80 border border-graphite-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold uppercase text-vapor-200">
                    Top Volume (Mais Realizados)
                  </span>
                  <span className="text-[10px] text-vapor-400">Qtd • Faturamento</span>
                </div>
                <div className="space-y-2.5">
                  {topPorVolume.map((s) => {
                    const largura = Math.max(8, Math.round((s.quantidade / maxQtdVolume) * 100));
                    return (
                      <div key={`vol-${s.servico_id || s.servico_nome}`} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-semibold text-vapor-100 truncate">{s.servico_nome}</span>
                          <span className="font-mono text-vapor-300 shrink-0">
                            <strong className="text-white">{s.quantidade}x</strong> • {formatarMoeda(s.faturamento_total)}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-graphite-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400"
                            style={{ width: `${largura}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Direita: Mais Lucrativos (Lucro / Hora) */}
              <div className="p-4 rounded-xl bg-graphite-950/80 border border-graphite-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold uppercase text-emerald-300">
                    Top Margem (Mais Lucrativos / Hora)
                  </span>
                  <span className="text-[10px] text-vapor-400">Lucro/h • Margem</span>
                </div>
                <div className="space-y-2.5">
                  {topPorLucroHora.map((s) => {
                    const negativo = s.lucro_por_hora < 0;
                    const largura = negativo
                      ? 100
                      : Math.max(8, Math.round((s.lucro_por_hora / maxLucroHora) * 100));
                    return (
                      <div key={`luc-${s.servico_id || s.servico_nome}`} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-semibold text-vapor-100 truncate">{s.servico_nome}</span>
                          <span className="font-mono shrink-0 flex items-center gap-1.5">
                            <strong className={negativo ? 'text-rose-400' : 'text-emerald-400'}>
                              {formatarMoeda(s.lucro_por_hora)}/h
                            </strong>
                            <span className="text-[10px] text-vapor-400">({s.margem_percentual}%)</span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-graphite-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              negativo
                                ? 'bg-rose-500'
                                : 'bg-gradient-to-r from-emerald-500 to-mint-400'
                            }`}
                            style={{ width: `${largura}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Diagnóstico Automático em Linguagem Simples */}
            {insightMargem.frases.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/25 space-y-1.5">
                <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <Gem size={13} />
                  <span>Diagnóstico Rápido de Margem</span>
                </div>
                {insightMargem.frases.map((frase, idx) => (
                  <p key={idx} className="text-xs text-vapor-200 leading-relaxed flex items-start gap-2">
                    {frase.startsWith('Atenção') ? (
                      <AlertTriangle size={13} className="text-rose-400 shrink-0 mt-0.5" />
                    ) : (
                      <Sparkles size={13} className="text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <span>{frase}</span>
                  </p>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      {/* 5. RANKING & FILA DE CONVERSÃO DE CLIENTES */}
      <Card className="p-4 sm:p-5 bg-graphite-900 border-graphite-800 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-display text-sm sm:text-base font-bold text-vapor-100 uppercase tracking-wide">
              Clientes no Radar ({clientesFiltrados.length})
            </h3>
            {segmento !== 'todos' && (
              <button
                type="button"
                onClick={() => setSegmento('todos')}
                className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1 cursor-pointer"
              >
                Filtro ativo • Limpar <X size={10} />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 sm:w-64">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-vapor-400" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar cliente, carro, placa ou serviço..."
                className="w-full pl-9 pr-3 py-2 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 placeholder:text-vapor-500 outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex items-center gap-1.5 bg-graphite-950 border border-graphite-700 rounded-lg px-2.5 py-1.5">
              <SlidersHorizontal size={13} className="text-vapor-400 shrink-0" />
              <select
                value={ordenacao}
                onChange={(e) => setOrdenacao(e.target.value as OrdenacaoRadar)}
                className="bg-transparent text-xs text-vapor-100 outline-none cursor-pointer"
              >
                <option value="frequencia" className="bg-graphite-900">Mais Frequentes</option>
                <option value="faturamento" className="bg-graphite-900">Maior Faturamento</option>
                <option value="lucro" className="bg-graphite-900">Maior Lucro Líquido</option>
                <option value="recentes" className="bg-graphite-900">Mais Recentes</option>
              </select>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 bg-graphite-800 rounded-xl" />
            ))}
          </div>
        ) : clientesFiltrados.length === 0 ? (
          <div className="p-8 rounded-xl bg-graphite-950 border border-graphite-800 text-center space-y-2">
            <p className="text-sm font-semibold text-vapor-200">
              Nenhum cliente encontrado neste filtro.
            </p>
            <p className="text-xs text-vapor-400">
              Tente ampliar o período para &quot;Últimos 90d&quot; ou limpar o filtro selecionado.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {clientesFiltrados.map((cli) => {
              const tipoScript = resolverTipoScript(cli);
              const contatado = Boolean(contatadosHoje[cli.cliente_id]);

              return (
                <div
                  key={cli.cliente_id}
                  className="p-3.5 sm:p-4 rounded-xl bg-graphite-950/90 border border-graphite-800 hover:border-amber-500/40 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
                >
                  {/* Info principal */}
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => navigate(`/clientes/${cli.cliente_id}`)}
                        className="text-sm font-bold text-vapor-100 hover:text-amber-400 transition-colors cursor-pointer text-left"
                      >
                        {cli.cliente_nome}
                      </button>

                      {cli.flag_pronto_mensal && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          Pronto p/ Plano Mensal
                        </span>
                      )}
                      {cli.flag_pos_entrega && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          Entregue 48h
                        </span>
                      )}
                      {cli.flag_esfriando && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                          Esfriando ({cli.dias_sem_voltar}d)
                        </span>
                      )}
                      {!cli.flag_pronto_mensal && cli.flag_upsell_combo && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          1x no período • Upsell
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-vapor-400">
                      {cli.veiculo_modelo && (
                        <span className="flex items-center gap-1 text-vapor-300">
                          <Car size={12} className="text-amber-400" />
                          {cli.veiculo_modelo}
                          {cli.veiculo_placa ? ` (${cli.veiculo_placa})` : ''}
                        </span>
                      )}
                      <span className="font-mono">
                        <strong className="text-white">{cli.visitas_periodo}x</strong> no período
                        {cli.visitas_90d > cli.visitas_periodo ? ` • ${cli.visitas_90d}x em 90d` : ''}
                      </span>
                      <span>
                        Última visita:{' '}
                        <strong className="text-vapor-200">
                          {cli.dias_sem_voltar === 0
                            ? 'Hoje'
                            : cli.dias_sem_voltar === 1
                            ? 'Ontem'
                            : `há ${cli.dias_sem_voltar} dias`}
                        </strong>
                      </span>
                    </div>

                    {/* Chips dos serviços realizados no período */}
                    {cli.servicos_periodo && cli.servicos_periodo.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {cli.servicos_periodo.slice(0, 5).map((srv, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded-md bg-graphite-800 border border-graphite-700 text-[11px] text-vapor-200"
                          >
                            <strong className="font-mono text-amber-300">{srv.qtd}x</strong> {srv.nome}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Métricas financeiras + Botões de 1 clique */}
                  <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-stretch sm:items-center justify-between lg:items-end xl:items-center gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-graphite-800 shrink-0">
                    <div className="flex items-center gap-4 text-right font-mono">
                      <div>
                        <div className="text-[10px] uppercase text-vapor-400">Faturado</div>
                        <div className="text-sm font-bold text-vapor-100">
                          {formatarMoeda(cli.faturamento_periodo)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-vapor-400">Lucro Líq.</div>
                        <div
                          className={`text-sm font-bold ${
                            cli.lucro_liquido_periodo < 0 ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {formatarMoeda(cli.lucro_liquido_periodo)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleEnviarWhatsapp(cli)}
                        disabled={!cli.cliente_telefone}
                        className={`flex-1 sm:flex-initial px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                          contatado
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-emerald-500 hover:bg-emerald-400 text-graphite-950'
                        }`}
                        title="Abrir WhatsApp com mensagem pronta para este cliente"
                      >
                        {contatado ? <CheckCircle2 size={14} /> : <MessageCircle size={14} />}
                        <span>{contatado ? 'Enviado' : labelBotaoWhatsapp(tipoScript)}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate(`/clientes/${cli.cliente_id}`)}
                        className="p-2 rounded-lg bg-graphite-800 hover:bg-graphite-700 text-vapor-300 hover:text-white border border-graphite-700 cursor-pointer"
                        title="Abrir ficha completa do cliente"
                      >
                        <ExternalLink size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <ModalOfertaWhatsappRadar
        isOpen={Boolean(modalOfertaState)}
        onClose={() => setModalOfertaState(null)}
        cliente={modalOfertaState?.cliente || null}
        tipoInicial={modalOfertaState?.tipoInicial || 'upsell_combo'}
        nomeOficina={dados?.tenant_nome || tenant?.nome}
        googleAvaliacaoUrl={googleUrlAtiva}
        servicosCatalogo={servicosCatalogo}
        servicosRentabilidade={dados?.servicos || []}
        servicoSugeridoInicialId={
          insightMargem.joiaEscondida?.servico_id || insightMargem.servicoMaisLucrativoHora?.servico_id || null
        }
        onEnviado={(clienteId) =>
          setContatadosHoje((prev) => ({ ...prev, [clienteId]: true }))
        }
      />
    </div>
  );
};
