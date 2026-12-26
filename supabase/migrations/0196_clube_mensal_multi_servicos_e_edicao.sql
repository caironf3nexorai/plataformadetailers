-- ==============================================================================
-- MIGRAÇÃO 0196: CLUBE MENSAL — MÚLTIPLOS SERVIÇOS POR PLANO + EDIÇÃO DE
--                VALOR/CONDIÇÕES POR ASSINANTE INDIVIDUAL
-- ==============================================================================

BEGIN;

ALTER TABLE public.planos_recorrentes
  ADD COLUMN IF NOT EXISTS servicos_ids UUID[] NOT NULL DEFAULT '{}'::uuid[];

-- Backfill de planos já criados com servico_id único
UPDATE public.planos_recorrentes
SET servicos_ids = ARRAY[servico_id]
WHERE servico_id IS NOT NULL
  AND (servicos_ids IS NULL OR COALESCE(array_length(servicos_ids, 1), 0) = 0);

-- ------------------------------------------------------------------------------
-- 1. Atualizar obter_painel_clube_mensal para retornar servicos_ids + servicos_nomes
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.obter_painel_clube_mensal(UUID);
CREATE OR REPLACE FUNCTION public.obter_painel_clube_mensal(p_tenant UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mes_atual DATE := date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo'))::date;
  v_planos JSONB := '[]'::jsonb;
  v_assinaturas JSONB := '[]'::jsonb;
  v_resumo JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants())) THEN
    RAISE EXCEPTION 'Acesso negado a esta oficina.';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'nome', p.nome,
        'descricao', p.descricao,
        'servico_id', p.servico_id,
        'servicos_ids', COALESCE(
          CASE
            WHEN COALESCE(array_length(p.servicos_ids, 1), 0) > 0 THEN to_jsonb(p.servicos_ids)
            WHEN p.servico_id IS NOT NULL THEN to_jsonb(ARRAY[p.servico_id])
            ELSE '[]'::jsonb
          END,
          '[]'::jsonb
        ),
        'servicos_nomes', COALESCE((
          SELECT jsonb_agg(s2.nome ORDER BY s2.nome)
          FROM public.servicos s2
          WHERE s2.id = ANY(
            CASE
              WHEN COALESCE(array_length(p.servicos_ids, 1), 0) > 0 THEN p.servicos_ids
              WHEN p.servico_id IS NOT NULL THEN ARRAY[p.servico_id]
              ELSE ARRAY[]::uuid[]
            END
          )
        ), '[]'::jsonb),
        'servico_nome', COALESCE((
          SELECT string_agg(s2.nome, ' + ' ORDER BY s2.nome)
          FROM public.servicos s2
          WHERE s2.id = ANY(
            CASE
              WHEN COALESCE(array_length(p.servicos_ids, 1), 0) > 0 THEN p.servicos_ids
              WHEN p.servico_id IS NOT NULL THEN ARRAY[p.servico_id]
              ELSE ARRAY[]::uuid[]
            END
          )
        ), s.nome),
        'creditos_por_mes', p.creditos_por_mes,
        'desconto_extras_percentual', p.desconto_extras_percentual,
        'periodicidade', p.periodicidade,
        'vincular_veiculo', p.vincular_veiculo,
        'publico', p.publico,
        'ativo', p.ativo,
        'assinantes_ativos', (
          SELECT COUNT(*)::integer
          FROM public.cliente_planos cp
          WHERE cp.plano_id = p.id AND cp.status = 'ativo'
        ),
        'precos', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'categoria_id', pr.categoria_id,
              'categoria_nome', cv.nome,
              'preco_mensal', pr.preco_mensal
            ) ORDER BY cv.ordem
          )
          FROM public.planos_recorrentes_precos pr
          JOIN public.categorias_veiculo cv ON cv.id = pr.categoria_id
          WHERE pr.plano_id = p.id
        ), '[]'::jsonb)
      )
      ORDER BY p.ativo DESC, p.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_planos
  FROM public.planos_recorrentes p
  LEFT JOIN public.servicos s ON s.id = p.servico_id
  WHERE p.tenant_id = p_tenant;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', cp.id,
        'plano_id', cp.plano_id,
        'plano_nome', pr.nome,
        'servico_id', pr.servico_id,
        'servicos_ids', COALESCE(
          CASE
            WHEN COALESCE(array_length(pr.servicos_ids, 1), 0) > 0 THEN to_jsonb(pr.servicos_ids)
            WHEN pr.servico_id IS NOT NULL THEN to_jsonb(ARRAY[pr.servico_id])
            ELSE '[]'::jsonb
          END,
          '[]'::jsonb
        ),
        'servicos_nomes', COALESCE((
          SELECT jsonb_agg(s2.nome ORDER BY s2.nome)
          FROM public.servicos s2
          WHERE s2.id = ANY(
            CASE
              WHEN COALESCE(array_length(pr.servicos_ids, 1), 0) > 0 THEN pr.servicos_ids
              WHEN pr.servico_id IS NOT NULL THEN ARRAY[pr.servico_id]
              ELSE ARRAY[]::uuid[]
            END
          )
        ), '[]'::jsonb),
        'servico_nome', COALESCE((
          SELECT string_agg(s2.nome, ' + ' ORDER BY s2.nome)
          FROM public.servicos s2
          WHERE s2.id = ANY(
            CASE
              WHEN COALESCE(array_length(pr.servicos_ids, 1), 0) > 0 THEN pr.servicos_ids
              WHEN pr.servico_id IS NOT NULL THEN ARRAY[pr.servico_id]
              ELSE ARRAY[]::uuid[]
            END
          )
        ), s.nome),
        'vincular_veiculo', pr.vincular_veiculo,
        'cliente_id', cp.cliente_id,
        'cliente_nome', c.nome,
        'cliente_telefone', c.telefone,
        'veiculo_id', cp.veiculo_id,
        'veiculo_modelo', NULLIF(TRIM(CONCAT_WS(' ', v.marca, v.modelo)), ''),
        'veiculo_placa', v.placa,
        'categoria_id', cp.categoria_id,
        'categoria_nome', cat.nome,
        'valor_mensal', cp.valor_mensal,
        'periodicidade', cp.periodicidade,
        'creditos_por_mes', cp.creditos_por_mes,
        'desconto_extras_percentual', cp.desconto_extras_percentual,
        'dia_vencimento', cp.dia_vencimento,
        'status', cp.status,
        'inicio_em', cp.inicio_em,
        'proxima_cobranca_em', cp.proxima_cobranca_em,
        'observacoes', cp.observacoes,
        'ciclo_atual', (
          SELECT jsonb_build_object(
            'id', cy.id,
            'competencia', cy.competencia,
            'creditos_totais', cy.creditos_totais,
            'creditos_usados', cy.creditos_usados,
            'creditos_restantes', GREATEST(cy.creditos_totais - cy.creditos_usados, 0),
            'valor_ciclo', cy.valor_ciclo,
            'status_pagamento', cy.status_pagamento,
            'vencimento_em', cy.vencimento_em,
            'pago_em', cy.pago_em,
            'forma_nome', cy.forma_nome,
            'parcelas', cy.parcelas
          )
          FROM public.cliente_plano_ciclos cy
          WHERE cy.assinatura_id = cp.id
          ORDER BY
            CASE WHEN cy.competencia = v_mes_atual THEN 0 ELSE 1 END,
            cy.competencia DESC
          LIMIT 1
        ),
        'ciclos_pendentes', COALESCE((
          SELECT COUNT(*)::integer
          FROM public.cliente_plano_ciclos cy2
          WHERE cy2.assinatura_id = cp.id AND cy2.status_pagamento = 'pendente'
        ), 0)
      )
      ORDER BY
        CASE cp.status
          WHEN 'atrasado' THEN 0
          WHEN 'ativo' THEN 1
          WHEN 'pausado' THEN 2
          ELSE 3
        END,
        cp.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_assinaturas
  FROM public.cliente_planos cp
  JOIN public.planos_recorrentes pr ON pr.id = cp.plano_id
  LEFT JOIN public.servicos s ON s.id = pr.servico_id
  JOIN public.clientes c ON c.id = cp.cliente_id
  LEFT JOIN public.veiculos v ON v.id = cp.veiculo_id
  LEFT JOIN public.categorias_veiculo cat ON cat.id = cp.categoria_id
  WHERE cp.tenant_id = p_tenant;

  SELECT jsonb_build_object(
    'assinaturas_ativas', COALESCE((SELECT COUNT(*)::integer FROM public.cliente_planos WHERE tenant_id = p_tenant AND status = 'ativo'), 0),
    'mrr_mensal', COALESCE((SELECT ROUND(SUM(valor_mensal), 2) FROM public.cliente_planos WHERE tenant_id = p_tenant AND status = 'ativo'), 0),
    'creditos_disponiveis_mes', COALESCE((
      SELECT SUM(GREATEST(cy.creditos_totais - cy.creditos_usados, 0))::integer
      FROM public.cliente_plano_ciclos cy
      JOIN public.cliente_planos cp ON cp.id = cy.assinatura_id
      WHERE cy.tenant_id = p_tenant AND cp.status = 'ativo' AND cy.competencia = v_mes_atual
    ), 0),
    'ciclos_pendentes', COALESCE((
      SELECT COUNT(*)::integer
      FROM public.cliente_plano_ciclos cy
      JOIN public.cliente_planos cp ON cp.id = cy.assinatura_id
      WHERE cy.tenant_id = p_tenant AND cp.status IN ('ativo', 'atrasado') AND cy.status_pagamento = 'pendente'
    ), 0),
    'valor_pendente', COALESCE((
      SELECT ROUND(SUM(cy.valor_ciclo), 2)
      FROM public.cliente_plano_ciclos cy
      JOIN public.cliente_planos cp ON cp.id = cy.assinatura_id
      WHERE cy.tenant_id = p_tenant AND cp.status IN ('ativo', 'atrasado') AND cy.status_pagamento = 'pendente'
    ), 0)
  ) INTO v_resumo;

  RETURN jsonb_build_object(
    'resumo', v_resumo,
    'planos', v_planos,
    'assinaturas', v_assinaturas
  );
END;
$$;

REVOKE ALL ON FUNCTION public.obter_painel_clube_mensal(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_painel_clube_mensal(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. Atualizar verificar_creditos_clube_veiculo para retornar múltiplos serviços
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.verificar_creditos_clube_veiculo(UUID, UUID, UUID);
CREATE OR REPLACE FUNCTION public.verificar_creditos_clube_veiculo(
  p_tenant UUID,
  p_cliente_id UUID,
  p_veiculo_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mes_atual DATE := date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo'))::date;
  v_row RECORD;
  v_servs_ids UUID[];
  v_servs_nomes JSONB;
  v_serv_resumo TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants())) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  SELECT
    cp.id AS assinatura_id,
    pr.nome AS plano_nome,
    pr.servico_id,
    pr.servicos_ids,
    s.nome AS servico_nome_fallback,
    pr.vincular_veiculo,
    cp.veiculo_id,
    cp.desconto_extras_percentual,
    cy.id AS ciclo_id,
    cy.competencia,
    cy.creditos_totais,
    cy.creditos_usados,
    GREATEST(cy.creditos_totais - cy.creditos_usados, 0) AS creditos_restantes,
    cy.status_pagamento
  INTO v_row
  FROM public.cliente_planos cp
  JOIN public.planos_recorrentes pr ON pr.id = cp.plano_id
  LEFT JOIN public.servicos s ON s.id = pr.servico_id
  JOIN public.cliente_plano_ciclos cy
    ON cy.assinatura_id = cp.id
   AND cy.competencia = v_mes_atual
  WHERE cp.tenant_id = p_tenant
    AND cp.cliente_id = p_cliente_id
    AND cp.status = 'ativo'
    AND (
      pr.vincular_veiculo = false
      OR cp.veiculo_id IS NULL
      OR (p_veiculo_id IS NOT NULL AND cp.veiculo_id = p_veiculo_id)
    )
    AND cy.creditos_usados < cy.creditos_totais
  ORDER BY
    CASE WHEN p_veiculo_id IS NOT NULL AND cp.veiculo_id = p_veiculo_id THEN 0 ELSE 1 END,
    cy.status_pagamento ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('possui_credito', false);
  END IF;

  v_servs_ids := CASE
    WHEN COALESCE(array_length(v_row.servicos_ids, 1), 0) > 0 THEN v_row.servicos_ids
    WHEN v_row.servico_id IS NOT NULL THEN ARRAY[v_row.servico_id]
    ELSE ARRAY[]::uuid[]
  END;

  SELECT
    COALESCE(jsonb_agg(s2.nome ORDER BY s2.nome), '[]'::jsonb),
    string_agg(s2.nome, ' + ' ORDER BY s2.nome)
  INTO v_servs_nomes, v_serv_resumo
  FROM public.servicos s2
  WHERE s2.id = ANY(v_servs_ids);

  RETURN jsonb_build_object(
    'possui_credito', true,
    'assinatura_id', v_row.assinatura_id,
    'ciclo_id', v_row.ciclo_id,
    'plano_nome', v_row.plano_nome,
    'servico_id', v_row.servico_id,
    'servicos_ids', to_jsonb(v_servs_ids),
    'servicos_nomes', v_servs_nomes,
    'servico_nome', COALESCE(v_serv_resumo, v_row.servico_nome_fallback),
    'creditos_totais', v_row.creditos_totais,
    'creditos_usados', v_row.creditos_usados,
    'creditos_restantes', v_row.creditos_restantes,
    'desconto_extras_percentual', v_row.desconto_extras_percentual,
    'status_pagamento', v_row.status_pagamento
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verificar_creditos_clube_veiculo(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verificar_creditos_clube_veiculo(UUID, UUID, UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. Nova RPC: atualizar_assinatura_clube_mensal (Editar valor/condições por cliente)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.atualizar_assinatura_clube_mensal(UUID, UUID, NUMERIC, INTEGER, NUMERIC, SMALLINT, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.atualizar_assinatura_clube_mensal(
  p_tenant UUID,
  p_assinatura_id UUID,
  p_valor_mensal NUMERIC,
  p_creditos_por_mes INTEGER DEFAULT NULL,
  p_desconto_extras NUMERIC DEFAULT NULL,
  p_dia_vencimento SMALLINT DEFAULT NULL,
  p_veiculo_id UUID DEFAULT NULL,
  p_observacoes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ass public.cliente_planos;
  v_mes_atual DATE := date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo'))::date;
  v_valor NUMERIC(10,2);
  v_creditos INTEGER;
  v_cat_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  SELECT * INTO v_ass
  FROM public.cliente_planos
  WHERE id = p_assinatura_id AND tenant_id = p_tenant
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assinatura não encontrada.';
  END IF;

  v_valor := ROUND(COALESCE(p_valor_mensal, v_ass.valor_mensal), 2);
  IF v_valor <= 0 THEN
    RAISE EXCEPTION 'Informe um valor mensal maior que zero.';
  END IF;

  v_creditos := GREATEST(1, COALESCE(p_creditos_por_mes, v_ass.creditos_por_mes));

  v_cat_id := v_ass.categoria_id;
  IF p_veiculo_id IS NOT NULL THEN
    SELECT COALESCE(v.categoria_id, v_ass.categoria_id) INTO v_cat_id
    FROM public.veiculos v
    WHERE v.id = p_veiculo_id AND v.tenant_id = p_tenant;
  END IF;

  UPDATE public.cliente_planos
  SET valor_mensal = v_valor,
      creditos_por_mes = v_creditos,
      desconto_extras_percentual = LEAST(GREATEST(COALESCE(p_desconto_extras, desconto_extras_percentual), 0), 50),
      dia_vencimento = LEAST(GREATEST(COALESCE(p_dia_vencimento, dia_vencimento), 1), 28),
      veiculo_id = COALESCE(p_veiculo_id, veiculo_id),
      categoria_id = v_cat_id,
      observacoes = p_observacoes,
      updated_at = now()
  WHERE id = v_ass.id
  RETURNING * INTO v_ass;

  -- Atualiza valor dos ciclos pendentes atuais/futuros e total de créditos do mês atual (sem ficar menor que usados)
  UPDATE public.cliente_plano_ciclos
  SET valor_ciclo = CASE WHEN status_pagamento = 'pendente' THEN v_valor ELSE valor_ciclo END,
      creditos_totais = GREATEST(creditos_usados, v_creditos),
      updated_at = now()
  WHERE assinatura_id = v_ass.id
    AND competencia >= v_mes_atual;

  RETURN jsonb_build_object(
    'sucesso', true,
    'assinatura_id', v_ass.id,
    'valor_mensal', v_ass.valor_mensal,
    'creditos_por_mes', v_ass.creditos_por_mes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.atualizar_assinatura_clube_mensal(UUID, UUID, NUMERIC, INTEGER, NUMERIC, SMALLINT, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atualizar_assinatura_clube_mensal(UUID, UUID, NUMERIC, INTEGER, NUMERIC, SMALLINT, UUID, TEXT) TO authenticated;

COMMIT;
