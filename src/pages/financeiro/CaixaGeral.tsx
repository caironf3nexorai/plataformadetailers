import React, { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  Plus,
  Trash2,
  User,
  Building2,
  ArrowUpCircle,
  PiggyBank,
  TrendingUp,
  ShieldAlert,
  RefreshCw,
} from 'lucide-react';
import { PageHeader } from '../../components/layout/PageHeader';
import { NavegacaoFinanceiro } from '../../components/financeiro/NavegacaoFinanceiro';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { BloqueioRecursoPlano } from '../../components/planos/BloqueioRecursoPlano';
import { useAuth } from '../../contexts/AuthContext';
import { usePermissao } from '../../hooks/usePermissao';
import { usePlano } from '../../hooks/usePlano';
import { useToast } from '../../contexts/ToastContext';
import { supabase } from '../../lib/supabase';
import { formatarMoeda } from '../../utils/formatters';
import { formatarData } from '../../utils/datas';
import { obterDatasPeriodo } from '../../utils/financeiroUtils';
import type { TipoFiltroPeriodo } from '../../types/financeiro';
import {
  FORMAS_PAGAMENTO_CAIXA,
  type ResumoCaixaGeralResponse,
  type TipoMovimentacaoCaixa,
  calcularDistribuicaoSaidas,
  obterCategoriasPorTipo,
} from '../../utils/caixaGeral';

const obterHojeIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const CaixaGeral: React.FC = () => {
  const { tenant, user } = useAuth();
  const { isDono, isGerente } = usePermissao();
  const { temFeature, carregandoPermissoes } = usePlano();
  const { showSuccess, showError } = useToast();

  const podeVer = isDono || isGerente;

  const [filtroPeriodo, setFiltroPeriodo] = useState<TipoFiltroPeriodo>('este_mes');
  const [filtroTipo, setFiltroTipo] = useState<'todos' | TipoMovimentacaoCaixa>('todos');
  const [loading, setLoading] = useState(true);
  const [dados, setDados] = useState<ResumoCaixaGeralResponse | null>(null);

  // Modal de Lançamento Rápido (5 segundos)
  const [modalAberto, setModalAberto] = useState(false);
  const [tipo, setTipo] = useState<TipoMovimentacaoCaixa>('retirada_pessoal');
  const [categoria, setCategoria] = useState<string>('Mercado & Alimentação');
  const [descricao, setDescricao] = useState<string>('');
  const [valorInput, setValorInput] = useState<string>('');
  const [dataMov, setDataMov] = useState<string>(obterHojeIso);
  const [formaPgto, setFormaPgto] = useState<string>('pix');
  const [salvando, setSalvando] = useState(false);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);

  const carregarCaixa = async () => {
    if (!tenant?.id || !podeVer) return;
    setLoading(true);
    try {
      const { inicio, fim } = obterDatasPeriodo(filtroPeriodo);
      const { data, error } = await supabase.rpc('resumo_caixa_geral', {
        p_tenant: tenant.id,
        p_inicio: inicio,
        p_fim: fim,
      });
      if (error) throw error;
      setDados(data as ResumoCaixaGeralResponse);
    } catch (err: any) {
      console.error('[CaixaGeral] Erro:', err);
      showError(err.message || 'Erro ao carregar Livro Caixa.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!carregandoPermissoes && temFeature('relatorios_dre') && podeVer) {
      carregarCaixa();
    } else if (!carregandoPermissoes) {
      setLoading(false);
    }
  }, [tenant?.id, filtroPeriodo, podeVer, carregandoPermissoes]);

  const abrirModalRapido = (tipoInicial: TipoMovimentacaoCaixa) => {
    setTipo(tipoInicial);
    setCategoria(obterCategoriasPorTipo(tipoInicial)[0]);
    setDescricao('');
    setValorInput('');
    setDataMov(obterHojeIso());
    setFormaPgto('pix');
    setModalAberto(true);
  };

  const handleTrocarTipo = (novoTipo: TipoMovimentacaoCaixa) => {
    setTipo(novoTipo);
    setCategoria(obterCategoriasPorTipo(novoTipo)[0]);
  };

  const handleSalvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant?.id) return;

    const valorNum = Number(String(valorInput).replace(',', '.'));
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      showError('Informe um valor maior que zero.');
      return;
    }

    const descLimpa = descricao.trim() || categoria;

    setSalvando(true);
    try {
      const { error } = await supabase.from('movimentacoes_caixa').insert({
        tenant_id: tenant.id,
        tipo,
        categoria,
        descricao: descLimpa,
        valor: Number(valorNum.toFixed(2)),
        data_movimentacao: dataMov || obterHojeIso(),
        forma_pagamento: formaPgto,
        criado_por: user?.id || null,
      });

      if (error) throw error;

      showSuccess(
        tipo === 'retirada_pessoal'
          ? 'Retirada pessoal registrada! Seu DRE e custo/hora continuam intactos.'
          : tipo === 'saida_oficina'
          ? 'Gasto avulso da estética lançado com sucesso!'
          : 'Entrada extra registrada no caixa!'
      );
      setModalAberto(false);
      await carregarCaixa();
    } catch (err: any) {
      showError(err.message || 'Não foi possível salvar o lançamento.');
    } finally {
      setSalvando(false);
    }
  };

  const handleExcluir = async (id: string) => {
    setExcluindoId(id);
    try {
      const { error } = await supabase.from('movimentacoes_caixa').delete().eq('id', id);
      if (error) throw error;
      showSuccess('Lançamento removido.');
      await carregarCaixa();
    } catch (err: any) {
      showError(err.message || 'Erro ao excluir lançamento.');
    } finally {
      setExcluindoId(null);
    }
  };

  const distribuicaoSaidas = useMemo(
    () => calcularDistribuicaoSaidas(dados?.por_categoria || []),
    [dados?.por_categoria]
  );

  const movimentacoesFiltradas = useMemo(() => {
    const lista = dados?.movimentacoes || [];
    if (filtroTipo === 'todos') return lista;
    return lista.filter((m) => m.tipo === filtroTipo);
  }, [dados?.movimentacoes, filtroTipo]);

  if (!podeVer) {
    return (
      <div className="flex flex-col gap-6 pb-12">
        <PageHeader title="Caixa & Retiradas" />
        <NavegacaoFinanceiro />
        <Card className="p-8 text-center bg-graphite-900 border-graphite-800 flex flex-col items-center gap-3">
          <ShieldAlert className="text-amber-500 w-12 h-12" />
          <h3 className="font-display text-lg text-vapor-100">Acesso Restrito</h3>
          <p className="text-sm text-vapor-400">Apenas proprietários e gerentes acessam o Livro Caixa.</p>
        </Card>
      </div>
    );
  }

  if (!carregandoPermissoes && !temFeature('relatorios_dre')) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Caixa & Retiradas" />
        <NavegacaoFinanceiro />
        <BloqueioRecursoPlano
          recurso="Livro Caixa & Retiradas Pessoais"
          descricao="Controle para onde vai cada real que entra na estética — inclusive retiradas pessoais do dia a dia (mercado, casa, combustível) sem distorcer o Custo/Hora do Box nem o DRE."
          planoMinimo="Pro"
          beneficios={[
            'Separação clara: Gastos da Estética × Retiradas Pessoais',
            'Visão real: Lucro da Estética − Retiradas = Saldo Livre no Caixa',
            'Gráfico "Para Onde Foi Seu Dinheiro" por categoria',
            'Acompanhamento do saldo em reserva com garagens parceiras',
          ]}
        />
      </div>
    );
  }

  const r = dados?.resumo;

  return (
    <div className="flex flex-col gap-6 pb-12">
      <PageHeader
        title="Caixa & Retiradas"
        subtitle="Veja para onde vai cada real (estética × gastos pessoais) sem bagunçar o DRE."
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="secondary"
              onClick={() => abrirModalRapido('saida_oficina')}
              className="min-h-[42px] text-xs px-3.5 border-amber-500/40 text-amber-300 hover:bg-amber-500/10 flex items-center gap-1.5"
            >
              <Building2 size={15} />
              <span>+ Gasto Estética</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => abrirModalRapido('retirada_pessoal')}
              className="min-h-[42px] text-xs px-4 font-bold flex items-center gap-1.5"
            >
              <Plus size={16} />
              <span>+ Retirada Pessoal</span>
            </Button>
          </div>
        }
      />

      <NavegacaoFinanceiro />

      {/* Seletor de Período */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-graphite-900 p-1 rounded-xl border border-graphite-800">
          {(
            [
              { id: 'esta_semana', label: 'Esta Semana' },
              { id: 'este_mes', label: 'Este Mês' },
              { id: 'mes_passado', label: 'Mês Passado' },
            ] as Array<{ id: TipoFiltroPeriodo; label: string }>
          ).map((op) => (
            <button
              key={op.id}
              type="button"
              onClick={() => setFiltroPeriodo(op.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                filtroPeriodo === op.id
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
          onClick={carregarCaixa}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg bg-graphite-800 hover:bg-graphite-700 text-vapor-200 border border-graphite-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Atualizar
        </button>
      </div>

      {/* Cascata Clara: Entrou -> Custos Estética -> Retiradas Pessoais -> Sobrou Livre */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <Card className="p-4 bg-graphite-900 border-emerald-500/25 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
            <ArrowUpCircle size={13} />
            Entrou no Caixa
          </span>
          <div className="font-mono text-xl font-black text-white">
            {loading ? '—' : formatarMoeda(r?.total_entradas || 0)}
          </div>
          <p className="text-[10px] text-vapor-400">
            Serviços recebidos + extras
          </p>
        </Card>

        <Card className="p-4 bg-graphite-900 border-amber-500/25 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <Building2 size={13} />
            Custos Estética
          </span>
          <div className="font-mono text-xl font-black text-amber-300">
            {loading ? '—' : `- ${formatarMoeda(r?.total_saidas_oficina || 0)}`}
          </div>
          <p className="text-[10px] text-vapor-400">
            Fixas pagas ({formatarMoeda(r?.despesas_fixas_pagas || 0)}) + avulsos
          </p>
        </Card>

        <Card className="p-4 bg-graphite-900 border-rose-500/25 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
            <User size={13} />
            Retiradas Pessoais
          </span>
          <div className="font-mono text-xl font-black text-rose-300">
            {loading ? '—' : `- ${formatarMoeda(r?.retiradas_pessoais || 0)}`}
          </div>
          <p className="text-[10px] text-vapor-400">
            Mercado, casa, lazer (fora do DRE)
          </p>
        </Card>

        <Card
          className={`p-4 border space-y-1 ${
            (r?.saldo_livre_caixa || 0) >= 0
              ? 'bg-emerald-500/10 border-emerald-500/40'
              : 'bg-rose-500/10 border-rose-500/40'
          }`}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-vapor-100 flex items-center gap-1.5">
            <Wallet size={13} className="text-emerald-400" />
            Sobrou Livre
          </span>
          <div
            className={`font-mono text-xl font-black ${
              (r?.saldo_livre_caixa || 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {loading ? '—' : formatarMoeda(r?.saldo_livre_caixa || 0)}
          </div>
          <p className="text-[10px] text-vapor-300">
            Lucro estética: {formatarMoeda(r?.lucro_caixa_estetica || 0)}
          </p>
        </Card>

        <Card className="p-4 bg-graphite-900 border-cyan-500/30 space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
            <PiggyBank size={13} />
            Reserva Garagens
          </span>
          <div className="font-mono text-xl font-black text-cyan-200">
            {loading ? '—' : formatarMoeda(r?.reserva_garagens_em_aberto || 0)}
          </div>
          <p className="text-[10px] text-vapor-400">
            Acumulado a acertar com parceiros
          </p>
        </Card>
      </div>

      {/* Gráfico "Para Onde Foi Seu Dinheiro" + Extrato */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Coluna esquerda: Para Onde Foi */}
        <Card className="p-5 bg-graphite-900 border-graphite-800 space-y-4">
          <div>
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-vapor-100 flex items-center gap-2">
              <TrendingUp size={16} className="text-amber-400" />
              <span>Para Onde Foi o Dinheiro</span>
            </h3>
            <p className="text-[11px] text-vapor-400 mt-0.5">
              Saídas avulsas e retiradas pessoais agrupadas no período.
            </p>
          </div>

          {distribuicaoSaidas.length === 0 ? (
            <div className="p-5 rounded-xl bg-graphite-950 border border-graphite-800 text-center text-xs text-vapor-400">
              Nenhuma saída avulsa ou retirada lançada neste período.
            </div>
          ) : (
            <div className="space-y-3">
              {distribuicaoSaidas.map((cat, idx) => (
                <div key={`${cat.tipo}-${cat.categoria}-${idx}`} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium text-vapor-100 truncate flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          cat.tipo === 'retirada_pessoal' ? 'bg-rose-400' : 'bg-amber-400'
                        }`}
                      />
                      {cat.categoria}
                    </span>
                    <span className="font-mono text-vapor-200 shrink-0">
                      <strong>{formatarMoeda(cat.total)}</strong> ({cat.percentual}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-graphite-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        cat.tipo === 'retirada_pessoal' ? 'bg-rose-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.max(6, cat.percentual)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-graphite-800 flex items-center gap-4 text-[10px] text-vapor-400">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-rose-400" /> Retirada Pessoal (fora do DRE)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-400" /> Gasto Estética
            </span>
          </div>
        </Card>

        {/* Coluna direita: Lista de Lançamentos */}
        <Card className="lg:col-span-2 p-5 bg-graphite-900 border-graphite-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-vapor-100">
              Lançamentos do Período ({movimentacoesFiltradas.length})
            </h3>
            <div className="flex items-center gap-1 bg-graphite-950 p-1 rounded-lg border border-graphite-800 text-[11px]">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'retirada_pessoal', label: 'Pessoais' },
                  { id: 'saida_oficina', label: 'Estética' },
                  { id: 'entrada_extra', label: 'Extras' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFiltroTipo(f.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    filtroTipo === f.id
                      ? 'bg-graphite-700 text-white'
                      : 'text-vapor-400 hover:text-vapor-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {movimentacoesFiltradas.length === 0 ? (
            <div className="p-8 rounded-xl bg-graphite-950 border border-graphite-800 text-center space-y-2">
              <p className="text-sm font-semibold text-vapor-200">
                Nenhum gasto ou retirada lançado ainda.
              </p>
              <p className="text-xs text-vapor-400 max-w-md mx-auto">
                Exemplo: gastou R$ 30 no mercado com carne usando dinheiro da estética? Clique em{' '}
                <strong>+ Retirada Pessoal</strong> para saber exatamente para onde o dinheiro está indo sem sujar o lucro do box.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {movimentacoesFiltradas.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-xl bg-graphite-950 border border-graphite-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge
                        tone={
                          m.tipo === 'entrada_extra'
                            ? 'mint'
                            : m.tipo === 'retirada_pessoal'
                            ? 'flare'
                            : 'amber'
                        }
                      >
                        {m.tipo === 'retirada_pessoal'
                          ? 'Pessoal'
                          : m.tipo === 'saida_oficina'
                          ? 'Estética'
                          : 'Entrada Extra'}
                      </Badge>
                      <span className="text-xs font-bold text-vapor-100 truncate">{m.descricao}</span>
                    </div>
                    <p className="text-[11px] text-vapor-400 font-mono">
                      {formatarData(m.data_movimentacao)} • {m.categoria} • {m.forma_pagamento.toUpperCase()}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`font-mono text-sm font-bold ${
                        m.tipo === 'entrada_extra' ? 'text-emerald-400' : 'text-rose-300'
                      }`}
                    >
                      {m.tipo === 'entrada_extra' ? '+' : '-'} {formatarMoeda(m.valor)}
                    </span>
                    <button
                      type="button"
                      disabled={excluindoId === m.id}
                      onClick={() => handleExcluir(m.id)}
                      className="p-1.5 rounded-lg text-vapor-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer disabled:opacity-40"
                      title="Excluir lançamento"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Modal Ultra-Rápido de Lançamento */}
      <Modal
        isOpen={modalAberto}
        onClose={() => setModalAberto(false)}
        title="Registrar Movimentação no Caixa"
        icon={<Wallet size={18} className="text-amber-400" />}
        maxWidth="md"
      >
        <form onSubmit={handleSalvar} className="space-y-4">
          {/* Seletor de 3 tipos em 1 linha */}
          <div className="grid grid-cols-3 gap-1.5 bg-graphite-950 p-1 rounded-xl border border-graphite-800">
            {(
              [
                { id: 'retirada_pessoal', label: 'Pessoal / Casa' },
                { id: 'saida_oficina', label: 'Gasto Estética' },
                { id: 'entrada_extra', label: 'Entrada Extra' },
              ] as Array<{ id: TipoMovimentacaoCaixa; label: string }>
            ).map((op) => (
              <button
                key={op.id}
                type="button"
                onClick={() => handleTrocarTipo(op.id)}
                className={`py-2 px-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  tipo === op.id
                    ? op.id === 'retirada_pessoal'
                      ? 'bg-rose-500 text-white'
                      : op.id === 'saida_oficina'
                      ? 'bg-amber-500 text-graphite-950'
                      : 'bg-emerald-500 text-graphite-950'
                    : 'text-vapor-400 hover:text-vapor-100'
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>

          {tipo === 'retirada_pessoal' && (
            <p className="text-[11px] text-vapor-300 bg-rose-500/10 border border-rose-500/25 rounded-lg p-2.5">
              Retiradas pessoais aparecem no seu controle de caixa (&quot;Para Onde Foi&quot;), mas <strong>não distorcem o Custo/Hora nem a margem dos serviços no DRE</strong>.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-mono uppercase text-vapor-400">Valor (R$) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={valorInput}
                onChange={(e) => setValorInput(e.target.value)}
                placeholder="Ex: 30,00"
                className="h-11 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-base font-mono font-bold text-vapor-100 outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-mono uppercase text-vapor-400">Data</label>
              <input
                type="date"
                value={dataMov}
                onChange={(e) => setDataMov(e.target.value)}
                className="h-11 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-mono uppercase text-vapor-400">
              O que foi? (ex: Carne no mercado, Pano microfibra...)
            </label>
            <input
              type="text"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder={tipo === 'retirada_pessoal' ? 'Ex: Carne no mercado' : 'Ex: Panos microfibra avulsos'}
              className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-mono uppercase text-vapor-400">Categoria</label>
              <select
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500 cursor-pointer"
              >
                {obterCategoriasPorTipo(tipo).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-mono uppercase text-vapor-400">Meio de Pagamento</label>
              <select
                value={formaPgto}
                onChange={(e) => setFormaPgto(e.target.value)}
                className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500 cursor-pointer"
              >
                {FORMAS_PAGAMENTO_CAIXA.map((fp) => (
                  <option key={fp.id} value={fp.id}>
                    {fp.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-graphite-800">
            <Button type="button" variant="ghost" onClick={() => setModalAberto(false)} className="text-xs">
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={salvando}
              className="text-xs px-5 py-2.5 font-bold"
            >
              {salvando ? 'Salvando...' : 'Salvar Lançamento'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
