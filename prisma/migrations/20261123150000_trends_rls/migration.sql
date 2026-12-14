-- Apply the same Row Level Security posture as 20261113000000_enable_rls to
-- the tables added by the Trends module. Idempotent so it is safe to re-run on
-- an existing database (it never drops data).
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
