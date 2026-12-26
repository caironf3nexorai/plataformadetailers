-- ==============================================================================
-- MIGRAÇÃO 0195: LANÇAMENTO RETROATIVO REAPROVEITANDO AGENDAMENTO/OS EXISTENTE
--                + LISTAGEM GLOBAL DE TODAS AS ORDENS DE SERVIÇO DO SISTEMA
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. RPC: lancar_atendimento_retroativo (com p_agendamento_id opcional para
--         reaproveitar agendamento existente e manter o MESMO numero_os)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.lancar_atendimento_retroativo(UUID, UUID, TIMESTAMPTZ, JSONB, JSONB, UUID, TEXT, INTEGER, JSONB);
DROP FUNCTION IF EXISTS public.lancar_atendimento_retroativo(UUID, UUID, TIMESTAMPTZ, JSONB, JSONB, UUID, TEXT, INTEGER, JSONB, UUID);

CREATE OR REPLACE FUNCTION public.lancar_atendimento_retroativo(
  p_cliente_id UUID,
  p_veiculo_id UUID,
  p_data_realizacao TIMESTAMPTZ,
  p_servicos JSONB,
  p_pagamentos JSONB DEFAULT '[]'::jsonb,
  p_executor_id UUID DEFAULT NULL,
  p_observacoes TEXT DEFAULT NULL,
  p_tempo_execucao_minutos INTEGER DEFAULT NULL,
  p_consumos JSONB DEFAULT '[]'::jsonb,
  p_agendamento_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_categoria_id UUID;
  v_servico_principal_id UUID;
  v_duracao_total INTEGER := 0;
  v_valor_total NUMERIC(10,2) := 0.00;
  v_os_num INTEGER;
  v_agendamento_id UUID;
  v_agend_existente public.agendamentos;
  v_execucao_id UUID;
  v_agendamento_item_id UUID;
  v_item JSONB;
  v_srv_id UUID;
  v_srv_duracao INTEGER;
  v_srv_valor NUMERIC(10,2);
  v_srv_modo TEXT;
  v_srv_dias SMALLINT;
  v_srv_ordem SMALLINT := 0;
  v_fuso TEXT;
  v_hoje DATE;
  v_data_servico DATE;
  v_pgto JSONB;
  v_forma_id UUID;
  v_forma_tipo TEXT;
  v_pgto_valor NUMERIC(10,2);
  v_pgto_parcelas INTEGER;
  v_pgto_num_parcela INTEGER;
  v_pgto_previsto DATE;
  v_pgto_status TEXT;
  v_pgto_recebido_em TIMESTAMPTZ;
  v_pgto_taxa NUMERIC(10,2) := 0.00;
  v_pgto_liquido NUMERIC(10,2) := 0.00;
  v_comissao_tipo public.comissao_tipo;
  v_comissao_val NUMERIC(10,2);
  v_comissao_calc NUMERIC(10,2) := 0.00;
  v_item_c JSONB;
  v_prod_id UUID;
  v_prod_qtd NUMERIC(12,2);
  v_prod_custo NUMERIC(12,6);
  v_prod_custo_total NUMERIC(12,2);
  v_now TIMESTAMPTZ := now();
  v_fim TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  IF p_cliente_id IS NULL THEN
    RAISE EXCEPTION 'Informe o cliente para lançar o atendimento.';
  END IF;

  SELECT tenant_id INTO v_tenant_id FROM public.clientes WHERE id = p_cliente_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cliente não encontrado.';
  END IF;

  IF NOT (v_tenant_id IN (SELECT public.meus_tenants())) AND NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso negado. Usuário não pertence a esta oficina.';
  END IF;

  IF p_servicos IS NULL OR jsonb_array_length(p_servicos) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos um serviço realizado.';
  END IF;

  IF p_data_realizacao IS NULL THEN
    RAISE EXCEPTION 'Informe a data de realização do serviço.';
  END IF;

  -- Se veio de um agendamento existente, valida e trava a linha para reaproveitar a MESMA OS
  IF p_agendamento_id IS NOT NULL THEN
    SELECT * INTO v_agend_existente
    FROM public.agendamentos
    WHERE id = p_agendamento_id AND tenant_id = v_tenant_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Agendamento informado não encontrado nesta oficina.';
    END IF;

    IF v_agend_existente.status = 'concluido'
       OR EXISTS (
         SELECT 1 FROM public.execucoes
         WHERE agendamento_id = p_agendamento_id AND status = 'finalizado'
       ) THEN
      RAISE EXCEPTION 'Esta OS já foi concluída anteriormente.';
    END IF;
  END IF;

  -- Determina categoria do veículo ou primeira cadastrada na oficina com validações de integridade
  IF p_veiculo_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.veiculos WHERE id = p_veiculo_id AND tenant_id = v_tenant_id) THEN
      p_veiculo_id := NULL;
    ELSE
      SELECT categoria_id INTO v_categoria_id FROM public.veiculos WHERE id = p_veiculo_id;
    END IF;
  END IF;

  IF v_categoria_id IS NULL AND p_agendamento_id IS NOT NULL THEN
    v_categoria_id := v_agend_existente.categoria_id;
  END IF;

  IF v_categoria_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.categorias_veiculo WHERE id = v_categoria_id AND tenant_id = v_tenant_id) THEN
      v_categoria_id := NULL;
    END IF;
  END IF;

  IF v_categoria_id IS NULL THEN
    SELECT id INTO v_categoria_id FROM public.categorias_veiculo WHERE tenant_id = v_tenant_id ORDER BY ordem ASC LIMIT 1;
  END IF;

  IF v_categoria_id IS NULL THEN
    RAISE EXCEPTION 'Nenhuma categoria de veículo cadastrada para esta oficina.';
  END IF;

  v_fuso := public.obter_fuso_tenant(v_tenant_id);
  v_hoje := (v_now AT TIME ZONE v_fuso)::date;
  v_data_servico := (p_data_realizacao AT TIME ZONE v_fuso)::date;

  -- Calcula totais dos serviços informados com validação de pertencimento à oficina
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_servicos) LOOP
    v_srv_id := (v_item->>'servico_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.servicos WHERE id = v_srv_id AND tenant_id = v_tenant_id) THEN
      RAISE EXCEPTION 'O serviço informado não pertence a esta oficina ou foi desativado.';
    END IF;
    v_srv_duracao := COALESCE((v_item->>'duracao_minutos')::integer, (v_item->>'duracao')::integer, 60);
    v_srv_valor := COALESCE((v_item->>'valor')::numeric, (v_item->>'preco')::numeric, 0.00);
    v_duracao_total := v_duracao_total + v_srv_duracao;
    v_valor_total := v_valor_total + v_srv_valor;
    IF v_servico_principal_id IS NULL THEN
      v_servico_principal_id := v_srv_id;
    END IF;
  END LOOP;

  IF p_tempo_execucao_minutos IS NOT NULL AND p_tempo_execucao_minutos > 0 THEN
    v_duracao_total := p_tempo_execucao_minutos;
  END IF;

  IF v_duracao_total <= 0 THEN v_duracao_total := 60; END IF;
  v_fim := p_data_realizacao + (v_duracao_total || ' minutes')::interval;

  -- 1. Reaproveita Agendamento/OS existente OU cria um novo
  IF p_agendamento_id IS NOT NULL THEN
    v_agendamento_id := v_agend_existente.id;
    v_os_num := COALESCE(v_agend_existente.numero_os, public.proximo_numero_os(v_tenant_id));

    UPDATE public.agendamentos
    SET cliente_id = p_cliente_id,
        veiculo_id = p_veiculo_id,
        servico_id = v_servico_principal_id,
        categoria_id = v_categoria_id,
        inicio = p_data_realizacao,
        duracao_minutos = v_duracao_total,
        duracao_total = v_duracao_total,
        preco_estimado = v_valor_total,
        preco_estimado_total = v_valor_total,
        status = 'concluido',
        numero_os = v_os_num,
        observacoes = COALESCE(p_observacoes, observacoes),
        updated_at = now()
    WHERE id = v_agendamento_id;

    -- Verifica se já existia execução não-finalizada para este agendamento
    SELECT id INTO v_execucao_id
    FROM public.execucoes
    WHERE agendamento_id = v_agendamento_id
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_execucao_id IS NOT NULL THEN
      UPDATE public.execucoes
      SET status = 'finalizado',
          iniciado_em = p_data_realizacao,
          finalizado_em = v_fim,
          segundos_trabalhados = v_duracao_total * 60,
          tempo_efetivo_minutos = v_duracao_total,
          valor_total_final = v_valor_total,
          valor_definido_por = auth.uid(),
          valor_definido_em = now(),
          observacoes_saida = p_observacoes,
          updated_at = now()
      WHERE id = v_execucao_id;

      DELETE FROM public.execucao_valores WHERE execucao_id = v_execucao_id;
    ELSE
      INSERT INTO public.execucoes (
        tenant_id, agendamento_id, status, iniciado_em, finalizado_em,
        segundos_trabalhados, tempo_efetivo_minutos, valor_total_final,
        valor_definido_por, valor_definido_em, observacoes_saida, created_at, updated_at
      ) VALUES (
        v_tenant_id, v_agendamento_id, 'finalizado', p_data_realizacao, v_fim,
        v_duracao_total * 60, v_duracao_total, v_valor_total,
        auth.uid(), now(), p_observacoes, p_data_realizacao, now()
      ) RETURNING id INTO v_execucao_id;
    END IF;

    -- Limpa itens antigos para sincronizar com os serviços confirmados no modal retroativo
    DELETE FROM public.agendamento_itens WHERE agendamento_id = v_agendamento_id;
  ELSE
    v_os_num := public.proximo_numero_os(v_tenant_id);

    INSERT INTO public.agendamentos (
      tenant_id, cliente_id, veiculo_id, servico_id, categoria_id,
      inicio, duracao_minutos, duracao_total, modo_ocupacao, modo_ocupacao_efetivo,
      dias_ocupados, preco_estimado, preco_estimado_total, status, origem,
      numero_os, observacoes, criado_por, created_at, updated_at
    ) VALUES (
      v_tenant_id, p_cliente_id, p_veiculo_id, v_servico_principal_id, v_categoria_id,
      p_data_realizacao, v_duracao_total, v_duracao_total, 'slot', 'slot',
      1, v_valor_total, v_valor_total, 'concluido', 'retroativo',
      v_os_num, p_observacoes, auth.uid(), p_data_realizacao, p_data_realizacao
    ) RETURNING id INTO v_agendamento_id;

    INSERT INTO public.execucoes (
      tenant_id, agendamento_id, status, iniciado_em, finalizado_em,
      segundos_trabalhados, tempo_efetivo_minutos, valor_total_final,
      valor_definido_por, valor_definido_em, observacoes_saida, created_at, updated_at
    ) VALUES (
      v_tenant_id, v_agendamento_id, 'finalizado', p_data_realizacao, v_fim,
      v_duracao_total * 60, v_duracao_total, v_valor_total,
      auth.uid(), p_data_realizacao, p_observacoes, p_data_realizacao, p_data_realizacao
    ) RETURNING id INTO v_execucao_id;
  END IF;

  -- 3. Insere Itens do Agendamento e Valores Consolidados
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_servicos) LOOP
    v_srv_id := (v_item->>'servico_id')::uuid;
    v_srv_duracao := COALESCE((v_item->>'duracao_minutos')::integer, (v_item->>'duracao')::integer, 60);
    v_srv_valor := COALESCE((v_item->>'valor')::numeric, (v_item->>'preco')::numeric, 0.00);

    SELECT modo_ocupacao, dias_ocupados INTO v_srv_modo, v_srv_dias
    FROM public.servicos WHERE id = v_srv_id;

    INSERT INTO public.agendamento_itens (
      tenant_id, agendamento_id, servico_id, duracao_minutos, preco_estimado,
      modo_ocupacao, dias_ocupados, ordem, created_at
    ) VALUES (
      v_tenant_id, v_agendamento_id, v_srv_id, v_srv_duracao, v_srv_valor,
      COALESCE(v_srv_modo, 'slot'), COALESCE(v_srv_dias, 1), v_srv_ordem, p_data_realizacao
    ) RETURNING id INTO v_agendamento_item_id;

    INSERT INTO public.execucao_valores (
      tenant_id, execucao_id, agendamento_item_id, valor_estimado, valor_final, motivo
    ) VALUES (
      v_tenant_id, v_execucao_id, v_agendamento_item_id, v_srv_valor, v_srv_valor,
      CASE WHEN p_agendamento_id IS NOT NULL THEN 'Lançamento retroativo de agendamento' ELSE 'Lançamento retroativo' END
    );

    v_srv_ordem := v_srv_ordem + 1;
  END LOOP;

  -- 4. Executor da Equipe e Comissão Automática (se informado)
  IF p_executor_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.tenant_members WHERE id = p_executor_id AND tenant_id = v_tenant_id) THEN
      p_executor_id := NULL;
    ELSE
      SELECT tipo, valor INTO v_comissao_tipo, v_comissao_val
      FROM public.comissao_regras
      WHERE tenant_id = v_tenant_id
        AND member_id = p_executor_id
        AND vigencia_inicio <= v_data_servico
        AND (vigencia_fim IS NULL OR vigencia_fim >= v_data_servico)
      ORDER BY vigencia_inicio DESC, created_at DESC
      LIMIT 1;

      IF v_comissao_tipo = 'percentual' AND v_comissao_val > 0 THEN
        v_comissao_calc := round((v_valor_total * v_comissao_val / 100.0), 2);
      ELSIF v_comissao_tipo = 'valor_fixo' AND v_comissao_val > 0 THEN
        v_comissao_calc := v_comissao_val;
      END IF;

      INSERT INTO public.execucao_executores (
        tenant_id, execucao_id, member_id, comissao_tipo, comissao_valor, comissao_calculada
      ) VALUES (
        v_tenant_id, v_execucao_id, p_executor_id,
        COALESCE(v_comissao_tipo, 'nenhuma'::public.comissao_tipo),
        COALESCE(v_comissao_val, 0),
        v_comissao_calc
      );
    END IF;
  END IF;

  -- 5. Consumos de Produtos / Insumos do Estoque (se informados)
  IF p_consumos IS NOT NULL AND jsonb_array_length(p_consumos) > 0 THEN
    FOR v_item_c IN SELECT * FROM jsonb_array_elements(p_consumos) LOOP
      v_prod_id := (v_item_c->>'produto_id')::uuid;
      v_prod_qtd := (v_item_c->>'quantidade')::numeric;

      IF v_prod_id IS NOT NULL AND v_prod_qtd > 0 THEN
        SELECT custo_unitario INTO v_prod_custo
        FROM public.produtos
        WHERE id = v_prod_id AND tenant_id = v_tenant_id;

        IF NOT FOUND THEN
          CONTINUE;
        END IF;

        v_prod_custo := COALESCE(v_prod_custo, 0.00);
        v_prod_custo_total := round(v_prod_qtd * v_prod_custo, 2);

        INSERT INTO public.execucao_consumos (
          tenant_id, execucao_id, produto_id, quantidade, custo_unitario, custo_total, registrado_por, created_at
        ) VALUES (
          v_tenant_id, v_execucao_id, v_prod_id, v_prod_qtd, v_prod_custo, v_prod_custo_total, auth.uid(), p_data_realizacao
        )
        ON CONFLICT (execucao_id, produto_id) DO UPDATE
        SET quantidade = public.execucao_consumos.quantidade + EXCLUDED.quantidade,
            custo_total = round((public.execucao_consumos.quantidade + EXCLUDED.quantidade) * EXCLUDED.custo_unitario, 2);

        INSERT INTO public.estoque_movimentos (
          tenant_id, produto_id, tipo, quantidade, custo_unitario, custo_total, execucao_id, criado_por, created_at
        ) VALUES (
          v_tenant_id, v_prod_id, 'consumo', -v_prod_qtd, v_prod_custo, v_prod_custo_total, v_execucao_id, auth.uid(), p_data_realizacao
        );

        UPDATE public.produtos
        SET estoque_atual = estoque_atual - v_prod_qtd,
            updated_at = now()
        WHERE id = v_prod_id;
      END IF;
    END LOOP;

    UPDATE public.execucoes
    SET custo_produtos = (
      SELECT coalesce(sum(custo_total), 0)
      FROM public.execucao_consumos
      WHERE execucao_id = v_execucao_id
    )
    WHERE id = v_execucao_id;
  END IF;

  -- 6. Lançamentos Financeiros em Contas a Receber (se houver)
  IF p_pagamentos IS NOT NULL AND jsonb_array_length(p_pagamentos) > 0 THEN
    FOR v_pgto IN SELECT * FROM jsonb_array_elements(p_pagamentos) LOOP
      v_forma_id := (v_pgto->>'forma_id')::uuid;
      v_pgto_valor := (v_pgto->>'valor_bruto')::numeric;
      IF v_pgto_valor IS NULL OR v_pgto_valor <= 0 THEN
        v_pgto_valor := (v_pgto->>'valor')::numeric;
      END IF;
      v_pgto_parcelas := COALESCE((v_pgto->>'total_parcelas')::integer, 1);
      v_pgto_num_parcela := COALESCE((v_pgto->>'numero_parcela')::integer, 1);
      v_pgto_previsto := COALESCE((v_pgto->>'previsto_para')::date, v_data_servico);

      v_pgto_taxa := COALESCE(
        (v_pgto->>'valor_taxa')::numeric,
        (v_pgto->>'taxa_valor')::numeric,
        0.00
      );
      v_pgto_liquido := COALESCE(
        (v_pgto->>'valor_liquido')::numeric,
        GREATEST(0.00, v_pgto_valor - v_pgto_taxa)
      );

      IF v_forma_id IS NOT NULL AND v_pgto_valor > 0 THEN
        SELECT tipo INTO v_forma_tipo FROM public.tenant_formas_pagamento WHERE id = v_forma_id AND tenant_id = v_tenant_id;
        IF NOT FOUND THEN
          SELECT id, tipo INTO v_forma_id, v_forma_tipo
          FROM public.tenant_formas_pagamento
          WHERE tenant_id = v_tenant_id AND ativo = true
          LIMIT 1;
        END IF;

        IF v_forma_tipo IN ('dinheiro', 'pix') OR v_pgto_previsto <= v_hoje THEN
          v_pgto_status := 'recebido';
          v_pgto_recebido_em := p_data_realizacao;
        ELSE
          v_pgto_status := 'previsto';
          v_pgto_recebido_em := NULL;
        END IF;

        INSERT INTO public.recebimentos (
          tenant_id, execucao_id, agendamento_id, cliente_id, forma_id,
          valor_bruto, valor_liquido, valor_taxa, total_parcelas, numero_parcela,
          status, origem, previsto_para, recebido_em, observacao, criado_por, created_at
        ) VALUES (
          v_tenant_id, v_execucao_id, v_agendamento_id, p_cliente_id, v_forma_id,
          v_pgto_valor, v_pgto_liquido, v_pgto_taxa, v_pgto_parcelas, v_pgto_num_parcela,
          v_pgto_status, 'manual', v_pgto_previsto, v_pgto_recebido_em, p_observacoes, auth.uid(), p_data_realizacao
        );
      END IF;
    END LOOP;
  END IF;

  -- 7. Consolidação Financeira (DRE / Fechamento de Resultado)
  PERFORM public.fechar_resultado_execucao(v_execucao_id);

  RETURN jsonb_build_object(
    'sucesso', true,
    'agendamento_id', v_agendamento_id,
    'execucao_id', v_execucao_id,
    'numero_os', v_os_num,
    'reaproveitou_agendamento', (p_agendamento_id IS NOT NULL),
    'mensagem', format('Atendimento OS #%s lançado com sucesso!', v_os_num)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lancar_atendimento_retroativo(UUID, UUID, TIMESTAMPTZ, JSONB, JSONB, UUID, TEXT, INTEGER, JSONB, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lancar_atendimento_retroativo(UUID, UUID, TIMESTAMPTZ, JSONB, JSONB, UUID, TEXT, INTEGER, JSONB, UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. RPC: listar_historico_atendimentos (Evoluída para listar TODAS as OS
--         do sistema com filtro p_status_os: 'todas' | 'concluido' | 'abertas' | 'cancelado')
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.listar_historico_atendimentos(UUID, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.listar_historico_atendimentos(UUID, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER, TEXT);

CREATE OR REPLACE FUNCTION public.listar_historico_atendimentos(
  p_tenant UUID,
  p_busca TEXT DEFAULT NULL,
  p_inicio DATE DEFAULT NULL,
  p_fim DATE DEFAULT NULL,
  p_status_pagamento TEXT DEFAULT 'todos',
  p_limit INTEGER DEFAULT 30,
  p_offset INTEGER DEFAULT 0,
  p_status_os TEXT DEFAULT 'todas'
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
  v_status_os TEXT := LOWER(COALESCE(NULLIF(TRIM(p_status_os), ''), 'todas'));
  v_itens JSONB := '[]'::jsonb;
  v_total INTEGER := 0;
  v_valor_total NUMERIC := 0;
  v_com_garantia INTEGER := 0;
  v_sem_avaliacao INTEGER := 0;
  v_abertas_nao_iniciadas INTEGER := 0;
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
      a.id AS agendamento_id,
      a.numero_os,
      a.status AS status_os,
      COALESCE(e.finalizado_em, a.inicio, a.created_at) AS data_referencia,
      a.inicio AS agendado_em,
      e.iniciado_em,
      e.finalizado_em,
      COALESCE(e.tempo_efetivo_minutos, a.duracao_total, a.duracao_minutos) AS tempo_efetivo_minutos,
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
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'servico_id', ai.servico_id,
              'nome', COALESCE(s.nome, ai.servico_nome, 'Serviço'),
              'duracao_minutos', COALESCE(ai.duracao_minutos, 60),
              'valor', COALESCE(ai.preco_estimado, 0)
            ) ORDER BY ai.ordem
          )
          FROM public.agendamento_itens ai
          LEFT JOIN public.servicos s ON s.id = ai.servico_id
          WHERE ai.agendamento_id = a.id AND ai.servico_id IS NOT NULL
        ),
        '[]'::jsonb
      ) AS servicos_detalhes,
      COALESCE(chk.tem_checkin, false) AS tem_checkin,
      COALESCE(chk.checkin_assinado, false) AS checkin_assinado,
      COALESCE(ft.qtd_fotos, 0) AS qtd_fotos,
      COALESCE(gar.qtd_garantias, 0) AS qtd_garantias,
      COALESCE(rec.pagamento_status, 'sem_lancamento') AS pagamento_status,
      rec.formas_resumo,
      av.nota AS avaliacao_nota,
      av.status AS avaliacao_status,
      av.token_publico AS avaliacao_token
    FROM public.agendamentos a
    LEFT JOIN LATERAL (
      SELECT ex.*
      FROM public.execucoes ex
      WHERE ex.agendamento_id = a.id AND ex.tenant_id = p_tenant
      ORDER BY CASE WHEN ex.status = 'finalizado' THEN 0 ELSE 1 END, ex.created_at DESC
      LIMIT 1
    ) e ON true
    LEFT JOIN public.clientes c ON c.id = a.cliente_id
    LEFT JOIN public.veiculos v ON v.id = a.veiculo_id
    LEFT JOIN public.servicos s_dir ON s_dir.id = a.servico_id
    LEFT JOIN LATERAL (
      SELECT
        true AS tem_checkin,
        BOOL_OR(ch.assinado_em IS NOT NULL) AS checkin_assinado
      FROM public.checkins ch
      WHERE ch.agendamento_id = a.id AND ch.tenant_id = p_tenant
      GROUP BY ch.agendamento_id
    ) chk ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::integer AS qtd_fotos
      FROM public.execucao_fotos ef
      WHERE ef.execucao_id = e.id AND ef.tenant_id = p_tenant AND ef.expirado_em IS NULL
    ) ft ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::integer AS qtd_garantias
      FROM public.certificados_garantia cg
      WHERE cg.agendamento_id = a.id AND cg.tenant_id = p_tenant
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
      WHERE (acli.execucao_id = e.id OR acli.agendamento_id = a.id)
        AND acli.tenant_id = p_tenant
      LIMIT 1
    ) av ON true
    WHERE a.tenant_id = p_tenant
      AND (
        p_inicio IS NULL
        OR (COALESCE(e.finalizado_em, a.inicio, a.created_at) AT TIME ZONE 'America/Sao_Paulo')::date >= p_inicio
      )
      AND (
        p_fim IS NULL
        OR (COALESCE(e.finalizado_em, a.inicio, a.created_at) AT TIME ZONE 'America/Sao_Paulo')::date <= p_fim
      )
  ),
  filtrado AS (
    SELECT *
    FROM base b
    WHERE (
      v_status_os = 'todas'
      OR (v_status_os = 'concluido' AND b.status_os = 'concluido')
      OR (v_status_os = 'abertas' AND b.status_os IN ('agendado', 'confirmado', 'aguardando_confirmacao', 'em_andamento'))
      OR (v_status_os = 'em_andamento' AND b.status_os = 'em_andamento')
      OR (v_status_os = 'nao_iniciadas' AND b.status_os IN ('agendado', 'confirmado', 'aguardando_confirmacao'))
      OR (v_status_os = 'cancelado' AND b.status_os IN ('cancelado', 'nao_compareceu'))
    )
    AND (
      v_status_pag = 'todos'
      OR (v_status_pag = 'pago' AND b.pagamento_status = 'pago')
      OR (v_status_pag = 'em_aberto' AND b.pagamento_status IN ('em_aberto', 'parcial'))
      OR (v_status_pag = 'sem_avaliacao' AND b.status_os = 'concluido' AND b.avaliacao_nota IS NULL)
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
      ROUND(COALESCE(SUM(valor_total_raw) FILTER (WHERE status_os NOT IN ('cancelado', 'nao_compareceu')), 0), 2) AS valor_total_encontrado,
      COUNT(*) FILTER (WHERE qtd_garantias > 0)::integer AS com_garantia,
      COUNT(*) FILTER (WHERE status_os = 'concluido' AND avaliacao_nota IS NULL)::integer AS sem_avaliacao,
      COUNT(*) FILTER (WHERE status_os IN ('agendado', 'confirmado', 'aguardando_confirmacao'))::integer AS nao_iniciadas
    FROM filtrado
  ),
  paginado AS (
    SELECT *
    FROM filtrado
    ORDER BY COALESCE(numero_os, 0) DESC, data_referencia DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    r.total_encontrados,
    r.valor_total_encontrado,
    r.com_garantia,
    r.sem_avaliacao,
    r.nao_iniciadas,
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'execucao_id', p.execucao_id,
            'agendamento_id', p.agendamento_id,
            'numero_os', p.numero_os,
            'status_os', p.status_os,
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
            'servicos_detalhes', p.servicos_detalhes,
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
          ORDER BY COALESCE(p.numero_os, 0) DESC, p.data_referencia DESC
        )
        FROM paginado p
      ),
      '[]'::jsonb
    )
  INTO v_total, v_valor_total, v_com_garantia, v_sem_avaliacao, v_abertas_nao_iniciadas, v_itens
  FROM resumo_cte r;

  RETURN jsonb_build_object(
    'resumo', jsonb_build_object(
      'total_encontrados', COALESCE(v_total, 0),
      'valor_total_encontrado', CASE WHEN v_pode_ver_valor THEN COALESCE(v_valor_total, 0) ELSE NULL END,
      'com_garantia', COALESCE(v_com_garantia, 0),
      'sem_avaliacao', COALESCE(v_sem_avaliacao, 0),
      'nao_iniciadas', COALESCE(v_abertas_nao_iniciadas, 0)
    ),
    'itens', COALESCE(v_itens, '[]'::jsonb),
    'tem_mais', (v_offset + v_limit) < COALESCE(v_total, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.listar_historico_atendimentos(UUID, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_historico_atendimentos(UUID, TEXT, DATE, DATE, TEXT, INTEGER, INTEGER, TEXT) TO authenticated;

COMMIT;
