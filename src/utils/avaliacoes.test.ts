import { describe, it, expect } from 'vitest';
import {
  classificarModeracaoNota,
  montarMensagemPedidoAvaliacao,
  montarUrlAvaliacaoPublica,
} from './avaliacoes';

describe('avaliacoes', () => {
  it('retem notas menores que 3 estrelas para tratativa interna do dono', () => {
    expect(classificarModeracaoNota(1, true)).toEqual({
      status: 'aguardando_tratativa',
      visivelPublico: false,
      sugerirGoogle: false,
    });
    expect(classificarModeracaoNota(2, true)).toEqual({
      status: 'aguardando_tratativa',
      visivelPublico: false,
      sugerirGoogle: false,
    });
  });

  it('publica notas >= 3 estrelas automaticamente quando autorizado e sugere Google para 4 e 5', () => {
    expect(classificarModeracaoNota(3, true)).toEqual({
      status: 'publicada',
      visivelPublico: true,
      sugerirGoogle: false,
    });
    expect(classificarModeracaoNota(4, true)).toEqual({
      status: 'publicada',
      visivelPublico: true,
      sugerirGoogle: true,
    });
    expect(classificarModeracaoNota(5, false)).toEqual({
      status: 'publicada',
      visivelPublico: false,
      sugerirGoogle: true,
    });
  });

  it('monta URL publica e mensagem amigavel de pedido de avaliacao', () => {
    const url = montarUrlAvaliacaoPublica('abc123', 'https://app.nuvemwash.com.br/');
    expect(url).toBe('https://app.nuvemwash.com.br/avaliar/abc123');

    const msg = montarMensagemPedidoAvaliacao({
      clienteNome: 'Carlos Eduardo',
      veiculo: 'Honda Civic',
      oficinaNome: 'Garage Car',
      linkAvaliacao: url,
    });
    expect(msg).toContain('Carlos');
    expect(msg).toContain('Honda Civic');
    expect(msg).toContain('Garage Car');
    expect(msg).toContain(url);
  });
});
