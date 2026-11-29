import React, { useEffect, useMemo, useState } from 'react';
import {
  MessageCircle,
  Copy,
  Check,
  AlertTriangle,
  RotateCcw,
  SlidersHorizontal,
  Gift,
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
  const [cortesiaTexto, setCortesiaTexto] = useState<string>('cristalização de para-brisa');
  const [mostrarAjusteFino, setMostrarAjusteFino] = useState<boolean>(false);
  const [mensagemCustom, setMensagemCustom] = useState<string>('');
  const [editouManualmente, setEditouManualmente] = useState<boolean>(false);
  const [copiado, setCopiado] = useState<boolean>(false);

  const rentabilidadePorId = useMemo(() => {
    const mapa = new Map<string, ServicoRentabilidadeRadar>();
    for (const r of servicosRentabilidade) {
      if (r.servico_id) mapa.set(r.servico_id, r);
    }
    return mapa;
  }, [servicosRentabilidade]);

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

  useEffect(() => {
    if (!isOpen || !cliente) return;

    setTipoAbordagem(tipoInicial);
    setEditouManualmente(false);
    setMostrarAjusteFino(false);
    setCopiado(false);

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
    setEditouManualmente(false);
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

  const primeiroNome = (cliente.cliente_nome || 'Cliente').trim().split(/\s+/)[0];
  const tituloCurto = cliente.veiculo_modelo
    ? `${primeiroNome} • ${cliente.veiculo_modelo}`
    : cliente.cliente_nome;

  const textoFinal = editouManualmente ? mensagemCustom : mensagemAutomatica;
  const exibirControlesOferta = tipoAbordagem !== 'pos_entrega_google';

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

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={tituloCurto}
      icon={<MessageCircle size={18} className="text-emerald-400" />}
      maxWidth="lg"
    >
      <div className="flex flex-col gap-3.5">
        {/* Abas compactas de objetivo (1 linha, sem rótulo redundante) */}
        <div className="grid grid-cols-4 gap-1 bg-graphite-950 p-1 rounded-xl border border-graphite-800">
          {(
            [
              { id: 'upsell_combo', label: 'Serviço' },
              { id: 'plano_mensal', label: 'Mensal' },
              { id: 'esfriando', label: 'Resgate' },
              { id: 'pos_entrega_google', label: 'Google' },
            ] as Array<{ id: TipoScriptWhatsappRadar; label: string }>
          ).map((op) => (
            <button
              key={op.id}
              type="button"
              onClick={() => {
                setTipoAbordagem(op.id);
                setEditouManualmente(false);
              }}
              className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                tipoAbordagem === op.id
                  ? 'bg-amber-500 text-graphite-950 font-bold shadow-sm'
                  : 'text-vapor-400 hover:text-vapor-100'
              }`}
            >
              {op.label}
            </button>
          ))}
        </div>

        {/* Bloco único e limpo: Serviço + Incentivo */}
        {exibirControlesOferta && (
          <div className="p-3 rounded-xl bg-graphite-950/80 border border-graphite-800 space-y-2.5">
            <select
              value={servicoId}
              onChange={(e) => handleTrocarServico(e.target.value)}
              className="w-full h-10 px-3 bg-graphite-900 border border-graphite-700 rounded-lg text-xs font-medium text-vapor-100 outline-none focus:border-amber-500 cursor-pointer"
            >
              <option value="">Mensagem geral (sem serviço específico)</option>
              {servicosOrdenados.map((srv) => {
                const rent = rentabilidadePorId.get(srv.id);
                const precoCat = resolverPrecoServico(srv, categoriaVeiculoId);
                const diamante = rent && rent.lucro_por_hora > 0 ? '💎 ' : '';
                const precoTxt = precoCat > 0 ? ` — ${formatarMoeda(precoCat)}` : '';
                return (
                  <option key={srv.id} value={srv.id}>
                    {diamante}
                    {srv.nome}
                    {precoTxt}
                  </option>
                );
              })}
            </select>

            {/* Chips em 1 única linha + link discreto para personalizar */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { label: 'Normal', ativo: tipoBeneficio === 'nenhum', onClick: () => setTipoBeneficio('nenhum') },
                  {
                    label: '10%',
                    ativo: tipoBeneficio === 'percentual' && descontoPct === 10,
                    onClick: () => {
                      setTipoBeneficio('percentual');
                      setDescontoPct(10);
                    },
                  },
                  {
                    label: '15%',
                    ativo: tipoBeneficio === 'percentual' && descontoPct === 15,
                    onClick: () => {
                      setTipoBeneficio('percentual');
                      setDescontoPct(15);
                    },
                  },
                  {
                    label: '20%',
                    ativo: tipoBeneficio === 'percentual' && descontoPct === 20,
                    onClick: () => {
                      setTipoBeneficio('percentual');
                      setDescontoPct(20);
                    },
                  },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => {
                      chip.onClick();
                      setEditouManualmente(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition cursor-pointer ${
                      chip.ativo
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-graphite-900 border-graphite-700 text-vapor-300 hover:border-graphite-600'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => {
                    setTipoBeneficio('cortesia');
                    setEditouManualmente(false);
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold flex items-center gap-1 transition cursor-pointer ${
                    tipoBeneficio === 'cortesia'
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-graphite-900 border-graphite-700 text-vapor-300 hover:border-graphite-600'
                  }`}
                >
                  <Gift size={12} />
                  Brinde
                </button>
              </div>

              <button
                type="button"
                onClick={() => setMostrarAjusteFino((v) => !v)}
                className="text-[11px] text-vapor-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                <SlidersHorizontal size={11} />
                <span>{mostrarAjusteFino ? 'Ocultar' : 'Personalizar'}</span>
              </button>
            </div>

            {/* Campo simples do brinde quando selecionado */}
            {tipoBeneficio === 'cortesia' && (
              <input
                type="text"
                value={cortesiaTexto}
                onChange={(e) => {
                  setCortesiaTexto(e.target.value);
                  setEditouManualmente(false);
                }}
                placeholder="Qual brinde? Ex: cristalização de para-brisa"
                className="w-full px-3 py-1.5 bg-graphite-900 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-cyan-400"
              />
            )}

            {/* Ajuste fino sob demanda (escondido por padrão para não poluir!) */}
            {mostrarAjusteFino && (
              <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-graphite-800">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-vapor-400">Preço base (R$)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={precoBaseInput}
                    onChange={(e) => {
                      setPrecoBaseInput(e.target.value);
                      setEditouManualmente(false);
                    }}
                    className="px-2 py-1.5 bg-graphite-900 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-amber-500"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-vapor-400">Outro % OFF</span>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={tipoBeneficio === 'percentual' ? descontoPct : ''}
                    placeholder="%"
                    onChange={(e) => {
                      setTipoBeneficio('percentual');
                      setDescontoPct(Math.max(0, Math.min(90, Number(e.target.value) || 0)));
                      setEditouManualmente(false);
                    }}
                    className="px-2 py-1.5 bg-graphite-900 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] text-vapor-400">Ou R$ OFF</span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={tipoBeneficio === 'valor_fixo' ? descontoFixoInput : ''}
                    placeholder="R$"
                    onChange={(e) => {
                      setTipoBeneficio('valor_fixo');
                      setDescontoFixoInput(e.target.value);
                      setEditouManualmente(false);
                    }}
                    className="px-2 py-1.5 bg-graphite-900 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            {/* Linha compacta de preço final (só quando houver desconto) */}
            {calculoOferta.precoBase > 0 && calculoOferta.economiaValor > 0 && (
              <div className="flex items-center justify-between text-xs pt-1 border-t border-graphite-800/80">
                <span className="font-mono">
                  <span className="text-vapor-500 line-through mr-1.5">
                    {formatarMoeda(calculoOferta.precoBase)}
                  </span>
                  <strong className="text-emerald-300">
                    {formatarMoeda(calculoOferta.precoFinal)}
                  </strong>
                </span>
                <span className="text-[11px] font-semibold text-emerald-400">
                  -{formatarMoeda(calculoOferta.economiaValor)} ({calculoOferta.economiaPct}% OFF)
                </span>
              </div>
            )}

            {calculoOferta.alertaMargem && (
              <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-1.5">
                <AlertTriangle size={13} className="text-amber-400 shrink-0 mt-0.5" />
                <span>{calculoOferta.alertaMargem}</span>
              </div>
            )}
          </div>
        )}

        {/* Balão de mensagem editável */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-vapor-400">Mensagem pronta (toque para editar):</span>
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
                Restaurar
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
            className="w-full p-3 bg-emerald-950/20 border border-emerald-500/30 rounded-xl text-xs text-vapor-100 leading-relaxed outline-none focus:border-emerald-400 resize-none"
          />
        </div>

        {/* Rodapé limpo: Copiar + Enviar no WhatsApp */}
        <div className="flex items-center gap-2 pt-1">
          <Button
            type="button"
            variant="secondary"
            onClick={handleCopiar}
            className="text-xs px-3.5 py-2.5 flex items-center gap-1.5 shrink-0"
            title="Copiar mensagem"
          >
            {copiado ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span>{copiado ? 'Copiado' : 'Copiar'}</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleAbrirWhatsapp}
            disabled={!cliente.cliente_telefone}
            className="flex-1 bg-emerald-500 hover:bg-emerald-400 text-graphite-950 font-bold text-xs py-2.5 flex items-center justify-center gap-2"
          >
            <MessageCircle size={15} />
            <span>Enviar no WhatsApp</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
};
