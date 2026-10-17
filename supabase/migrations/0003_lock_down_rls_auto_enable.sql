-- The dashboard's automatic-RLS event trigger must remain installed, but its
-- SECURITY DEFINER helper does not need to be callable through the Data API.
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
