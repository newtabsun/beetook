-- 039 checks: Rank by earnings_balance. Everything rolls back (block ends with RAISE EXCEPTION).
DO $$
DECLARE
  u1 uuid; u2 uuid; u3 uuid; u4 uuid; lo uuid; hi uuid; ok text := ''; n int; v bigint; rk bigint; rk_lo bigint; rk_hi bigint; prev bigint;
  r record; sorted boolean := true;
BEGIN
  SELECT user_id INTO u1 FROM app_9e1318caf6_wallets ORDER BY user_id LIMIT 1;
  SELECT user_id INTO u2 FROM app_9e1318caf6_wallets WHERE user_id <> u1 ORDER BY user_id LIMIT 1;
  SELECT user_id INTO u3 FROM app_9e1318caf6_wallets WHERE user_id NOT IN (u1, u2) ORDER BY user_id LIMIT 1;
  SELECT user_id INTO u4 FROM app_9e1318caf6_wallets WHERE user_id NOT IN (u1, u2, u3) ORDER BY user_id LIMIT 1;

  -- u1 clearly first; u2 and u3 tie; u4 has 0 earnings but a big Purchased balance (must NOT matter)
  UPDATE app_9e1318caf6_wallets SET earnings_balance = 9000000000000 WHERE user_id = u1;
  UPDATE app_9e1318caf6_wallets SET earnings_balance = 8000000000000 WHERE user_id IN (u2, u3);
  UPDATE app_9e1318caf6_wallets SET earnings_balance = 0, purchased_balance = 99000000000000 WHERE user_id = u4;
  SELECT CASE WHEN p2.public_id < p3.public_id THEN u2 ELSE u3 END, CASE WHEN p2.public_id < p3.public_id THEN u3 ELSE u2 END
    INTO lo, hi FROM app_9e1318caf6_profiles p2, app_9e1318caf6_profiles p3 WHERE p2.id = u2 AND p3.id = u3;

  -- R1. caller u1: ranked 1st, sees ONLY own amount
  PERFORM set_config('request.jwt.claim.sub', u1::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  SELECT rank, earnings INTO rk, v FROM app_9e1318caf6_rank_top() WHERE id = u1;
  SELECT count(*) INTO n FROM app_9e1318caf6_rank_top() WHERE earnings IS NOT NULL AND id <> u1;
  ok := ok || format('R1_first_and_own_amount_only rank=%s own=%s others_with_amount=%s %s; ', rk, v, n,
    CASE WHEN rk = 1 AND v = 9000000000000 AND n = 0 THEN 'PASS' ELSE 'FAIL' END);

  -- R2. tie: smaller public_id first
  SELECT rank INTO rk_lo FROM app_9e1318caf6_rank_top() WHERE id = lo;
  SELECT rank INTO rk_hi FROM app_9e1318caf6_rank_top() WHERE id = hi;
  ok := ok || format('R2_tie_by_public_id lo=%s hi=%s %s; ', rk_lo, rk_hi, CASE WHEN rk_lo = 2 AND rk_hi = 3 THEN 'PASS' ELSE 'FAIL' END);

  -- R3. Purchased balance is ignored: u4 (0 earnings, huge Purchased) is not ranked and not listed for others
  SELECT count(*) INTO n FROM app_9e1318caf6_rank_top() WHERE id = u4;
  ok := ok || format('R3_purchased_ignored listed=%s %s; ', n, CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END);

  -- R4. caller u4 (0 earnings): own row present, rank NULL, own amount 0, nobody else's amount visible
  PERFORM set_config('request.jwt.claim.sub', u4::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true);
  SELECT rank, earnings INTO rk, v FROM app_9e1318caf6_rank_top() WHERE id = u4;
  SELECT count(*) INTO n FROM app_9e1318caf6_rank_top() WHERE earnings IS NOT NULL AND id <> u4;
  ok := ok || format('R4_zero_earner rank=%s own=%s others_with_amount=%s %s; ', coalesce(rk::text, 'NULL'), v, n,
    CASE WHEN rk IS NULL AND v = 0 AND n = 0 AND EXISTS (SELECT 1 FROM app_9e1318caf6_rank_top() WHERE id = u4) THEN 'PASS' ELSE 'FAIL' END);

  -- R5. guest (no user): ranking visible, no amount at all
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  SELECT count(*) INTO n FROM app_9e1318caf6_rank_top() WHERE earnings IS NOT NULL;
  SELECT rank INTO rk FROM app_9e1318caf6_rank_top() WHERE id = u1;
  ok := ok || format('R5_guest_no_amounts amounts=%s u1_rank=%s %s; ', n, rk, CASE WHEN n = 0 AND rk = 1 THEN 'PASS' ELSE 'FAIL' END);

  -- R6. rows come ordered by rank (NULL last), at most 50 ranked rows + the caller
  prev := 0;
  FOR r IN SELECT rank FROM app_9e1318caf6_rank_top() LOOP
    IF r.rank IS NOT NULL THEN IF r.rank <= prev THEN sorted := false; END IF; prev := r.rank; END IF;
  END LOOP;
  SELECT count(*) INTO n FROM app_9e1318caf6_rank_top();
  ok := ok || format('R6_order_and_limit rows=%s %s; ', n, CASE WHEN sorted AND n <= 51 THEN 'PASS' ELSE 'FAIL' END);

  -- R7. grants: guests and signed-in users can call it, PUBLIC cannot be relied on
  ok := ok || format('R7_grants %s; ', CASE WHEN has_function_privilege('anon', 'public.app_9e1318caf6_rank_top()', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.app_9e1318caf6_rank_top()', 'EXECUTE') THEN 'PASS' ELSE 'FAIL' END);

  RAISE EXCEPTION 'RANK_TEST_REPORT %', ok;
END $$;
