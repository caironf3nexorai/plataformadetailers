import React, { useEffect, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  FileDown,
  MessageCircle,
  RefreshCw,
  Car,
  PiggyBank,
  UserPlus,
  CreditCard,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { formatarMoeda, formatarOS } from '../../utils/formatters';
import { formatarData } from '../../utils/datas';
import { montarLinkWhatsapp } from '../../utils/whatsapp';
import { gerarPDFExtratoParceiro } from '../../utils/pdfExtratoParceiro';

interface ContaParceiraResumo {
  cliente_id: string;
  cliente_nome: string;
  cliente_telefone: string | null;
  cliente_documento: string | null;
  is_conta_parceira: boolean;
  saldo_em_aberto: number;
  qtd_em_aberto: number;
  total_acertado: number;
  primeiro_em_aberto: string | null;
  ultimo_em_aberto: string | null;
}

interface FormaPagamentoOption {
  id: string;
  nome: string;
  tipo: string;
}

interface ExtratoParceiroPayload {
  periodo: { inicio: string; fim: string };
  oficina: {
    nome: string;
    documento?: string | null;
    telefone?: string | null;
    cidade?: string | null;
    uf?: string | null;
    pix_chave?: string | null;
    pdf_cor_primaria?: string | null;
  };
  cliente: {
    id: string;
    nome: string;
    telefone?: string | null;
    documento?: string | null;
    is_conta_parceira: boolean;
  };
  totais: {
    qtd_total: number;
    valor_total: number;
    qtd_em_aberto: number;
    valor_em_aberto: number;
    qtd_recebido: number;
    valor_recebido: number;
  };
  itens: Array<{
    recebimento_id: string;
    execucao_id: string | null;
    numero_os: number | null;
    data_servico: string;
    veiculo_modelo: string | null;
    veiculo_placa: string | null;
    veiculo_cor: string | null;
    servicos_resumo: string;
    valor_bruto: number;
    valor_taxa: number;
    valor_liquido: number;
    status: 'previsto' | 'recebido';
    forma_nome: string | null;
    recebido_em: string | null;
  }>;
  acertos: Array<{
    id: string;
    periodo_inicio: string;
    periodo_fim: string;
    qtd_os: number;
    valor_bruto_total: number;
    valor_taxa_total: number;
    valor_liquido_total: number;
    forma_nome: string | null;
    data_acerto: string;
    observacao: string | null;
  }>;
}

const obterHojeIso = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const obterMesesAtrasIso = (meses: number): string => {
  const d = new Date();
  d.setMonth(d.getMonth() - meses);
  d.setDate(1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

interface AbaGaragensParceirasProps {
  onBaixaConcluida?: () => void;
}

export const AbaGaragensParceiras: React.FC<AbaGaragensParceirasProps> = ({ onBaixaConcluida }) => {
  const { tenant } = useAuth();
  const { showSuccess, showError } = useToast();

  const [contas, setContas] = useState<ContaParceiraResumo[]>([]);
  const [todosClientes, setTodosClientes] = useState<Array<{ id: string; nome: string; is_conta_parceira?: boolean }>>([]);
  const [formasPagamento, setFormasPagamento] = useState<FormaPagamentoOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Cliente/Garagem selecionado + Período de fechamento (De mês/data até mês/data)
  const [clienteSelecionadoId, setClienteSelecionadoId] = useState<string>('');
  const [dataInicio, setDataInicio] = useState<string>(() => obterMesesAtrasIso(6));
  const [dataFim, setDataFim] = useState<string>(obterHojeIso);
  const [apenasEmAberto, setApenasEmAberto] = useState<boolean>(false);
  const [extrato, setExtrato] = useState<ExtratoParceiroPayload | null>(null);
  const [carregandoExtrato, setCarregandoExtrato] = useState(false);

  // Modal marcar cliente como Garagem Parceira
  const [modalVincularAberto, setModalVincularAberto] = useState(false);
  const [novoParceiroId, setNovoParceiroId] = useState('');
  const [salvandoVinculo, setSalvandoVinculo] = useState(false);

  // Modal de Baixa em Lote no Período
  const [modalBaixaAberto, setModalBaixaAberto] = useState(false);
  const [formaBaixaId, setFormaBaixaId] = useState('');
  const [dataPagamento, setDataPagamento] = useState(obterHojeIso);
  const [taxaPctInput, setTaxaPctInput] = useState('0');
  const [obsBaixa, setObsBaixa] = useState('');
  const [baixandoLote, setBaixandoLote] = useState(false);

  const carregarContas = async () => {
    if (!tenant?.id) return;
    setLoading(true);
    try {
      const [resContas, resClientes, resFormas] = await Promise.all([
        supabase.rpc('listar_contas_parceiras', { p_tenant: tenant.id }),
        supabase
          .from('clientes')
          .select('id, nome, is_conta_parceira')
          .eq('tenant_id', tenant.id)
          .eq('ativo', true)
          .order('nome', { ascending: true }),
        supabase
          .from('tenant_formas_pagamento')
          .select('id, nome, tipo')
          .eq('tenant_id', tenant.id)
          .eq('ativo', true)
          .order('ordem', { ascending: true }),
      ]);

      if (resContas.error) throw resContas.error;
      const lista = (resContas.data as ContaParceiraResumo[]) || [];
      setContas(lista);
      setTodosClientes((resClientes.data as any[]) || []);

      const formas = (resFormas.data as FormaPagamentoOption[]) || [];
      setFormasPagamento(formas);
      if (formas.length > 0 && !formaBaixaId) {
        setFormaBaixaId(formas[0].id);
      }

      if (lista.length > 0 && !clienteSelecionadoId) {
        const primeiro = lista[0];
        setClienteSelecionadoId(primeiro.cliente_id);
        if (primeiro.primeiro_em_aberto) {
          setDataInicio(primeiro.primeiro_em_aberto);
        }
      }
    } catch (err: any) {
      console.error('[AbaGaragensParceiras] Erro:', err);
      showError(err.message || 'Erro ao carregar contas de garagens e parceiros.');
    } finally {
      setLoading(false);
    }
  };

  const carregarExtrato = async (cliId: string, ini: string, fim: string, somenteAberto: boolean) => {
    if (!tenant?.id || !cliId) {
      setExtrato(null);
      return;
    }
    setCarregandoExtrato(true);
    try {
      const { data, error } = await supabase.rpc('obter_extrato_conta_parceira', {
        p_tenant: tenant.id,
        p_cliente_id: cliId,
        p_inicio: ini,
        p_fim: fim,
        p_apenas_em_aberto: somenteAberto,
      });
      if (error) throw error;
      setExtrato(data as ExtratoParceiroPayload);
    } catch (err: any) {
      showError(err.message || 'Erro ao consultar extrato do período.');
    } finally {
      setCarregandoExtrato(false);
    }
  };

  useEffect(() => {
    carregarContas();
  }, [tenant?.id]);

  useEffect(() => {
    if (clienteSelecionadoId) {
      carregarExtrato(clienteSelecionadoId, dataInicio, dataFim, apenasEmAberto);
    }
  }, [clienteSelecionadoId, dataInicio, dataFim, apenasEmAberto]);

  const handleMarcarComoGaragem = async () => {
    if (!novoParceiroId) return;
    setSalvandoVinculo(true);
    try {
      const { error } = await supabase
        .from('clientes')
        .update({ is_conta_parceira: true, updated_at: new Date().toISOString() })
        .eq('id', novoParceiroId);
      if (error) throw error;
      showSuccess('Cliente marcado como Garagem / Conta Parceira!');
      setModalVincularAberto(false);
      setClienteSelecionadoId(novoParceiroId);
      setNovoParceiroId('');
      await carregarContas();
    } catch (err: any) {
      showError(err.message || 'Erro ao marcar cliente como parceiro.');
    } finally {
      setSalvandoVinculo(false);
    }
  };

  const handleBaixarPeriodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant?.id || !clienteSelecionadoId || !formaBaixaId) return;

    setBaixandoLote(true);
    try {
      const { data, error } = await supabase.rpc('baixar_periodo_conta_parceira', {
        p_tenant: tenant.id,
        p_cliente_id: clienteSelecionadoId,
        p_inicio: dataInicio,
        p_fim: dataFim,
        p_forma_id: formaBaixaId,
        p_data_pagamento: dataPagamento || obterHojeIso(),
        p_taxa_percentual: Number(String(taxaPctInput).replace(',', '.')) || 0,
        p_observacao: obsBaixa.trim() || null,
      });
      if (error) throw error;

      showSuccess(
        `Baixa concluída! ${data?.qtd_baixada || 0} OS acertadas (${formatarMoeda(data?.valor_liquido_total || 0)} líquido em ${data?.forma_nome || ''}).`
      );
      setModalBaixaAberto(false);
      setObsBaixa('');
      setTaxaPctInput('0');
      await carregarContas();
      await carregarExtrato(clienteSelecionadoId, dataInicio, dataFim, apenasEmAberto);
      if (onBaixaConcluida) onBaixaConcluida();
    } catch (err: any) {
      showError(err.message || 'Erro ao dar baixa nas OS do período.');
    } finally {
      setBaixandoLote(false);
    }
  };

  const handleEmitirPDF = () => {
    if (!extrato || extrato.itens.length === 0) {
      showError('Nenhum serviço listado neste período para gerar PDF.');
      return;
    }

    gerarPDFExtratoParceiro({
      periodoInicio: extrato.periodo.inicio,
      periodoFim: extrato.periodo.fim,
      oficinaNome: extrato.oficina.nome,
      oficinaDocumento: extrato.oficina.documento,
      oficinaTelefone: extrato.oficina.telefone,
      oficinaCidadeUF: [extrato.oficina.cidade, extrato.oficina.uf].filter(Boolean).join(' - '),
      oficinaPixChave: extrato.oficina.pix_chave,
      oficinaCorPrimaria: extrato.oficina.pdf_cor_primaria,
      clienteNome: extrato.cliente.nome,
      clienteDocumento: extrato.cliente.documento,
      clienteTelefone: extrato.cliente.telefone,
      itens: extrato.itens,
      valorTotal: extrato.totais.valor_total,
      valorEmAberto: extrato.totais.valor_em_aberto,
      valorRecebido: extrato.totais.valor_recebido,
    });
    showSuccess('PDF do extrato gerado com a somatória total!');
  };

  const handleEnviarResumoWhatsapp = () => {
    if (!extrato || !extrato.cliente.telefone) {
      showError('Este parceiro não tem telefone cadastrado.');
      return;
    }
    const msg =
      `Olá ${extrato.cliente.nome}! Segue o resumo dos serviços realizados de ${formatarData(extrato.periodo.inicio)} a ${formatarData(extrato.periodo.fim)}:\n` +
      `• Atendimentos no período: ${extrato.totais.qtd_total} OS\n` +
      `• Total em aberto para acerto: ${formatarMoeda(extrato.totais.valor_em_aberto)}\n` +
      (extrato.oficina.pix_chave ? `• Chave PIX: ${extrato.oficina.pix_chave}\n` : '') +
      `Estou enviando em anexo o PDF detalhado com placa, data e serviço de cada veículo.`;

    const link = montarLinkWhatsapp(extrato.cliente.telefone, msg);
    if (link) window.open(link, '_blank');
  };

  const totalReservaGeral = contas.reduce((acc, c) => acc + (Number(c.saldo_em_aberto) || 0), 0);
  const formaBaixaObj = formasPagamento.find((f) => f.id === formaBaixaId);
  const isCartaoBaixa = formaBaixaObj?.tipo === 'credito' || formaBaixaObj?.tipo === 'debito';

  return (
    <div className="space-y-5">
      {/* Banner superior */}
      <Card className="p-4 sm:p-5 bg-graphite-900 border-cyan-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <PiggyBank size={18} className="text-cyan-400" />
            <h3 className="font-display text-sm sm:text-base font-bold uppercase tracking-wider text-vapor-100">
              Contas Parceiras & Garagens (Fechamento por Período)
            </h3>
          </div>
          <p className="text-xs text-vapor-400">
            Acumule os carros da garagem sem grupo de WhatsApp: escolha de qual data até qual data, emita o PDF com a soma total e dê baixa em todas as OS de uma vez.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 flex-wrap">
          <div className="text-right">
            <span className="text-[10px] font-mono uppercase text-cyan-300 block">Saldo Acumulado (Reserva)</span>
            <span className="font-mono text-xl font-black text-white">{formatarMoeda(totalReservaGeral)}</span>
          </div>
          <Button
            type="button"
            variant="primary"
            onClick={() => setModalVincularAberto(true)}
            className="text-xs px-3.5 py-2.5 flex items-center gap-1.5"
          >
            <UserPlus size={14} />
            <span>+ Marcar Garagem</span>
          </Button>
        </div>
      </Card>

      {/* Seletor de Parceiro + Período De / Até */}
      <Card className="p-4 bg-graphite-900 border-graphite-800 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="md:col-span-2 flex flex-col gap-1">
            <label className="text-[11px] font-mono uppercase text-vapor-400 flex items-center gap-1">
              <Building2 size={12} className="text-amber-400" />
              Garagem / Cliente Parceiro
            </label>
            <select
              value={clienteSelecionadoId}
              onChange={(e) => setClienteSelecionadoId(e.target.value)}
              className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500 cursor-pointer"
            >
              <option value="">Selecione a garagem ou cliente...</option>
              {contas.map((c) => (
                <option key={c.cliente_id} value={c.cliente_id}>
                  {c.cliente_nome} — Aberto: {formatarMoeda(c.saldo_em_aberto)} ({c.qtd_em_aberto} OS)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-mono uppercase text-vapor-400 flex items-center gap-1">
              <Calendar size={12} className="text-amber-400" />
              De (Início)
            </label>
            <input
              type="date"
              value={dataInicio}
              onChange={(e) => setDataInicio(e.target.value)}
              className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-mono uppercase text-vapor-400 flex items-center gap-1">
              <Calendar size={12} className="text-amber-400" />
              Até (Fim)
            </label>
            <input
              type="date"
              value={dataFim}
              onChange={(e) => setDataFim(e.target.value)}
              className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-amber-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="flex items-center gap-2 text-xs text-vapor-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={apenasEmAberto}
              onChange={(e) => setApenasEmAberto(e.target.checked)}
              className="accent-amber-500 rounded"
            />
            Mostrar apenas OS em aberto (não pagas)
          </label>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setDataInicio(obterMesesAtrasIso(1));
                setDataFim(obterHojeIso());
              }}
              className="px-2.5 py-1 rounded bg-graphite-800 hover:bg-graphite-700 text-[11px] text-vapor-300 cursor-pointer"
            >
              Último mês
            </button>
            <button
              type="button"
              onClick={() => {
                setDataInicio(obterMesesAtrasIso(3));
                setDataFim(obterHojeIso());
              }}
              className="px-2.5 py-1 rounded bg-graphite-800 hover:bg-graphite-700 text-[11px] text-vapor-300 cursor-pointer"
            >
              3 meses
            </button>
            <button
              type="button"
              onClick={() => {
                setDataInicio(obterMesesAtrasIso(6));
                setDataFim(obterHojeIso());
              }}
              className="px-2.5 py-1 rounded bg-graphite-800 hover:bg-graphite-700 text-[11px] text-vapor-300 cursor-pointer"
            >
              6 meses
            </button>
          </div>
        </div>
      </Card>

      {/* Extrato + Somatória + Botões PDF & Baixa em Lote */}
      {loading || carregandoExtrato ? (
        <Card className="p-8 bg-graphite-900 border-graphite-800 text-center text-xs text-vapor-400">
          <RefreshCw size={20} className="animate-spin mx-auto mb-2 text-amber-400" />
          Carregando extrato do período...
        </Card>
      ) : !clienteSelecionadoId ? (
        <Card className="p-8 bg-graphite-900 border-graphite-800 text-center space-y-2">
          <Building2 size={32} className="text-vapor-500 mx-auto" />
          <p className="text-sm font-semibold text-vapor-200">
            Nenhuma garagem parceira selecionada ainda.
          </p>
          <p className="text-xs text-vapor-400 max-w-md mx-auto">
            Clique em <strong>+ Marcar Garagem</strong> acima para transformar o cadastro da garagem em Conta Parceira. Ao lançar os serviços dela (como a prazo/previsto), eles acumulam aqui automaticamente!
          </p>
        </Card>
      ) : extrato ? (
        <Card className="p-4 sm:p-5 bg-graphite-900 border-graphite-800 space-y-4">
          {/* Cabeçalho de Somatória + Ações */}
          <div className="p-4 rounded-xl bg-graphite-950 border border-graphite-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5 font-mono">
              <div>
                <span className="text-[10px] uppercase text-vapor-400 block">OS no Período</span>
                <strong className="text-lg text-white">{extrato.totais.qtd_total}</strong>
              </div>
              <div>
                <span className="text-[10px] uppercase text-vapor-400 block">Somatória Total</span>
                <strong className="text-lg text-vapor-100">{formatarMoeda(extrato.totais.valor_total)}</strong>
              </div>
              <div>
                <span className="text-[10px] uppercase text-amber-400 block">Em Aberto p/ Baixa</span>
                <strong className="text-xl text-amber-300">
                  {formatarMoeda(extrato.totais.valor_em_aberto)} ({extrato.totais.qtd_em_aberto} OS)
                </strong>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                variant="secondary"
                onClick={handleEmitirPDF}
                disabled={extrato.itens.length === 0}
                className="text-xs px-3.5 py-2.5 flex items-center gap-1.5 border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10"
              >
                <FileDown size={15} />
                <span>Emitir PDF p/ Cliente</span>
              </Button>

              {extrato.cliente.telefone && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleEnviarResumoWhatsapp}
                  disabled={extrato.itens.length === 0}
                  className="text-xs px-3.5 py-2.5 flex items-center gap-1.5 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
                >
                  <MessageCircle size={15} />
                  <span>WhatsApp</span>
                </Button>
              )}

              <Button
                type="button"
                variant="primary"
                onClick={() => setModalBaixaAberto(true)}
                disabled={extrato.totais.qtd_em_aberto === 0}
                className="text-xs px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-graphite-950 font-bold flex items-center gap-1.5"
              >
                <CheckCircle2 size={15} />
                <span>Dar Baixa no Período ({extrato.totais.qtd_em_aberto})</span>
              </Button>
            </div>
          </div>

          {/* Lista de OS do período */}
          {extrato.itens.length === 0 ? (
            <div className="p-6 text-center text-xs text-vapor-400">
              Nenhum atendimento encontrado para <strong>{extrato.cliente.nome}</strong> entre{' '}
              {formatarData(dataInicio)} e {formatarData(dataFim)}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-graphite-800 text-vapor-400 uppercase text-[10px] font-mono">
                    <th className="py-2.5 px-2">Data</th>
                    <th className="py-2.5 px-2">OS</th>
                    <th className="py-2.5 px-2">Veículo / Placa</th>
                    <th className="py-2.5 px-2">Serviços Realizados</th>
                    <th className="py-2.5 px-2 text-center">Status</th>
                    <th className="py-2.5 px-2 text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-graphite-800/70">
                  {extrato.itens.map((it) => (
                    <tr key={it.recebimento_id} className="hover:bg-graphite-800/30">
                      <td className="py-2.5 px-2 font-mono text-vapor-300 whitespace-nowrap">
                        {formatarData(it.data_servico)}
                      </td>
                      <td className="py-2.5 px-2 font-mono text-amber-300 whitespace-nowrap">
                        {it.numero_os ? formatarOS(it.numero_os) : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-vapor-100">
                        <span className="flex items-center gap-1">
                          <Car size={12} className="text-amber-400 shrink-0" />
                          <span>
                            {it.veiculo_modelo || 'Veículo'}
                            {it.veiculo_placa ? ` (${it.veiculo_placa})` : ''}
                          </span>
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-vapor-300">{it.servicos_resumo}</td>
                      <td className="py-2.5 px-2 text-center">
                        {it.status === 'recebido' ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Pago
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Em Aberto
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-vapor-100 whitespace-nowrap">
                        {formatarMoeda(it.valor_bruto)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Histórico de fechamentos já baixados */}
          {extrato.acertos && extrato.acertos.length > 0 && (
            <div className="pt-3 border-t border-graphite-800 space-y-2">
              <h4 className="text-[11px] font-mono uppercase text-vapor-400 font-bold">
                Fechamentos Anteriores Realizados
              </h4>
              <div className="space-y-1.5">
                {extrato.acertos.map((ac) => (
                  <div
                    key={ac.id}
                    className="p-2.5 rounded-lg bg-graphite-950 border border-graphite-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="text-vapor-200">
                      Período <strong>{formatarData(ac.periodo_inicio)}</strong> a{' '}
                      <strong>{formatarData(ac.periodo_fim)}</strong> ({ac.qtd_os} OS) • {ac.forma_nome || 'Pago'}
                    </span>
                    <span className="font-mono text-emerald-400 font-bold">
                      {formatarMoeda(ac.valor_liquido_total)} em {formatarData(ac.data_acerto)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      ) : null}

      {/* Modal: Marcar Cliente como Garagem Parceira */}
      <Modal
        isOpen={modalVincularAberto}
        onClose={() => setModalVincularAberto(false)}
        title="Marcar Cliente como Garagem / Conta Parceira"
        icon={<Building2 size={18} className="text-cyan-400" />}
        maxWidth="md"
      >
        <div className="space-y-4">
          <p className="text-xs text-vapor-300 leading-relaxed">
            Escolha o cadastro da garagem ou revenda parceira. Ela aparecerá sempre nesta aba com saldo acumulado de reserva, emissão de PDF consolidado e baixa em lote por período.
          </p>
          <select
            value={novoParceiroId}
            onChange={(e) => setNovoParceiroId(e.target.value)}
            className="w-full h-11 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-amber-500"
          >
            <option value="">Selecione um cliente cadastrado...</option>
            {todosClientes
              .filter((c) => !c.is_conta_parceira)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
          </select>
          <div className="flex justify-end gap-2 pt-2 border-t border-graphite-800">
            <Button type="button" variant="ghost" onClick={() => setModalVincularAberto(false)} className="text-xs">
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!novoParceiroId || salvandoVinculo}
              onClick={handleMarcarComoGaragem}
              className="text-xs px-4"
            >
              {salvandoVinculo ? 'Salvando...' : 'Confirmar Parceiro'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Baixa em Lote no Período */}
      <Modal
        isOpen={modalBaixaAberto}
        onClose={() => setModalBaixaAberto(false)}
        title="Dar Baixa em Todas as OS do Período"
        icon={<CreditCard size={18} className="text-emerald-400" />}
        maxWidth="md"
      >
        <form onSubmit={handleBaixarPeriodo} className="space-y-4">
          {extrato && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1 text-xs">
              <div className="font-bold text-vapor-100">{extrato.cliente.nome}</div>
              <div className="text-vapor-300">
                Período: <strong>{formatarData(dataInicio)}</strong> até <strong>{formatarData(dataFim)}</strong>
              </div>
              <div className="font-mono text-lg font-black text-emerald-300 pt-1">
                {extrato.totais.qtd_em_aberto} OS em aberto • Total: {formatarMoeda(extrato.totais.valor_em_aberto)}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-mono uppercase text-vapor-400">Forma de Pagamento *</label>
            <select
              required
              value={formaBaixaId}
              onChange={(e) => setFormaBaixaId(e.target.value)}
              className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-emerald-500"
            >
              {formasPagamento.map((fp) => (
                <option key={fp.id} value={fp.id}>
                  {fp.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-mono uppercase text-vapor-400">Data do Acerto</label>
              <input
                type="date"
                value={dataPagamento}
                onChange={(e) => setDataPagamento(e.target.value)}
                className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-emerald-500"
              />
            </div>

            {isCartaoBaixa && (
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-mono uppercase text-vapor-400">Taxa Cartão (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={taxaPctInput}
                  onChange={(e) => setTaxaPctInput(e.target.value)}
                  placeholder="Ex: 3.49"
                  className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs font-mono text-vapor-100 outline-none focus:border-emerald-500"
                />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-mono uppercase text-vapor-400">Observação (Opcional)</label>
            <input
              type="text"
              value={obsBaixa}
              onChange={(e) => setObsBaixa(e.target.value)}
              placeholder="Ex: Acerto semestral via PIX"
              className="h-10 px-3 bg-graphite-950 border border-graphite-700 rounded-lg text-xs text-vapor-100 outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-graphite-800">
            <Button type="button" variant="ghost" onClick={() => setModalBaixaAberto(false)} className="text-xs">
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={baixandoLote}
              className="text-xs px-5 bg-emerald-500 hover:bg-emerald-400 text-graphite-950 font-bold"
            >
              {baixandoLote ? 'Baixando OS...' : 'Confirmar Baixa em Lote'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
