import jsPDF from 'jspdf';
import { formatarMoeda, formatarOS } from './formatters';
import { formatarData } from './datas';
import { cabecalhoDocumento, rodapeDocumento } from './pdf';

export interface ItemExtratoParceiroPDF {
  numero_os: number | null;
  data_servico: string;
  veiculo_modelo: string | null;
  veiculo_placa: string | null;
  veiculo_cor: string | null;
  servicos_resumo: string;
  valor_bruto: number;
  status: 'previsto' | 'recebido';
}

export interface ExtratoParceiroPDFData {
  periodoInicio: string;
  periodoFim: string;
  oficinaNome: string;
  oficinaDocumento?: string | null;
  oficinaTelefone?: string | null;
  oficinaCidadeUF?: string | null;
  oficinaPixChave?: string | null;
  oficinaCorPrimaria?: string | null;
  clienteNome: string;
  clienteDocumento?: string | null;
  clienteTelefone?: string | null;
  itens: ItemExtratoParceiroPDF[];
  valorTotal: number;
  valorEmAberto: number;
  valorRecebido: number;
}

/**
 * Gera um PDF consolidado de fechamento para Garagens / Revendas / Frotas
 * com todos os serviços realizados no período e a somatória total pronta para envio.
 */
export function gerarPDFExtratoParceiro(dados: ExtratoParceiroPDFData): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  let y = cabecalhoDocumento(doc, {
    documentoTitulo: 'EXTRATO DE SERVIÇOS — CONTA PARCEIRA',
    documentoSubtitulo: `Período: ${formatarData(dados.periodoInicio)} a ${formatarData(dados.periodoFim)}`,
    oficinaNome: dados.oficinaNome,
    oficinaDocumento: dados.oficinaDocumento || undefined,
    oficinaTelefone: dados.oficinaTelefone || undefined,
    oficinaCidadeUF: dados.oficinaCidadeUF || undefined,
    pdfCorPrimaria: dados.oficinaCorPrimaria || undefined,
  });

  // Box com dados do Parceiro / Garagem e Totais
  doc.setFillColor(246, 247, 249);
  doc.setDrawColor(218, 222, 230);
  doc.roundedRect(margin, y, contentWidth, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 35, 45);
  doc.text(`PARCEIRO / GARAGEM: ${dados.clienteNome.toUpperCase()}`, margin + 4, y + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(80, 88, 100);
  const subCliente = [
    dados.clienteDocumento ? `Doc: ${dados.clienteDocumento}` : null,
    dados.clienteTelefone ? `Tel: ${dados.clienteTelefone}` : null,
    `Qtd. de atendimentos: ${dados.itens.length}`,
  ]
    .filter(Boolean)
    .join('   •   ');
  doc.text(subCliente, margin + 4, y + 12.5);

  if (dados.oficinaPixChave) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 118, 110);
    doc.text(`Chave PIX p/ acerto: ${dados.oficinaPixChave}`, margin + 4, y + 19);
  }

  // Valor total destacado à direita
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 108, 120);
  doc.text('VALOR EM ABERTO', pageWidth - margin - 4, y + 7, { align: 'right' });

  doc.setFontSize(14);
  doc.setTextColor(180, 83, 9);
  doc.text(formatarMoeda(dados.valorEmAberto), pageWidth - margin - 4, y + 14.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 108, 120);
  doc.text(`Total período: ${formatarMoeda(dados.valorTotal)}`, pageWidth - margin - 4, y + 20, {
    align: 'right',
  });

  y += 30;

  // Cabeçalho da Tabela
  const colData = margin + 2;
  const colOs = margin + 23;
  const colVeiculo = margin + 39;
  const colServicos = margin + 84;
  const colStatus = pageWidth - margin - 28;
  const colValor = pageWidth - margin - 2;

  const desenharCabecalhoTabela = () => {
    doc.setFillColor(24, 28, 36);
    doc.rect(margin, y, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text('DATA', colData, y + 5.2);
    doc.text('OS', colOs, y + 5.2);
    doc.text('VEÍCULO / PLACA', colVeiculo, y + 5.2);
    doc.text('SERVIÇOS REALIZADOS', colServicos, y + 5.2);
    doc.text('STATUS', colStatus, y + 5.2, { align: 'right' });
    doc.text('VALOR', colValor, y + 5.2, { align: 'right' });
    y += 9;
  };

  desenharCabecalhoTabela();

  // Linhas
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);

  dados.itens.forEach((item, idx) => {
    const veiculoStr = [item.veiculo_modelo || 'Veículo', item.veiculo_placa ? `(${item.veiculo_placa})` : '']
      .filter(Boolean)
      .join(' ');
    const servicosLinhas = doc.splitTextToSize(item.servicos_resumo || 'Serviço', 58);
    const veiculoLinhas = doc.splitTextToSize(veiculoStr, 42);
    const alturaLinha = Math.max(7, Math.max(servicosLinhas.length, veiculoLinhas.length) * 4.2 + 3);

    if (y + alturaLinha > pageHeight - 28) {
      rodapeDocumento(doc, {});
      doc.addPage();
      y = 18;
      desenharCabecalhoTabela();
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 249, 251);
      doc.rect(margin, y - 1, contentWidth, alturaLinha, 'F');
    }

    doc.setTextColor(40, 45, 55);
    doc.setFont('helvetica', 'normal');
    doc.text(formatarData(item.data_servico), colData, y + 3.5);
    doc.text(item.numero_os ? formatarOS(item.numero_os) : '—', colOs, y + 3.5);
    doc.text(veiculoLinhas, colVeiculo, y + 3.5);
    doc.text(servicosLinhas, colServicos, y + 3.5);

    if (item.status === 'recebido') {
      doc.setTextColor(22, 163, 74);
      doc.text('Pago', colStatus, y + 3.5, { align: 'right' });
    } else {
      doc.setTextColor(180, 83, 9);
      doc.text('Aberto', colStatus, y + 3.5, { align: 'right' });
    }

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(24, 28, 36);
    doc.text(formatarMoeda(item.valor_bruto), colValor, y + 3.5, { align: 'right' });

    doc.setDrawColor(232, 235, 240);
    doc.line(margin, y + alturaLinha - 1, pageWidth - margin, y + alturaLinha - 1);
    y += alturaLinha;
  });

  // Bloco final de somatória
  if (y + 26 > pageHeight - 20) {
    rodapeDocumento(doc, {});
    doc.addPage();
    y = 20;
  }

  y += 4;
  doc.setFillColor(24, 28, 36);
  doc.roundedRect(margin, y, contentWidth, 18, 2, 2, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(210, 215, 225);
  doc.text(`Total de serviços no período (${dados.itens.length} OS): ${formatarMoeda(dados.valorTotal)}`, margin + 5, y + 7);
  if (dados.valorRecebido > 0) {
    doc.text(`Já acertado anteriormente: ${formatarMoeda(dados.valorRecebido)}`, margin + 5, y + 13.5);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(251, 191, 36);
  doc.text(`TOTAL A ACERTAR: ${formatarMoeda(dados.valorEmAberto)}`, pageWidth - margin - 5, y + 11, {
    align: 'right',
  });

  rodapeDocumento(doc, {});

  const nomeArquivo = `Extrato_${dados.clienteNome.replace(/[^a-zA-Z0-9]+/g, '_')}_${dados.periodoInicio}_a_${dados.periodoFim}.pdf`;
  doc.save(nomeArquivo);
}
