-- ==============================================================================
-- MIGRAÇÃO 0193: CORRIGE RPC excluir_orcamento (REMOVE REFERÊNCIA INEXISTENTE A
-- termos_garantia.orcamento_id — ERRO PG-42703)
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.excluir_orcamento(UUID);

CREATE OR REPLACE FUNCTION public.excluir_orcamento(p_orcamento_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_orcamento public.orcamentos;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  SELECT * INTO v_orcamento
  FROM public.orcamentos
  WHERE id = p_orcamento_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Orçamento não encontrado.';
  END IF;

  IF NOT (v_orcamento.tenant_id IN (SELECT public.meus_tenants()))
     OR NOT public.tem_papel(v_orcamento.tenant_id, ARRAY['dono', 'gerente']::app_role[]) THEN
    RAISE EXCEPTION 'Acesso negado. Apenas donos e gerentes podem excluir orçamentos.';
  END IF;

  -- Se tiver agendamento vinculado ativo, bloqueia exclusão
  IF v_orcamento.agendamento_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.agendamentos
      WHERE id = v_orcamento.agendamento_id
        AND status NOT IN ('cancelado')
    ) THEN
      RAISE EXCEPTION 'Este orçamento possui um agendamento ativo. Cancele o agendamento antes de excluir o orçamento.';
    ELSE
      UPDATE public.orcamentos
      SET agendamento_id = NULL
      WHERE id = p_orcamento_id;
    END IF;
  END IF;

  -- Exclusão segura em cascata apenas das tabelas filhas reais de orcamentos
  IF to_regclass('public.orcamento_fotos') IS NOT NULL THEN
    DELETE FROM public.orcamento_fotos WHERE orcamento_id = p_orcamento_id;
  END IF;

  IF to_regclass('public.orcamento_nivel_itens') IS NOT NULL THEN
    DELETE FROM public.orcamento_nivel_itens
    WHERE nivel_id IN (
      SELECT id FROM public.orcamento_niveis WHERE orcamento_id = p_orcamento_id
    );
  END IF;

  IF to_regclass('public.orcamento_niveis') IS NOT NULL THEN
    DELETE FROM public.orcamento_niveis WHERE orcamento_id = p_orcamento_id;
  END IF;

  BEGIN
    DELETE FROM public.orcamentos WHERE id = p_orcamento_id;
  EXCEPTION
    WHEN foreign_key_violation THEN
      UPDATE public.orcamentos
      SET status = 'cancelado', updated_at = now()
      WHERE id = p_orcamento_id;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.excluir_orcamento(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.excluir_orcamento(UUID) TO authenticated;

COMMIT;
