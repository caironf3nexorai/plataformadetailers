-- ==============================================================================
-- MIGRAÇÃO 0190: CENTRAL DE AVALIAÇÕES VERIFICADAS + INTEGRAÇÃO CATÁLOGO/ORÇAMENTO
-- ==============================================================================

BEGIN;

-- 1. Tabela de Avaliações Verificadas (vinculadas a atendimentos reais)
CREATE TABLE IF NOT EXISTS public.avaliacoes_clientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  execucao_id UUID REFERENCES public.execucoes(id) ON DELETE SET NULL,
  agendamento_id UUID REFERENCES public.agendamentos(id) ON DELETE SET NULL,
  cliente_id UUID REFERENCES public.clientes(id) ON DELETE SET NULL,
  veiculo_id UUID REFERENCES public.veiculos(id) ON DELETE SET NULL,
  token_publico TEXT NOT NULL UNIQUE,
  nota SMALLINT CHECK (nota IS NULL OR (nota >= 1 AND nota <= 5)),
  tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  comentario TEXT,
  nome_exibicao TEXT,
  veiculo_exibicao TEXT,
  servicos_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  servicos_nomes TEXT[] NOT NULL DEFAULT '{}'::text[],
  autoriza_exibicao BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'pendente_envio'
    CHECK (status IN ('pendente_envio', 'aguardando_tratativa', 'publicada', 'oculta')),
  visivel_publico BOOLEAN NOT NULL DEFAULT false,
  destaque BOOLEAN NOT NULL DEFAULT false,
  resposta_oficina TEXT,
  respondido_oficina_em TIMESTAMPTZ,
  avaliado_em TIMESTAMPTZ,
  tratativa_resolvida_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_avaliacoes_clientes_execucao_id
  ON public.avaliacoes_clientes (execucao_id)
  WHERE execucao_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_avaliacoes_clientes_tenant_status
  ON public.avaliacoes_clientes (tenant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_avaliacoes_clientes_publico
  ON public.avaliacoes_clientes (tenant_id, visivel_publico, destaque DESC, avaliado_em DESC)
  WHERE visivel_publico = true;

ALTER TABLE public.avaliacoes_clientes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Membros do tenant podem ler avaliacoes" ON public.avaliacoes_clientes;
CREATE POLICY "Membros do tenant podem ler avaliacoes"
  ON public.avaliacoes_clientes
  FOR SELECT
  TO authenticated
  USING (tenant_id IN (SELECT public.meus_tenants()));

DROP POLICY IF EXISTS "Donos e gerentes podem atualizar avaliacoes" ON public.avaliacoes_clientes;
CREATE POLICY "Donos e gerentes podem atualizar avaliacoes"
  ON public.avaliacoes_clientes
  FOR UPDATE
  TO authenticated
  USING (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]))
  WITH CHECK (public.tem_papel(tenant_id, ARRAY['dono', 'gerente']::app_role[]));

-- 2. RPC: gerar_link_avaliacao_execucao (idempotente por execução)
DROP FUNCTION IF EXISTS public.gerar_link_avaliacao_execucao(UUID);
CREATE OR REPLACE FUNCTION public.gerar_link_avaliacao_execucao(p_execucao_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exec RECORD;
  v_existente public.avaliacoes_clientes;
  v_novo public.avaliacoes_clientes;
  v_servicos_ids UUID[];
  v_servicos_nomes TEXT[];
  v_primeiro_nome TEXT;
  v_veiculo_txt TEXT;
  v_token TEXT;
  v_tenant_nome TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  SELECT
    e.id AS execucao_id,
    e.tenant_id,
    e.agendamento_id,
    a.cliente_id,
    a.veiculo_id,
    c.nome AS cliente_nome,
    c.telefone AS cliente_telefone,
    TRIM(CONCAT_WS(' ', v.marca, v.modelo)) AS veiculo_modelo,
    t.nome AS tenant_nome
  INTO v_exec
  FROM public.execucoes e
  JOIN public.agendamentos a ON a.id = e.agendamento_id
  JOIN public.tenants t ON t.id = e.tenant_id
  LEFT JOIN public.clientes c ON c.id = a.cliente_id
  LEFT JOIN public.veiculos v ON v.id = a.veiculo_id
  WHERE e.id = p_execucao_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Atendimento não encontrado.';
  END IF;

  IF NOT (v_exec.tenant_id IN (SELECT public.meus_tenants())) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  v_tenant_nome := v_exec.tenant_nome;

  -- Se já existe avaliação gerada para esta execução, reutiliza o mesmo token
  SELECT * INTO v_existente
  FROM public.avaliacoes_clientes
  WHERE execucao_id = p_execucao_id
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'avaliacao_id', v_existente.id,
      'token_publico', v_existente.token_publico,
      'status', v_existente.status,
      'nota', v_existente.nota,
      'ja_avaliado', v_existente.avaliado_em IS NOT NULL,
      'cliente_nome', v_exec.cliente_nome,
      'cliente_telefone', v_exec.cliente_telefone,
      'veiculo_exibicao', v_existente.veiculo_exibicao,
      'servicos_nomes', v_existente.servicos_nomes,
      'oficina_nome', v_tenant_nome
    );
  END IF;

  SELECT
    COALESCE(array_agg(DISTINCT ai.servico_id) FILTER (WHERE ai.servico_id IS NOT NULL), '{}'::uuid[]),
    COALESCE(array_agg(DISTINCT COALESCE(s.nome, ai.servico_nome, 'Serviço')) FILTER (WHERE COALESCE(s.nome, ai.servico_nome) IS NOT NULL), '{}'::text[])
  INTO v_servicos_ids, v_servicos_nomes
  FROM public.agendamento_itens ai
  LEFT JOIN public.servicos s ON s.id = ai.servico_id
  WHERE ai.agendamento_id = v_exec.agendamento_id;

  v_primeiro_nome := COALESCE(NULLIF(split_part(TRIM(COALESCE(v_exec.cliente_nome, '')), ' ', 1), ''), 'Cliente');
  v_veiculo_txt := NULLIF(TRIM(COALESCE(v_exec.veiculo_modelo, '')), '');
  v_token := replace(gen_random_uuid()::text, '-', '');

  INSERT INTO public.avaliacoes_clientes (
    tenant_id,
    execucao_id,
    agendamento_id,
    cliente_id,
    veiculo_id,
    token_publico,
    nome_exibicao,
    veiculo_exibicao,
    servicos_ids,
    servicos_nomes,
    status,
    visivel_publico
  )
  VALUES (
    v_exec.tenant_id,
    v_exec.execucao_id,
    v_exec.agendamento_id,
    v_exec.cliente_id,
    v_exec.veiculo_id,
    v_token,
    v_primeiro_nome,
    v_veiculo_txt,
    v_servicos_ids,
    v_servicos_nomes,
    'pendente_envio',
    false
  )
  RETURNING * INTO v_novo;

  RETURN jsonb_build_object(
    'avaliacao_id', v_novo.id,
    'token_publico', v_novo.token_publico,
    'status', v_novo.status,
    'nota', v_novo.nota,
    'ja_avaliado', false,
    'cliente_nome', v_exec.cliente_nome,
    'cliente_telefone', v_exec.cliente_telefone,
    'veiculo_exibicao', v_novo.veiculo_exibicao,
    'servicos_nomes', v_novo.servicos_nomes,
    'oficina_nome', v_tenant_nome
  );
END;
$$;

REVOKE ALL ON FUNCTION public.gerar_link_avaliacao_execucao(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gerar_link_avaliacao_execucao(UUID) TO authenticated;

-- 3. RPC Pública: obter_avaliacao_publica (página /avaliar/:token)
DROP FUNCTION IF EXISTS public.obter_avaliacao_publica(TEXT);
CREATE OR REPLACE FUNCTION public.obter_avaliacao_publica(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_av public.avaliacoes_clientes;
  v_tenant public.tenants;
BEGIN
  SELECT * INTO v_av
  FROM public.avaliacoes_clientes
  WHERE token_publico = trim(COALESCE(p_token, ''))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_tenant
  FROM public.tenants
  WHERE id = v_av.tenant_id;

  RETURN jsonb_build_object(
    'id', v_av.id,
    'token_publico', v_av.token_publico,
    'ja_avaliado', v_av.avaliado_em IS NOT NULL,
    'nota', v_av.nota,
    'tags', v_av.tags,
    'comentario', v_av.comentario,
    'nome_exibicao', v_av.nome_exibicao,
    'veiculo_exibicao', v_av.veiculo_exibicao,
    'servicos_nomes', v_av.servicos_nomes,
    'autoriza_exibicao', v_av.autoriza_exibicao,
    'status', v_av.status,
    'avaliado_em', v_av.avaliado_em,
    'oficina', jsonb_build_object(
      'nome', v_tenant.nome,
      'slug', v_tenant.slug,
      'cidade', v_tenant.cidade,
      'uf', v_tenant.uf,
      'logo_url', v_tenant.logo_url,
      'logo_path', v_tenant.logo_path,
      'telefone', v_tenant.telefone,
      'google_avaliacao_url', v_tenant.google_avaliacao_url
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.obter_avaliacao_publica(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_avaliacao_publica(TEXT) TO anon, authenticated;

-- 4. RPC Pública: enviar_avaliacao_publica
-- REGRA DE MODERAÇÃO:
--   nota < 3 (1 ou 2 estrelas) -> aguardando_tratativa (visivel_publico = false)
--   nota >= 3 (3, 4 ou 5 estrelas) -> publicada (visivel_publico = autoriza_exibicao)
DROP FUNCTION IF EXISTS public.enviar_avaliacao_publica(TEXT, SMALLINT, TEXT[], TEXT, BOOLEAN, TEXT);
CREATE OR REPLACE FUNCTION public.enviar_avaliacao_publica(
  p_token TEXT,
  p_nota SMALLINT,
  p_tags TEXT[] DEFAULT '{}'::text[],
  p_comentario TEXT DEFAULT NULL,
  p_autoriza_exibicao BOOLEAN DEFAULT true,
  p_nome_exibicao TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_av public.avaliacoes_clientes;
  v_google_url TEXT;
  v_novo_status TEXT;
  v_visivel BOOLEAN;
  v_nome_final TEXT;
  v_comentario_limpo TEXT;
BEGIN
  IF p_nota IS NULL OR p_nota < 1 OR p_nota > 5 THEN
    RAISE EXCEPTION 'Informe uma nota válida entre 1 e 5 estrelas.';
  END IF;

  SELECT * INTO v_av
  FROM public.avaliacoes_clientes
  WHERE token_publico = trim(COALESCE(p_token, ''))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Link de avaliação não encontrado ou expirado.';
  END IF;

  IF v_av.avaliado_em IS NOT NULL THEN
    RAISE EXCEPTION 'Este atendimento já foi avaliado anteriormente. Muito obrigado!';
  END IF;

  -- Regra de moderação: menor que 3 estrelas retém para tratativa do dono antes do catálogo
  IF p_nota < 3 THEN
    v_novo_status := 'aguardando_tratativa';
    v_visivel := false;
  ELSE
    v_novo_status := 'publicada';
    v_visivel := COALESCE(p_autoriza_exibicao, true);
  END IF;

  v_nome_final := COALESCE(
    NULLIF(LEFT(TRIM(COALESCE(p_nome_exibicao, '')), 40), ''),
    v_av.nome_exibicao,
    'Cliente'
  );
  v_comentario_limpo := NULLIF(LEFT(TRIM(COALESCE(p_comentario, '')), 600), '');

  UPDATE public.avaliacoes_clientes
  SET
    nota = p_nota,
    tags = COALESCE(p_tags, '{}'::text[]),
    comentario = v_comentario_limpo,
    autoriza_exibicao = COALESCE(p_autoriza_exibicao, true),
    nome_exibicao = v_nome_final,
    status = v_novo_status,
    visivel_publico = v_visivel,
    avaliado_em = now(),
    updated_at = now()
  WHERE id = v_av.id;

  SELECT google_avaliacao_url INTO v_google_url
  FROM public.tenants
  WHERE id = v_av.tenant_id;

  RETURN jsonb_build_object(
    'sucesso', true,
    'nota', p_nota,
    'status', v_novo_status,
    'visivel_publico', v_visivel,
    'sugerir_google', (p_nota >= 4 AND COALESCE(TRIM(v_google_url), '') <> ''),
    'google_avaliacao_url', v_google_url
  );
END;
$$;

REVOKE ALL ON FUNCTION public.enviar_avaliacao_publica(TEXT, SMALLINT, TEXT[], TEXT, BOOLEAN, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enviar_avaliacao_publica(TEXT, SMALLINT, TEXT[], TEXT, BOOLEAN, TEXT) TO anon, authenticated;

-- 5. RPC Pública: obter_avaliacoes_publicas_oficina (Catálogo, Agendamento e Orçamento Público)
DROP FUNCTION IF EXISTS public.obter_avaliacoes_publicas_oficina(UUID, UUID[], INTEGER);
CREATE OR REPLACE FUNCTION public.obter_avaliacoes_publicas_oficina(
  p_tenant_id UUID,
  p_servico_ids UUID[] DEFAULT NULL,
  p_limite INTEGER DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total INTEGER := 0;
  v_media NUMERIC := 0;
  v_lista JSONB := '[]'::jsonb;
  v_por_servico JSONB := '{}'::jsonb;
  v_limite_seguro INTEGER := LEAST(GREATEST(COALESCE(p_limite, 12), 1), 30);
BEGIN
  SELECT
    COUNT(*)::integer,
    COALESCE(ROUND(AVG(nota)::numeric, 1), 0)
  INTO v_total, v_media
  FROM public.avaliacoes_clientes
  WHERE tenant_id = p_tenant_id
    AND visivel_publico = true
    AND nota IS NOT NULL;

  -- Agregado de média e contagem por servico_id (para exibir selo ⭐ em cada serviço do catálogo)
  SELECT COALESCE(
    jsonb_object_agg(
      srv_id::text,
      jsonb_build_object('media', media_srv, 'total', total_srv)
    ),
    '{}'::jsonb
  )
  INTO v_por_servico
  FROM (
    SELECT
      unnest(a.servicos_ids) AS srv_id,
      ROUND(AVG(a.nota)::numeric, 1) AS media_srv,
      COUNT(*)::integer AS total_srv
    FROM public.avaliacoes_clientes a
    WHERE a.tenant_id = p_tenant_id
      AND a.visivel_publico = true
      AND a.nota IS NOT NULL
    GROUP BY 1
  ) sub;

  -- Lista de depoimentos públicos (priorizando serviços solicitados quando p_servico_ids é informado)
  SELECT COALESCE(jsonb_agg(item), '[]'::jsonb)
  INTO v_lista
  FROM (
    SELECT jsonb_build_object(
      'id', a.id,
      'nota', a.nota,
      'tags', a.tags,
      'comentario', a.comentario,
      'nome_exibicao', CASE WHEN a.autoriza_exibicao THEN COALESCE(a.nome_exibicao, 'Cliente') ELSE 'Cliente Verificado' END,
      'veiculo_exibicao', CASE WHEN a.autoriza_exibicao THEN a.veiculo_exibicao ELSE NULL END,
      'servicos_nomes', a.servicos_nomes,
      'destaque', a.destaque,
      'resposta_oficina', a.resposta_oficina,
      'avaliado_em', a.avaliado_em,
      'corresponde_servico', (p_servico_ids IS NOT NULL AND a.servicos_ids && p_servico_ids)
    ) AS item
    FROM public.avaliacoes_clientes a
    WHERE a.tenant_id = p_tenant_id
      AND a.visivel_publico = true
      AND a.nota IS NOT NULL
    ORDER BY
      (p_servico_ids IS NOT NULL AND a.servicos_ids && p_servico_ids) DESC,
      a.destaque DESC,
      (a.comentario IS NOT NULL) DESC,
      a.nota DESC,
      a.avaliado_em DESC NULLS LAST
    LIMIT v_limite_seguro
  ) q;

  RETURN jsonb_build_object(
    'total', v_total,
    'media', v_media,
    'por_servico', v_por_servico,
    'itens', v_lista
  );
END;
$$;

REVOKE ALL ON FUNCTION public.obter_avaliacoes_publicas_oficina(UUID, UUID[], INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_avaliacoes_publicas_oficina(UUID, UUID[], INTEGER) TO anon, authenticated;

-- 6. RPC Interna: moderar_avaliacao_cliente (publicar, ocultar, destacar, responder, marcar tratativa)
DROP FUNCTION IF EXISTS public.moderar_avaliacao_cliente(UUID, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.moderar_avaliacao_cliente(
  p_avaliacao_id UUID,
  p_acao TEXT,
  p_resposta TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_av public.avaliacoes_clientes;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.';
  END IF;

  SELECT * INTO v_av
  FROM public.avaliacoes_clientes
  WHERE id = p_avaliacao_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Avaliação não encontrada.';
  END IF;

  IF NOT public.tem_papel(v_av.tenant_id, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado. Apenas donos e gerentes podem moderar avaliações.';
  END IF;

  IF p_acao = 'publicar' THEN
    UPDATE public.avaliacoes_clientes
    SET status = 'publicada',
        visivel_publico = true,
        tratativa_resolvida_em = COALESCE(tratativa_resolvida_em, now()),
        updated_at = now()
    WHERE id = p_avaliacao_id;
  ELSIF p_acao = 'ocultar' THEN
    UPDATE public.avaliacoes_clientes
    SET status = 'oculta',
        visivel_publico = false,
        destaque = false,
        tratativa_resolvida_em = COALESCE(tratativa_resolvida_em, now()),
        updated_at = now()
    WHERE id = p_avaliacao_id;
  ELSIF p_acao = 'destacar' THEN
    UPDATE public.avaliacoes_clientes
    SET destaque = true,
        updated_at = now()
    WHERE id = p_avaliacao_id;
  ELSIF p_acao = 'remover_destaque' THEN
    UPDATE public.avaliacoes_clientes
    SET destaque = false,
        updated_at = now()
    WHERE id = p_avaliacao_id;
  ELSIF p_acao = 'responder' THEN
    UPDATE public.avaliacoes_clientes
    SET resposta_oficina = NULLIF(LEFT(TRIM(COALESCE(p_resposta, '')), 600), ''),
        respondido_oficina_em = CASE WHEN NULLIF(TRIM(COALESCE(p_resposta, '')), '') IS NOT NULL THEN now() ELSE NULL END,
        updated_at = now()
    WHERE id = p_avaliacao_id;
  ELSE
    RAISE EXCEPTION 'Ação de moderação inválida: %', p_acao;
  END IF;

  RETURN jsonb_build_object('sucesso', true, 'avaliacao_id', p_avaliacao_id, 'acao', p_acao);
END;
$$;

REVOKE ALL ON FUNCTION public.moderar_avaliacao_cliente(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.moderar_avaliacao_cliente(UUID, TEXT, TEXT) TO authenticated;

-- 7. Atualiza catalogo_publico para já retornar avaliações verificadas no mesmo payload
CREATE OR REPLACE FUNCTION public.catalogo_publico(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant tenants;
  v_result jsonb;
  v_agendamento_online_liberado boolean;
  v_sinal_pix_liberado boolean;
BEGIN
  SELECT * INTO v_tenant FROM tenants WHERE slug = lower(trim(p_slug));
  IF NOT FOUND THEN
    RETURN null;
  END IF;

  v_agendamento_online_liberado := (
    COALESCE(v_tenant.agendamento_online_ativo, true)
    AND public.tenant_tem_feature(v_tenant.id, 'agendamento_online')
  );

  v_sinal_pix_liberado := (
    COALESCE(v_tenant.sinal_ativo, false)
    AND public.tenant_tem_feature(v_tenant.id, 'sinal_pix')
  );

  SELECT jsonb_build_object(
    'oficina', jsonb_build_object(
      'id', v_tenant.id,
      'nome', v_tenant.nome,
      'cidade', v_tenant.cidade,
      'uf', v_tenant.uf,
      'telefone', v_tenant.telefone,
      'capa_path', v_tenant.capa_path,
      'agendamento_online_ativo', v_agendamento_online_liberado,
      'sinal_pix_ativo', v_sinal_pix_liberado
    ),
    'categorias', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'nome', c.nome, 'descricao', c.descricao
      ) ORDER BY c.ordem), '[]'::jsonb)
      FROM categorias_veiculo c
      WHERE c.tenant_id = v_tenant.id AND c.ativo
    ),
    'combos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', cb.id,
        'nome', cb.nome,
        'descricao_publica', cb.descricao_publica,
        'codigo', cb.codigo,
        'foto_path', cb.foto_path,
        'servicos', (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', s.id,
            'nome', s.nome,
            'codigo', s.codigo
          ) ORDER BY cs.ordem), '[]'::jsonb)
          FROM combo_servicos cs
          JOIN servicos s ON s.id = cs.servico_id
          WHERE cs.combo_id = cb.id
        ),
        'precos', (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
            'categoria_id', cp.categoria_id,
            'preco_base', cp.preco_base
          )), '[]'::jsonb)
          FROM combo_precos cp
          WHERE cp.combo_id = cb.id
        )
      ) ORDER BY cb.ordem), '[]'::jsonb)
      FROM combos cb
      WHERE cb.tenant_id = v_tenant.id AND cb.ativo AND cb.publico
    ),
    'servicos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.nome, 'grupo', s.grupo,
        'codigo', s.codigo, 'tom', s.tom,
        'descricao_publica', s.descricao_publica,
        'sob_consulta', s.sob_consulta,
        'foto_path', s.foto_path,
        'precos', (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
            'categoria_id', sp.categoria_id,
            'preco_base', sp.preco_base
          )), '[]'::jsonb)
          FROM servico_precos sp
          WHERE sp.servico_id = s.id AND sp.ativo
        )
      ) ORDER BY s.grupo, s.ordem), '[]'::jsonb)
      FROM servicos s
      WHERE s.tenant_id = v_tenant.id AND s.ativo AND s.publico
    ),
    'grupo_fotos', (
      SELECT coalesce(jsonb_object_agg(g.grupo_slug, g.foto_path), '{}'::jsonb)
      FROM tenant_grupo_fotos g WHERE g.tenant_id = v_tenant.id
    ),
    'avaliacoes', public.obter_avaliacoes_publicas_oficina(v_tenant.id, NULL, 12)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- 8. Verificação Anti-PGRST203: assinatura única para todas as novas funções
DO $$
DECLARE
  v_fn TEXT;
  v_count INTEGER;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'gerar_link_avaliacao_execucao',
    'obter_avaliacao_publica',
    'enviar_avaliacao_publica',
    'obter_avaliacoes_publicas_oficina',
    'moderar_avaliacao_cliente',
    'catalogo_publico'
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
