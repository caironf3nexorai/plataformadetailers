import React, { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { 
  deveRastrearRotaNoPixel,
  initMetaPixel, 
  initGoogleTags, 
  initTikTokPixel, 
  trackPageView, 
  trackLead 
} from '../../utils/pixel';

export const AnalyticsTracker: React.FC = () => {
  const location = useLocation();
  const podeRastrear = deveRastrearRotaNoPixel(location.pathname);
  const configCarregadaRef = useRef(false);

  // 1. Inicializa imediatamente pelo cache local ou variável de ambiente apenas em rotas elegíveis
  useEffect(() => {
    if (!podeRastrear) return;
    try {
      const envMeta = import.meta.env.VITE_META_PIXEL_ID;
      const cachedMeta = envMeta || localStorage.getItem('app_meta_pixel_id') || '1148159047650275';
      const cachedGoogle = import.meta.env.VITE_GOOGLE_ADS_ID || localStorage.getItem('app_google_ads_id');
      const cachedGA4 = import.meta.env.VITE_GA4_ID || localStorage.getItem('app_google_analytics_id');
      const cachedTikTok = import.meta.env.VITE_TIKTOK_PIXEL_ID || localStorage.getItem('app_tiktok_pixel_id');
      if (cachedMeta) initMetaPixel(cachedMeta);
      if (cachedGoogle || cachedGA4) initGoogleTags(cachedGoogle, cachedGA4);
      if (cachedTikTok) initTikTokPixel(cachedTikTok);
    } catch {}
  }, [podeRastrear]);

  // 2. Carrega as configurações de pixels cadastradas no Painel Admin (somente fora de /admin e rotas de clientes finais)
  useEffect(() => {
    if (!podeRastrear || configCarregadaRef.current) return;
    let active = true;
    configCarregadaRef.current = true;

    async function carregarPixels() {
      try {
        const { data, error } = await supabase.rpc('obter_config_plataforma');
        if (error) {
          // Fallback silencioso direto na tabela caso a RPC ainda não esteja atualizada
          const { data: directData } = await supabase
            .from('plataforma_config')
            .select('meta_pixel_id, google_ads_id, google_analytics_id, tiktok_pixel_id')
            .eq('id', 1)
            .single();

          if (directData && active) {
            aplicarPixels(directData);
          }
          return;
        }

        if (data && active) {
          aplicarPixels(data);
        }
      } catch (err) {
        console.warn('[AnalyticsTracker] Erro ao carregar configurações de pixels:', err);
      }
    }

    function aplicarPixels(cfg: any) {
      const metaId = import.meta.env.VITE_META_PIXEL_ID || cfg?.meta_pixel_id;
      if (metaId) {
        try { localStorage.setItem('app_meta_pixel_id', metaId); } catch {}
        initMetaPixel(metaId);
      }
      if (cfg.google_ads_id || cfg.google_analytics_id) {
        if (cfg.google_ads_id) try { localStorage.setItem('app_google_ads_id', cfg.google_ads_id); } catch {}
        if (cfg.google_analytics_id) try { localStorage.setItem('app_google_analytics_id', cfg.google_analytics_id); } catch {}
        initGoogleTags(cfg.google_ads_id, cfg.google_analytics_id);
      }
      if (cfg.tiktok_pixel_id) {
        try { localStorage.setItem('app_tiktok_pixel_id', cfg.tiktok_pixel_id); } catch {}
        initTikTokPixel(cfg.tiktok_pixel_id);
      }
    }

    carregarPixels();

    return () => {
      active = false;
    };
  }, [podeRastrear]);

  // 3. Rastreia automaticamente a navegação entre rotas do React (SPA), ignorando /admin e portais de clientes finais
  useEffect(() => {
    if (!podeRastrear) return;

    trackPageView(location.pathname);

    // Se navegou para a página de criar conta, dispara Lead automaticamente
    if (location.pathname === '/criar-conta') {
      trackLead({ content_name: 'Acesso à Tela de Cadastro' });
    }
  }, [location.pathname, podeRastrear]);

  return null;
};
