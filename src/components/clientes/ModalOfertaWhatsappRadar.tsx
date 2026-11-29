import React, { useEffect, useMemo, useState } from 'react';
import {
  MessageCircle,
  Sparkles,
  Copy,
  Check,
  AlertTriangle,
  RotateCcw,
  Car,
  Tag,
  Gift,
  Percent,
  DollarSign,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../contexts/ToastContext';
import { formatarMoeda } from '../../utils/formatters';
import { montarLinkWhatsapp } from '../../utils/whatsapp';
import {
  type ClienteRadarConversao,
  type ServicoRentabilidadeRadar,
  type TipoBeneficioOferta,
  type TipoScriptWhatsappRadar,
  calcularPrecoOferta,
  montarMensagemWhatsappRadar,
} from '../../utils/radarConversao';

export interface ServicoCatalogoRadar {
  id: string;
  nome: string;
  grupo?: string | null;
  servico_precos?: Array<{
    categoria_id: string;
    preco_base: number | null;
  }>;
}

interface ModalOfertaWhatsappRadarProps {
  isOpen: boolean;
  onClose: () => void;
  cliente: ClienteRadarConversao | null;
  tipoInicial: TipoScriptWhatsappRadar;
  nomeOficina?: string | null;
  googleAvaliacaoUrl?: string | null;
  servicosCatalogo: ServicoCatalogoRadar[];
  servicosRentabilidade: ServicoRentabilidadeRadar[];
  servicoSugeridoInicialId?: string | null;
  onEnviado: (clienteId: string) => void;
}

export const ModalOfertaWhatsappRadar: React.FC<ModalOfertaWhatsappRadarProps> = ({
  isOpen,
  onClose,
  cliente,
  tipoInicial,
  nomeOficina,
  googleAvaliacaoUrl,
  servicosCatalogo,
  servicosRentabilidade,
  servicoSugeridoInicialId,
  onEnviado,
}) => {
  const { showSuccess, showError } = useToast();

  const [tipoAbordagem, setTipoAbordagem] = useState<TipoScriptWhatsappRadar>(tipoInicial);
  const [categoriaVeiculoId, setCategoriaVeiculoId] = useState<string | null>(null);
  const [servicoId, setServicoId] = useState<string>('');
  const [precoBaseInput, setPrecoBaseInput] = useState<string>('');
  const [tipoBeneficio, setTipoBeneficio] = useState<TipoBeneficioOferta>('percentual');
  const [descontoPct, setDescontoPct] = useState<number>(15);
  const [descontoFixoInput, setDescontoFixoInput] = useState<string>('30');
  const [cortesiaTexto, setCortesiaTexto] = useState<string>('cristalização de para-brisa ou hidratação de plásticos');
  const [mensagemCustom, setMensagemCustom] = useState<string>('');
  const [editouManualmente, setEditouManualmente] = useState<boolean>(false);
  const [copiado, setCopiado] = useState<boolean>(false);

  // Mapa rápido de lucro/hora e margem do DRE por servico_id
  const rentabilidadePorId = useMemo(() => {
    const mapa = new Map<string, ServicoRentabilidadeRadar>();
    for (const r of servicosRentabilidade) {
      if (r.servico_id) mapa.set(r.servico_id, r);
    }
    return mapa;
  }, [servicosRentabilidade]);

  // Ordena serviços colocando os de maior lucro/hora (Joias 💎) no topo
  const servicosOrdenados = useMemo(() => {
    return [...servicosCatalogo].sort((a, b) => {
      const ra = rentabilidadePorId.get(a.id)?.lucro_por_hora ?? -1;
      const rb = rentabilidadePorId.get(b.id)?.lucro_por_hora ?? -1;
      if (rb !== ra) return rb - ra;
      return a.nome.localeCompare(b.nome);
    });
  }, [servicosCatalogo, rentabilidadePorId]);

  const resolverPrecoServico = (srv: ServicoCatalogoRadar | undefined, catId: string | null): number => {
    if (!srv?.servico_precos || srv.servico_precos.length === 0) return 0;
    if (catId) {
      const daCategoria = srv.servico_precos.find((p) => p.categoria_id === catId && p.preco_base != null);
      if (daCategoria?.preco_base != null) return Number(daCategoria.preco_base);
    }
    const primeiroValido = srv.servico_precos.find((p) => p.preco_base != null);
    return primeiroValido?.preco_base != null ? Number(primeiroValido.preco_base) : 0;
  };

  // Inicializa o modal quando abrir para um cliente
  useEffect(() => {
    if (!isOpen || !cliente) return;

    setTipoAbordagem(tipoInicial);
    setEditouManualmente(false);
    setCopiado(false);

    // Benefício padrão inteligente conforme a abordagem
    if (tipoInicial === 'esfriando') {
      setTipoBeneficio('cortesia');
    } else if (tipoInicial === 'upsell_combo') {
      setTipoBeneficio('percentual');
      setDescontoPct(15);
    } else {
      setTipoBeneficio('nenhum');
    }

    const idInicial =
      servicoSugeridoInicialId && servicosCatalogo.some((s) => s.id === servicoSugeridoInicialId)
        ? servicoSugeridoInicialId
        : '';
    setServicoId(idInicial);

    // Busca a categoria do veículo principal para puxar o preço exato da tabela do porte do carro
    let ativo = true;
    const buscarCategoria = async () => {
      let catId: string | null = null;
      if (cliente.veiculo_id) {
        try {
          const { data } = await supabase
            .from('veiculos')
            .select('categoria_id')
            .eq('id', cliente.veiculo_id)
            .maybeSingle();
          catId = data?.categoria_id || null;
        } catch {
          catId = null;
        }
      }
      if (!ativo) return;
      setCategoriaVeiculoId(catId);

      const srvInicial = servicosCatalogo.find((s) => s.id === idInicial);
      const preco = resolverPrecoServico(srvInicial, catId);
      setPrecoBaseInput(preco > 0 ? String(preco) : '');
    };

    buscarCategoria();
    return () => {
      ativo = false;
    };
  }, [isOpen, cliente?.cliente_id, tipoInicial]);

  const servicoSelecionado = useMemo(
    () => servicosCatalogo.find((s) => s.id === servicoId),
    [servicosCatalogo, servicoId]
  );

  const rentabilidadeSelecionada = servicoId ? rentabilidadePorId.get(servicoId) || null : null;

  const handleTrocarServico = (novoId: string) => {
    setServicoId(novoId);
    const srv = servicosCatalogo.find((s) => s.id === novoId);
    const preco = resolverPrecoServico(srv, categoriaVeiculoId);
    setPrecoBaseInput(preco > 0 ? String(preco) : '');
    if (novoId && tipoBeneficio === 'nenhum' && tipoAbordagem !== 'pos_entrega_google') {
      setTipoBeneficio('percentual');
      setDescontoPct(15);
    }
  };

  const precoBaseNum = Number(String(precoBaseInput).replace(',', '.')) || 0;
  const descontoFixoNum = Number(String(descontoFixoInput).replace(',', '.')) || 0;

  const calculoOferta = useMemo(() => {
    return calcularPrecoOferta({
      precoBase: precoBaseNum,
      tipoBeneficio: tipoAbordagem === 'pos_entrega_google' ? 'nenhum' : tipoBeneficio,
      descontoPct,
      descontoFixo: descontoFixoNum,
      margemAtualPct: rentabilidadeSelecionada?.margem_percentual ?? null,
    });
  }, [precoBaseNum, tipoAbordagem, tipoBeneficio, descontoPct, descontoFixoNum, rentabilidadeSelecionada]);

  const mensagemAutomatica = useMemo(() => {
    if (!cliente) return '';
    return montarMensagemWhatsappRadar({
      tipo: tipoAbordagem,
      cliente,
      nomeOficina,
      googleAvaliacaoUrl,
      servicoSugeridoUpsell: servicoSelecionado?.nome || null,
      tipoBeneficio: tipoAbordagem === 'pos_entrega_google' ? 'nenhum' : tipoBeneficio,
      precoBase: calculoOferta.precoBase,
      precoFinal: calculoOferta.precoFinal,
      descontoPct,
      descontoFixo: descontoFixoNum,
      cortesiaTexto,
    });
  }, [
    cliente,
    tipoAbordagem,
    nomeOficina,
    googleAvaliacaoUrl,
    servicoSelecionado?.nome,
    tipoBeneficio,
    calculoOferta.precoBase,
    calculoOferta.precoFinal,
    descontoPct,
    descontoFixoNum,
    cortesiaTexto,
  ]);

  useEffect(() => {
    if (!editouManualmente) {
      setMensagemCustom(mensagemAutomatica);
    }
  }, [mensagemAutomatica, editouManualmente]);

  if (!cliente) return null;

  const textoFinal = editouManualmente ? mensagemCustom : mensagemAutomatica;

  const handleCopiar = async () => {
    try {
      await navigator.clipboard.writeText(textoFinal);
      setCopiado(true);
      showSuccess('Mensagem copiada!');
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      showError('Não foi possível copiar o texto.');
    }
  };

  const handleAbrirWhatsapp = () => {
    if (!cliente.cliente_telefone) {
      showError('Este cliente não possui WhatsApp cadastrado.');
      return;
    }
    const link = montarLinkWhatsapp(cliente.cliente_telefone, textoFinal);
    if (!link) {
      showError('Número de telefone inválido para WhatsApp.');
      return;
    }
    onEnviado(cliente.cliente_id);
    window.open(link, '_blank');
    onClose();
  };

  const exibirControlesOferta = tipoAbordagem !== 'pos_entrega_google';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Montar Oferta & Enviar no WhatsApp"
      icon={<MessageCircle size={19} className="text-emerald-400" />}
      maxWidth="xl"
    >
      <div className="flex flex-col gap-4 py-1">
        {/* Resumo do Cliente & Veículo */}
        <div className="p-3 rounded-xl bg-graphite-950 border border-graphite-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-vapor-100">{cliente.cliente_nome}</span>
            {cliente.veiculo_modelo && (
              <span className="text-vapor-300 flex items-center gap-1">
                <Car size={13} className="text-amber-400" />
                {cliente.veiculo_modelo}
                {cliente.veiculo_placa ? ` (${cliente.veiculo_placa})` : ''}
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-vapor-400">
            {cliente.visitas_periodo}x no período • {formatarMoeda(cliente.faturamento_periodo)}
          </span>
        </div>

        {/* 1. Tipo de Abordagem */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-vapor-300">
            1. Objetivo da Mensagem
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: 'upsell_combo', label: 'Oferta de Serviço' },
                { id: 'plano_mensal', label: 'Plano Mensal' },
                { id: 'esfriando', label: 'Resgatar Cliente' },
                { id: 'pos_entrega_google', label: 'Pós-Entrega Google' },
              ] as Array<{ id: TipoScriptWhatsappRadar; label: string }>
            ).map((op) => (
              <button
                key={op.id}
                type="button"
                onClick={() => {
                  setTipoAbordagem(op.id);
                  setEditouManualmente(false);
                }}
                className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                  tipoAbordagem === op.id
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-bold'
                    : 'bg-graphite-900 border-graphite-700 text-vapor-300 hover:border-graphite-600'
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Serviço específico mapeado + Desconto / Incentivo */}
        {exibirControlesOferta && (
          <div className="p-3.5 rounded-xl bg-graphite-900/70 border border-graphite-800 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-vapor-300 flex items-center gap-1.5">
                  <Tag size={12} className="text-amber-400" />
                  2. Serviço que este veículo precisa (opcional)
                </label>
                <select
                  value={servicoId}
                  onChange={(e) => {
                    handleTrocarServico(e.target.value);
                    setEditouManualmente(false);
                  }}
                  className="min-h-[40px] px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="">Sem serviço específico (mensagem geral)</option>
                  {servicosOrdenados.map((srv) => {
                    const rent = rentabilidadePorId.get(srv.id);
                    const precoCat = resolverPrecoServico(srv, categoriaVeiculoId);
                    const seloLucro =
                      rent && rent.lucro_por_hora > 0
                        ? ` • 💎 ${formatarMoeda(rent.lucro_por_hora)}/h (${rent.margem_percentual}%)`
                        : '';
                    const precoTxt = precoCat > 0 ? ` — ${formatarMoeda(precoCat)}` : '';
                    return (
                      <option key={srv.id} value={srv.id}>
                        {srv.nome}
                        {precoTxt}
                        {seloLucro}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-vapor-300">
                  Preço Base (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={precoBaseInput}
                  onChange={(e) => {
                    setPrecoBaseInput(e.target.value);
                    setEditouManualmente(false);
                  }}
                  placeholder="Ex: 350"
                  className="min-h-[40px] px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {/* 3. Incentivo / Desconto */}
            <div className="space-y-2">
              <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-vapor-300 flex items-center gap-1.5">
                <Sparkles size={12} className="text-emerald-400" />
                3. Incentivo / Desconto
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTipoBeneficio('nenhum');
                    setEditouManualmente(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    tipoBeneficio === 'nenhum'
                      ? 'bg-graphite-700 border-vapor-400 text-white'
                      : 'bg-graphite-950 border-graphite-700 text-vapor-400 hover:text-vapor-200'
                  }`}
                >
                  Sem desconto
                </button>

                {[10, 15, 20].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      setTipoBeneficio('percentual');
                      setDescontoPct(pct);
                      setEditouManualmente(false);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold font-mono cursor-pointer flex items-center gap-1 ${
                      tipoBeneficio === 'percentual' && descontoPct === pct
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-graphite-950 border-graphite-700 text-vapor-300 hover:border-emerald-500/40'
                    }`}
                  >
                    <Percent size={11} />
                    {pct}% OFF
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => {
                    setTipoBeneficio('valor_fixo');
                    setEditouManualmente(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer flex items-center gap-1 ${
                    tipoBeneficio === 'valor_fixo'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                      : 'bg-graphite-950 border-graphite-700 text-vapor-300 hover:border-emerald-500/40'
                  }`}
                >
                  <DollarSign size={11} />
                  R$ OFF
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTipoBeneficio('cortesia');
                    setEditouManualmente(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer flex items-center gap-1 ${
                    tipoBeneficio === 'cortesia'
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-graphite-950 border-graphite-700 text-vapor-300 hover:border-cyan-500/40'
                  }`}
                >
                  <Gift size={11} />
                  Cortesia / Mimo
                </button>
              </div>

              {/* Inputs finos conforme o tipo de benefício */}
              {tipoBeneficio === 'percentual' && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-vapor-400">Ajustar %:</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={descontoPct}
                    onChange={(e) => {
                      setDescontoPct(Math.max(0, Math.min(90, Number(e.target.value) || 0)));
                      setEditouManualmente(false);
                    }}
                    className="w-20 px-2.5 py-1.5 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-emerald-500"
                  />
                  <span className="text-[11px] text-vapor-400">% de desconto</span>
                </div>
              )}

              {tipoBeneficio === 'valor_fixo' && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-vapor-400">Desconto de R$:</span>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    value={descontoFixoInput}
                    onChange={(e) => {
                      setDescontoFixoInput(e.target.value);
                      setEditouManualmente(false);
                    }}
                    className="w-28 px-2.5 py-1.5 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {tipoBeneficio === 'cortesia' && (
                <div className="flex flex-col gap-1 pt-1">
                  <span className="text-[11px] text-vapor-400">Qual mimo/cortesia oferecer?</span>
                  <input
                    type="text"
                    value={cortesiaTexto}
                    onChange={(e) => {
                      setCortesiaTexto(e.target.value);
                      setEditouManualmente(false);
                    }}
                    placeholder="Ex: cristalização de para-brisa ou hidratação de plásticos"
                    className="w-full px-3 py-2 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-cyan-400"
                  />
                </div>
              )}

              {/* Preview financeiro De / Por + Alerta de Margem */}
              {calculoOferta.precoBase > 0 && calculoOferta.economiaValor > 0 && (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-mono">
                    <span className="text-vapor-400 line-through mr-2">
                      {formatarMoeda(calculoOferta.precoBase)}
                    </span>
                    <strong className="text-emerald-300 text-sm">
                      {formatarMoeda(calculoOferta.precoFinal)}
                    </strong>
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-300">
                    Economia de {formatarMoeda(calculoOferta.economiaValor)} ({calculoOferta.economiaPct}% OFF)
                  </span>
                </div>
              )}

              {calculoOferta.alertaMargem && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle size={14} className="text-amber-400 shrink-0 mt-0.5" />
                  <span>{calculoOferta.alertaMargem}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. Preview editável da mensagem */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-mono font-bold uppercase tracking-wider text-vapor-300">
              {exibirControlesOferta ? '4. Mensagem Pronta (pode ajustar se quiser)' : '2. Mensagem Pronta (pode ajustar se quiser)'}
            </label>
            {editouManualmente && (
              <button
                type="button"
                onClick={() => {
                  setEditouManualmente(false);
                  setMensagemCustom(mensagemAutomatica);
                }}
                className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw size={11} />
                Restaurar automático
              </button>
            )}
          </div>
          <textarea
            rows={4}
            value={textoFinal}
            onChange={(e) => {
              setEditouManualmente(true);
              setMensagemCustom(e.target.value);
            }}
            className="w-full p-3 bg-graphite-950 border border-graphite-700 rounded-xl text-xs text-vapor-100 leading-relaxed outline-none focus:border-emerald-500 resize-none"
          />
        </div>

        {/* Rodapé de ações */}
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-2 border-t border-graphite-800">
          <Button type="button" variant="ghost" onClick={onClose} className="text-xs">
            Cancelar
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={handleCopiar}
            className="text-xs flex items-center justify-center gap-1.5"
          >
            {copiado ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span>{copiado ? 'Copiado!' : 'Copiar Texto'}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleAbrirWhatsapp}
            disabled={!cliente.cliente_telefone}
            className="bg-emerald-500 hover:bg-emerald-400 text-graphite-950 font-bold text-xs px-5 flex items-center justify-center gap-2"
          >
            <MessageCircle size={15} />
            <span>Abrir no WhatsApp</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
};
