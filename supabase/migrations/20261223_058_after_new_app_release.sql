-- 058 · RUN ONLY AFTER the new web version is live and Android users have the new APK.
-- Older app versions still use both of these.
BEGIN;

-- Phone login is resolved inside the auth-email function now; the client no longer calls this.
REVOKE EXECUTE ON FUNCTION public.app_9e1318caf6_login_email(text) FROM PUBLIC, anon, authenticated;

-- Sellers' phone numbers are only for signed-in people.
REVOKE SELECT ON public.app_9e1318caf6_market_items FROM anon;
GRANT SELECT (id, user_id, title, category, price_etb, description, created_at, photos, address, delivery, status)
  ON public.app_9e1318caf6_market_items TO anon;

COMMIT;
NOTIFY pgrst, 'reload schema';
