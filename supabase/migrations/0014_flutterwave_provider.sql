-- 0014: Flutterwave as a third payment provider (card and MTN / Orange mobile money, hosted checkout).
alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments add constraint payments_provider_check check (provider in ('stripe','notchpay','flutterwave'));
