import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Modal } from '../ui/Modal';
import { CampoNumerico } from '../ui/CampoNumerico';
import { ServiceChip } from '../ui/ServiceChip';
import { ModalConfirmacao } from '../ui/ModalConfirmacao';
import {
  Plus,
  Package,
  Pencil,
  Trash2,
  Globe,
  AlertTriangle,
  Check,
  Sparkles,
  Clock,
  Tag,
  TrendingUp,
} from 'lucide-react';
import type { Combo, Servico, CategoriaVeiculo } from '../../types/servicos';
import { formatValorMoeda } from '../../utils/precos';
import { formatarDuracao } from '../../utils/agenda';
import {
  calcularResumoComboCategoria,
  aplicarDescontoPercentualNoCombo,
  obterPrecoComboNaCategoria,
  type PrecoCategoriaRef,
} from '../../utils/combos';

interface ServicoComPrecos extends Servico {
  servico_precos?: PrecoCategoriaRef[];
}

interface ComboComDetalhes extends Combo {
  combo_servicos: {
    id?: string;
    combo_id: string;
    servico_id: string;
    ordem: number;
    servicos?: ServicoComPrecos;
    servico?: ServicoComPrecos;
  }[];
  combo_precos: {
    id: string;
    tenant_id?: string;
    combo_id: string;
    categoria_id: string;
    preco_base?: number | null;
    preco?: number;
  }[];
}

export const GerenciadorCombos: React.FC = () => {
  const { tenant } = useAuth();
  const [combos, setCombos] = useState<ComboComDetalhes[]>([]);
  const [servicosDisponiveis, setServicosDisponiveis] = useState<ServicoComPrecos[]>([]);
  const [categorias, setCategorias] = useState<CategoriaVeiculo[]>([]);
  const [custoHoraOperacao, setCustoHoraOperacao] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // State Modal Form
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCombo, setEditingCombo] = useState<ComboComDetalhes | null>(null);
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [publico, setPublico] = useState(true);
  const [ativo, setAtivo] = useState(true);
  const [selectedServicoIds, setSelectedServicoIds] = useState<string[]>([]);
  const [precosPorCategoria, setPrecosPorCategoria] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  // State Delete Confirmation
  const [deletingComboId, setDeletingComboId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchCombos = async () => {
    if (!tenant) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [combosRes, servsRes, catRes] = await Promise.all([
        supabase
          .from('combos')
          .select(`
            *,
            combo_servicos(*, servicos(*, servico_precos(categoria_id, preco_base, duracao_minutos))),
            combo_precos(*)
          `)
          .eq('tenant_id', tenant.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('servicos')
          .select('*, servico_precos(categoria_id, preco_base, duracao_minutos)')
          .eq('tenant_id', tenant.id)
          .eq('ativo', true)
          .order('nome'),
        supabase
          .from('categorias_veiculo')
          .select('*')
          .eq('tenant_id', tenant.id)
          .eq('ativo', true)
          .order('ordem'),
      ]);

      if (combosRes.error) throw combosRes.error;
      setCombos((combosRes.data as ComboComDetalhes[]) || []);
      setServicosDisponiveis((servsRes.data as ServicoComPrecos[]) || []);
      setCategorias(catRes.data || []);

      // Busca custo/hora real da operação para alerta de margem (opcional, sem bloquear tela)
      try {
        const hoje = new Date();
        const inicioMes = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-01`;
        const fimHoje = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
        const { data: radarData } = await supabase.rpc('obter_radar_conversao_clientes', {
          p_tenant: tenant.id,
          p_inicio: inicioMes,
          p_fim: fimHoje,
        });
        const ch = Number((radarData as any)?.resumo?.custo_hora_operacao);
        if (Number.isFinite(ch) && ch > 0) {
          setCustoHoraOperacao(ch);
        }
      } catch {
        // Silencioso caso não haja despesas fixas configuradas ainda
      }
    } catch (err: any) {
      console.error('[GerenciadorCombos Error]:', err);
      setErrorMsg(err.message || 'Erro ao carregar combos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCombos();
  }, [tenant?.id]);

  const servicosSelecionadosObjs = useMemo(
    () =>
      selectedServicoIds
        .map((id) => servicosDisponiveis.find((s) => s.id === id))
        .filter((s): s is ServicoComPrecos => Boolean(s)),
    [selectedServicoIds, servicosDisponiveis]
  );

  // Resumo calculado por categoria em tempo real dentro do modal
  const resumosModalPorCategoria = useMemo(() => {
    const map: Record<string, ReturnType<typeof calcularResumoComboCategoria>> = {};
    categorias.forEach((cat) => {
      map[cat.id] = calcularResumoComboCategoria({
        servicos: servicosSelecionadosObjs,
        categoriaId: cat.id,
        precoCombo: precosPorCategoria[cat.id] ?? null,
        custoHoraOperacao,
      });
    });
    return map;
  }, [categorias, servicosSelecionadosObjs, precosPorCategoria, custoHoraOperacao]);

  // Duração base (primeira categoria ou fallback) para cabeçalho do modal
  const duracaoEstimadaModal = useMemo(() => {
    if (servicosSelecionadosObjs.length === 0) return 0;
    const firstCat = categorias[0]?.id;
    return firstCat
      ? resumosModalPorCategoria[firstCat]?.duracaoTotalMinutos || 0
      : calcularResumoComboCategoria({ servicos: servicosSelecionadosObjs }).duracaoTotalMinutos;
  }, [servicosSelecionadosObjs, categorias, resumosModalPorCategoria]);

  const handleOpenModal = (comboToEdit?: ComboComDetalhes) => {
    setErrorMsg(null);
    if (comboToEdit) {
      setEditingCombo(comboToEdit);
      setNome(comboToEdit.nome);
      setDescricao(comboToEdit.descricao_publica || '');
      setPublico(comboToEdit.publico);
      setAtivo(comboToEdit.ativo);
      setSelectedServicoIds(
        [...(comboToEdit.combo_servicos || [])]
          .sort((a, b) => (a.ordem || 0) - (b.ordem || 0))
          .map((cs) => cs.servico_id)
      );

      const mapPrecos: Record<string, number> = {};
      (comboToEdit.combo_precos || []).forEach((cp) => {
        const valor = Number(cp.preco_base ?? cp.preco ?? 0);
        if (valor > 0) {
          mapPrecos[cp.categoria_id] = valor;
        }
      });
      setPrecosPorCategoria(mapPrecos);
    } else {
      setEditingCombo(null);
      setNome('');
      setDescricao('');
      setPublico(true);
      setAtivo(true);
      setSelectedServicoIds([]);
      setPrecosPorCategoria({});
    }
    setIsModalOpen(true);
  };

  const handleToggleServicoSelection = (servicoId: string) => {
    setSelectedServicoIds((prev) =>
      prev.includes(servicoId) ? prev.filter((id) => id !== servicoId) : [...prev, servicoId]
    );
  };

  const handleAplicarDescontoEmTodasCategorias = (percentualOff: number) => {
    if (servicosSelecionadosObjs.length < 2) {
      setErrorMsg('Selecione pelo menos 2 serviços antes de calcular o desconto.');
      return;
    }
    setErrorMsg(null);
    const novosPrecos: Record<string, number> = { ...precosPorCategoria };
    categorias.forEach((cat) => {
      const resumo = calcularResumoComboCategoria({
        servicos: servicosSelecionadosObjs,
        categoriaId: cat.id,
      });
      if (resumo.precoAvulsoTotal > 0) {
        novosPrecos[cat.id] = aplicarDescontoPercentualNoCombo(
          resumo.precoAvulsoTotal,
          percentualOff
        );
      }
    });
    setPrecosPorCategoria(novosPrecos);
  };

  const handleSaveCombo = async () => {
    if (!nome.trim()) {
      setErrorMsg('O nome do combo é obrigatório.');
      return;
    }
    if (selectedServicoIds.length < 2) {
      setErrorMsg('Selecione pelo menos 2 serviços para formar um combo.');
      return;
    }

    if (!tenant) return;

    setSaving(true);
    setErrorMsg(null);

    try {
      let comboId = editingCombo?.id;

      if (editingCombo) {
        const { error: uErr } = await supabase
          .from('combos')
          .update({
            nome: nome.trim(),
            descricao_publica: descricao.trim() || null,
            publico,
            ativo,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingCombo.id);

        if (uErr) throw uErr;
      } else {
        const { data: newCombo, error: iErr } = await supabase
          .from('combos')
          .insert({
            tenant_id: tenant.id,
            nome: nome.trim(),
            descricao_publica: descricao.trim() || null,
            publico,
            ativo,
          })
          .select()
          .single();

        if (iErr) throw iErr;
        comboId = newCombo.id;
      }

      if (comboId) {
        // Sync combo_servicos
        const { error: delCsErr } = await supabase
          .from('combo_servicos')
          .delete()
          .eq('combo_id', comboId);
        if (delCsErr) throw delCsErr;

        const comboServicosInsert = selectedServicoIds.map((servico_id, index) => ({
          combo_id: comboId,
          servico_id,
          ordem: index + 1,
        }));

        const { error: csErr } = await supabase
          .from('combo_servicos')
          .insert(comboServicosInsert);
        if (csErr) throw csErr;

        // Sync combo_precos (coluna canônica: preco_base + tenant_id)
        const { error: delCpErr } = await supabase
          .from('combo_precos')
          .delete()
          .eq('combo_id', comboId);
        if (delCpErr) throw delCpErr;

        const comboPrecosInsert = Object.entries(precosPorCategoria)
          .filter(([_, preco]) => Number(preco) > 0)
          .map(([categoria_id, preco]) => ({
            tenant_id: tenant.id,
            combo_id: comboId,
            categoria_id,
            preco_base: Number(preco),
          }));

        if (comboPrecosInsert.length > 0) {
          const { error: cpErr } = await supabase
            .from('combo_precos')
            .insert(comboPrecosInsert);
          if (cpErr) throw cpErr;
        }
      }

      setIsModalOpen(false);
      await fetchCombos();
    } catch (err: any) {
      console.error('[Save Combo Error]:', err);
      setErrorMsg(err.message || 'Erro ao salvar combo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCombo = async () => {
    if (!deletingComboId) return;
    setDeleting(true);
    setErrorMsg(null);

    try {
      const { error } = await supabase.from('combos').delete().eq('id', deletingComboId);
      if (error) throw error;

      setDeletingComboId(null);
      await fetchCombos();
    } catch (err: any) {
      console.error('[Delete Combo Error]:', err);
      setErrorMsg(err.message || 'Erro ao remover combo.');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-8 text-center font-sans text-[13px] text-vapor-400">
        Carregando combos e pacotes...
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 max-w-full overflow-x-hidden">
      {/* Header & CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-[16px] text-vapor-100 uppercase tracking-wide flex items-center gap-2">
            <Package className="text-amber-500 shrink-0" size={18} />
            Combos & Pacotes Promocionais ({combos.length})
          </h2>
          <p className="font-sans text-[13px] text-vapor-400 leading-snug">
            Monte pacotes com ancoragem &ldquo;De / Por&rdquo;, economia automática e proteção de margem para usar em Orçamentos, Agenda, Retroativo e Catálogo Público.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          onClick={() => handleOpenModal()}
          className="font-semibold shrink-0 min-h-[44px] self-start sm:self-auto"
        >
          <Plus size={16} />
          Criar Novo Combo
        </Button>
      </div>

      {errorMsg && (
        <div className="p-3.5 bg-flare-400/10 border border-flare-400/30 rounded flex items-center gap-2 text-flare-400 text-[13px]">
          <AlertTriangle size={18} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Combos Grid */}
      {combos.length === 0 ? (
        <Card className="p-8 bg-graphite-900 border-graphite-800 text-center flex flex-col items-center gap-3">
          <Package size={32} className="text-vapor-500" />
          <span className="font-display text-[15px] text-vapor-200 uppercase font-bold">
            Nenhum combo cadastrado
          </span>
          <span className="font-sans text-[13px] text-vapor-400 max-w-md">
            Combos aumentam o ticket médio vendendo 2 ou 3 serviços juntos (ex.: Lavagem Técnica + Cristalização de Vidros com 15% OFF).
          </span>
          <Button
            type="button"
            variant="primary"
            onClick={() => handleOpenModal()}
            className="mt-2 font-semibold min-h-[44px]"
          >
            Criar Primeiro Combo
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {combos.map((combo) => {
            const servicosDoCombo = (combo.combo_servicos || [])
              .map((cs) => cs.servicos || cs.servico)
              .filter((s): s is ServicoComPrecos => Boolean(s));

            const numServicos = combo.combo_servicos.length;

            // Calcula o resumo em todas as categorias para exibir "A partir de" + maior economia + alerta de margem
            const resumosCats = categorias.map((cat) => {
              const precoComboCat = obterPrecoComboNaCategoria(combo.combo_precos, cat.id);
              return calcularResumoComboCategoria({
                servicos: servicosDoCombo,
                categoriaId: cat.id,
                precoCombo: precoComboCat,
                custoHoraOperacao,
              });
            });

            const resumosComPreco = resumosCats.filter((r) => r.precoFinal > 0);
            const menorResumo = resumosComPreco.sort((a, b) => a.precoFinal - b.precoFinal)[0] || null;
            const maiorEconomia = resumosCats.reduce(
              (best, cur) => (cur.economiaReais > best.economiaReais ? cur : best),
              { economiaReais: 0, economiaPercentual: 0 } as { economiaReais: number; economiaPercentual: number }
            );
            const temAlertaCritico = resumosCats.some((r) => r.alertaMargem === 'critico');
            const temAlertaAtencao = !temAlertaCritico && resumosCats.some((r) => r.alertaMargem === 'atencao');
            const duracaoCard = menorResumo?.duracaoTotalMinutos || resumosCats[0]?.duracaoTotalMinutos || 0;

            return (
              <Card
                key={combo.id}
                className={`p-4 bg-graphite-800 border-graphite-700 hover:border-graphite-600 flex flex-col justify-between gap-4 transition-all ${
                  !combo.ativo ? 'opacity-60 bg-graphite-950/40' : ''
                }`}
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-display text-[16px] font-bold text-vapor-100 break-words">
                          {combo.nome}
                        </span>
                        {combo.publico && (
                          <Badge tone="mint">
                            <span className="flex items-center gap-1">
                              <Globe size={10} /> Catálogo
                            </span>
                          </Badge>
                        )}
                        {!combo.ativo && <Badge tone="flare">Inativo</Badge>}
                      </div>
                      {combo.descricao_publica && (
                        <p className="font-sans text-[12px] text-vapor-400 line-clamp-2">
                          {combo.descricao_publica}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenModal(combo)}
                        className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-graphite-700 text-vapor-400 hover:text-amber-400 transition-colors"
                        title="Editar combo"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingComboId(combo.id)}
                        className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-graphite-700 text-vapor-400 hover:text-flare-400 transition-colors"
                        title="Excluir combo"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Badges de Economia, Duração e Margem */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {maiorEconomia.economiaReais > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-mono font-bold">
                        <Tag size={11} />
                        Economize até R$ {formatValorMoeda(maiorEconomia.economiaReais)} ({maiorEconomia.economiaPercentual.toFixed(0)}% OFF)
                      </span>
                    )}
                    {duracaoCard > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-graphite-900 border border-graphite-700 text-vapor-300 text-[11px] font-mono">
                        <Clock size={11} className="text-vapor-400" />
                        ~{formatarDuracao(duracaoCard)}
                      </span>
                    )}
                    {temAlertaCritico && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-flare-500/15 border border-flare-500/35 text-flare-300 text-[11px] font-medium">
                        <AlertTriangle size={11} />
                        Margem em risco
                      </span>
                    )}
                    {temAlertaAtencao && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-medium">
                        <AlertTriangle size={11} />
                        Desconto alto
                      </span>
                    )}
                  </div>

                  {/* Serviços inclusos */}
                  <div className="flex flex-col gap-1.5 pt-2 border-t border-graphite-700/60">
                    <span className="font-sans text-[11px] text-vapor-400 uppercase tracking-wider font-semibold">
                      Serviços inclusos ({numServicos}):
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {combo.combo_servicos.map((cs) => (
                        <ServiceChip
                          key={cs.id || cs.servico_id}
                          code={cs.servicos?.codigo || 'SV'}
                          label={cs.servicos?.nome || 'Serviço'}
                          tone={(cs.servicos?.tom as any) || 'vapor'}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Rodapé de Preço com Ancoragem De / Por */}
                <div className="flex items-center justify-between pt-3 border-t border-graphite-700 gap-2">
                  <span className="font-sans text-[12px] text-vapor-400">Preço do Combo:</span>
                  {menorResumo ? (
                    <div className="flex items-baseline gap-2 flex-wrap justify-end">
                      {menorResumo.economiaReais > 0 && (
                        <span className="font-mono text-[12px] text-vapor-500 line-through">
                          De R$ {formatValorMoeda(menorResumo.precoAvulsoTotal)}
                        </span>
                      )}
                      <span className="font-mono text-[15px] font-bold text-amber-400">
                        {resumosComPreco.length > 1 ? 'A partir de ' : ''}
                        R$ {formatValorMoeda(menorResumo.precoFinal)}
                      </span>
                    </div>
                  ) : (
                    <span className="font-mono text-[13px] text-vapor-400">
                      Soma dos avulsos
                    </span>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal Criar / Editar Combo 2.0 */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingCombo ? 'Editar Combo' : 'Novo Combo 2.0'}
        subtitle="Ancoragem De/Por, economia automática e alerta de margem por categoria"
        icon={<Sparkles size={20} className="text-amber-500" />}
        maxWidth="lg"
      >
        <div className="flex flex-col gap-5">
          {errorMsg && (
            <div className="p-3 bg-flare-500/10 border border-flare-500/30 rounded text-flare-400 font-sans text-[12px] flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider">
              Nome do Combo *
            </label>
            <input
              type="text"
              placeholder="Ex: Combo Brilho & Proteção (Lavagem + Cristalização)"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="bg-graphite-800 border border-graphite-700 rounded-lg px-3 py-2 text-vapor-100 font-sans text-[13px] outline-none focus:border-amber-500 min-h-[44px]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider">
              Descrição Pública (aparece no Catálogo e Orçamentos)
            </label>
            <textarea
              rows={2}
              placeholder="Ex: Pacote mais pedido! Protege pintura e vidros com economia especial."
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              className="bg-graphite-800 border border-graphite-700 rounded-lg p-2.5 text-vapor-100 font-sans text-[12px] outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2 cursor-pointer select-none font-sans text-[13px] text-vapor-200 min-h-[36px]">
              <input
                type="checkbox"
                checked={publico}
                onChange={(e) => setPublico(e.target.checked)}
                className="w-4 h-4 accent-amber-500 rounded bg-graphite-800 border-graphite-600"
              />
              <span>Destacar no catálogo público</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none font-sans text-[13px] text-vapor-200 min-h-[36px]">
              <input
                type="checkbox"
                checked={ativo}
                onChange={(e) => setAtivo(e.target.checked)}
                className="w-4 h-4 accent-amber-500 rounded bg-graphite-800 border-graphite-600"
              />
              <span>Ativo para vendas e agendamentos</span>
            </label>
          </div>

          {/* Seleção de Serviços */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider">
                Serviços Inclusos (Mínimo 2) *
              </label>
              {selectedServicoIds.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded">
                  <Clock size={12} />
                  {selectedServicoIds.length} sel. • ~{formatarDuracao(duracaoEstimadaModal)}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1.5 bg-graphite-900 rounded-lg border border-graphite-800">
              {servicosDisponiveis.map((s) => {
                const isSelected = selectedServicoIds.includes(s.id);
                return (
                  <button
                    type="button"
                    key={s.id}
                    onClick={() => handleToggleServicoSelection(s.id)}
                    className={`p-2 rounded-lg border text-left flex items-center justify-between transition-colors min-h-[44px] ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                        : 'bg-graphite-800 hover:bg-graphite-750 border-graphite-700 text-vapor-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <ServiceChip code={s.codigo} tone={(s.tom as any) || 'vapor'} />
                      <span className="font-sans text-[12px] font-medium truncate">{s.nome}</span>
                    </div>
                    {isSelected && <Check size={16} className="text-amber-400 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preços Promocionais por Categoria com Cálculo De / Por e Alerta de Margem */}
          <div className="flex flex-col gap-3 pt-2 border-t border-graphite-700">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <label className="font-mono text-[11px] text-vapor-400 uppercase tracking-wider block">
                  Preço Promocional por Categoria (R$)
                </label>
                <p className="font-sans text-[11px] text-vapor-500">
                  Preencha em 1 clique com desconto ou ajuste cada porte manualmente.
                </p>
              </div>

              {selectedServicoIds.length >= 2 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[10, 15, 20].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handleAplicarDescontoEmTodasCategorias(pct)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-mono text-[11px] font-bold transition-colors min-h-[36px]"
                    >
                      -{pct}% OFF
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {categorias.map((cat) => {
                const resumo = resumosModalPorCategoria[cat.id];
                const temAvulso = (resumo?.precoAvulsoTotal || 0) > 0;

                return (
                  <div
                    key={cat.id}
                    className={`flex flex-col gap-2 bg-graphite-800/90 p-3 rounded-lg border ${
                      resumo?.alertaMargem === 'critico'
                        ? 'border-flare-500/60'
                        : resumo?.alertaMargem === 'atencao'
                        ? 'border-amber-500/50'
                        : 'border-graphite-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col min-w-0">
                        <span className="font-sans text-[13px] font-semibold text-vapor-100">
                          {cat.nome}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-vapor-400">
                          {temAvulso ? (
                            <span>Avulso: R$ {formatValorMoeda(resumo.precoAvulsoTotal)}</span>
                          ) : (
                            <span className="text-vapor-500">Sem preço avulso na matriz</span>
                          )}
                          {resumo && resumo.duracaoTotalMinutos > 0 && (
                            <span>• ~{formatarDuracao(resumo.duracaoTotalMinutos)}</span>
                          )}
                        </div>
                      </div>

                      <CampoNumerico
                        prefix="R$"
                        placeholder="0,00"
                        value={precosPorCategoria[cat.id] ?? ''}
                        onChange={(val) => {
                          setPrecosPorCategoria((prev) => ({
                            ...prev,
                            [cat.id]: val || 0,
                          }));
                        }}
                        align="right"
                        wrapperClassName="w-32 min-h-[40px] shrink-0"
                      />
                    </div>

                    {/* Linha de Economia + R$/h + Alerta de Margem */}
                    {resumo && resumo.precoFinal > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-graphite-700/70 text-[11px] font-mono">
                        <div className="flex flex-wrap items-center gap-2">
                          {resumo.economiaReais > 0 ? (
                            <span className="text-emerald-400 font-bold">
                              Economia: R$ {formatValorMoeda(resumo.economiaReais)} ({resumo.economiaPercentual.toFixed(0)}% OFF)
                            </span>
                          ) : (
                            <span className="text-vapor-400">Sem desconto sobre o avulso</span>
                          )}
                        </div>

                        {resumo.valorPorHora > 0 && (
                          <span className="inline-flex items-center gap-1 text-vapor-300">
                            <TrendingUp size={11} className="text-amber-400" />
                            R$ {formatValorMoeda(resumo.valorPorHora)}/h
                          </span>
                        )}
                      </div>
                    )}

                    {resumo?.mensagemAlerta && (
                      <div
                        className={`flex items-start gap-1.5 text-[11px] px-2.5 py-1.5 rounded border ${
                          resumo.alertaMargem === 'critico'
                            ? 'bg-flare-500/10 border-flare-500/30 text-flare-300'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                        }`}
                      >
                        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                        <span>{resumo.mensagemAlerta}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-graphite-700">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsModalOpen(false)}
              className="min-h-[44px]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={saving}
              onClick={handleSaveCombo}
              className="font-semibold min-h-[44px]"
            >
              {saving ? 'Salvando...' : editingCombo ? 'Salvar Alterações' : 'Criar Combo'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Confirmar Exclusão */}
      <ModalConfirmacao
        isOpen={!!deletingComboId}
        onClose={() => setDeletingComboId(null)}
        onConfirm={handleDeleteCombo}
        title="Excluir Combo"
        mensagem="Tem certeza que deseja remover este combo? Isso não afetará agendamentos passados criados com ele."
        textoConfirmar="Excluir"
        textoCancelar="Cancelar"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
};
