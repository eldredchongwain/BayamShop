-- 0018: privacy page promise: restock requests are kept until the seller has told the buyer, 6 months at most.
select cron.schedule('bayam-restock-cleanup', '17 3 * * *',
  $$delete from public.restock_requests where created_at < now() - interval '6 months' or notified_at < now() - interval '7 days'$$);
