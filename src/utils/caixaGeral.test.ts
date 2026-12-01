import { describe, it, expect } from 'vitest';
import {
  calcularDistribuicaoSaidas,
  obterCategoriasPorTipo,
} from './caixaGeral';

describe('caixaGeral', () => {
  it('retorna categorias corretas para cada tipo de movimentacao', () => {
    expect(obterCategoriasPorTipo('retirada_pessoal')).toContain('Mercado & Alimentação');
    expect(obterCategoriasPorTipo('saida_oficina')).toContain('Insumos & Produtos Avulsos');
    expect(obterCategoriasPorTipo('entrada_extra')).toContain('Venda de Produto / Kit');
  });

  it('calcula distribuicao percentual ordenada do maior para o menor', () => {
    const res = calcularDistribuicaoSaidas([
      { tipo: 'saida_oficina', categoria: 'Marketing & Anúncios', total: 200, qtd: 1 },
      { tipo: 'retirada_pessoal', categoria: 'Mercado & Alimentação', total: 600, qtd: 8 },
      { tipo: 'retirada_pessoal', categoria: 'Lazer & Família', total: 200, qtd: 2 },
    ]);

    expect(res[0].categoria).toBe('Mercado & Alimentação');
    expect(res[0].percentual).toBe(60);
    expect(res[1].percentual).toBe(20);
  });

  it('retorna lista vazia quando total for zero', () => {
    expect(calcularDistribuicaoSaidas([])).toEqual([]);
  });
});
