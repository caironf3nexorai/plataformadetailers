import { describe, it, expect } from 'vitest';
import {
  mesesPorPeriodicidade,
  calcularValorTotalPacoteClube,
  estimarTaxaClube,
  formaEhCartao,
  montarMensagemCobrancaClube,
} from './clubeMensal';

describe('clubeMensal utils', () => {
  it('calcula corretamente meses e valor total por periodicidade', () => {
    expect(mesesPorPeriodicidade('mensal')).toBe(1);
    expect(mesesPorPeriodicidade('trimestral')).toBe(3);
    expect(mesesPorPeriodicidade('semestral')).toBe(6);

    expect(calcularValorTotalPacoteClube(240, 'mensal')).toBe(240);
    expect(calcularValorTotalPacoteClube(230, 'trimestral')).toBe(690);
    expect(calcularValorTotalPacoteClube(210, 'semestral')).toBe(1260);
  });

  it('estima corretamente taxa de maquininha e valor líquido para o DRE', () => {
    expect(estimarTaxaClube({ valorBruto: 690, taxaPercentual: 4.5, taxaFixa: 0 })).toEqual({
      taxaTotal: 31.05,
      valorLiquido: 658.95,
    });
    expect(formaEhCartao('credito')).toBe(true);
    expect(formaEhCartao('credito_parcelado')).toBe(true);
    expect(formaEhCartao('debito')).toBe(true);
    expect(formaEhCartao('pix')).toBe(false);
  });

  it('monta mensagem de cobrança PIX no WhatsApp com dados do plano e chave PIX', () => {
    const msg = montarMensagemCobrancaClube({
      clienteNome: 'Carlos Silva',
      planoNome: 'Clube Brilho 2x',
      valor: 240,
      oficinaNome: 'Garage Car',
      pixChave: '11999999999',
      veiculo: 'Honda Civic',
    });

    expect(msg).toContain('Oi Carlos');
    expect(msg).toContain('Garage Car');
    expect(msg).toContain('Clube Brilho 2x');
    expect(msg).toContain('Chave PIX: 11999999999');
  });
});
