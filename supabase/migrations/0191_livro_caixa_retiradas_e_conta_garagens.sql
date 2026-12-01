-- ==============================================================================
-- MIGRAÇÃO 0191: LIVRO CAIXA & RETIRADAS PESSOAIS + CONTA CORRENTE DE GARAGENS
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. LIVRO CAIXA & RETIRADAS PESSOAIS (SEM DISTORCER O DRE / CUSTO-HORA)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.movimentacoes_caixa (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('saida_oficina', 'retirada_pessoal', 'entrada_extra')),
  categoria TEXT NOT NULL,
  descricao TEXT NOT NULL,
  valor NUMERIC(10,2) NOT NULL CHECK (valor > 0),
  data_movimentacao DATE NOT NULL DEFAULT CURRENT_DATE,
  forma_pagamento TEXT NOT NULL DEFAULT 'pix',
  observacao TEXT,
  criado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mov_caixa_tenant_data
  ON public.movimentacoes_caixa (tenant_id, data_movimentacao DESC, created_at DESC);

ALTER TABLE public.movimentacoes_caixa ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Donos e gerentes gerenciam movimentacoes caixa" ON public.movimentacoes_caixa;
CREATE POLICY "Donos e gerentes gerenciam movimentacoes caixa"
  ON public.movimentacoes_caixa
  FOR ALL
  TO authenticated
  USING (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]))
  WITH CHECK (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]));

-- ------------------------------------------------------------------------------
-- 2. CONTA CORRENTE DE GARAGENS / CLIENTES PARCEIROS
-- ------------------------------------------------------------------------------
ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS is_conta_parceira BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.conta_parceira_acertos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  periodo_inicio DATE NOT NULL,
  periodo_fim DATE NOT NULL,
  qtd_os INTEGER NOT NULL DEFAULT 0,
  valor_bruto_total NUMERIC(10,2) NOT NULL DEFAULT 0,
  valor_taxa_total NUMERIC(10,2) NOT NULL DEFAULT 0,
  valor_liquido_total NUMERIC(10,2) NOT NULL DEFAULT 0,
  forma_id UUID REFERENCES public.tenant_formas_pagamento(id) ON DELETE SET NULL,
  forma_nome TEXT,
  data_acerto DATE NOT NULL DEFAULT CURRENT_DATE,
  observacao TEXT,
  recebimentos_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  criado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conta_parceira_acertos_tenant_cli
  ON public.conta_parceira_acertos (tenant_id, cliente_id, data_acerto DESC);

ALTER TABLE public.conta_parceira_acertos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Donos e gerentes leem acertos conta parceira" ON public.conta_parceira_acertos;
CREATE POLICY "Donos e gerentes leem acertos conta parceira"
  ON public.conta_parceira_acertos
  FOR SELECT
  TO authenticated
  USING (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]));

-- ------------------------------------------------------------------------------
-- 3. RPC: resumo_caixa_geral (Para Onde Foi Seu Dinheiro)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.resumo_caixa_geral(UUID, DATE, DATE);
CREATE OR REPLACE FUNCTION public.resumo_caixa_geral(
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
  v_entradas_servicos NUMERIC := 0;
  v_entradas_extras NUMERIC := 0;
  v_despesas_fixas_pagas NUMERIC := 0;
  v_saidas_oficina NUMERIC := 0;
  v_retiradas_pessoais NUMERIC := 0;
  v_reserva_garagens NUMERIC := 0;
  v_por_categoria JSONB := '[]'::jsonb;
  v_movimentacoes JSONB := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado. Apenas donos e gerentes podem acessar o Livro Caixa.';
  END IF;

  -- Entradas efetivamente recebidas de serviços/atendimentos no período
  SELECT COALESCE(SUM(COALESCE(r.valor_liquido, r.valor_bruto, 0)), 0)
  INTO v_entradas_servicos
  FROM public.recebimentos r
  WHERE r.tenant_id = p_tenant
    AND r.status = 'recebido'
    AND COALESCE(r.recebido_em::date, r.previsto_para) >= p_inicio
    AND COALESCE(r.recebido_em::date, r.previsto_para) <= p_fim;

  -- Entradas extras, saídas avulsas da oficina e retiradas pessoais no período
  SELECT
    COALESCE(SUM(valor) FILTER (WHERE tipo = 'entrada_extra'), 0),
    COALESCE(SUM(valor) FILTER (WHERE tipo = 'saida_oficina'), 0),
    COALESCE(SUM(valor) FILTER (WHERE tipo = 'retirada_pessoal'), 0)
  INTO v_entradas_extras, v_saidas_oficina, v_retiradas_pessoais
  FROM public.movimentacoes_caixa
  WHERE tenant_id = p_tenant
    AND data_movimentacao >= p_inicio
    AND data_movimentacao <= p_fim;

  -- Despesas fixas efetivamente pagas no período (se a tabela existir)
  IF to_regclass('public.despesa_fixa_pagamentos') IS NOT NULL THEN
    EXECUTE $q$
      SELECT COALESCE(SUM(valor_pago), 0)
      FROM public.despesa_fixa_pagamentos
      WHERE tenant_id = $1
        AND pago_em::date >= $2
        AND pago_em::date <= $3
    $q$ INTO v_despesas_fixas_pagas USING p_tenant, p_inicio, p_fim;
  END IF;

  -- Reserva total acumulada em aberto com garagens / contas parceiras (independente do mês)
  SELECT COALESCE(SUM(r.valor_bruto), 0)
  INTO v_reserva_garagens
  FROM public.recebimentos r
  JOIN public.clientes c ON c.id = r.cliente_id
  WHERE r.tenant_id = p_tenant
    AND r.status = 'previsto'
    AND c.is_conta_parceira = true;

  -- Agrupamento de saídas por tipo e categoria (para gráfico "Para Onde Foi")
  SELECT COALESCE(jsonb_agg(cat_row ORDER BY cat_row->>'tipo', (cat_row->>'total')::numeric DESC), '[]'::jsonb)
  INTO v_por_categoria
  FROM (
    SELECT jsonb_build_object(
      'tipo', tipo,
      'categoria', categoria,
      'total', ROUND(SUM(valor), 2),
      'qtd', COUNT(*)
    ) AS cat_row
    FROM public.movimentacoes_caixa
    WHERE tenant_id = p_tenant
      AND tipo IN ('saida_oficina', 'retirada_pessoal')
      AND data_movimentacao >= p_inicio
      AND data_movimentacao <= p_fim
    GROUP BY tipo, categoria
  ) sub;

  -- Lista das movimentações do período
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'tipo', m.tipo,
        'categoria', m.categoria,
        'descricao', m.descricao,
        'valor', m.valor,
        'data_movimentacao', m.data_movimentacao,
        'forma_pagamento', m.forma_pagamento,
        'observacao', m.observacao,
        'created_at', m.created_at
      )
      ORDER BY m.data_movimentacao DESC, m.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_movimentacoes
  FROM public.movimentacoes_caixa m
  WHERE m.tenant_id = p_tenant
    AND m.data_movimentacao >= p_inicio
    AND m.data_movimentacao <= p_fim;

  RETURN jsonb_build_object(
    'periodo', jsonb_build_object('inicio', p_inicio, 'fim', p_fim),
    'resumo', jsonb_build_object(
      'entradas_servicos', ROUND(v_entradas_servicos, 2),
      'entradas_extras', ROUND(v_entradas_extras, 2),
      'total_entradas', ROUND(v_entradas_servicos + v_entradas_extras, 2),
      'despesas_fixas_pagas', ROUND(v_despesas_fixas_pagas, 2),
      'saidas_oficina_avulsas', ROUND(v_saidas_oficina, 2),
      'total_saidas_oficina', ROUND(v_despesas_fixas_pagas + v_saidas_oficina, 2),
      'lucro_caixa_estetica', ROUND((v_entradas_servicos + v_entradas_extras) - (v_despesas_fixas_pagas + v_saidas_oficina), 2),
      'retiradas_pessoais', ROUND(v_retiradas_pessoais, 2),
      'saldo_livre_caixa', ROUND((v_entradas_servicos + v_entradas_extras) - (v_despesas_fixas_pagas + v_saidas_oficina) - v_retiradas_pessoais, 2),
      'reserva_garagens_em_aberto', ROUND(v_reserva_garagens, 2)
    ),
    'por_categoria', v_por_categoria,
    'movimentacoes', v_movimentacoes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resumo_caixa_geral(UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resumo_caixa_geral(UUID, DATE, DATE) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. RPC: listar_contas_parceiras (Resumo de Garagens & Parceiros)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.listar_contas_parceiras(UUID);
CREATE OR REPLACE FUNCTION public.listar_contas_parceiras(p_tenant UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lista JSONB := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'cliente_id', c.id,
        'cliente_nome', c.nome,
        'cliente_telefone', c.telefone,
        'cliente_documento', c.documento,
        'is_conta_parceira', c.is_conta_parceira,
        'saldo_em_aberto', ROUND(COALESCE(rec.saldo_em_aberto, 0), 2),
        'qtd_em_aberto', COALESCE(rec.qtd_em_aberto, 0),
        'total_acertado', ROUND(COALESCE(rec.total_acertado, 0), 2),
        'primeiro_em_aberto', rec.primeiro_em_aberto,
        'ultimo_em_aberto', rec.ultimo_em_aberto
      )
      ORDER BY COALESCE(rec.saldo_em_aberto, 0) DESC, c.nome ASC
    ),
    '[]'::jsonb
  )
  INTO v_lista
  FROM public.clientes c
  LEFT JOIN LATERAL (
    SELECT
      SUM(r.valor_bruto) FILTER (WHERE r.status = 'previsto') AS saldo_em_aberto,
      COUNT(*) FILTER (WHERE r.status = 'previsto') AS qtd_em_aberto,
      SUM(COALESCE(r.valor_liquido, r.valor_bruto)) FILTER (WHERE r.status = 'recebido') AS total_acertado,
      MIN(COALESCE(e.finalizado_em::date, a.inicio::date, r.previsto_para)) FILTER (WHERE r.status = 'previsto') AS primeiro_em_aberto,
      MAX(COALESCE(e.finalizado_em::date, a.inicio::date, r.previsto_para)) FILTER (WHERE r.status = 'previsto') AS ultimo_em_aberto
    FROM public.recebimentos r
    LEFT JOIN public.execucoes e ON e.id = r.execucao_id
    LEFT JOIN public.agendamentos a ON a.id = COALESCE(r.agendamento_id, e.agendamento_id)
    WHERE r.tenant_id = p_tenant
      AND r.cliente_id = c.id
      AND r.status IN ('previsto', 'recebido')
  ) rec ON true
  WHERE c.tenant_id = p_tenant
    AND c.ativo = true
    AND (c.is_conta_parceira = true OR COALESCE(rec.qtd_em_aberto, 0) > 0);

  RETURN v_lista;
END;
$$;

REVOKE ALL ON FUNCTION public.listar_contas_parceiras(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_contas_parceiras(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. RPC: obter_extrato_conta_parceira (Extrato por período + somatória + dados p/ PDF)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.obter_extrato_conta_parceira(UUID, UUID, DATE, DATE, BOOLEAN);
CREATE OR REPLACE FUNCTION public.obter_extrato_conta_parceira(
  p_tenant UUID,
  p_cliente_id UUID,
  p_inicio DATE,
  p_fim DATE,
  p_apenas_em_aberto BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant public.tenants;
  v_cliente public.clientes;
  v_itens JSONB := '[]'::jsonb;
  v_acertos JSONB := '[]'::jsonb;
  v_totais JSONB := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant;
  SELECT * INTO v_cliente FROM public.clientes WHERE id = p_cliente_id AND tenant_id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente parceiro não encontrado.';
  END IF;

  WITH base AS (
    SELECT
      r.id AS recebimento_id,
      r.execucao_id,
      COALESCE(r.agendamento_id, e.agendamento_id) AS agendamento_id,
      a.numero_os,
      COALESCE(e.finalizado_em::date, a.inicio::date, r.previsto_para) AS data_servico,
      TRIM(CONCAT_WS(' ', v.marca, v.modelo)) AS veiculo_modelo,
      v.placa AS veiculo_placa,
      v.cor AS veiculo_cor,
      r.valor_bruto,
      r.valor_taxa,
      r.valor_liquido,
      r.status,
      r.previsto_para,
      r.recebido_em,
      r.observacao,
      fp.nome AS forma_nome,
      COALESCE(
        (
          SELECT string_agg(COALESCE(s.nome, ai.servico_nome, 'Serviço'), ' + ' ORDER BY ai.ordem)
          FROM public.agendamento_itens ai
          LEFT JOIN public.servicos s ON s.id = ai.servico_id
          WHERE ai.agendamento_id = COALESCE(r.agendamento_id, e.agendamento_id)
        ),
        r.observacao,
        'Serviço de Estética'
      ) AS servicos_resumo
    FROM public.recebimentos r
    LEFT JOIN public.execucoes e ON e.id = r.execucao_id
    LEFT JOIN public.agendamentos a ON a.id = COALESCE(r.agendamento_id, e.agendamento_id)
    LEFT JOIN public.veiculos v ON v.id = a.veiculo_id
    LEFT JOIN public.tenant_formas_pagamento fp ON fp.id = r.forma_id
    WHERE r.tenant_id = p_tenant
      AND r.cliente_id = p_cliente_id
      AND r.status IN ('previsto', 'recebido')
      AND (NOT p_apenas_em_aberto OR r.status = 'previsto')
      AND COALESCE(e.finalizado_em::date, a.inicio::date, r.previsto_para) >= p_inicio
      AND COALESCE(e.finalizado_em::date, a.inicio::date, r.previsto_para) <= p_fim
  )
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'recebimento_id', b.recebimento_id,
          'execucao_id', b.execucao_id,
          'agendamento_id', b.agendamento_id,
          'numero_os', b.numero_os,
          'data_servico', b.data_servico,
          'veiculo_modelo', NULLIF(b.veiculo_modelo, ''),
          'veiculo_placa', b.veiculo_placa,
          'veiculo_cor', b.veiculo_cor,
          'servicos_resumo', b.servicos_resumo,
          'valor_bruto', b.valor_bruto,
          'valor_taxa', b.valor_taxa,
          'valor_liquido', b.valor_liquido,
          'status', b.status,
          'forma_nome', b.forma_nome,
          'recebido_em', b.recebido_em,
          'observacao', b.observacao
        )
        ORDER BY b.data_servico ASC, b.numero_os ASC NULLS LAST
      ),
      '[]'::jsonb
    ),
    jsonb_build_object(
      'qtd_total', COUNT(*),
      'valor_total', ROUND(COALESCE(SUM(b.valor_bruto), 0), 2),
      'qtd_em_aberto', COUNT(*) FILTER (WHERE b.status = 'previsto'),
      'valor_em_aberto', ROUND(COALESCE(SUM(b.valor_bruto) FILTER (WHERE b.status = 'previsto'), 0), 2),
      'qtd_recebido', COUNT(*) FILTER (WHERE b.status = 'recebido'),
      'valor_recebido', ROUND(COALESCE(SUM(b.valor_bruto) FILTER (WHERE b.status = 'recebido'), 0), 2)
    )
  INTO v_itens, v_totais
  FROM base b;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', ac.id,
        'periodo_inicio', ac.periodo_inicio,
        'periodo_fim', ac.periodo_fim,
        'qtd_os', ac.qtd_os,
        'valor_bruto_total', ac.valor_bruto_total,
        'valor_taxa_total', ac.valor_taxa_total,
        'valor_liquido_total', ac.valor_liquido_total,
        'forma_nome', ac.forma_nome,
        'data_acerto', ac.data_acerto,
        'observacao', ac.observacao,
        'created_at', ac.created_at
      )
      ORDER BY ac.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_acertos
  FROM public.conta_parceira_acertos ac
  WHERE ac.tenant_id = p_tenant
    AND ac.cliente_id = p_cliente_id
  LIMIT 15;

  RETURN jsonb_build_object(
    'periodo', jsonb_build_object('inicio', p_inicio, 'fim', p_fim),
    'oficina', jsonb_build_object(
      'nome', v_tenant.nome,
      'razao_social', v_tenant.razao_social,
      'documento', v_tenant.documento,
      'documento_tipo', v_tenant.documento_tipo,
      'telefone', v_tenant.telefone,
      'cidade', v_tenant.cidade,
      'uf', v_tenant.uf,
      'logo_url', v_tenant.logo_url,
      'logo_path', v_tenant.logo_path,
      'pix_chave', v_tenant.pix_chave,
      'pdf_cor_primaria', v_tenant.pdf_cor_primaria
    ),
    'cliente', jsonb_build_object(
      'id', v_cliente.id,
      'nome', v_cliente.nome,
      'telefone', v_cliente.telefone,
      'documento', v_cliente.documento,
      'is_conta_parceira', v_cliente.is_conta_parceira
    ),
    'totais', v_totais,
    'itens', v_itens,
    'acertos', v_acertos
  );
END;
$$;

REVOKE ALL ON FUNCTION public.obter_extrato_conta_parceira(UUID, UUID, DATE, DATE, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_extrato_conta_parceira(UUID, UUID, DATE, DATE, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. RPC: baixar_periodo_conta_parceira (Baixa em lote de todas as OS do período)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.baixar_periodo_conta_parceira(UUID, UUID, DATE, DATE, UUID, DATE, NUMERIC, TEXT);
CREATE OR REPLACE FUNCTION public.baixar_periodo_conta_parceira(
  p_tenant UUID,
  p_cliente_id UUID,
  p_inicio DATE,
  p_fim DATE,
  p_forma_id UUID,
  p_data_pagamento DATE DEFAULT CURRENT_DATE,
  p_taxa_percentual NUMERIC DEFAULT 0,
  p_observacao TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_forma_nome TEXT;
  v_ids UUID[];
  v_qtd INTEGER := 0;
  v_bruto NUMERIC := 0;
  v_taxa NUMERIC := 0;
  v_liquido NUMERIC := 0;
  v_taxa_pct NUMERIC := LEAST(GREATEST(COALESCE(p_taxa_percentual, 0), 0), 50);
  v_acerto_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado. Apenas donos e gerentes podem dar baixa em lote.';
  END IF;

  SELECT nome INTO v_forma_nome
  FROM public.tenant_formas_pagamento
  WHERE id = p_forma_id AND tenant_id = p_tenant;

  IF v_forma_nome IS NULL THEN
    RAISE EXCEPTION 'Forma de pagamento inválida para esta oficina.';
  END IF;

  SELECT
    array_agg(r.id),
    COUNT(*)::integer,
    COALESCE(SUM(r.valor_bruto), 0)
  INTO v_ids, v_qtd, v_bruto
  FROM public.recebimentos r
  LEFT JOIN public.execucoes e ON e.id = r.execucao_id
  LEFT JOIN public.agendamentos a ON a.id = COALESCE(r.agendamento_id, e.agendamento_id)
  WHERE r.tenant_id = p_tenant
    AND r.cliente_id = p_cliente_id
    AND r.status = 'previsto'
    AND COALESCE(e.finalizado_em::date, a.inicio::date, r.previsto_para) >= p_inicio
    AND COALESCE(e.finalizado_em::date, a.inicio::date, r.previsto_para) <= p_fim;

  IF v_qtd = 0 OR v_ids IS NULL THEN
    RAISE EXCEPTION 'Nenhum lançamento em aberto encontrado para este cliente no período selecionado.';
  END IF;

  -- Atualiza todos os recebimentos do período em lote (com taxa proporcional se cartão)
  UPDATE public.recebimentos r
  SET
    status = 'recebido',
    forma_id = p_forma_id,
    recebido_em = (COALESCE(p_data_pagamento, CURRENT_DATE)::timestamp AT TIME ZONE 'America/Sao_Paulo'),
    taxa_percentual_snapshot = v_taxa_pct,
    taxa_fixa_snapshot = 0,
    valor_taxa = ROUND((r.valor_bruto * v_taxa_pct) / 100.0, 2),
    valor_liquido = ROUND(r.valor_bruto - ROUND((r.valor_bruto * v_taxa_pct) / 100.0, 2), 2),
    taxa_estimada = false,
    observacao = CASE
      WHEN NULLIF(TRIM(COALESCE(p_observacao, '')), '') IS NOT NULL THEN
        TRIM(COALESCE(r.observacao || ' | ', '') || 'Acerto período: ' || TRIM(p_observacao))
      ELSE r.observacao
    END,
    updated_at = now()
  WHERE r.id = ANY(v_ids);

  SELECT
    ROUND(COALESCE(SUM(valor_taxa), 0), 2),
    ROUND(COALESCE(SUM(valor_liquido), 0), 2)
  INTO v_taxa, v_liquido
  FROM public.recebimentos
  WHERE id = ANY(v_ids);

  INSERT INTO public.conta_parceira_acertos (
    tenant_id,
    cliente_id,
    periodo_inicio,
    periodo_fim,
    qtd_os,
    valor_bruto_total,
    valor_taxa_total,
    valor_liquido_total,
    forma_id,
    forma_nome,
    data_acerto,
    observacao,
    recebimentos_ids,
    criado_por
  )
  VALUES (
    p_tenant,
    p_cliente_id,
    p_inicio,
    p_fim,
    v_qtd,
    ROUND(v_bruto, 2),
    v_taxa,
    v_liquido,
    p_forma_id,
    v_forma_nome,
    COALESCE(p_data_pagamento, CURRENT_DATE),
    NULLIF(TRIM(COALESCE(p_observacao, '')), ''),
    v_ids,
    auth.uid()
  )
  RETURNING id INTO v_acerto_id;

  RETURN jsonb_build_object(
    'sucesso', true,
    'acerto_id', v_acerto_id,
    'qtd_baixada', v_qtd,
    'valor_bruto_total', ROUND(v_bruto, 2),
    'valor_taxa_total', v_taxa,
    'valor_liquido_total', v_liquido,
    'forma_nome', v_forma_nome
  );
END;
$$;

REVOKE ALL ON FUNCTION public.baixar_periodo_conta_parceira(UUID, UUID, DATE, DATE, UUID, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.baixar_periodo_conta_parceira(UUID, UUID, DATE, DATE, UUID, DATE, NUMERIC, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. Verificação Anti-PGRST203: assinatura única
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_fn TEXT;
  v_count INTEGER;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'resumo_caixa_geral',
    'listar_contas_parceiras',
    'obter_extrato_conta_parceira',
    'baixar_periodo_conta_parceira'
  ] LOOP
    SELECT COUNT(*) INTO v_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = v_fn;
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'Assinatura duplicada para % (encontradas: %)', v_fn, v_count;
    END IF;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
