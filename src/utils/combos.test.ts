import { describe, it, expect } from 'vitest';
import {
  calcularResumoComboCategoria,
  aplicarDescontoPercentualNoCombo,
  ratearPrecoComboNosServicos,
  obterPrecoComboNaCategoria,
} from './combos';

describe('Combos 2.0 utils', () => {
  const servicosMock = [
    {
      id: 's1',
      nome: 'Lavagem Técnica',
      servico_precos: [{ categoria_id: 'cat-suv', preco_base: 150, duracao_minutos: 90 }],
    },
    {
      id: 's2',
      nome: 'Cristalização de Vidros',
      servico_precos: [{ categoria_id: 'cat-suv', preco_base: 200, duracao_minutos: 60 }],
    },
  ];

  it('calcula economia De/Por, % OFF, duração e valor/hora corretamente', () => {
    const resumo = calcularResumoComboCategoria({
      servicos: servicosMock,
      categoriaId: 'cat-suv',
      precoCombo: 297.5,
      custoHoraOperacao: 40,
    });

    expect(resumo.precoAvulsoTotal).toBe(350);
    expect(resumo.precoFinal).toBe(297.5);
    expect(resumo.economiaReais).toBe(52.5);
    expect(resumo.economiaPercentual).toBe(15);
    expect(resumo.duracaoTotalMinutos).toBe(150);
    expect(resumo.valorPorHora).toBe(119);
    expect(resumo.alertaMargem).toBe('ok');
  });

  it('dispara alerta crítico quando valor/hora do combo fica abaixo do custo/hora da oficina', () => {
    const resumo = calcularResumoComboCategoria({
      servicos: servicosMock,
      categoriaId: 'cat-suv',
      precoCombo: 100,
      custoHoraOperacao: 60, // 100 / 2.5h = 40/h < 60/h
    });

    expect(resumo.alertaMargem).toBe('critico');
    expect(resumo.mensagemAlerta).toContain('abaixo do custo/hora');
  });

  it('dispara alerta de atenção quando desconto passa de 25%', () => {
    const resumo = calcularResumoComboCategoria({
      servicos: servicosMock,
      categoriaId: 'cat-suv',
      precoCombo: 250, // 28.6% OFF
      custoHoraOperacao: 30,
    });

    expect(resumo.alertaMargem).toBe('atencao');
  });

  it('rateia o preço promocional entre os serviços somando exatamente ao centavo', () => {
    const rateio = ratearPrecoComboNosServicos(
      [
        { id: 's1', precoAvulso: 100 },
        { id: 's2', precoAvulso: 100 },
        { id: 's3', precoAvulso: 100 },
      ],
      250
    );

    const soma = Number((rateio.s1 + rateio.s2 + rateio.s3).toFixed(2));
    expect(soma).toBe(250);
  });

  it('aplica desconto rápido e lê preco_base corretamente', () => {
    expect(aplicarDescontoPercentualNoCombo(350, 15)).toBe(298);
    expect(
      obterPrecoComboNaCategoria([{ categoria_id: 'c1', preco_base: 299.9 }], 'c1')
    ).toBe(299.9);
  });
});
