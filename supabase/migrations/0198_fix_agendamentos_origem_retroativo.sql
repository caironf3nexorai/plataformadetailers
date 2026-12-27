-- ============================================================================
-- Migration 0198: Libera origem 'retroativo' em public.agendamentos
-- Corrige erro PG-23514 (agendamentos_origem_check) ao lançar atendimento
-- retroativo avulso (p_agendamento_id IS NULL) via lancar_atendimento_retroativo
-- ============================================================================

BEGIN;

ALTER TABLE public.agendamentos
  DROP CONSTRAINT IF EXISTS agendamentos_origem_check;

ALTER TABLE public.agendamentos
  ADD CONSTRAINT agendamentos_origem_check CHECK (
    origem = ANY (ARRAY[
      'interno'::text,
      'online'::text,
      'agendamento_online'::text,
      'balcao'::text,
      'orcamento'::text,
      'retroativo'::text
    ])
  );

COMMIT;
