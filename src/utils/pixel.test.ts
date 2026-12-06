import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  deveRastrearRotaNoPixel,
  initMetaPixel,
  getInitializedMetaPixels,
  trackPageView,
  trackCompleteRegistration,
} from './pixel';

describe('Pixel Utilities - Suporte a Multi-Pixel (Meta / Facebook)', () => {
  beforeEach(() => {
    (globalThis as any).window = {
      location: { pathname: '/' },
      fbq: vi.fn(),
    };
    (globalThis as any).document = {
      createElement: vi.fn(() => ({})),
      getElementsByTagName: vi.fn(() => [{ parentNode: { insertBefore: vi.fn() } }]),
    };
  });

  it('inicializa corretamente um único pixel ID desativando autoConfig (evita SubscribedButtonClick)', () => {
    initMetaPixel('1148159047650275');
    const initialized = getInitializedMetaPixels();
    expect(initialized).toContain('1148159047650275');
    expect((globalThis as any).window.fbq).toHaveBeenCalledWith('set', 'autoConfig', false, '1148159047650275');
    expect((globalThis as any).window.fbq).toHaveBeenCalledWith('init', '1148159047650275');
  });

  it('inicializa múltiplos pixels separados por vírgula em uma única string', () => {
    initMetaPixel('222333444555666, 777888999000111');
    const initialized = getInitializedMetaPixels();
    expect(initialized).toContain('222333444555666');
    expect(initialized).toContain('777888999000111');
    expect((globalThis as any).window.fbq).toHaveBeenCalledWith('init', '222333444555666');
    expect((globalThis as any).window.fbq).toHaveBeenCalledWith('init', '777888999000111');
  });

  it('ignora IDs duplicados e não reinicializa o mesmo pixel mais de uma vez', () => {
    const callCountBefore = (globalThis as any).window.fbq.mock.calls.filter((c: any[]) => c[0] === 'init' && c[1] === '1148159047650275').length;
    initMetaPixel('1148159047650275');
    const callCountAfter = (globalThis as any).window.fbq.mock.calls.filter((c: any[]) => c[0] === 'init' && c[1] === '1148159047650275').length;
    expect(callCountAfter).toBe(callCountBefore);
  });

  it('bloqueia rotas administrativas (/admin) e portais públicos de clientes finais das oficinas', () => {
    expect(deveRastrearRotaNoPixel('/admin')).toBe(false);
    expect(deveRastrearRotaNoPixel('/admin/oficinas')).toBe(false);
    expect(deveRastrearRotaNoPixel('/admin/assinaturas')).toBe(false);
    expect(deveRastrearRotaNoPixel('/agendar/garagecar')).toBe(false);
    expect(deveRastrearRotaNoPixel('/orcamento/abc123')).toBe(false);
    expect(deveRastrearRotaNoPixel('/avaliar/tok123')).toBe(false);
    expect(deveRastrearRotaNoPixel('/vistoria/tok123')).toBe(false);
    expect(deveRastrearRotaNoPixel('/termo-risco/tok123')).toBe(false);
    expect(deveRastrearRotaNoPixel('/garantia/cod123')).toBe(false);

    expect(deveRastrearRotaNoPixel('/')).toBe(true);
    expect(deveRastrearRotaNoPixel('/calculadora')).toBe(true);
    expect(deveRastrearRotaNoPixel('/criar-conta')).toBe(true);
    expect(deveRastrearRotaNoPixel('/planos')).toBe(true);

    trackPageView('/admin/oficinas');
    trackPageView('/agendar/garagecar');
    expect((globalThis as any).window.fbq).not.toHaveBeenCalledWith('track', 'PageView');
  });

  it('dispara eventos de conversão e pageview via fbq', () => {
    trackPageView('/criar-conta');
    expect((globalThis as any).window.fbq).toHaveBeenCalledWith('track', 'PageView');

    trackCompleteRegistration({ status: 'sucesso' });
    expect((globalThis as any).window.fbq).toHaveBeenCalledWith(
      'track',
      'CompleteRegistration',
      expect.objectContaining({
        content_name: 'Cadastro NuvemWash',
        status: 'sucesso',
      })
    );
  });
});
