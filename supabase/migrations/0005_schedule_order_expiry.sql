-- Expire unconfirmed orders every 10 minutes, so their stock comes back even if nobody else orders.
create extension if not exists pg_cron;
select cron.schedule('bayam-expire-orders', '*/10 * * * *', $$select public.expire_pending_orders(null)$$);
