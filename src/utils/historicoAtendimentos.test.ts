import { describe, it, expect } from 'vitest';
import {
  calcularIntervaloHistorico,
  obterBadgePagamentoHistorico,
  listarEvidenciasAtendimento,
  formatarPlacaExibicao,
} from './historicoAtendimentos';

describe('historicoAtendimentos utils', () => {
  it('calcula intervalos de período corretamente', () => {
    const ref = new Date('2026-12-06T15:00:00-03:00');

    expect(calcularIntervaloHistorico('todos', undefined, undefined, ref)).toEqual({
      inicio: null,
      fim: null,
    });

    expect(calcularIntervaloHistorico('mes_atual', undefined, undefined, ref)).toEqual({
      inicio: '2026-12-01',
      fim: '2026-12-06',
    });

    expect(calcularIntervaloHistorico('ano_atual', undefined, undefined, ref)).toEqual({
      inicio: '2026-01-01',
      fim: '2026-12-06',
    });

    expect(calcularIntervaloHistorico('30d', undefined, undefined, ref)).toEqual({
      inicio: '2026-11-06',
      fim: '2026-12-06',
    });

    // Inverte datas customizadas caso o usuário selecione fim antes do início
    expect(calcularIntervaloHistorico('personalizado', '2026-12-10', '2026-12-01', ref)).toEqual({
      inicio: '2026-12-01',
      fim: '2026-12-10',
    });
  });

  it('mapeia corretamente status de pagamento e evidências para reclamação/garantia', () => {
    expect(obterBadgePagamentoHistorico('pago')).toEqual({ label: 'Pago', tone: 'mint' });
    expect(obterBadgePagamentoHistorico('em_aberto')).toEqual({ label: 'Em Aberto', tone: 'amber' });

    const evidencias = listarEvidenciasAtendimento({
      tem_checkin: true,
      checkin_assinado: true,
      qtd_fotos: 6,
      qtd_garantias: 1,
      termo_risco_assinado: true,
    });

    expect(evidencias.map((e) => e.label)).toEqual([
      'Vistoria assinada',
      '6 fotos',
      'Garantia emitida',
      'Termo de risco assinado',
    ]);
  });

  it('formata placa antiga com hífen e preserva Mercosul', () => {
    expect(formatarPlacaExibicao('abc1234')).toBe('ABC-1234');
    expect(formatarPlacaExibicao('abc1d23')).toBe('ABC1D23');
    expect(formatarPlacaExibicao(null)).toBe('Sem placa');
  });
});
