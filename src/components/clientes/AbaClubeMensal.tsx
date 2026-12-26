import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Crown,
  Plus,
  Users,
  DollarSign,
  Sparkles,
  CheckCircle2,
  Car,
  CreditCard,
  MessageCircle,
  RefreshCw,
  Pause,
  Play,
  XCircle,
  Pencil,
  Loader2,
  Calendar,
  Tag,
  Check,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Modal } from '../ui/Modal';
import { CampoNumerico } from '../ui/CampoNumerico';
import { formatarMoeda } from '../../utils/formatters';
import { formatarData } from '../../utils/datas';
import { montarLinkWhatsapp } from '../../utils/whatsapp';
import { formatarPlacaExibicao } from '../../utils/historicoAtendimentos';
import {
  calcularValorTotalPacoteClube,
  estimarTaxaClube,
  formaEhCartao,
  montarMensagemCobrancaClube,
  rotuloPeriodicidade,
  type AssinaturaClubeItem,
  type PeriodicidadeClube,
  type PlanoRecorrente,
  type ResumoPainelClube,
} from '../../utils/clubeMensal';

interface ServicoRef {
  id: string;
  nome: string;
}

interface CategoriaRef {
  id: string;
  nome: string;
}

interface ClienteRef {
  id: string;
  nome: string;
  telefone?: string | null;
  veiculos?: {
    id: string;
    placa?: string | null;
    marca?: string | null;
    modelo?: string | null;
    categoria_id?: string | null;
  }[];
}

interface FormaPagRef {
  id: string;
  nome: string;
  tipo: string;
  permite_parcelar?: boolean;
}

interface MaquininhaRef {
  id: string;
  nome: string;
  padrao?: boolean;
}

interface BandeiraRef {
  codigo: string;
  nome: string;
}

interface TaxaCartaoRef {
  maquininha_id: string;
  tipo: string;
  bandeira_codigo: string;
  parcelas: number;
  taxa_percentual: number;
  taxa_fixa: number;
}

export const AbaClubeMensal: React.FC<{ onAtualizarResumo?: (ativos: number) => void }> = ({
  onAtualizarResumo,
}) => {
  const { tenant } = useAuth();
  const { showSuccess, showError } = useToast();

  const [subAba, setSubAba] = useState<'assinantes' | 'planos'>('assinantes');
  const [loading, setLoading] = useState(true);
  const [resumo, setResumo] = useState<ResumoPainelClube>({
    assinaturas_ativas: 0,
    mrr_mensal: 0,
    creditos_disponiveis_mes: 0,
    ciclos_pendentes: 0,
    valor_pendente: 0,
  });
  const [planos, setPlanos] = useState<PlanoRecorrente[]>([]);
  const [assinaturas, setAssinaturas] = useState<AssinaturaClubeItem[]>([]);

  // Dados auxiliares para criação/pagamento
  const [servicos, setServicos] = useState<ServicoRef[]>([]);
  const [categorias, setCategorias] = useState<CategoriaRef[]>([]);
  const [clientes, setClientes] = useState<ClienteRef[]>([]);
  const [formasPagamento, setFormasPagamento] = useState<FormaPagRef[]>([]);
  const [maquininhas, setMaquininhas] = useState<MaquininhaRef[]>([]);
  const [bandeiras, setBandeiras] = useState<BandeiraRef[]>([]);
  const [taxasCartao, setTaxasCartao] = useState<TaxaCartaoRef[]>([]);

  // Modal Criar/Editar Plano
  const [showModalPlano, setShowModalPlano] = useState(false);
  const [editPlano, setEditPlano] = useState<PlanoRecorrente | null>(null);
  const [pNome, setPNome] = useState('');
  const [pDescricao, setPDescricao] = useState('');
  const [pServicosIds, setPServicosIds] = useState<string[]>([]);
  const [pCreditos, setPCreditos] = useState<number>(2);
  const [pDescontoExtras, setPDescontoExtras] = useState<number>(10);
  const [pPeriodicidade, setPPeriodicidade] = useState<PeriodicidadeClube>('mensal');
  const [pVincularVeiculo, setPVincularVeiculo] = useState(true);
  const [pAtivo, setPAtivo] = useState(true);
  const [pPrecosCat, setPPrecosCat] = useState<Record<string, number>>({});
  const [salvandoPlano, setSalvandoPlano] = useState(false);

  // Modal Editar Assinatura Individual (valor/condições negociadas por cliente)
  const [editAssinatura, setEditAssinatura] = useState<AssinaturaClubeItem | null>(null);
  const [eValorMensal, setEValorMensal] = useState<number>(0);
  const [eCreditos, setECreditos] = useState<number>(2);
  const [eDescontoExtras, setEDescontoExtras] = useState<number>(0);
  const [eDiaVenc, setEDiaVenc] = useState<number>(5);
  const [eVeiculoId, setEVeiculoId] = useState<string>('');
  const [eObs, setEObs] = useState<string>('');
  const [salvandoEdicaoAss, setSalvandoEdicaoAss] = useState(false);

  // Modal Nova Assinatura / Renovação / Quitação
  const [showModalAssinatura, setShowModalAssinatura] = useState(false);
  const [modoFinanceiro, setModoFinanceiro] = useState<'contratar' | 'renovar' | 'quitar'>('contratar');
  const [assinaturaAlvo, setAssinaturaAlvo] = useState<AssinaturaClubeItem | null>(null);
  const [aPlanoId, setAPlanoId] = useState('');
  const [aClienteId, setAClienteId] = useState('');
  const [aVeiculoId, setAVeiculoId] = useState('');
  const [aValorMensal, setAValorMensal] = useState<number>(0);
  const [aPeriodicidade, setAPeriodicidade] = useState<PeriodicidadeClube>('mensal');
  const [aDiaVenc, setADiaVenc] = useState<number>(5);
  const [aJaPago, setAJaPago] = useState(true);
  const [aFormaId, setAFormaId] = useState('');
  const [aMaquininhaId, setAMaquininhaId] = useState('');
  const [aBandeira, setABandeira] = useState('');
  const [aParcelas, setAParcelas] = useState<number>(1);
  const [aObs, setAObs] = useState('');
  const [salvandoAssinatura, setSalvandoAssinatura] = useState(false);

  const [acaoLoadingId, setAcaoLoadingId] = useState<string | null>(null);

  const carregarDados = useCallback(async () => {
    if (!tenant?.id) return;
    setLoading(true);
    try {
      const [painelRes, servRes, catRes, cliRes, formasRes, maqRes, bandRes, taxasRes] =
        await Promise.all([
          supabase.rpc('obter_painel_clube_mensal', { p_tenant: tenant.id }),
          supabase
            .from('servicos')
            .select('id, nome')
            .eq('tenant_id', tenant.id)
            .eq('ativo', true)
            .order('nome'),
          supabase
            .from('categorias_veiculo')
            .select('id, nome')
            .eq('tenant_id', tenant.id)
            .eq('ativo', true)
            .order('ordem'),
          supabase
            .from('clientes')
            .select('id, nome, telefone, veiculos:veiculos(id, placa, marca, modelo, categoria_id)')
            .eq('tenant_id', tenant.id)
            .eq('ativo', true)
            .order('nome'),
          supabase
            .from('tenant_formas_pagamento')
            .select('id, nome, tipo, permite_parcelar')
            .eq('tenant_id', tenant.id)
            .eq('ativo', true)
            .order('ordem'),
          supabase
            .from('tenant_maquininhas')
            .select('id, nome, padrao')
            .eq('tenant_id', tenant.id)
            .eq('ativo', true)
            .order('ordem'),
          supabase.from('bandeiras').select('codigo, nome').order('ordem'),
          supabase
            .from('taxas_cartao')
            .select('maquininha_id, tipo, bandeira_codigo, parcelas, taxa_percentual, taxa_fixa')
            .eq('tenant_id', tenant.id),
        ]);

      if (painelRes.error) throw painelRes.error;
      const p = painelRes.data as {
        resumo?: ResumoPainelClube;
        planos?: PlanoRecorrente[];
        assinaturas?: AssinaturaClubeItem[];
      };

      const res = p?.resumo || {
        assinaturas_ativas: 0,
        mrr_mensal: 0,
        creditos_disponiveis_mes: 0,
        ciclos_pendentes: 0,
        valor_pendente: 0,
      };
      setResumo(res);
      setPlanos(p?.planos || []);
      setAssinaturas(p?.assinaturas || []);
      onAtualizarResumo?.(res.assinaturas_ativas);

      setServicos((servRes.data as ServicoRef[]) || []);
      setCategorias((catRes.data as CategoriaRef[]) || []);
      setClientes((cliRes.data as ClienteRef[]) || []);
      setFormasPagamento((formasRes.data as FormaPagRef[]) || []);
      setMaquininhas((maqRes.data as MaquininhaRef[]) || []);
      setBandeiras((bandRes.data as BandeiraRef[]) || []);
      setTaxasCartao((taxasRes.data as TaxaCartaoRef[]) || []);
    } catch (err: any) {
      console.error('[AbaClubeMensal] Erro ao carregar:', err);
      showError(err?.message || 'Erro ao carregar Clube Mensal.');
    } finally {
      setLoading(false);
    }
  }, [tenant?.id, onAtualizarResumo, showError]);

  useEffect(() => {
    carregarDados();
  }, [carregarDados]);

  // Preenche preço automático quando seleciona plano + veículo no modal de assinatura
  const clienteSelecionado = useMemo(
    () => clientes.find((c) => c.id === aClienteId) || null,
    [clientes, aClienteId]
  );
  const veiculosDoCliente = clienteSelecionado?.veiculos || [];
  const veiculoSelecionado = useMemo(
    () => veiculosDoCliente.find((v) => v.id === aVeiculoId) || null,
    [veiculosDoCliente, aVeiculoId]
  );
  const planoSelecionado = useMemo(
    () => planos.find((p) => p.id === aPlanoId) || null,
    [planos, aPlanoId]
  );
  const formaSelecionada = useMemo(
    () => formasPagamento.find((f) => f.id === aFormaId) || null,
    [formasPagamento, aFormaId]
  );

  useEffect(() => {
    if (modoFinanceiro !== 'contratar' || !planoSelecionado) return;
    const catId = veiculoSelecionado?.categoria_id;
    const match = catId
      ? planoSelecionado.precos.find((pr) => pr.categoria_id === catId)
      : planoSelecionado.precos[0];
    if (match && Number(match.preco_mensal) > 0) {
      setAValorMensal(Number(match.preco_mensal));
    }
  }, [modoFinanceiro, planoSelecionado, veiculoSelecionado]);

  // Taxa estimada em tempo real no modal de pagamento
  const valorTotalPacote = useMemo(() => {
    if (modoFinanceiro === 'quitar' && assinaturaAlvo?.ciclo_atual) {
      return Number(assinaturaAlvo.ciclo_atual.valor_ciclo || assinaturaAlvo.valor_mensal);
    }
    return calcularValorTotalPacoteClube(aValorMensal, aPeriodicidade);
  }, [modoFinanceiro, assinaturaAlvo, aValorMensal, aPeriodicidade]);

  const estimativaTaxa = useMemo(() => {
    if (!formaSelecionada || !formaEhCartao(formaSelecionada.tipo)) {
      return { taxaTotal: 0, valorLiquido: valorTotalPacote, taxaPct: 0 };
    }
    const tipoTaxa =
      formaSelecionada.tipo === 'debito' || formaSelecionada.tipo === 'cartao_debito'
        ? 'debito'
        : 'credito';

    const matchTaxa = taxasCartao.find(
      (t) =>
        (!aMaquininhaId || t.maquininha_id === aMaquininhaId) &&
        t.tipo === tipoTaxa &&
        (!aBandeira || t.bandeira_codigo === aBandeira) &&
        t.parcelas === (formaSelecionada.permite_parcelar ? aParcelas : 1)
    );

    const calc = estimarTaxaClube({
      valorBruto: valorTotalPacote,
      taxaPercentual: matchTaxa?.taxa_percentual ?? 0,
      taxaFixa: matchTaxa?.taxa_fixa ?? 0,
    });
    return { ...calc, taxaPct: matchTaxa?.taxa_percentual ?? 0 };
  }, [formaSelecionada, valorTotalPacote, taxasCartao, aMaquininhaId, aBandeira, aParcelas]);

  // Abrir Modal de Plano
  const abrirModalPlano = (plano?: PlanoRecorrente) => {
    if (plano) {
      setEditPlano(plano);
      setPNome(plano.nome);
      setPDescricao(plano.descricao || '');
      const ids =
        plano.servicos_ids && plano.servicos_ids.length > 0
          ? plano.servicos_ids
          : plano.servico_id
          ? [plano.servico_id]
          : [];
      setPServicosIds(ids);
      setPCreditos(plano.creditos_por_mes);
      setPDescontoExtras(Number(plano.desconto_extras_percentual) || 0);
      setPPeriodicidade(plano.periodicidade);
      setPVincularVeiculo(plano.vincular_veiculo);
      setPAtivo(plano.ativo);
      const map: Record<string, number> = {};
      plano.precos.forEach((pr) => {
        map[pr.categoria_id] = Number(pr.preco_mensal);
      });
      setPPrecosCat(map);
    } else {
      setEditPlano(null);
      setPNome('');
      setPDescricao('');
      setPServicosIds(servicos[0]?.id ? [servicos[0].id] : []);
      setPCreditos(2);
      setPDescontoExtras(10);
      setPPeriodicidade('mensal');
      setPVincularVeiculo(true);
      setPAtivo(true);
      setPPrecosCat({});
    }
    setShowModalPlano(true);
  };

  const toggleServicoPlano = (id: string) => {
    setPServicosIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const abrirModalEditarAssinatura = (ass: AssinaturaClubeItem) => {
    setEditAssinatura(ass);
    setEValorMensal(Number(ass.valor_mensal) || 0);
    setECreditos(ass.creditos_por_mes || 2);
    setEDescontoExtras(Number(ass.desconto_extras_percentual) || 0);
    setEDiaVenc(ass.dia_vencimento || 5);
    setEVeiculoId(ass.veiculo_id || '');
    setEObs(ass.observacoes || '');
  };

  const handleSalvarEdicaoAssinatura = async () => {
    if (!tenant?.id || !editAssinatura) return;
    if (eValorMensal <= 0) {
      showError('Informe um valor mensal válido.');
      return;
    }
    setSalvandoEdicaoAss(true);
    try {
      const { error } = await supabase.rpc('atualizar_assinatura_clube_mensal', {
        p_tenant: tenant.id,
        p_assinatura_id: editAssinatura.id,
        p_valor_mensal: eValorMensal,
        p_creditos_por_mes: Math.max(1, Math.round(eCreditos || 1)),
        p_desconto_extras: Math.max(0, Math.min(50, eDescontoExtras || 0)),
        p_dia_vencimento: Math.max(1, Math.min(28, Math.round(eDiaVenc || 5))),
        p_veiculo_id: eVeiculoId || null,
        p_observacoes: eObs.trim() || null,
      });
      if (error) throw error;
      showSuccess(`Assinatura de ${editAssinatura.cliente_nome} atualizada!`);
      setEditAssinatura(null);
      await carregarDados();
    } catch (err: any) {
      showError(err?.message || 'Erro ao atualizar assinatura.');
    } finally {
      setSalvandoEdicaoAss(false);
    }
  };

  const handleSalvarPlano = async () => {
    if (!tenant?.id) return;
    if (!pNome.trim()) {
      showError('Informe o nome do plano (ex.: Clube Brilho 2x/mês).');
      return;
    }
    const precosValidos = Object.entries(pPrecosCat).filter(([, val]) => Number(val) > 0);
    if (precosValidos.length === 0) {
      showError('Informe o preço mensal para pelo menos uma categoria de veículo.');
      return;
    }

    setSalvandoPlano(true);
    try {
      let planoId = editPlano?.id;
      const servicoPrincipal = pServicosIds[0] || null;
      if (editPlano) {
        const { error } = await supabase
          .from('planos_recorrentes')
          .update({
            nome: pNome.trim(),
            descricao: pDescricao.trim() || null,
            servico_id: servicoPrincipal,
            servicos_ids: pServicosIds,
            creditos_por_mes: Math.max(1, Number(pCreditos) || 2),
            desconto_extras_percentual: Math.max(0, Math.min(50, Number(pDescontoExtras) || 0)),
            periodicidade: pPeriodicidade,
            vincular_veiculo: pVincularVeiculo,
            ativo: pAtivo,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editPlano.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('planos_recorrentes')
          .insert({
            tenant_id: tenant.id,
            nome: pNome.trim(),
            descricao: pDescricao.trim() || null,
            servico_id: servicoPrincipal,
            servicos_ids: pServicosIds,
            creditos_por_mes: Math.max(1, Number(pCreditos) || 2),
            desconto_extras_percentual: Math.max(0, Math.min(50, Number(pDescontoExtras) || 0)),
            periodicidade: pPeriodicidade,
            vincular_veiculo: pVincularVeiculo,
            ativo: pAtivo,
          })
          .select('id')
          .single();
        if (error) throw error;
        planoId = data.id;
      }

      if (planoId) {
        await supabase.from('planos_recorrentes_precos').delete().eq('plano_id', planoId);
        const rows = precosValidos.map(([categoria_id, preco_mensal]) => ({
          tenant_id: tenant.id,
          plano_id: planoId,
          categoria_id,
          preco_mensal: Number(preco_mensal),
        }));
        const { error: prErr } = await supabase.from('planos_recorrentes_precos').insert(rows);
        if (prErr) throw prErr;
      }

      showSuccess(editPlano ? 'Plano atualizado com sucesso!' : 'Plano do Clube Mensal criado!');
      setShowModalPlano(false);
      await carregarDados();
    } catch (err: any) {
      showError(err?.message || 'Erro ao salvar plano.');
    } finally {
      setSalvandoPlano(false);
    }
  };

  // Abrir Modal de Contratação / Renovação / Quitação
  const abrirModalFinanceiro = (
    modo: 'contratar' | 'renovar' | 'quitar',
    assinatura?: AssinaturaClubeItem
  ) => {
    setModoFinanceiro(modo);
    setAssinaturaAlvo(assinatura || null);

    const maqPadrao = maquininhas.find((m) => m.padrao)?.id || maquininhas[0]?.id || '';
    setAMaquininhaId(maqPadrao);
    setABandeira(bandeiras[0]?.codigo || '');
    setAFormaId(formasPagamento[0]?.id || '');
    setAParcelas(1);
    setAJaPago(true);
    setAObs('');

    if (modo === 'contratar') {
      const primeiroPlanoAtivo = planos.find((p) => p.ativo) || planos[0];
      setAPlanoId(primeiroPlanoAtivo?.id || '');
      setAPeriodicidade(primeiroPlanoAtivo?.periodicidade || 'mensal');
      setAClienteId('');
      setAVeiculoId('');
      setAValorMensal(Number(primeiroPlanoAtivo?.precos?.[0]?.preco_mensal || 0));
      setADiaVenc(new Date().getDate() <= 28 ? new Date().getDate() : 5);
    } else if (assinatura) {
      setAPlanoId(assinatura.plano_id);
      setAClienteId(assinatura.cliente_id);
      setAVeiculoId(assinatura.veiculo_id || '');
      setAValorMensal(Number(assinatura.valor_mensal));
      setAPeriodicidade(assinatura.periodicidade);
      setADiaVenc(assinatura.dia_vencimento);
    }

    setShowModalAssinatura(true);
  };

  const handleConfirmarFinanceiro = async () => {
    if (!tenant?.id) return;
    setSalvandoAssinatura(true);

    try {
      const ehCartao = formaEhCartao(formaSelecionada?.tipo);

      if (modoFinanceiro === 'quitar' && assinaturaAlvo?.ciclo_atual) {
        if (!aFormaId) {
          showError('Selecione a forma de pagamento para dar baixa.');
          setSalvandoAssinatura(false);
          return;
        }
        const { error } = await supabase.rpc('quitar_ciclo_clube_mensal', {
          p_tenant: tenant.id,
          p_ciclo_id: assinaturaAlvo.ciclo_atual.id,
          p_forma_id: aFormaId,
          p_maquininha_id: ehCartao && aMaquininhaId ? aMaquininhaId : null,
          p_bandeira_codigo: ehCartao && aBandeira ? aBandeira : null,
          p_parcelas: formaSelecionada?.permite_parcelar ? aParcelas : 1,
        });
        if (error) throw error;
        showSuccess('Mensalidade quitada e lançada no DRE com sucesso!');
      } else {
        if (modoFinanceiro === 'contratar') {
          if (!aPlanoId) throw new Error('Selecione um plano.');
          if (!aClienteId) throw new Error('Selecione um cliente.');
          if (planoSelecionado?.vincular_veiculo && !aVeiculoId) {
            throw new Error('Selecione o veículo (placa) vinculado a este plano.');
          }
        }
        if (aValorMensal <= 0) throw new Error('Informe um valor mensal válido.');
        if (aJaPago && !aFormaId) throw new Error('Selecione a forma de pagamento.');

        const { data, error } = await supabase.rpc('contratar_ou_renovar_clube_mensal', {
          p_tenant: tenant.id,
          p_assinatura_id: modoFinanceiro === 'renovar' ? assinaturaAlvo?.id : null,
          p_plano_id: modoFinanceiro === 'contratar' ? aPlanoId : null,
          p_cliente_id: modoFinanceiro === 'contratar' ? aClienteId : null,
          p_veiculo_id: modoFinanceiro === 'contratar' ? aVeiculoId || null : null,
          p_categoria_id:
            modoFinanceiro === 'contratar' ? veiculoSelecionado?.categoria_id || null : null,
          p_valor_mensal: aValorMensal,
          p_periodicidade: aPeriodicidade,
          p_dia_vencimento: aDiaVenc,
          p_forma_id: aFormaId || null,
          p_maquininha_id: ehCartao && aMaquininhaId ? aMaquininhaId : null,
          p_bandeira_codigo: ehCartao && aBandeira ? aBandeira : null,
          p_parcelas: formaSelecionada?.permite_parcelar ? aParcelas : 1,
          p_ja_pago: aJaPago,
          p_data_inicio: new Date().toISOString().slice(0, 10),
          p_observacoes: aObs.trim() || null,
        });
        if (error) throw error;

        const r = data as any;
        showSuccess(
          modoFinanceiro === 'renovar'
            ? `Plano renovado (${r?.meses_gerados || 1} ciclo(s)) e lançado no financeiro!`
            : `Assinatura ativada! ${r?.meses_gerados || 1} ciclo(s) de créditos liberados.`
        );
      }

      setShowModalAssinatura(false);
      await carregarDados();
    } catch (err: any) {
      showError(err?.message || 'Erro ao processar operação do Clube Mensal.');
    } finally {
      setSalvandoAssinatura(false);
    }
  };

  const handleUsarCreditoManual = async (ass: AssinaturaClubeItem) => {
    if (!tenant?.id || !ass.ciclo_atual) return;
    setAcaoLoadingId(ass.id);
    try {
      const { data, error } = await supabase.rpc('consumir_credito_clube_mensal', {
        p_tenant: tenant.id,
        p_ciclo_id: ass.ciclo_atual.id,
        p_observacao: 'Baixa manual via painel Clube Mensal',
      });
      if (error) throw error;
      const rest = (data as any)?.creditos_restantes ?? 0;
      showSuccess(`1 crédito abatido para ${ass.cliente_nome}! Restam ${rest} crédito(s) no mês.`);
      await carregarDados();
    } catch (err: any) {
      showError(err?.message || 'Não foi possível abater crédito.');
    } finally {
      setAcaoLoadingId(null);
    }
  };

  const handleAlterarStatusAssinatura = async (
    ass: AssinaturaClubeItem,
    novoStatus: 'ativo' | 'pausado' | 'cancelado'
  ) => {
    setAcaoLoadingId(ass.id);
    try {
      const { error } = await supabase
        .from('cliente_planos')
        .update({ status: novoStatus, updated_at: new Date().toISOString() })
        .eq('id', ass.id);
      if (error) throw error;
      showSuccess(
        novoStatus === 'ativo'
          ? 'Assinatura reativada!'
          : novoStatus === 'pausado'
          ? 'Assinatura pausada.'
          : 'Assinatura cancelada.'
      );
      await carregarDados();
    } catch (err: any) {
      showError(err?.message || 'Erro ao atualizar status da assinatura.');
    } finally {
      setAcaoLoadingId(null);
    }
  };

  const handleCobrarWhatsapp = (ass: AssinaturaClubeItem) => {
    if (!ass.cliente_telefone) {
      showError('Este cliente não possui telefone cadastrado.');
      return;
    }
    const msg = montarMensagemCobrancaClube({
      clienteNome: ass.cliente_nome,
      planoNome: ass.plano_nome,
      valor: Number(ass.ciclo_atual?.valor_ciclo || ass.valor_mensal),
      oficinaNome: tenant?.nome,
      pixChave: (tenant as any)?.pix_chave,
      veiculo: ass.veiculo_modelo,
    });
    const url = montarLinkWhatsapp(ass.cliente_telefone, msg);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-vapor-400">
        <Loader2 className="w-7 h-7 animate-spin text-amber-500" />
        <span className="text-sm font-mono">Carregando Clube Mensal...</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 max-w-full overflow-x-hidden pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-display font-bold text-vapor-100 flex items-center gap-2">
            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
            Clube Mensal da Oficina
          </h2>
          <p className="text-sm text-vapor-400 leading-snug">
            Receita fixa recorrente com créditos vinculados à placa e pagamento via PIX, Dinheiro ou Cartão (taxas no DRE).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => abrirModalPlano()}
            className="min-h-[44px]"
          >
            <Plus className="w-4 h-4 mr-1" />
            Criar Plano
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={planos.length === 0}
            onClick={() => abrirModalFinanceiro('contratar')}
            className="min-h-[44px] font-semibold"
          >
            <Users className="w-4 h-4 mr-1.5" />
            Novo Assinante
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5 bg-gradient-to-br from-graphite-800 to-amber-500/10 border-amber-500/35">
          <div className="text-[11px] font-mono uppercase tracking-wider text-amber-300 flex items-center gap-1">
            <DollarSign className="w-3.5 h-3.5" />
            Receita Fixa / Mês
          </div>
          <div className="text-xl font-display font-bold text-amber-400 mt-1 truncate">
            {formatarMoeda(resumo.mrr_mensal)}
          </div>
        </Card>

        <Card className="p-3.5 bg-graphite-800/70 border-graphite-700">
          <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-400">
            Assinantes Ativos
          </div>
          <div className="text-xl font-display font-bold text-vapor-100 mt-1">
            {resumo.assinaturas_ativas}
          </div>
        </Card>

        <Card className="p-3.5 bg-graphite-800/70 border-graphite-700">
          <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-400">
            Créditos Livres (Mês)
          </div>
          <div className="text-xl font-display font-bold text-emerald-400 mt-1">
            {resumo.creditos_disponiveis_mes}
          </div>
        </Card>

        <Card className="p-3.5 bg-graphite-800/70 border-graphite-700">
          <div className="text-[11px] font-mono uppercase tracking-wider text-vapor-400">
            Pendente de Receber
          </div>
          <div className="text-xl font-display font-bold text-vapor-100 mt-1 truncate">
            {formatarMoeda(resumo.valor_pendente)}
            {resumo.ciclos_pendentes > 0 && (
              <span className="text-xs font-mono text-amber-400 ml-1.5">
                ({resumo.ciclos_pendentes})
              </span>
            )}
          </div>
        </Card>
      </div>

      {/* Sub-abas */}
      <div className="flex items-center gap-2 border-b border-graphite-700 pb-2">
        <button
          type="button"
          onClick={() => setSubAba('assinantes')}
          className={`min-h-[42px] px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            subAba === 'assinantes'
              ? 'bg-amber-500/15 border-amber-500 text-amber-300'
              : 'bg-graphite-900 border-graphite-700 text-vapor-300 hover:border-graphite-500'
          }`}
        >
          Assinantes ({assinaturas.length})
        </button>
        <button
          type="button"
          onClick={() => setSubAba('planos')}
          className={`min-h-[42px] px-4 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            subAba === 'planos'
              ? 'bg-amber-500/15 border-amber-500 text-amber-300'
              : 'bg-graphite-900 border-graphite-700 text-vapor-300 hover:border-graphite-500'
          }`}
        >
          Planos da Oficina ({planos.length})
        </button>
      </div>

      {/* CONTEÚDO: ASSINANTES */}
      {subAba === 'assinantes' && (
        <>
          {planos.length === 0 ? (
            <Card className="p-8 bg-graphite-800/50 border-graphite-700 text-center flex flex-col items-center gap-3">
              <Crown className="w-10 h-10 text-amber-400" />
              <div className="space-y-1 max-w-md">
                <h3 className="text-base font-bold text-vapor-100">
                  Crie seu 1º Plano de Clube Mensal
                </h3>
                <p className="text-sm text-vapor-400">
                  Ex.: &ldquo;Clube Brilho 2x/mês&rdquo; — transforme clientes que lavam a cada 15 dias em receita fixa garantida no dia 1.
                </p>
              </div>
              <Button variant="primary" onClick={() => abrirModalPlano()} className="min-h-[44px] mt-1">
                <Plus className="w-4 h-4 mr-1.5" />
                Criar Primeiro Plano
              </Button>
            </Card>
          ) : assinaturas.length === 0 ? (
            <Card className="p-8 bg-graphite-800/50 border-graphite-700 text-center flex flex-col items-center gap-3">
              <Users className="w-10 h-10 text-vapor-400" />
              <div className="space-y-1 max-w-md">
                <h3 className="text-base font-bold text-vapor-100">
                  Nenhum cliente assinante ainda
                </h3>
                <p className="text-sm text-vapor-400">
                  Você já tem {planos.length} plano(s) criado(s). Cadastre seu primeiro assinante e comece a faturar recorrente!
                </p>
              </div>
              <Button
                variant="primary"
                onClick={() => abrirModalFinanceiro('contratar')}
                className="min-h-[44px] mt-1"
              >
                <Plus className="w-4 h-4 mr-1.5" />
                Cadastrar 1º Assinante
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {assinaturas.map((ass) => {
                const ciclo = ass.ciclo_atual;
                const restantes = ciclo?.creditos_restantes ?? 0;
                const totais = ciclo?.creditos_totais ?? ass.creditos_por_mes;
                const pctUso = totais > 0 ? Math.min(100, Math.round(((totais - restantes) / totais) * 100)) : 0;
                const pendente = ciclo?.status_pagamento === 'pendente';

                return (
                  <Card
                    key={ass.id}
                    className={`p-4 bg-graphite-800/80 border flex flex-col gap-3.5 ${
                      ass.status === 'cancelado'
                        ? 'border-graphite-700/50 opacity-60'
                        : pendente
                        ? 'border-amber-500/50'
                        : 'border-graphite-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display text-[15px] font-bold text-vapor-100 break-words">
                            {ass.cliente_nome}
                          </span>
                          <Badge
                            tone={
                              ass.status === 'ativo'
                                ? 'mint'
                                : ass.status === 'pausado'
                                ? 'amber'
                                : 'flare'
                            }
                          >
                            {ass.status}
                          </Badge>
                          {pendente && <Badge tone="amber">Mensalidade Pendente</Badge>}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-vapor-300 mt-1">
                          <span className="text-amber-400 font-semibold">{ass.plano_nome}</span>
                          <span>•</span>
                          <span className="font-mono font-bold text-vapor-100">
                            {formatarMoeda(ass.valor_mensal)}/mês
                          </span>
                          <span className="text-vapor-400">
                            ({rotuloPeriodicidade(ass.periodicidade)})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Veículo vinculado + detalhes */}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-vapor-300">
                      {ass.veiculo_placa || ass.veiculo_modelo ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-graphite-900 border border-graphite-700">
                          <Car className="w-3.5 h-3.5 text-glass-400" />
                          <span>{ass.veiculo_modelo || 'Veículo'}</span>
                          {ass.veiculo_placa && (
                            <span className="font-mono font-bold text-vapor-100 bg-graphite-950 px-1.5 py-0.5 rounded border border-graphite-600">
                              {formatarPlacaExibicao(ass.veiculo_placa)}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-vapor-400">
                          <Car className="w-3.5 h-3.5" /> Multi-veículo liberado
                        </span>
                      )}

                      {ass.desconto_extras_percentual > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-mono text-[11px] font-bold">
                          <Tag className="w-3 h-3" />
                          {ass.desconto_extras_percentual}% OFF em extras
                        </span>
                      )}

                      <span className="inline-flex items-center gap-1 text-vapor-400">
                        <Calendar className="w-3.5 h-3.5" />
                        Próx. renovação: {formatarData(ass.proxima_cobranca_em)}
                      </span>
                    </div>

                    {/* Barra de créditos do mês */}
                    {ciclo && (
                      <div className="p-3 rounded-lg bg-graphite-900/80 border border-graphite-700/80 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-vapor-300 font-medium">
                            Créditos do mês ({ass.servico_nome || 'Serviço do plano'})
                          </span>
                          <span className="font-mono font-bold text-amber-400">
                            {restantes} de {totais} restantes
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-graphite-800 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all"
                            style={{ width: `${100 - pctUso}%` }}
                          />
                        </div>
                        {ciclo.forma_nome && (
                          <div className="text-[11px] text-vapor-400 flex items-center justify-between">
                            <span>
                              Forma: <strong className="text-vapor-200">{ciclo.forma_nome}</strong>
                              {ciclo.parcelas > 1 ? ` (${ciclo.parcelas}x)` : ''}
                            </span>
                            <span className={ciclo.status_pagamento === 'pago' ? 'text-emerald-400' : 'text-amber-400'}>
                              {ciclo.status_pagamento === 'pago' ? 'Pago' : 'Pendente'}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Ações rápidas */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-graphite-700/70">
                      {ass.status === 'ativo' && ciclo && restantes > 0 && (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={acaoLoadingId === ass.id}
                          onClick={() => handleUsarCreditoManual(ass)}
                          className="min-h-[40px]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                          Usar 1 Crédito
                        </Button>
                      )}

                      {pendente && (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => abrirModalFinanceiro('quitar', ass)}
                            className="min-h-[40px] border-emerald-500/40 text-emerald-300"
                          >
                            <CreditCard className="w-3.5 h-3.5 mr-1" />
                            Quitar
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleCobrarWhatsapp(ass)}
                            className="min-h-[40px] border border-graphite-600 text-mint-400"
                          >
                            <MessageCircle className="w-3.5 h-3.5 mr-1" />
                            Cobrar PIX
                          </Button>
                        </>
                      )}

                      {ass.status !== 'cancelado' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => abrirModalFinanceiro('renovar', ass)}
                          className="min-h-[40px] border border-graphite-600"
                        >
                          <RefreshCw className="w-3.5 h-3.5 mr-1" />
                          Renovar
                        </Button>
                      )}

                      {ass.status !== 'cancelado' && (
                        <button
                          type="button"
                          onClick={() => abrirModalEditarAssinatura(ass)}
                          className="ml-auto p-2 rounded-lg text-vapor-400 hover:text-amber-400 hover:bg-graphite-700 transition-colors"
                          title="Editar valor mensal, créditos ou placa deste cliente"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}

                      {ass.status === 'ativo' && (
                        <button
                          type="button"
                          onClick={() => handleAlterarStatusAssinatura(ass, 'pausado')}
                          className="p-2 rounded-lg text-vapor-400 hover:text-amber-400 hover:bg-graphite-700 transition-colors"
                          title="Pausar assinatura"
                        >
                          <Pause className="w-4 h-4" />
                        </button>
                      )}

                      {ass.status === 'pausado' && (
                        <button
                          type="button"
                          onClick={() => handleAlterarStatusAssinatura(ass, 'ativo')}
                          className="p-2 rounded-lg text-emerald-400 hover:bg-graphite-700 transition-colors"
                          title="Reativar assinatura"
                        >
                          <Play className="w-4 h-4" />
                        </button>
                      )}

                      {ass.status !== 'cancelado' && (
                        <button
                          type="button"
                          onClick={() => handleAlterarStatusAssinatura(ass, 'cancelado')}
                          className="p-2 rounded-lg text-vapor-400 hover:text-flare-400 hover:bg-graphite-700 transition-colors"
                          title="Cancelar assinatura"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* CONTEÚDO: PLANOS DA OFICINA */}
      {subAba === 'planos' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {planos.length === 0 ? (
            <Card className="p-8 bg-graphite-800/50 border-graphite-700 text-center md:col-span-2 flex flex-col items-center gap-3">
              <Sparkles className="w-8 h-8 text-amber-400" />
              <p className="text-sm text-vapor-300">Nenhum plano criado ainda.</p>
              <Button variant="primary" onClick={() => abrirModalPlano()} className="min-h-[44px]">
                Criar Primeiro Plano
              </Button>
            </Card>
          ) : (
            planos.map((pl) => (
              <Card
                key={pl.id}
                className={`p-4 bg-graphite-800/80 border-graphite-700 flex flex-col justify-between gap-3 ${
                  !pl.ativo ? 'opacity-60' : ''
                }`}
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-display text-[16px] font-bold text-vapor-100">
                          {pl.nome}
                        </h3>
                        <Badge tone={pl.ativo ? 'mint' : 'flare'}>
                          {pl.ativo ? 'Ativo' : 'Inativo'}
                        </Badge>
                      </div>
                      {pl.descricao && (
                        <p className="text-xs text-vapor-400 mt-0.5 line-clamp-2">{pl.descricao}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => abrirModalPlano(pl)}
                      className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-graphite-700 text-vapor-400 hover:text-amber-400 transition-colors shrink-0"
                      title="Editar plano"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-bold">
                      {pl.creditos_por_mes}x {pl.servico_nome || 'serviço'}/mês
                    </span>
                    {pl.desconto_extras_percentual > 0 && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold">
                        {pl.desconto_extras_percentual}% OFF extras
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-graphite-900 border border-graphite-700 text-vapor-300">
                      {pl.vincular_veiculo ? 'Vinculado à placa' : 'Multi-veículo'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-graphite-700/60">
                    {pl.precos.map((pr) => (
                      <span
                        key={pr.categoria_id}
                        className="text-xs font-mono bg-graphite-900 border border-graphite-700 px-2.5 py-1 rounded text-vapor-200"
                      >
                        {pr.categoria_nome}: <strong className="text-amber-400">{formatarMoeda(pr.preco_mensal)}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-graphite-700 text-xs text-vapor-400">
                  <span>{pl.assinantes_ativos} assinante(s) ativo(s)</span>
                  <span className="font-mono">{rotuloPeriodicidade(pl.periodicidade)}</span>
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* MODAL CRIAR / EDITAR PLANO */}
      <Modal
        isOpen={showModalPlano}
        onClose={() => setShowModalPlano(false)}
        title={editPlano ? 'Editar Plano do Clube' : 'Novo Plano do Clube Mensal'}
        subtitle="Defina os créditos mensais, serviço incluído e preço por porte"
        icon={<Crown className="w-5 h-5 text-amber-400" />}
        maxWidth="lg"
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className="font-mono text-[11px] uppercase text-vapor-400">Nome do Plano *</label>
              <input
                type="text"
                value={pNome}
                onChange={(e) => setPNome(e.target.value)}
                placeholder="Ex.: Clube Brilho 2x/mês"
                className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Serviços Incluídos em Cada Visita (pode marcar 1 ou mais)
                </label>
                <span className="font-mono text-[11px] text-amber-300">
                  {pServicosIds.length} selecionado(s)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto p-2 bg-graphite-900 rounded-lg border border-graphite-700">
                {servicos.map((s) => {
                  const marcado = pServicosIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleServicoPlano(s.id)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-left text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                        marcado
                          ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                          : 'bg-graphite-800 border-graphite-700 text-vapor-300 hover:border-graphite-500'
                      }`}
                    >
                      <span className="truncate">{s.nome}</span>
                      {marcado && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className="font-mono text-[11px] uppercase text-vapor-400">Periodicidade Padrão</label>
              <select
                value={pPeriodicidade}
                onChange={(e) => setPPeriodicidade(e.target.value as PeriodicidadeClube)}
                className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
              >
                <option value="mensal">Mensal (1 mês)</option>
                <option value="trimestral">Trimestral (3 meses)</option>
                <option value="semestral">Semestral (6 meses)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-mono text-[11px] uppercase text-vapor-400">Créditos / Mês *</label>
              <CampoNumerico
                value={pCreditos}
                onChange={(v) => setPCreditos(Math.max(1, Math.round(v || 1)))}
                wrapperClassName="min-h-[44px]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-mono text-[11px] uppercase text-vapor-400">% Desconto em Extras</label>
              <CampoNumerico
                suffix="%"
                allowZero
                value={pDescontoExtras}
                onChange={(v) => setPDescontoExtras(Math.max(0, Math.min(50, v || 0)))}
                wrapperClassName="min-h-[44px]"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-mono text-[11px] uppercase text-vapor-400">Descrição / Benefícios</label>
            <textarea
              rows={2}
              value={pDescricao}
              onChange={(e) => setPDescricao(e.target.value)}
              placeholder="Ex.: 2 Lavagens Técnicas mensais + prioridade na agenda + 10% OFF em higienização."
              className="bg-graphite-800 border border-graphite-700 rounded-lg p-2.5 text-xs text-vapor-100 outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2 text-xs text-vapor-200 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={pVincularVeiculo}
                onChange={(e) => setPVincularVeiculo(e.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
              <span>Vincular à placa do veículo (recomendado)</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-vapor-200 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={pAtivo}
                onChange={(e) => setPAtivo(e.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
              <span>Plano ativo</span>
            </label>
          </div>

          <div className="flex flex-col gap-2 pt-2 border-t border-graphite-700">
            <label className="font-mono text-[11px] uppercase text-vapor-400">
              Valor Mensal por Categoria de Veículo (R$) *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {categorias.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between bg-graphite-800 p-2.5 rounded-lg border border-graphite-700"
                >
                  <span className="text-xs font-medium text-vapor-200">{cat.nome}</span>
                  <CampoNumerico
                    prefix="R$"
                    align="right"
                    placeholder="0,00"
                    value={pPrecosCat[cat.id] ?? ''}
                    onChange={(v) =>
                      setPPrecosCat((prev) => ({ ...prev, [cat.id]: v || 0 }))
                    }
                    wrapperClassName="w-28 min-h-[38px]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-graphite-700">
            <Button variant="secondary" onClick={() => setShowModalPlano(false)} className="min-h-[44px]">
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={salvandoPlano}
              onClick={handleSalvarPlano}
              className="min-h-[44px] font-semibold"
            >
              {salvandoPlano ? 'Salvando...' : editPlano ? 'Salvar Plano' : 'Criar Plano'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL CONTRATAR / RENOVAR / QUITAR (COM TODAS AS FORMAS DE PAGAMENTO + MAQUININHA + TAXAS DRE) */}
      <Modal
        isOpen={showModalAssinatura}
        onClose={() => setShowModalAssinatura(false)}
        title={
          modoFinanceiro === 'quitar'
            ? 'Quitar Mensalidade do Clube'
            : modoFinanceiro === 'renovar'
            ? 'Renovar Assinatura do Clube'
            : 'Novo Assinante no Clube Mensal'
        }
        subtitle="Lança automaticamente os créditos e o pagamento (com taxas de cartão) no DRE"
        icon={<CreditCard className="w-5 h-5 text-amber-400" />}
        maxWidth="lg"
      >
        <div className="flex flex-col gap-4">
          {modoFinanceiro === 'contratar' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1 sm:col-span-2">
                <label className="font-mono text-[11px] uppercase text-vapor-400">Plano *</label>
                <select
                  value={aPlanoId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setAPlanoId(id);
                    const pl = planos.find((p) => p.id === id);
                    if (pl) setAPeriodicidade(pl.periodicidade);
                  }}
                  className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                >
                  <option value="">Selecione o plano...</option>
                  {planos
                    .filter((p) => p.ativo)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome} ({p.creditos_por_mes}x/mês)
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">Cliente *</label>
                <select
                  value={aClienteId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setAClienteId(id);
                    const cli = clientes.find((c) => c.id === id);
                    setAVeiculoId(cli?.veiculos?.[0]?.id || '');
                  }}
                  className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                >
                  <option value="">Selecione o cliente...</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Veículo (Placa) {planoSelecionado?.vincular_veiculo ? '*' : '(Opcional)'}
                </label>
                <select
                  value={aVeiculoId}
                  onChange={(e) => setAVeiculoId(e.target.value)}
                  disabled={!aClienteId}
                  className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none disabled:opacity-50"
                >
                  <option value="">
                    {!aClienteId
                      ? 'Escolha o cliente primeiro'
                      : veiculosDoCliente.length === 0
                      ? 'Nenhum veículo cadastrado'
                      : 'Selecione o veículo...'}
                  </option>
                  {veiculosDoCliente.map((v) => (
                    <option key={v.id} value={v.id}>
                      {[v.placa, v.marca, v.modelo].filter(Boolean).join(' • ')}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {modoFinanceiro !== 'quitar' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Valor Mensal (editável) *
                </label>
                <CampoNumerico
                  prefix="R$"
                  align="right"
                  value={aValorMensal}
                  onChange={(v) => setAValorMensal(v || 0)}
                  wrapperClassName="min-h-[44px]"
                />
                <span className="text-[10px] text-vapor-500">
                  Sugerido pelo plano — ajuste livremente para este cliente
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">Pacote / Ciclos</label>
                <select
                  value={aPeriodicidade}
                  onChange={(e) => setAPeriodicidade(e.target.value as PeriodicidadeClube)}
                  className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                >
                  <option value="mensal">Mensal (1 mês)</option>
                  <option value="trimestral">Trimestral (3 meses)</option>
                  <option value="semestral">Semestral (6 meses)</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">Dia Vencimento</label>
                <CampoNumerico
                  value={aDiaVenc}
                  onChange={(v) => setADiaVenc(Math.max(1, Math.min(28, Math.round(v || 5))))}
                  wrapperClassName="min-h-[44px]"
                />
              </div>
            </div>
          )}

          {/* Bloco de Pagamento Completo (PIX, Dinheiro, Cartão Débito/Crédito + Maquininha/Bandeira/Parcelas) */}
          <div className="p-3.5 rounded-xl bg-graphite-900/80 border border-graphite-700 flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-mono text-[11px] uppercase text-amber-400 font-bold">
                Pagamento & Taxas no DRE
              </span>
              <span className="font-mono text-sm font-bold text-vapor-100">
                Total: {formatarMoeda(valorTotalPacote)}
              </span>
            </div>

            {modoFinanceiro !== 'quitar' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAJaPago(true)}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    aJaPago
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300'
                      : 'bg-graphite-800 border-graphite-700 text-vapor-400'
                  }`}
                >
                  Já recebido agora
                </button>
                <button
                  type="button"
                  onClick={() => setAJaPago(false)}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    !aJaPago
                      ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                      : 'bg-graphite-800 border-graphite-700 text-vapor-400'
                  }`}
                >
                  Pendente (cobrar PIX)
                </button>
              </div>
            )}

            {(aJaPago || modoFinanceiro === 'quitar') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label className="font-mono text-[11px] uppercase text-vapor-400">
                    Forma de Pagamento *
                  </label>
                  <select
                    value={aFormaId}
                    onChange={(e) => {
                      setAFormaId(e.target.value);
                      setAParcelas(1);
                    }}
                    className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                  >
                    <option value="">Selecione...</option>
                    {formasPagamento.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                </div>

                {formaEhCartao(formaSelecionada?.tipo) && (
                  <>
                    {maquininhas.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <label className="font-mono text-[11px] uppercase text-vapor-400">Maquininha</label>
                        <select
                          value={aMaquininhaId}
                          onChange={(e) => setAMaquininhaId(e.target.value)}
                          className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                        >
                          {maquininhas.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.nome}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {bandeiras.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <label className="font-mono text-[11px] uppercase text-vapor-400">Bandeira</label>
                        <select
                          value={aBandeira}
                          onChange={(e) => setABandeira(e.target.value)}
                          className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                        >
                          {bandeiras.map((b) => (
                            <option key={b.codigo} value={b.codigo}>
                              {b.nome}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {formaSelecionada?.permite_parcelar && (
                      <div className="flex flex-col gap-1 sm:col-span-2">
                        <label className="font-mono text-[11px] uppercase text-vapor-400">Parcelas</label>
                        <select
                          value={aParcelas}
                          onChange={(e) => setAParcelas(Number(e.target.value) || 1)}
                          className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                        >
                          {[1, 2, 3, 4, 5, 6, 10, 12].map((n) => (
                            <option key={n} value={n}>
                              {n}x de {formatarMoeda(valorTotalPacote / n)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </>
                )}

                {valorTotalPacote > 0 && (
                  <div className="sm:col-span-2 p-2.5 rounded-lg bg-graphite-950/80 border border-graphite-700/80 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-vapor-400">
                      Taxa estimada ({estimativaTaxa.taxaPct.toFixed(2)}%):{' '}
                      <strong className="text-amber-300">{formatarMoeda(estimativaTaxa.taxaTotal)}</strong>
                    </span>
                    <span className="text-emerald-400 font-bold">
                      Líquido DRE: {formatarMoeda(estimativaTaxa.valorLiquido)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-graphite-700">
            <Button
              variant="secondary"
              onClick={() => setShowModalAssinatura(false)}
              className="min-h-[44px]"
            >
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={salvandoAssinatura}
              onClick={handleConfirmarFinanceiro}
              className="min-h-[44px] font-semibold"
            >
              {salvandoAssinatura ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  Salvando...
                </>
              ) : modoFinanceiro === 'quitar' ? (
                'Confirmar Quitação'
              ) : modoFinanceiro === 'renovar' ? (
                'Confirmar Renovação'
              ) : (
                'Ativar Assinatura'
              )}
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL EDITAR ASSINATURA INDIVIDUAL (VALOR / CRÉDITOS / PLACA POR CLIENTE) */}
      <Modal
        isOpen={Boolean(editAssinatura)}
        onClose={() => setEditAssinatura(null)}
        title={`Editar Assinatura — ${editAssinatura?.cliente_nome || ''}`}
        subtitle="Personalize valor mensal, créditos ou veículo sem precisar criar outro plano"
        icon={<Pencil className="w-5 h-5 text-amber-400" />}
        maxWidth="md"
      >
        {editAssinatura && (
          <div className="flex flex-col gap-4">
            <div className="p-2.5 rounded-lg bg-graphite-900 border border-graphite-700 text-xs text-vapor-300">
              Plano base: <strong className="text-amber-300">{editAssinatura.plano_nome}</strong>
              {editAssinatura.servico_nome ? ` (${editAssinatura.servico_nome})` : ''}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Valor Mensal p/ este Cliente *
                </label>
                <CampoNumerico
                  prefix="R$"
                  align="right"
                  value={eValorMensal}
                  onChange={(v) => setEValorMensal(v || 0)}
                  wrapperClassName="min-h-[44px]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Créditos / Mês
                </label>
                <CampoNumerico
                  value={eCreditos}
                  onChange={(v) => setECreditos(Math.max(1, Math.round(v || 1)))}
                  wrapperClassName="min-h-[44px]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  % Desconto Extras
                </label>
                <CampoNumerico
                  suffix="%"
                  allowZero
                  value={eDescontoExtras}
                  onChange={(v) => setEDescontoExtras(Math.max(0, Math.min(50, v || 0)))}
                  wrapperClassName="min-h-[44px]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Dia de Vencimento
                </label>
                <CampoNumerico
                  value={eDiaVenc}
                  onChange={(v) => setEDiaVenc(Math.max(1, Math.min(28, Math.round(v || 5))))}
                  wrapperClassName="min-h-[44px]"
                />
              </div>

              <div className="flex flex-col gap-1 sm:col-span-2">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Veículo Vinculado (Placa)
                </label>
                <select
                  value={eVeiculoId}
                  onChange={(e) => setEVeiculoId(e.target.value)}
                  className="min-h-[44px] bg-graphite-800 border border-graphite-700 rounded-lg px-3 text-sm text-vapor-100 outline-none focus:border-amber-500 appearance-none"
                >
                  <option value="">Sem vínculo fixo (multi-veículo)</option>
                  {(clientes.find((c) => c.id === editAssinatura.cliente_id)?.veiculos || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {[v.placa, v.marca, v.modelo].filter(Boolean).join(' • ')}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1 sm:col-span-2">
                <label className="font-mono text-[11px] uppercase text-vapor-400">
                  Observações / Combinado
                </label>
                <textarea
                  rows={2}
                  value={eObs}
                  onChange={(e) => setEObs(e.target.value)}
                  placeholder="Ex.: Valor especial combinado p/ cliente antigo."
                  className="bg-graphite-800 border border-graphite-700 rounded-lg p-2.5 text-xs text-vapor-100 outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-graphite-700">
              <Button variant="secondary" onClick={() => setEditAssinatura(null)} className="min-h-[44px]">
                Cancelar
              </Button>
              <Button
                variant="primary"
                disabled={salvandoEdicaoAss}
                onClick={handleSalvarEdicaoAssinatura}
                className="min-h-[44px] font-semibold"
              >
                {salvandoEdicaoAss ? 'Salvando...' : 'Salvar Alterações'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
