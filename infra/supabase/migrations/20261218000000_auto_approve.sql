-- No manual approval: a card is needed to publish (a plan or the Starter trial in Stripe Checkout),
-- so every account may deploy as soon as it exists, and the plan decides what runs.
alter table public.profiles alter column can_deploy set default true;
update public.profiles set can_deploy = true where not can_deploy;
