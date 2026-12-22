-- =============================================================================
-- FAREGAS — MIGRACIÓN BANCARIA MÍNIMA (FASE 2: VALIDACIÓN E ÍNDICE EN LÍNEA)
-- =============================================================================
-- Ejecutar FUERA de bloque BEGIN...COMMIT, inmediatamente después de Fase 1.
-- Solo adquiere ShareUpdateExclusiveLock en fg_pago (NO bloquea SELECT ni DML).
-- Cero bloqueos sobre tablas de FARENET.
--
-- Ejecución:
--   psql -X -v ON_ERROR_STOP=1 -h <HOST> -U <ROL_PROPIETARIO_FG> -d inspeccion \
--        -f modules/faregas/database/migrations/013_fg_cuenta_bancaria_minima_fase2_online.sql
-- =============================================================================

SET lock_timeout = '5s';

ALTER TABLE public.fg_pago VALIDATE CONSTRAINT fk_fg_pago_cuenta_bancaria;
ALTER TABLE public.fg_pago VALIDATE CONSTRAINT ck_fg_pago_cuenta_bancaria;

CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_fg_pago_cuenta_bancaria
    ON public.fg_pago (cuenta_bancaria_key)
    WHERE cuenta_bancaria_key IS NOT NULL;

