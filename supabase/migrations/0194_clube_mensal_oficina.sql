-- ==============================================================================
-- MIGRAÇÃO 0194: ETAPA 3 — CLUBE MENSAL DA OFICINA (RECORRÊNCIA + CRÉDITOS + DRE)
-- ==============================================================================
-- Planos recorrentes (mensal, trimestral, semestral) vinculados ao veículo,
-- com abatimento automático de créditos no box e integração 100% real ao motor
-- financeiro (PIX, Dinheiro, Débito e Crédito à vista/parcelado com maquininha,
-- bandeira e taxas_cartao gravadas em public.recebimentos para o DRE).

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. PLANOS RECORRENTES DA OFICINA
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.planos_recorrentes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  descricao TEXT,
  servico_id UUID REFERENCES public.servicos(id) ON DELETE SET NULL,
  creditos_por_mes INTEGER NOT NULL DEFAULT 2 CHECK (creditos_por_mes >= 1 AND creditos_por_mes <= 31),
  desconto_extras_percentual NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (desconto_extras_percentual >= 0 AND desconto_extras_percentual <= 50),
  periodicidade TEXT NOT NULL DEFAULT 'mensal' CHECK (periodicidade IN ('mensal', 'trimestral', 'semestral')),
  vincular_veiculo BOOLEAN NOT NULL DEFAULT true,
  publico BOOLEAN NOT NULL DEFAULT true,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_planos_recorrentes_tenant
  ON public.planos_recorrentes (tenant_id, ativo, created_at DESC);

ALTER TABLE public.planos_recorrentes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Membros leem planos recorrentes do tenant" ON public.planos_recorrentes;
CREATE POLICY "Membros leem planos recorrentes do tenant"
  ON public.planos_recorrentes FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.meus_tenants()));

DROP POLICY IF EXISTS "Donos e gerentes gerenciam planos recorrentes" ON public.planos_recorrentes;
CREATE POLICY "Donos e gerentes gerenciam planos recorrentes"
  ON public.planos_recorrentes FOR ALL TO authenticated
  USING (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]))
  WITH CHECK (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]));

-- ------------------------------------------------------------------------------
-- 2. PREÇOS DOS PLANOS POR CATEGORIA DE VEÍCULO
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.planos_recorrentes_precos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  plano_id UUID NOT NULL REFERENCES public.planos_recorrentes(id) ON DELETE CASCADE,
  categoria_id UUID NOT NULL REFERENCES public.categorias_veiculo(id) ON DELETE CASCADE,
  preco_mensal NUMERIC(10,2) NOT NULL CHECK (preco_mensal > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plano_id, categoria_id)
);

CREATE INDEX IF NOT EXISTS idx_planos_rec_precos_plano
  ON public.planos_recorrentes_precos (plano_id, categoria_id);

ALTER TABLE public.planos_recorrentes_precos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Membros leem precos de planos recorrentes" ON public.planos_recorrentes_precos;
CREATE POLICY "Membros leem precos de planos recorrentes"
  ON public.planos_recorrentes_precos FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.meus_tenants()));

DROP POLICY IF EXISTS "Donos e gerentes gerenciam precos de planos recorrentes" ON public.planos_recorrentes_precos;
CREATE POLICY "Donos e gerentes gerenciam precos de planos recorrentes"
  ON public.planos_recorrentes_precos FOR ALL TO authenticated
  USING (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]))
  WITH CHECK (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]));

-- ------------------------------------------------------------------------------
-- 3. ASSINATURAS DE CLIENTES NO CLUBE MENSAL
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cliente_planos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  plano_id UUID NOT NULL REFERENCES public.planos_recorrentes(id) ON DELETE RESTRICT,
  cliente_id UUID NOT NULL REFERENCES public.clientes(id) ON DELETE CASCADE,
  veiculo_id UUID REFERENCES public.veiculos(id) ON DELETE SET NULL,
  categoria_id UUID REFERENCES public.categorias_veiculo(id) ON DELETE SET NULL,
  valor_mensal NUMERIC(10,2) NOT NULL CHECK (valor_mensal > 0),
  periodicidade TEXT NOT NULL DEFAULT 'mensal' CHECK (periodicidade IN ('mensal', 'trimestral', 'semestral')),
  creditos_por_mes INTEGER NOT NULL DEFAULT 2 CHECK (creditos_por_mes >= 1),
  desconto_extras_percentual NUMERIC(5,2) NOT NULL DEFAULT 0,
  dia_vencimento SMALLINT NOT NULL DEFAULT 5 CHECK (dia_vencimento >= 1 AND dia_vencimento <= 28),
  status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'atrasado', 'pausado', 'cancelado')),
  inicio_em DATE NOT NULL DEFAULT CURRENT_DATE,
  proxima_cobranca_em DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '1 month')::date,
  observacoes TEXT,
  criado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cliente_planos_tenant_status
  ON public.cliente_planos (tenant_id, status, cliente_id, veiculo_id);

ALTER TABLE public.cliente_planos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Membros leem assinaturas do clube" ON public.cliente_planos;
CREATE POLICY "Membros leem assinaturas do clube"
  ON public.cliente_planos FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.meus_tenants()));

DROP POLICY IF EXISTS "Donos e gerentes gerenciam assinaturas do clube" ON public.cliente_planos;
CREATE POLICY "Donos e gerentes gerenciam assinaturas do clube"
  ON public.cliente_planos FOR ALL TO authenticated
  USING (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]))
  WITH CHECK (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]));

-- ------------------------------------------------------------------------------
-- 4. CICLOS MENSAIS DE CRÉDITOS E COBRANÇA
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cliente_plano_ciclos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  assinatura_id UUID NOT NULL REFERENCES public.cliente_planos(id) ON DELETE CASCADE,
  competencia DATE NOT NULL,
  creditos_totais INTEGER NOT NULL DEFAULT 2 CHECK (creditos_totais >= 1),
  creditos_usados INTEGER NOT NULL DEFAULT 0 CHECK (creditos_usados >= 0),
  valor_ciclo NUMERIC(10,2) NOT NULL DEFAULT 0,
  status_pagamento TEXT NOT NULL DEFAULT 'pendente' CHECK (status_pagamento IN ('pago', 'pendente', 'cortesia')),
  vencimento_em DATE NOT NULL DEFAULT CURRENT_DATE,
  pago_em TIMESTAMPTZ,
  forma_id UUID REFERENCES public.tenant_formas_pagamento(id) ON DELETE SET NULL,
  forma_nome TEXT,
  maquininha_id UUID REFERENCES public.tenant_maquininhas(id) ON DELETE SET NULL,
  bandeira_codigo TEXT,
  parcelas INTEGER NOT NULL DEFAULT 1,
  recebimentos_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assinatura_id, competencia)
);

CREATE INDEX IF NOT EXISTS idx_cliente_plano_ciclos_tenant_comp
  ON public.cliente_plano_ciclos (tenant_id, assinatura_id, competencia DESC);

ALTER TABLE public.cliente_plano_ciclos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Membros leem ciclos do clube" ON public.cliente_plano_ciclos;
CREATE POLICY "Membros leem ciclos do clube"
  ON public.cliente_plano_ciclos FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.meus_tenants()));

DROP POLICY IF EXISTS "Donos e gerentes gerenciam ciclos do clube" ON public.cliente_plano_ciclos;
CREATE POLICY "Donos e gerentes gerenciam ciclos do clube"
  ON public.cliente_plano_ciclos FOR ALL TO authenticated
  USING (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]))
  WITH CHECK (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]));

-- ------------------------------------------------------------------------------
-- 5. REGISTRO DE USO DE CRÉDITOS (AUDITORIA POR OS / EXECUÇÃO)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cliente_plano_usos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  assinatura_id UUID NOT NULL REFERENCES public.cliente_planos(id) ON DELETE CASCADE,
  ciclo_id UUID NOT NULL REFERENCES public.cliente_plano_ciclos(id) ON DELETE CASCADE,
  agendamento_id UUID REFERENCES public.agendamentos(id) ON DELETE SET NULL,
  execucao_id UUID REFERENCES public.execucoes(id) ON DELETE SET NULL,
  quantidade INTEGER NOT NULL DEFAULT 1 CHECK (quantidade >= 1),
  observacao TEXT,
  criado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cliente_plano_usos_ciclo
  ON public.cliente_plano_usos (tenant_id, ciclo_id, created_at DESC);

ALTER TABLE public.cliente_plano_usos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Membros leem usos do clube" ON public.cliente_plano_usos;
CREATE POLICY "Membros leem usos do clube"
  ON public.cliente_plano_usos FOR SELECT TO authenticated
  USING (tenant_id IN (SELECT public.meus_tenants()));

DROP POLICY IF EXISTS "Membros registram usos do clube" ON public.cliente_plano_usos;
CREATE POLICY "Membros registram usos do clube"
  ON public.cliente_plano_usos FOR INSERT TO authenticated
  WITH CHECK (tenant_id IN (SELECT public.meus_tenants()));

-- ------------------------------------------------------------------------------
-- 6. RPC: obter_painel_clube_mensal (Painel completo em 1 round-trip)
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
        'servico_nome', s.nome,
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
        'servico_nome', s.nome,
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
-- 7. RPC: contratar_ou_renovar_clube_mensal (Suporta PIX, Dinheiro, Débito e Crédito Parcelado com Taxas no DRE)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.contratar_ou_renovar_clube_mensal(UUID, UUID, UUID, UUID, UUID, UUID, NUMERIC, TEXT, SMALLINT, UUID, UUID, TEXT, INTEGER, BOOLEAN, DATE, TEXT);

CREATE OR REPLACE FUNCTION public.contratar_ou_renovar_clube_mensal(
  p_tenant UUID,
  p_assinatura_id UUID DEFAULT NULL,
  p_plano_id UUID DEFAULT NULL,
  p_cliente_id UUID DEFAULT NULL,
  p_veiculo_id UUID DEFAULT NULL,
  p_categoria_id UUID DEFAULT NULL,
  p_valor_mensal NUMERIC DEFAULT NULL,
  p_periodicidade TEXT DEFAULT 'mensal',
  p_dia_vencimento SMALLINT DEFAULT 5,
  p_forma_id UUID DEFAULT NULL,
  p_maquininha_id UUID DEFAULT NULL,
  p_bandeira_codigo TEXT DEFAULT NULL,
  p_parcelas INTEGER DEFAULT 1,
  p_ja_pago BOOLEAN DEFAULT true,
  p_data_inicio DATE DEFAULT CURRENT_DATE,
  p_observacoes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plano public.planos_recorrentes;
  v_assinatura public.cliente_planos;
  v_forma public.tenant_formas_pagamento;
  v_meses INTEGER := 1;
  v_valor_mensal NUMERIC(10,2);
  v_valor_total_pacote NUMERIC(10,2);
  v_parcelas INTEGER := GREATEST(COALESCE(p_parcelas, 1), 1);
  v_taxa_pct NUMERIC := 0;
  v_taxa_fixa NUMERIC := 0;
  v_taxa_encontrada BOOLEAN := false;
  v_tipo_taxa TEXT;
  v_recebimentos_ids UUID[] := '{}'::uuid[];
  v_rec_id UUID;
  v_parcela_bruto NUMERIC(10,2);
  v_parcela_taxa NUMERIC(10,2);
  v_parcela_liq NUMERIC(10,2);
  v_acum_bruto NUMERIC(10,2) := 0;
  v_total_taxa NUMERIC(10,2) := 0;
  v_total_liq NUMERIC(10,2) := 0;
  v_base_comp DATE;
  v_comp DATE;
  v_ciclo_id UUID;
  v_primeiro_ciclo_id UUID;
  v_i INTEGER;
  v_data_base DATE := COALESCE(p_data_inicio, CURRENT_DATE);
  v_periodicidade TEXT := LOWER(COALESCE(NULLIF(TRIM(p_periodicidade), ''), 'mensal'));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado. Apenas donos e gerentes podem gerenciar assinaturas do Clube Mensal.';
  END IF;

  IF v_periodicidade NOT IN ('mensal', 'trimestral', 'semestral') THEN
    v_periodicidade := 'mensal';
  END IF;

  v_meses := CASE v_periodicidade
    WHEN 'trimestral' THEN 3
    WHEN 'semestral' THEN 6
    ELSE 1
  END;

  -- Criar nova assinatura OU carregar existente para renovação
  IF p_assinatura_id IS NULL THEN
    IF p_plano_id IS NULL OR p_cliente_id IS NULL THEN
      RAISE EXCEPTION 'Informe o plano e o cliente para contratar o Clube Mensal.';
    END IF;

    SELECT * INTO v_plano
    FROM public.planos_recorrentes
    WHERE id = p_plano_id AND tenant_id = p_tenant;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Plano recorrente não encontrado.';
    END IF;

    IF v_plano.vincular_veiculo AND p_veiculo_id IS NULL THEN
      RAISE EXCEPTION 'Este plano exige vincular um veículo (placa) específico.';
    END IF;

    v_valor_mensal := ROUND(COALESCE(p_valor_mensal, 0), 2);
    IF v_valor_mensal <= 0 AND p_categoria_id IS NOT NULL THEN
      SELECT preco_mensal INTO v_valor_mensal
      FROM public.planos_recorrentes_precos
      WHERE plano_id = v_plano.id AND categoria_id = p_categoria_id;
    END IF;

    IF COALESCE(v_valor_mensal, 0) <= 0 THEN
      RAISE EXCEPTION 'Informe um valor mensal válido para a assinatura.';
    END IF;

    INSERT INTO public.cliente_planos (
      tenant_id, plano_id, cliente_id, veiculo_id, categoria_id,
      valor_mensal, periodicidade, creditos_por_mes, desconto_extras_percentual,
      dia_vencimento, status, inicio_em, proxima_cobranca_em, observacoes, criado_por
    ) VALUES (
      p_tenant, v_plano.id, p_cliente_id, p_veiculo_id, p_categoria_id,
      v_valor_mensal, v_periodicidade, v_plano.creditos_por_mes, v_plano.desconto_extras_percentual,
      LEAST(GREATEST(COALESCE(p_dia_vencimento, 5), 1), 28),
      'ativo',
      v_data_base,
      (v_data_base + (v_meses || ' months')::interval)::date,
      NULLIF(TRIM(COALESCE(p_observacoes, '')), ''),
      auth.uid()
    )
    RETURNING * INTO v_assinatura;

    v_base_comp := date_trunc('month', v_data_base)::date;
  ELSE
    SELECT * INTO v_assinatura
    FROM public.cliente_planos
    WHERE id = p_assinatura_id AND tenant_id = p_tenant
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Assinatura não encontrada.';
    END IF;

    SELECT * INTO v_plano FROM public.planos_recorrentes WHERE id = v_assinatura.plano_id;

    v_valor_mensal := ROUND(COALESCE(NULLIF(p_valor_mensal, 0), v_assinatura.valor_mensal), 2);

    SELECT COALESCE((MAX(competencia) + INTERVAL '1 month')::date, date_trunc('month', v_data_base)::date)
    INTO v_base_comp
    FROM public.cliente_plano_ciclos
    WHERE assinatura_id = v_assinatura.id;

    UPDATE public.cliente_planos
    SET status = 'ativo',
        valor_mensal = v_valor_mensal,
        periodicidade = v_periodicidade,
        proxima_cobranca_em = (v_base_comp + (v_meses || ' months')::interval)::date,
        updated_at = now()
    WHERE id = v_assinatura.id
    RETURNING * INTO v_assinatura;
  END IF;

  v_valor_total_pacote := ROUND(v_valor_mensal * v_meses, 2);

  -- Buscar forma de pagamento & calcular taxa real de maquininha/bandeira se aplicável
  IF p_forma_id IS NOT NULL THEN
    SELECT * INTO v_forma
    FROM public.tenant_formas_pagamento
    WHERE id = p_forma_id AND tenant_id = p_tenant;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Forma de pagamento não encontrada.';
    END IF;

    IF NOT COALESCE(v_forma.permite_parcelar, false) THEN
      v_parcelas := 1;
    END IF;

    IF v_forma.tipo IN ('debito', 'credito', 'credito_avista', 'credito_parcelado', 'cartao_debito', 'cartao_credito') THEN
      v_tipo_taxa := CASE
        WHEN v_forma.tipo IN ('debito', 'cartao_debito') THEN 'debito'
        ELSE 'credito'
      END;

      SELECT tc.taxa_percentual, tc.taxa_fixa, true
      INTO v_taxa_pct, v_taxa_fixa, v_taxa_encontrada
      FROM public.taxas_cartao tc
      WHERE tc.tenant_id = p_tenant
        AND (p_maquininha_id IS NULL OR tc.maquininha_id = p_maquininha_id)
        AND tc.tipo = v_tipo_taxa
        AND (p_bandeira_codigo IS NULL OR tc.bandeira_codigo = p_bandeira_codigo)
        AND tc.parcelas = v_parcelas
        AND (tc.vigencia_fim IS NULL OR tc.vigencia_fim >= v_data_base)
      ORDER BY tc.vigencia_inicio DESC NULLS LAST, tc.created_at DESC
      LIMIT 1;

      v_taxa_pct := COALESCE(v_taxa_pct, 0);
      v_taxa_fixa := COALESCE(v_taxa_fixa, 0);
    END IF;

    -- Lança as parcelas em public.recebimentos (DRE + Contas a Receber)
    FOR v_i IN 1..v_parcelas LOOP
      IF v_i < v_parcelas THEN
        v_parcela_bruto := ROUND(v_valor_total_pacote / v_parcelas, 2);
        v_acum_bruto := v_acum_bruto + v_parcela_bruto;
      ELSE
        v_parcela_bruto := ROUND(v_valor_total_pacote - v_acum_bruto, 2);
      END IF;

      v_parcela_taxa := ROUND((v_parcela_bruto * v_taxa_pct / 100.0) + (v_taxa_fixa / v_parcelas), 2);
      v_parcela_liq := GREATEST(ROUND(v_parcela_bruto - v_parcela_taxa, 2), 0);

      v_total_taxa := v_total_taxa + v_parcela_taxa;
      v_total_liq := v_total_liq + v_parcela_liq;

      INSERT INTO public.recebimentos (
        tenant_id, cliente_id, forma_id, maquininha_id, bandeira_codigo,
        numero_parcela, total_parcelas,
        valor_bruto, taxa_percentual_snapshot, taxa_fixa_snapshot, valor_taxa, valor_liquido,
        taxa_estimada,
        previsto_para,
        recebido_em,
        status,
        origem,
        observacao,
        criado_por
      ) VALUES (
        p_tenant,
        v_assinatura.cliente_id,
        v_forma.id,
        p_maquininha_id,
        NULLIF(TRIM(COALESCE(p_bandeira_codigo, '')), ''),
        v_i,
        v_parcelas,
        v_parcela_bruto,
        v_taxa_pct,
        ROUND(v_taxa_fixa / v_parcelas, 2),
        v_parcela_taxa,
        v_parcela_liq,
        (NOT v_taxa_encontrada AND v_forma.tipo IN ('debito', 'credito', 'credito_avista', 'credito_parcelado', 'cartao_debito', 'cartao_credito')),
        (v_data_base + ((v_i - 1) || ' months')::interval)::date,
        CASE WHEN p_ja_pago AND v_i = 1 THEN now()
             WHEN p_ja_pago AND v_parcelas = 1 THEN now()
             ELSE NULL END,
        CASE WHEN p_ja_pago AND (v_i = 1 OR v_parcelas = 1) THEN 'recebido'
             ELSE 'previsto' END,
        'manual',
        'Clube Mensal: ' || v_plano.nome || ' (' || v_periodicidade || ')',
        auth.uid()
      )
      RETURNING id INTO v_rec_id;

      v_recebimentos_ids := array_append(v_recebimentos_ids, v_rec_id);
    END LOOP;
  END IF;

  -- Criar 1 ciclo por mês do pacote (mensal = 1, trimestral = 3, semestral = 6)
  FOR v_i IN 0..(v_meses - 1) LOOP
    v_comp := (v_base_comp + (v_i || ' months')::interval)::date;

    INSERT INTO public.cliente_plano_ciclos (
      tenant_id, assinatura_id, competencia,
      creditos_totais, creditos_usados, valor_ciclo,
      status_pagamento, vencimento_em, pago_em,
      forma_id, forma_nome, maquininha_id, bandeira_codigo, parcelas, recebimentos_ids
    ) VALUES (
      p_tenant, v_assinatura.id, v_comp,
      v_assinatura.creditos_por_mes, 0, v_valor_mensal,
      CASE WHEN p_ja_pago THEN 'pago' ELSE 'pendente' END,
      LEAST((v_comp + (v_assinatura.dia_vencimento - 1) * INTERVAL '1 day')::date, (v_comp + INTERVAL '1 month - 1 day')::date),
      CASE WHEN p_ja_pago THEN now() ELSE NULL END,
      v_forma.id, v_forma.nome, p_maquininha_id,
      NULLIF(TRIM(COALESCE(p_bandeira_codigo, '')), ''),
      v_parcelas,
      v_recebimentos_ids
    )
    ON CONFLICT (assinatura_id, competencia) DO UPDATE
      SET creditos_totais = EXCLUDED.creditos_totais,
          valor_ciclo = EXCLUDED.valor_ciclo,
          status_pagamento = EXCLUDED.status_pagamento,
          pago_em = COALESCE(EXCLUDED.pago_em, public.cliente_plano_ciclos.pago_em),
          forma_id = COALESCE(EXCLUDED.forma_id, public.cliente_plano_ciclos.forma_id),
          forma_nome = COALESCE(EXCLUDED.forma_nome, public.cliente_plano_ciclos.forma_nome),
          recebimentos_ids = CASE WHEN array_length(EXCLUDED.recebimentos_ids, 1) > 0 THEN EXCLUDED.recebimentos_ids ELSE public.cliente_plano_ciclos.recebimentos_ids END,
          updated_at = now()
    RETURNING id INTO v_ciclo_id;

    IF v_i = 0 THEN
      v_primeiro_ciclo_id := v_ciclo_id;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'sucesso', true,
    'assinatura_id', v_assinatura.id,
    'ciclo_id', v_primeiro_ciclo_id,
    'meses_gerados', v_meses,
    'valor_bruto_total', v_valor_total_pacote,
    'valor_taxa_total', ROUND(v_total_taxa, 2),
    'valor_liquido_total', ROUND(v_total_liq, 2),
    'parcelas', v_parcelas,
    'recebimentos_gerados', COALESCE(array_length(v_recebimentos_ids, 1), 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.contratar_ou_renovar_clube_mensal(UUID, UUID, UUID, UUID, UUID, UUID, NUMERIC, TEXT, SMALLINT, UUID, UUID, TEXT, INTEGER, BOOLEAN, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contratar_ou_renovar_clube_mensal(UUID, UUID, UUID, UUID, UUID, UUID, NUMERIC, TEXT, SMALLINT, UUID, UUID, TEXT, INTEGER, BOOLEAN, DATE, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. RPC: verificar_creditos_clube_veiculo (Agenda / Execução / Retroativo)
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
    s.nome AS servico_nome,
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

  RETURN jsonb_build_object(
    'possui_credito', true,
    'assinatura_id', v_row.assinatura_id,
    'ciclo_id', v_row.ciclo_id,
    'plano_nome', v_row.plano_nome,
    'servico_id', v_row.servico_id,
    'servico_nome', v_row.servico_nome,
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
-- 9. RPC: consumir_credito_clube_mensal (Abatimento atômico de crédito no box)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.consumir_credito_clube_mensal(UUID, UUID, UUID, UUID, TEXT);
CREATE OR REPLACE FUNCTION public.consumir_credito_clube_mensal(
  p_tenant UUID,
  p_ciclo_id UUID,
  p_agendamento_id UUID DEFAULT NULL,
  p_execucao_id UUID DEFAULT NULL,
  p_observacao TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ciclo public.cliente_plano_ciclos;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants())) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  SELECT * INTO v_ciclo
  FROM public.cliente_plano_ciclos
  WHERE id = p_ciclo_id AND tenant_id = p_tenant
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ciclo do Clube Mensal não encontrado.';
  END IF;

  -- Idempotência: se já consumiu para esta execução ou agendamento, retorna sem descontar duas vezes
  IF (p_execucao_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.cliente_plano_usos WHERE ciclo_id = p_ciclo_id AND execucao_id = p_execucao_id
  )) OR (p_agendamento_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.cliente_plano_usos WHERE ciclo_id = p_ciclo_id AND agendamento_id = p_agendamento_id
  )) THEN
    RETURN jsonb_build_object(
      'sucesso', true,
      'ja_consumido', true,
      'creditos_usados', v_ciclo.creditos_usados,
      'creditos_restantes', GREATEST(v_ciclo.creditos_totais - v_ciclo.creditos_usados, 0)
    );
  END IF;

  IF v_ciclo.creditos_usados >= v_ciclo.creditos_totais THEN
    RAISE EXCEPTION 'Este cliente já utilizou todos os créditos deste mês.';
  END IF;

  UPDATE public.cliente_plano_ciclos
  SET creditos_usados = creditos_usados + 1,
      updated_at = now()
  WHERE id = v_ciclo.id
  RETURNING * INTO v_ciclo;

  INSERT INTO public.cliente_plano_usos (
    tenant_id, assinatura_id, ciclo_id, agendamento_id, execucao_id, quantidade, observacao, criado_por
  ) VALUES (
    p_tenant, v_ciclo.assinatura_id, v_ciclo.id, p_agendamento_id, p_execucao_id, 1,
    COALESCE(NULLIF(TRIM(COALESCE(p_observacao, '')), ''), 'Uso de crédito Clube Mensal'),
    auth.uid()
  );

  RETURN jsonb_build_object(
    'sucesso', true,
    'ja_consumido', false,
    'creditos_usados', v_ciclo.creditos_usados,
    'creditos_restantes', GREATEST(v_ciclo.creditos_totais - v_ciclo.creditos_usados, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consumir_credito_clube_mensal(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consumir_credito_clube_mensal(UUID, UUID, UUID, UUID, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 10. RPC: quitar_ciclo_clube_mensal (Baixa de mensalidade pendente com taxa DRE)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.quitar_ciclo_clube_mensal(UUID, UUID, UUID, UUID, TEXT, INTEGER);
CREATE OR REPLACE FUNCTION public.quitar_ciclo_clube_mensal(
  p_tenant UUID,
  p_ciclo_id UUID,
  p_forma_id UUID,
  p_maquininha_id UUID DEFAULT NULL,
  p_bandeira_codigo TEXT DEFAULT NULL,
  p_parcelas INTEGER DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ciclo public.cliente_plano_ciclos;
  v_assinatura public.cliente_planos;
  v_plano public.planos_recorrentes;
  v_forma public.tenant_formas_pagamento;
  v_parcelas INTEGER := GREATEST(COALESCE(p_parcelas, 1), 1);
  v_taxa_pct NUMERIC := 0;
  v_taxa_fixa NUMERIC := 0;
  v_tipo_taxa TEXT;
  v_rec_id UUID;
  v_recs UUID[] := '{}'::uuid[];
  v_bruto NUMERIC(10,2);
  v_taxa NUMERIC(10,2);
  v_liq NUMERIC(10,2);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF NOT (p_tenant IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(p_tenant, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  SELECT * INTO v_ciclo FROM public.cliente_plano_ciclos WHERE id = p_ciclo_id AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ciclo não encontrado.';
  END IF;

  IF v_ciclo.status_pagamento = 'pago' THEN
    RETURN jsonb_build_object('sucesso', true, 'ja_pago', true);
  END IF;

  SELECT * INTO v_assinatura FROM public.cliente_planos WHERE id = v_ciclo.assinatura_id;
  SELECT * INTO v_plano FROM public.planos_recorrentes WHERE id = v_assinatura.plano_id;
  SELECT * INTO v_forma FROM public.tenant_formas_pagamento WHERE id = p_forma_id AND tenant_id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Forma de pagamento não encontrada.';
  END IF;

  IF NOT COALESCE(v_forma.permite_parcelar, false) THEN
    v_parcelas := 1;
  END IF;

  IF v_forma.tipo IN ('debito', 'credito', 'credito_avista', 'credito_parcelado', 'cartao_debito', 'cartao_credito') THEN
    v_tipo_taxa := CASE
      WHEN v_forma.tipo IN ('debito', 'cartao_debito') THEN 'debito'
      ELSE 'credito'
    END;

    SELECT COALESCE(tc.taxa_percentual, 0), COALESCE(tc.taxa_fixa, 0)
    INTO v_taxa_pct, v_taxa_fixa
    FROM public.taxas_cartao tc
    WHERE tc.tenant_id = p_tenant
      AND (p_maquininha_id IS NULL OR tc.maquininha_id = p_maquininha_id)
      AND tc.tipo = v_tipo_taxa
      AND (p_bandeira_codigo IS NULL OR tc.bandeira_codigo = p_bandeira_codigo)
      AND tc.parcelas = v_parcelas
    ORDER BY tc.vigencia_inicio DESC NULLS LAST, tc.created_at DESC
    LIMIT 1;
  END IF;

  v_bruto := ROUND(v_ciclo.valor_ciclo, 2);
  v_taxa := ROUND((v_bruto * COALESCE(v_taxa_pct, 0) / 100.0) + COALESCE(v_taxa_fixa, 0), 2);
  v_liq := GREATEST(ROUND(v_bruto - v_taxa, 2), 0);

  INSERT INTO public.recebimentos (
    tenant_id, cliente_id, forma_id, maquininha_id, bandeira_codigo,
    numero_parcela, total_parcelas,
    valor_bruto, taxa_percentual_snapshot, taxa_fixa_snapshot, valor_taxa, valor_liquido,
    previsto_para, recebido_em, status, origem, observacao, criado_por
  ) VALUES (
    p_tenant, v_assinatura.cliente_id, v_forma.id, p_maquininha_id,
    NULLIF(TRIM(COALESCE(p_bandeira_codigo, '')), ''),
    1, v_parcelas,
    v_bruto, COALESCE(v_taxa_pct, 0), COALESCE(v_taxa_fixa, 0), v_taxa, v_liq,
    CURRENT_DATE, now(), 'recebido', 'manual',
    'Clube Mensal (Quitação): ' || v_plano.nome,
    auth.uid()
  )
  RETURNING id INTO v_rec_id;

  v_recs := array_append(v_recs, v_rec_id);

  UPDATE public.cliente_plano_ciclos
  SET status_pagamento = 'pago',
      pago_em = now(),
      forma_id = v_forma.id,
      forma_nome = v_forma.nome,
      maquininha_id = p_maquininha_id,
      bandeira_codigo = NULLIF(TRIM(COALESCE(p_bandeira_codigo, '')), ''),
      parcelas = v_parcelas,
      recebimentos_ids = v_recs,
      updated_at = now()
  WHERE id = v_ciclo.id;

  UPDATE public.cliente_planos
  SET status = 'ativo', updated_at = now()
  WHERE id = v_assinatura.id AND status = 'atrasado';

  RETURN jsonb_build_object(
    'sucesso', true,
    'valor_bruto', v_bruto,
    'valor_taxa', v_taxa,
    'valor_liquido', v_liq
  );
END;
$$;

REVOKE ALL ON FUNCTION public.quitar_ciclo_clube_mensal(UUID, UUID, UUID, UUID, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quitar_ciclo_clube_mensal(UUID, UUID, UUID, UUID, TEXT, INTEGER) TO authenticated;

COMMIT;
