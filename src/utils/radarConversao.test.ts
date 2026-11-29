import { describe, it, expect } from 'vitest';
import {
  calcularPeriodoRadar,
  calcularPrecoOferta,
  filtrarEOrdenarClientesRadar,
  analisarMargemServicosRadar,
  montarMensagemWhatsappRadar,
  type ClienteRadarConversao,
  type ServicoRentabilidadeRadar,
} from './radarConversao';

const clienteBase = (overrides: Partial<ClienteRadarConversao> = {}): ClienteRadarConversao => ({
  cliente_id: 'cli-1',
  cliente_nome: 'João Silva',
  cliente_telefone: '11999998888',
  veiculo_id: 'vei-1',
  veiculo_modelo: 'Honda Civic',
  veiculo_placa: 'ABC1D23',
  veiculo_cor: 'Preto',
  visitas_periodo: 3,
  visitas_60d: 4,
  visitas_90d: 5,
  visitas_total: 8,
  faturamento_periodo: 360,
  lucro_liquido_periodo: 210,
  faturamento_historico: 1200,
  ticket_medio: 120,
  minutos_periodo: 180,
  ultima_visita_em: '2026-11-27T14:00:00Z',
  dias_sem_voltar: 1,
  servicos_periodo: [{ nome: 'Lavagem Técnica', qtd: 3 }],
  flag_pronto_mensal: true,
  flag_upsell_combo: false,
  flag_esfriando: false,
  flag_pos_entrega: true,
  ...overrides,
});

describe('radarConversao', () => {
  it('calcula periodos corretamente para este_mes, mes_passado, ultimos_30d e ultimos_90d', () => {
    const ref = new Date(2026, 10, 28); // 28/11/2026
    expect(calcularPeriodoRadar('este_mes', ref)).toEqual({
      inicio: '2026-11-01',
      fim: '2026-11-30',
      label: 'Este Mês',
    });
    expect(calcularPeriodoRadar('mes_passado', ref)).toEqual({
      inicio: '2026-10-01',
      fim: '2026-10-31',
      label: 'Mês Passado',
    });
    expect(calcularPeriodoRadar('ultimos_30d', ref).fim).toBe('2026-11-28');
    expect(calcularPeriodoRadar('ultimos_90d', ref).fim).toBe('2026-11-28');
  });

  it('filtra por segmento e ordena por frequencia, faturamento ou lucro', () => {
    const lista = [
      clienteBase({ cliente_id: 'a', cliente_nome: 'Ana', visitas_periodo: 1, faturamento_periodo: 800, lucro_liquido_periodo: 500, flag_pronto_mensal: false, flag_upsell_combo: true }),
      clienteBase({ cliente_id: 'b', cliente_nome: 'Bruno', visitas_periodo: 3, faturamento_periodo: 300, lucro_liquido_periodo: 120, flag_pronto_mensal: true, flag_upsell_combo: false }),
    ];

    const prontos = filtrarEOrdenarClientesRadar(lista, 'pronto_mensal', 'frequencia', '');
    expect(prontos.map((c) => c.cliente_id)).toEqual(['b']);

    const porLucro = filtrarEOrdenarClientesRadar(lista, 'todos', 'lucro', '');
    expect(porLucro.map((c) => c.cliente_id)).toEqual(['a', 'b']);

    const busca = filtrarEOrdenarClientesRadar(lista, 'todos', 'frequencia', 'ana');
    expect(busca.map((c) => c.cliente_id)).toEqual(['a']);
  });

  it('identifica servico mais realizado, mais lucrativo, joia escondida e dreno de box', () => {
    const servicos: ServicoRentabilidadeRadar[] = [
      {
        servico_id: '1',
        servico_nome: 'Lavagem Simples',
        servico_codigo: 'LAV',
        quantidade: 20,
        faturamento_total: 1400,
        custo_medio: 55,
        lucro_liquido_total: 300,
        lucro_liquido_medio: 15,
        margem_percentual: 21.4,
        tempo_medio_minutos: 60,
        lucro_por_hora: 15,
      },
      {
        servico_id: '2',
        servico_nome: 'Higienização Interna',
        servico_codigo: 'HIG',
        quantidade: 3,
        faturamento_total: 1500,
        custo_medio: 100,
        lucro_liquido_total: 1200,
        lucro_liquido_medio: 400,
        margem_percentual: 80,
        tempo_medio_minutos: 120,
        lucro_por_hora: 200,
      },
    ];

    const insight = analisarMargemServicosRadar(servicos, 50);
    expect(insight.servicoMaisRealizado?.servico_nome).toBe('Lavagem Simples');
    expect(insight.servicoMaisLucrativoHora?.servico_nome).toBe('Higienização Interna');
    expect(insight.joiaEscondida?.servico_nome).toBe('Higienização Interna');
    expect(insight.drenoDeBox?.servico_nome).toBe('Lavagem Simples');
    expect(insight.frases.length).toBeGreaterThanOrEqual(2);
  });

  it('gera mensagens de WhatsApp personalizadas para plano mensal e pos-entrega com Google', () => {
    const cli = clienteBase();
    const msgMensal = montarMensagemWhatsappRadar({
      tipo: 'plano_mensal',
      cliente: cli,
      nomeOficina: 'Studio Brilho',
    });
    expect(msgMensal).toContain('João');
    expect(msgMensal).toContain('Honda Civic');
    expect(msgMensal).toContain('3x');
    expect(msgMensal).toContain('360,00');

    const msgGoogle = montarMensagemWhatsappRadar({
      tipo: 'pos_entrega_google',
      cliente: cli,
      nomeOficina: 'Studio Brilho',
      googleAvaliacaoUrl: 'https://g.page/r/studiobrilho/review',
    });
    expect(msgGoogle).toContain('https://g.page/r/studiobrilho/review');
  });

  it('calcula preco promocional, alerta de margem e gera mensagem de upsell com De/Por', () => {
    const calc = calcularPrecoOferta({
      precoBase: 400,
      tipoBeneficio: 'percentual',
      descontoPct: 15,
      margemAtualPct: 28,
    });
    expect(calc.precoFinal).toBe(340);
    expect(calc.economiaValor).toBe(60);
    expect(calc.economiaPct).toBe(15);
    expect(calc.alertaMargem).toContain('Atenção');

    const msg = montarMensagemWhatsappRadar({
      tipo: 'upsell_combo',
      cliente: clienteBase(),
      nomeOficina: 'Studio Brilho',
      servicoSugeridoUpsell: 'Polimento de Faróis',
      tipoBeneficio: 'percentual',
      precoBase: 400,
      precoFinal: 340,
      descontoPct: 15,
    });
    expect(msg).toContain('Polimento de Faróis');
    expect(msg).toContain('15% OFF');
    expect(msg).toContain('400,00');
    expect(msg).toContain('340,00');
  });
});
