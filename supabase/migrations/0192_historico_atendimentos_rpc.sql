-- ==============================================================================
-- MIGRAÇÃO 0192: HISTÓRICO COMPLETO DE ATENDIMENTOS REALIZADOS (BUSCA GLOBAL)
-- ==============================================================================
-- Permite pesquisar em todo o histórico de atendimentos concluídos por nome do
-- cliente, placa do veículo (com ou sem hífen), modelo, nº da OS, serviço ou
-- observação — exibindo dados completos para conferência, pós-venda e garantia.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_execucoes_tenant_status_finalizado
  ON public.execucoes (tenant_id, status, finalizado_em DESC NULLS LAST);

DROP FUNCTION IF EXISTS public.listar_historico_atendimentos(UUID, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.listar_historico_atendimentos(
  p_tenant UUID,
  p_busca TEXT DEFAULT NULL,
  p_inicio DATE DEFAULT NULL,
  p_fim DATE DEFAULT NULL,
  p_status_pagamento TEXT DEFAULT 'todos',
  p_limit INTEGER DEFAULT 30,
  p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pode_ver_valor BOOLEAN := false;
  v_busca TEXT := NULLIF(TRIM(COALESCE(p_busca, '')), '');
  v_busca_placa TEXT;
  v_busca_digitos TEXT;
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 30), 1), 100);
  v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
  v_status_pag TEXT := LOWER(COALESCE(NULLIF(TRIM(p_status_pagamento), ''), 'todos'));
  v_itens JSONB := '[]'::jsonb;
  v_total INTEGER := 0;
  v_valor_total NUMERIC := 0;
  v_com_garantia INTEGER := 0;
  v_sem_avaliacao INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants())) THEN
    RAISE EXCEPTION 'Acesso negado a esta oficina.';
  END IF;

  v_pode_ver_valor := public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]);

  IF v_busca IS NOT NULL THEN
    v_busca_placa := UPPER(regexp_replace(v_busca, '[^A-Za-z0-9]', '', 'g'));
    v_busca_digitos := regexp_replace(v_busca, '[^0-9]', '', 'g');
  END IF;

  WITH base AS (
    SELECT
      e.id AS execucao_id,
      e.agendamento_id,
      a.numero_os,
      COALESCE(e.finalizado_em, a.inicio, e.created_at) AS data_referencia,
      a.inicio AS agendado_em,
      e.iniciado_em,
      e.finalizado_em,
      e.tempo_efetivo_minutos,
      a.origem,
      a.observacoes AS agendamento_observacoes,
      e.observacoes_saida,
      COALESCE(a.termo_risco_assinado, false) AS termo_risco_assinado,
      COALESCE(a.vistoria_dispensada, false) AS vistoria_dispensada,
      c.id AS cliente_id,
      COALESCE(c.nome, 'Cliente não informado') AS cliente_nome,
      c.telefone AS cliente_telefone,
      COALESCE(c.is_conta_parceira, false) AS is_conta_parceira,
      v.id AS veiculo_id,
      v.placa AS veiculo_placa,
      TRIM(CONCAT_WS(' ', v.marca, v.modelo)) AS veiculo_modelo,
      v.cor AS veiculo_cor,
      v.ano AS veiculo_ano,
      COALESCE(
        NULLIF(e.valor_total_final, 0),
        NULLIF(a.preco_estimado_total, 0),
        a.preco_estimado,
        0
      ) AS valor_total_raw,
      COALESCE(
        (
          SELECT array_agg(COALESCE(s.nome, ai.servico_nome, 'Serviço') ORDER BY ai.ordem)
          FROM public.agendamento_itens ai
          LEFT JOIN public.servicos s ON s.id = ai.servico_id
          WHERE ai.agendamento_id = a.id
        ),
        CASE
          WHEN s_dir.nome IS NOT NULL THEN ARRAY[s_dir.nome]
          ELSE ARRAY[]::text[]
        END
      ) AS servicos_nomes,
      COALESCE(chk.tem_checkin, false) AS tem_checkin,
      COALESCE(chk.checkin_assinado, false) AS checkin_assinado,
      COALESCE(ft.qtd_fotos, 0) AS qtd_fotos,
      COALESCE(gar.qtd_garantias, 0) AS qtd_garantias,
      COALESCE(rec.pagamento_status, 'sem_lancamento') AS pagamento_status,
      rec.formas_resumo,
      av.nota AS avaliacao_nota,
      av.status AS avaliacao_status,
      av.token_publico AS avaliacao_token
    FROM public.execucoes e
    JOIN public.agendamentos a
      ON a.id = e.agendamento_id
     AND a.tenant_id = p_tenant
    LEFT JOIN public.clientes c ON c.id = a.cliente_id
    LEFT JOIN public.veiculos v ON v.id = a.veiculo_id
    LEFT JOIN public.servicos s_dir ON s_dir.id = a.servico_id
    LEFT JOIN LATERAL (
      SELECT
        true AS tem_checkin,
        BOOL_OR(ch.assinado_em IS NOT NULL) AS checkin_assinado
      FROM public.checkins ch
      WHERE ch.agendamento_id = a.id
        AND ch.tenant_id = p_tenant
      GROUP BY ch.agendamento_id
    ) chk ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::integer AS qtd_fotos
      FROM public.execucao_fotos ef
      WHERE ef.execucao_id = e.id
        AND ef.tenant_id = p_tenant
        AND ef.expirado_em IS NULL
    ) ft ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::integer AS qtd_garantias
      FROM public.certificados_garantia cg
      WHERE cg.agendamento_id = a.id
        AND cg.tenant_id = p_tenant
    ) gar ON true
    LEFT JOIN LATERAL (
      SELECT
        CASE
          WHEN COUNT(*) = 0 THEN 'sem_lancamento'
          WHEN COUNT(*) FILTER (WHERE r.status = 'previsto') = 0
               AND COUNT(*) FILTER (WHERE r.status = 'recebido') > 0 THEN 'pago'
          WHEN COUNT(*) FILTER (WHERE r.status = 'recebido') > 0
               AND COUNT(*) FILTER (WHERE r.status = 'previsto') > 0 THEN 'parcial'
          WHEN COUNT(*) FILTER (WHERE r.status = 'previsto') > 0 THEN 'em_aberto'
          ELSE 'sem_lancamento'
        END AS pagamento_status,
        string_agg(DISTINCT fp.nome, ', ') AS formas_resumo
      FROM public.recebimentos r
      LEFT JOIN public.tenant_formas_pagamento fp ON fp.id = r.forma_id
      WHERE r.tenant_id = p_tenant
        AND r.status IN ('previsto', 'recebido')
        AND (r.execucao_id = e.id OR r.agendamento_id = a.id)
    ) rec ON true
    LEFT JOIN LATERAL (
      SELECT acli.nota, acli.status, acli.token_publico
      FROM public.avaliacoes_clientes acli
      WHERE acli.execucao_id = e.id
        AND acli.tenant_id = p_tenant
      LIMIT 1
    ) av ON true
    WHERE e.tenant_id = p_tenant
      AND e.status = 'finalizado'
      AND (
        p_inicio IS NULL
        OR (COALESCE(e.finalizado_em, a.inicio, e.created_at) AT TIME ZONE 'America/Sao_Paulo')::date >= p_inicio
      )
      AND (
        p_fim IS NULL
        OR (COALESCE(e.finalizado_em, a.inicio, e.created_at) AT TIME ZONE 'America/Sao_Paulo')::date <= p_fim
      )
  ),
  filtrado AS (
    SELECT *
    FROM base b
    WHERE (
      v_status_pag = 'todos'
      OR (v_status_pag = 'pago' AND b.pagamento_status = 'pago')
      OR (v_status_pag = 'em_aberto' AND b.pagamento_status IN ('em_aberto', 'parcial'))
      OR (v_status_pag = 'sem_avaliacao' AND b.avaliacao_nota IS NULL)
    )
    AND (
      v_busca IS NULL
      OR b.cliente_nome ILIKE '%' || v_busca || '%'
      OR b.veiculo_modelo ILIKE '%' || v_busca || '%'
      OR COALESCE(b.veiculo_cor, '') ILIKE '%' || v_busca || '%'
      OR COALESCE(b.agendamento_observacoes, '') ILIKE '%' || v_busca || '%'
      OR COALESCE(b.observacoes_saida, '') ILIKE '%' || v_busca || '%'
      OR array_to_string(b.servicos_nomes, ' ') ILIKE '%' || v_busca || '%'
      OR (
        v_busca_placa <> ''
        AND regexp_replace(UPPER(COALESCE(b.veiculo_placa, '')), '[^A-Za-z0-9]', '', 'g') ILIKE '%' || v_busca_placa || '%'
      )
      OR (
        v_busca_digitos <> ''
        AND (
          b.numero_os::text = v_busca_digitos
          OR LPAD(COALESCE(b.numero_os, 0)::text, 4, '0') ILIKE '%' || v_busca_digitos || '%'
          OR (
            length(v_busca_digitos) >= 4
            AND regexp_replace(COALESCE(b.cliente_telefone, ''), '[^0-9]', '', 'g') ILIKE '%' || v_busca_digitos || '%'
          )
        )
      )
    )
  ),
  resumo_cte AS (
    SELECT
      COUNT(*)::integer AS total_encontrados,
      ROUND(COALESCE(SUM(valor_total_raw), 0), 2) AS valor_total_encontrado,
      COUNT(*) FILTER (WHERE qtd_garantias > 0)::integer AS com_garantia,
      COUNT(*) FILTER (WHERE avaliacao_nota IS NULL)::integer AS sem_avaliacao
    FROM filtrado
  ),
  paginado AS (
    SELECT *
    FROM filtrado
    ORDER BY data_referencia DESC, numero_os DESC NULLS LAST
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    r.total_encontrados,
    r.valor_total_encontrado,
    r.com_garantia,
    r.sem_avaliacao,
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'execucao_id', p.execucao_id,
            'agendamento_id', p.agendamento_id,
            'numero_os', p.numero_os,
            'data_referencia', p.data_referencia,
            'agendado_em', p.agendado_em,
            'iniciado_em', p.iniciado_em,
            'finalizado_em', p.finalizado_em,
            'tempo_efetivo_minutos', p.tempo_efetivo_minutos,
            'origem', p.origem,
            'agendamento_observacoes', p.agendamento_observacoes,
            'observacoes_saida', p.observacoes_saida,
            'termo_risco_assinado', p.termo_risco_assinado,
            'vistoria_dispensada', p.vistoria_dispensada,
            'cliente_id', p.cliente_id,
            'cliente_nome', p.cliente_nome,
            'cliente_telefone', p.cliente_telefone,
            'is_conta_parceira', p.is_conta_parceira,
            'veiculo_id', p.veiculo_id,
            'veiculo_placa', p.veiculo_placa,
            'veiculo_modelo', NULLIF(p.veiculo_modelo, ''),
            'veiculo_cor', p.veiculo_cor,
            'veiculo_ano', p.veiculo_ano,
            'valor_total', CASE WHEN v_pode_ver_valor THEN ROUND(p.valor_total_raw, 2) ELSE NULL END,
            'servicos', COALESCE(to_jsonb(p.servicos_nomes), '[]'::jsonb),
            'tem_checkin', p.tem_checkin,
            'checkin_assinado', p.checkin_assinado,
            'qtd_fotos', p.qtd_fotos,
            'qtd_garantias', p.qtd_garantias,
            'pagamento_status', p.pagamento_status,
            'formas_resumo', p.formas_resumo,
            'avaliacao_nota', p.avaliacao_nota,
            'avaliacao_status', p.avaliacao_status,
            'avaliacao_token', p.avaliacao_token
          )
          ORDER BY p.data_referencia DESC, p.numero_os DESC NULLS LAST
        )
        FROM paginado p
      ),
      '[]'::jsonb
    )
  INTO v_total, v_valor_total, v_com_garantia, v_sem_avaliacao, v_itens
  FROM resumo_cte r;

  RETURN jsonb_build_object(
    'resumo', jsonb_build_object(
      'total_encontrados', COALESCE(v_total, 0),
      'valor_total_encontrado', CASE WHEN v_pode_ver_valor THEN COALESCE(v_valor_total, 0) ELSE NULL END,
      'com_garantia', COALESCE(v_com_garantia, 0),
      'sem_avaliacao', COALESCE(v_sem_avaliacao, 0)
    ),
    'itens', COALESCE(v_itens, '[]'::jsonb),
    'tem_mais', (v_offset + v_limit) < COALESCE(v_total, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.listar_historico_atendimentos(UUID, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_historico_atendimentos(UUID, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER) TO authenticated;

COMMIT;
