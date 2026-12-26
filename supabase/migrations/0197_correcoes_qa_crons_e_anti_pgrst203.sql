-- ============================================================================
-- Migration 0197: Correções de QA de Produção
-- 1) Corrige cron_processar_lembretes_whatsapp_todos_tenants (remove coluna inexistente t.ativo)
-- 2) Corrige cron_gerar_notificacoes_retorno (preenche destino/papel_minimo e inclui tipo 'oportunidade_retorno')
-- 3) Elimina sobrecargas PGRST203 em validar_cupom e buscar_agendamentos
-- 4) Atualiza admin_atualizar_nome_oficina para suportar p_novo_slug opcional sem sobrecarga
-- 5) Auditoria pg_proc garantindo 0 sobrecargas em todo o schema public
-- ============================================================================

BEGIN;

-- 1. Atualizar CHECK de tipo em notificacoes para incluir 'oportunidade_retorno'
ALTER TABLE public.notificacoes
  DROP CONSTRAINT IF EXISTS notificacoes_tipo_check;

ALTER TABLE public.notificacoes
  ADD CONSTRAINT notificacoes_tipo_check CHECK (
    tipo = ANY (ARRAY[
      'orcamento_aprovado'::text,
      'agendamento_novo'::text,
      'feedback_respondido'::text,
      'feedback_novo'::text,
      'erro_sistema'::text,
      'downgrade_oficina'::text,
      'nova_oficina'::text,
      'sistema_geral'::text,
      'oportunidade_retorno'::text
    ])
  );

-- 2. Corrigir cron_gerar_notificacoes_retorno (destino + papel_minimo obrigatórios)
CREATE OR REPLACE FUNCTION public.cron_gerar_notificacoes_retorno()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  r_tenant RECORD;
  v_total_vencidas INTEGER;
  v_total_proximas INTEGER;
  v_ja_notificado BOOLEAN;
BEGIN
  FOR r_tenant IN SELECT id FROM public.tenants LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.notificacoes
      WHERE tenant_id = r_tenant.id
        AND tipo = 'oportunidade_retorno'
        AND created_at >= (now() - interval '20 hours')
    ) INTO v_ja_notificado;

    IF NOT v_ja_notificado THEN
      WITH ultimos_atendimentos AS (
        SELECT DISTINCT ON (a.cliente_id, a.veiculo_id)
          a.cliente_id,
          a.veiculo_id,
          a.servico_id,
          COALESCE(s.nome, 'Atendimento Geral') AS servico_nome,
          COALESCE(e.finalizado_em, a.inicio, a.created_at) AS data_conclusao
        FROM public.agendamentos a
        LEFT JOIN public.execucoes e ON e.agendamento_id = a.id
        LEFT JOIN public.servicos s ON s.id = a.servico_id
        WHERE a.tenant_id = r_tenant.id
          AND (a.status = 'concluido' OR e.status = 'finalizado')
          AND a.cliente_id IS NOT NULL
          AND a.veiculo_id IS NOT NULL
        ORDER BY a.cliente_id, a.veiculo_id, COALESCE(e.finalizado_em, a.inicio, a.created_at) DESC
      ),
      oportunidades AS (
        SELECT
          CASE
            WHEN (CURRENT_DATE - u.data_conclusao::date) >= r.dias_retorno THEN 'vencido'
            WHEN (CURRENT_DATE - u.data_conclusao::date) >= (r.dias_retorno - 7) THEN 'proximo'
            ELSE 'em_dia'
          END AS status_retorno
        FROM ultimos_atendimentos u
        JOIN public.clientes c ON c.id = u.cliente_id AND c.ativo = true
        JOIN public.veiculos v ON v.id = u.veiculo_id AND v.ativo = true
        CROSS JOIN LATERAL (
          SELECT reg.dias_retorno
          FROM public.regras_retorno_tenant reg
          WHERE reg.tenant_id = r_tenant.id AND reg.ativo = true
            AND (
              reg.servico_id = u.servico_id
              OR (reg.palavra_chave IS NOT NULL AND u.servico_nome ~* reg.palavra_chave)
            )
          ORDER BY (CASE WHEN reg.servico_id = u.servico_id THEN 1 ELSE 2 END) ASC, reg.ordem ASC
          LIMIT 1
        ) r
      )
      SELECT
        COUNT(*) FILTER (WHERE status_retorno = 'vencido'),
        COUNT(*) FILTER (WHERE status_retorno = 'proximo')
      INTO v_total_vencidas, v_total_proximas
      FROM oportunidades;

      IF (COALESCE(v_total_vencidas, 0) + COALESCE(v_total_proximas, 0)) > 0 THEN
        INSERT INTO public.notificacoes (
          tenant_id,
          destino,
          papel_minimo,
          tipo,
          titulo,
          mensagem,
          link,
          metadata
        ) VALUES (
          r_tenant.id,
          'oficina',
          'gerente',
          'oportunidade_retorno',
          format('Oportunidades de Retorno: %s manutenções pendentes', (v_total_vencidas + v_total_proximas)),
          format('Você tem %s manutenções vencidas e %s previstas para os próximos 7 dias. Clique para contatar via WhatsApp.', v_total_vencidas, v_total_proximas),
          '/clientes?aba=oportunidades',
          jsonb_build_object('vencidas', v_total_vencidas, 'proximas', v_total_proximas)
        );
      END IF;
    END IF;
  END LOOP;
END;
$function$;

-- 3. Corrigir cron_processar_lembretes_whatsapp_todos_tenants (remover t.ativo inexistente)
CREATE OR REPLACE FUNCTION public.cron_processar_lembretes_whatsapp_todos_tenants()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_system BOOLEAN;
  r_tenant RECORD;
  v_tenants_processados INTEGER := 0;
  v_erros INTEGER := 0;
BEGIN
  v_is_system := (auth.role() = 'service_role' OR session_user IN ('postgres', 'supabase_admin'));
  IF NOT v_is_system THEN
    RAISE EXCEPTION 'Acesso negado: função exclusiva de agendamento interno (pg_cron / service_role).';
  END IF;

  FOR r_tenant IN
    SELECT t.id, t.nome
    FROM public.tenants t
  LOOP
    BEGIN
      PERFORM public.gerar_fila_lembretes_whatsapp(r_tenant.id);
      v_tenants_processados := v_tenants_processados + 1;
    EXCEPTION WHEN OTHERS THEN
      v_erros := v_erros + 1;
      RAISE WARNING '[Cron WhatsApp Multi-Tenant] Erro no tenant % (%): %', r_tenant.id, r_tenant.nome, SQLERRM;
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'sucesso', true,
    'tenants_processados', v_tenants_processados,
    'erros', v_erros,
    'executado_em', now()
  );
END;
$function$;

-- 4. Remover sobrecargas PGRST203 (manter apenas 1 assinatura canônica por nome)
DROP FUNCTION IF EXISTS public.validar_cupom(text, text);
DROP FUNCTION IF EXISTS public.buscar_agendamentos(uuid, date, date, text[], text, integer, integer);

-- 5. Atualizar admin_atualizar_nome_oficina para suportar p_novo_slug opcional (assinatura única canônica)
DROP FUNCTION IF EXISTS public.admin_atualizar_nome_oficina(uuid, text, boolean);

CREATE OR REPLACE FUNCTION public.admin_atualizar_nome_oficina(
  p_tenant_id uuid,
  p_novo_nome text,
  p_ignorar_cooldown boolean DEFAULT false,
  p_novo_slug text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_nome_limpo TEXT;
  v_slug_custom TEXT;
  v_novo_slug TEXT;
  v_tenant RECORD;
  v_dias_restantes INT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Acesso negado: apenas administradores da plataforma podem alterar o nome da oficina.';
  END IF;

  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'ID da oficina é obrigatório.';
  END IF;

  v_nome_limpo := TRIM(p_novo_nome);
  IF v_nome_limpo IS NULL OR LENGTH(v_nome_limpo) < 2 THEN
    RAISE EXCEPTION 'O nome da oficina deve ter pelo menos 2 caracteres.';
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Oficina não encontrada.';
  END IF;

  IF NOT p_ignorar_cooldown AND v_tenant.nome_alterado_em IS NOT NULL AND v_tenant.nome_alterado_em > (now() - interval '15 days') THEN
    v_dias_restantes := CEIL(EXTRACT(EPOCH FROM ((v_tenant.nome_alterado_em + interval '15 days') - now())) / 86400.0);
    RAISE EXCEPTION 'O nome desta oficina foi alterado recentemente. Faltam % dia(s) para o intervalo de 15 dias. Marque a opção de ignorar intervalo caso necessário.', v_dias_restantes;
  END IF;

  v_slug_custom := LOWER(REGEXP_REPLACE(TRIM(COALESCE(p_novo_slug, '')), '[^a-z0-9-]+', '', 'g'));
  IF v_slug_custom <> '' THEN
    IF EXISTS (SELECT 1 FROM public.tenants WHERE slug = v_slug_custom AND id <> p_tenant_id) THEN
      RAISE EXCEPTION 'O slug "%" já está em uso por outra oficina.', v_slug_custom;
    END IF;
    v_novo_slug := v_slug_custom;
  ELSE
    v_novo_slug := public.gerar_slug_oficina(v_nome_limpo, p_tenant_id);
  END IF;

  UPDATE public.tenants
  SET nome = v_nome_limpo,
      slug = v_novo_slug,
      nome_alterado_em = now(),
      updated_at = now()
  WHERE id = p_tenant_id;

  INSERT INTO public.admin_auditoria (
    admin_user_id, acao, entidade, entidade_id, valor_anterior, valor_novo
  ) VALUES (
    auth.uid(),
    'admin_alterar_nome_oficina',
    'tenants',
    p_tenant_id::text,
    jsonb_build_object('nome', v_tenant.nome, 'slug', v_tenant.slug),
    jsonb_build_object('nome', v_nome_limpo, 'slug', v_novo_slug, 'ignorado_cooldown', p_ignorar_cooldown)
  );

  RETURN jsonb_build_object(
    'success', true,
    'id', p_tenant_id,
    'nome', v_nome_limpo,
    'slug', v_novo_slug,
    'nome_alterado_em', now()
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_atualizar_nome_oficina(uuid, text, boolean, text) TO authenticated;

-- 6. Auditoria estrita Anti-PGRST203 em TODO o schema public
DO $$
DECLARE
  v_overloads TEXT;
BEGIN
  SELECT string_agg(proname || ' (' || cnt || ')', ', ')
  INTO v_overloads
  FROM (
    SELECT p.proname, count(*) AS cnt
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
    GROUP BY p.proname
    HAVING count(*) > 1
  ) sub;

  IF v_overloads IS NOT NULL THEN
    RAISE EXCEPTION 'ANTI-PGRST203 FALHOU: funções sobrecarregadas detectadas em public: %', v_overloads;
  END IF;
END $$;

COMMIT;
