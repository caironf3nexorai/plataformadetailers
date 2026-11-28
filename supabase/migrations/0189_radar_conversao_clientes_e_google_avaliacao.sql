-- ==============================================================================
-- MIGRAÇÃO 0189: RADAR DE FREQUÊNCIA & CONVERSÃO + LINK GOOGLE AVALIAÇÕES
-- ==============================================================================

BEGIN;

-- 1. Link de Avaliação no Google Meu Negócio por oficina (pós-entrega em 1 clique)
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS google_avaliacao_url TEXT;

-- 2. RPC Validada: obter_radar_conversao_clientes
-- Usa a mesma base oficial do DRE (execucoes finalizadas + rentabilidade_por_servico)
DROP FUNCTION IF EXISTS public.obter_radar_conversao_clientes(UUID, DATE, DATE);
CREATE OR REPLACE FUNCTION public.obter_radar_conversao_clientes(
  p_tenant UUID,
  p_inicio DATE,
  p_fim DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_custo_hora NUMERIC := 0;
  v_google_url TEXT;
  v_tenant_nome TEXT;
  v_clientes JSONB := '[]'::jsonb;
  v_servicos JSONB := '[]'::jsonb;
  v_resumo JSONB := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado. Apenas donos e gerentes podem consultar o Radar de Conversão.';
  END IF;

  SELECT t.google_avaliacao_url, t.nome
  INTO v_google_url, v_tenant_nome
  FROM public.tenants t
  WHERE t.id = p_tenant;

  -- Custo/hora real da operação no mês de referência (mesmo cálculo do DRE)
  BEGIN
    v_custo_hora := COALESCE(public.custo_hora_operacao(p_tenant, date_trunc('month', p_inicio)::date), 0);
  EXCEPTION
    WHEN OTHERS THEN
      v_custo_hora := 0;
  END;

  -- Comparativo oficial de Volume x Lucratividade (reaproveita exatamente o DRE)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'servico_id', r.servico_id,
        'servico_nome', r.servico_nome,
        'servico_codigo', r.servico_codigo,
        'quantidade', r.quantidade,
        'faturamento_total', r.faturamento_total,
        'custo_medio', r.custo_medio,
        'lucro_liquido_total', r.lucro_liquido_total,
        'lucro_liquido_medio', r.lucro_liquido_medio,
        'margem_percentual', r.margem_percentual,
        'tempo_medio_minutos', r.tempo_medio_minutos,
        'lucro_por_hora', r.lucro_por_hora
      )
      ORDER BY r.quantidade DESC, r.lucro_por_hora DESC
    ),
    '[]'::jsonb
  )
  INTO v_servicos
  FROM public.rentabilidade_por_servico(p_tenant, p_inicio, p_fim) r;

  -- Consolidação de clientes por frequência, valor, lucro e recência
  WITH execucoes_base AS (
    SELECT
      e.id AS execucao_id,
      a.id AS agendamento_id,
      a.cliente_id,
      a.veiculo_id,
      e.finalizado_em,
      COALESCE(e.valor_total_final, 0)::numeric AS valor_total_final,
      COALESCE(e.lucro_liquido, 0)::numeric AS lucro_liquido,
      COALESCE(e.tempo_efetivo_minutos, 60)::integer AS tempo_minutos,
      (e.finalizado_em::date >= p_inicio AND e.finalizado_em::date <= p_fim) AS no_periodo,
      (e.finalizado_em >= now() - INTERVAL '60 days') AS nos_60d,
      (e.finalizado_em >= now() - INTERVAL '90 days') AS nos_90d,
      (e.finalizado_em >= now() - INTERVAL '48 hours') AS nas_48h
    FROM public.execucoes e
    JOIN public.agendamentos a ON a.id = e.agendamento_id
    WHERE e.tenant_id = p_tenant
      AND e.status = 'finalizado'
      AND e.finalizado_em IS NOT NULL
      AND a.cliente_id IS NOT NULL
  ),
  servicos_por_cliente AS (
    SELECT
      eb.cliente_id,
      COALESCE(s.nome, ai.servico_nome, 'Serviço') AS servico_nome,
      COUNT(DISTINCT eb.execucao_id)::integer AS qtd
    FROM execucoes_base eb
    JOIN public.agendamento_itens ai ON ai.agendamento_id = eb.agendamento_id
    LEFT JOIN public.servicos s ON s.id = ai.servico_id
    WHERE eb.no_periodo = true
    GROUP BY eb.cliente_id, COALESCE(s.nome, ai.servico_nome, 'Serviço')
  ),
  servicos_agg AS (
    SELECT
      spc.cliente_id,
      jsonb_agg(
        jsonb_build_object('nome', spc.servico_nome, 'qtd', spc.qtd)
        ORDER BY spc.qtd DESC, spc.servico_nome ASC
      ) AS servicos_periodo
    FROM servicos_por_cliente spc
    GROUP BY spc.cliente_id
  ),
  ultimo_veiculo AS (
    SELECT DISTINCT ON (eb.cliente_id)
      eb.cliente_id,
      v.id AS veiculo_id,
      TRIM(CONCAT_WS(' ', v.marca, v.modelo)) AS veiculo_modelo,
      v.placa AS veiculo_placa,
      v.cor AS veiculo_cor
    FROM execucoes_base eb
    LEFT JOIN public.veiculos v ON v.id = eb.veiculo_id
    ORDER BY eb.cliente_id, eb.finalizado_em DESC
  ),
  agregado_clientes AS (
    SELECT
      c.id AS cliente_id,
      c.nome AS cliente_nome,
      c.telefone AS cliente_telefone,
      uv.veiculo_id,
      NULLIF(uv.veiculo_modelo, '') AS veiculo_modelo,
      uv.veiculo_placa,
      uv.veiculo_cor,
      COUNT(DISTINCT eb.execucao_id) FILTER (WHERE eb.no_periodo)::integer AS visitas_periodo,
      COUNT(DISTINCT eb.execucao_id) FILTER (WHERE eb.nos_60d)::integer AS visitas_60d,
      COUNT(DISTINCT eb.execucao_id) FILTER (WHERE eb.nos_90d)::integer AS visitas_90d,
      COUNT(DISTINCT eb.execucao_id)::integer AS visitas_total,
      ROUND(COALESCE(SUM(eb.valor_total_final) FILTER (WHERE eb.no_periodo), 0), 2)::numeric AS faturamento_periodo,
      ROUND(COALESCE(SUM(eb.lucro_liquido) FILTER (WHERE eb.no_periodo), 0), 2)::numeric AS lucro_liquido_periodo,
      ROUND(COALESCE(SUM(eb.valor_total_final), 0), 2)::numeric AS faturamento_historico,
      COALESCE(SUM(eb.tempo_minutos) FILTER (WHERE eb.no_periodo), 0)::integer AS minutos_periodo,
      MAX(eb.finalizado_em) AS ultima_visita_em,
      GREATEST(0, (CURRENT_DATE - MAX(eb.finalizado_em)::date))::integer AS dias_sem_voltar,
      BOOL_OR(eb.nas_48h) AS entregue_48h,
      COALESCE(sa.servicos_periodo, '[]'::jsonb) AS servicos_periodo
    FROM execucoes_base eb
    JOIN public.clientes c ON c.id = eb.cliente_id AND c.ativo = true
    LEFT JOIN ultimo_veiculo uv ON uv.cliente_id = c.id
    LEFT JOIN servicos_agg sa ON sa.cliente_id = c.id
    GROUP BY
      c.id, c.nome, c.telefone,
      uv.veiculo_id, uv.veiculo_modelo, uv.veiculo_placa, uv.veiculo_cor,
      sa.servicos_periodo
  ),
  classificados AS (
    SELECT
      ac.*,
      CASE
        WHEN ac.visitas_periodo > 0 THEN ROUND(ac.faturamento_periodo / ac.visitas_periodo, 2)
        WHEN ac.visitas_total > 0 THEN ROUND(ac.faturamento_historico / ac.visitas_total, 2)
        ELSE 0
      END::numeric AS ticket_medio,
      -- Segmentos acionáveis (um cliente pode pertencer a mais de um filtro, aqui definimos o selo principal)
      (ac.visitas_periodo >= 2 OR ac.visitas_60d >= 3) AS flag_pronto_mensal,
      (ac.visitas_periodo = 1) AS flag_upsell_combo,
      (ac.visitas_total >= 2 AND ac.dias_sem_voltar >= 35 AND ac.dias_sem_voltar <= 180) AS flag_esfriando,
      ac.entregue_48h AS flag_pos_entrega
    FROM agregado_clientes ac
    WHERE ac.visitas_periodo > 0
       OR (ac.visitas_total >= 2 AND ac.dias_sem_voltar >= 35 AND ac.dias_sem_voltar <= 180)
       OR ac.entregue_48h = true
  )
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'cliente_id', cl.cliente_id,
          'cliente_nome', cl.cliente_nome,
          'cliente_telefone', cl.cliente_telefone,
          'veiculo_id', cl.veiculo_id,
          'veiculo_modelo', cl.veiculo_modelo,
          'veiculo_placa', cl.veiculo_placa,
          'veiculo_cor', cl.veiculo_cor,
          'visitas_periodo', cl.visitas_periodo,
          'visitas_60d', cl.visitas_60d,
          'visitas_90d', cl.visitas_90d,
          'visitas_total', cl.visitas_total,
          'faturamento_periodo', cl.faturamento_periodo,
          'lucro_liquido_periodo', cl.lucro_liquido_periodo,
          'faturamento_historico', cl.faturamento_historico,
          'ticket_medio', cl.ticket_medio,
          'minutos_periodo', cl.minutos_periodo,
          'ultima_visita_em', cl.ultima_visita_em,
          'dias_sem_voltar', cl.dias_sem_voltar,
          'servicos_periodo', cl.servicos_periodo,
          'flag_pronto_mensal', cl.flag_pronto_mensal,
          'flag_upsell_combo', cl.flag_upsell_combo,
          'flag_esfriando', cl.flag_esfriando,
          'flag_pos_entrega', cl.flag_pos_entrega
        )
        ORDER BY cl.visitas_periodo DESC, cl.faturamento_periodo DESC, cl.ultima_visita_em DESC
      ),
      '[]'::jsonb
    ),
    jsonb_build_object(
      'clientes_atendidos_periodo', COUNT(*) FILTER (WHERE cl.visitas_periodo > 0),
      'execucoes_periodo', COALESCE(SUM(cl.visitas_periodo), 0),
      'faturamento_periodo', ROUND(COALESCE(SUM(cl.faturamento_periodo), 0), 2),
      'lucro_liquido_periodo', ROUND(COALESCE(SUM(cl.lucro_liquido_periodo), 0), 2),
      'prontos_mensal_count', COUNT(*) FILTER (WHERE cl.flag_pronto_mensal),
      'potencial_mensal_valor', ROUND(COALESCE(SUM(cl.faturamento_periodo) FILTER (WHERE cl.flag_pronto_mensal), 0), 2),
      'upsell_combo_count', COUNT(*) FILTER (WHERE cl.flag_upsell_combo),
      'esfriando_count', COUNT(*) FILTER (WHERE cl.flag_esfriando),
      'pos_entrega_count', COUNT(*) FILTER (WHERE cl.flag_pos_entrega),
      'custo_hora_operacao', ROUND(COALESCE(v_custo_hora, 0), 2)
    )
  INTO v_clientes, v_resumo
  FROM classificados cl;

  RETURN jsonb_build_object(
    'periodo', jsonb_build_object('inicio', p_inicio, 'fim', p_fim),
    'tenant_nome', v_tenant_nome,
    'google_avaliacao_url', v_google_url,
    'resumo', COALESCE(v_resumo, '{}'::jsonb),
    'clientes', COALESCE(v_clientes, '[]'::jsonb),
    'servicos', COALESCE(v_servicos, '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.obter_radar_conversao_clientes(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_radar_conversao_clientes(UUID, DATE, DATE) TO authenticated;

-- 3. Verificação Anti-PGRST203: garantir assinatura única
DO $$
DECLARE
  v_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'obter_radar_conversao_clientes';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Assinatura duplicada para obter_radar_conversao_clientes (encontradas: %)', v_count;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
