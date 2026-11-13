-- Week 8 security hardening: enable Row Level Security on every application
-- table. The application connects as the "keywordlab" role, which gets a
-- single full-access policy; every other role gets zero rows (no policy).
-- Superusers bypass RLS by design (documented in README).

DO $$
DECLARE
  table_name text;
BEGIN
  FOR table_name IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT LIKE '_prisma%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS keywordlab_app_access ON public.%I', table_name);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY keywordlab_app_access ON public.%I FOR ALL TO keywordlab USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END $$;
