/* ---------- Refunds ----------
   Money is only returned through begin_refund -> (provider call) -> complete_refund.
   - begin_refund claims the refund first, so two clicks (or two admins) can never ask the
     provider for the money twice: only one active refund row can exist per order.
   - complete_refund runs after the provider accepted it: it marks the order refunded and,
     if asked, puts the stock (and promo code use) back.
   - fail_refund releases the claim when the provider refused, so it can be retried.
   Orders that were paid through a provider can no longer be cancelled or refunded by just
   changing their status, because that would leave the customer's money untouched. */

create table public.refunds (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id) on delete cascade,
  provider     text not null check (provider in ('stripe', 'paystack', 'manual')),
  -- Set once the provider accepts the refund.
  provider_ref text,
  amount       int  not null check (amount > 0),
  currency     public.currency_code not null,
  -- initiating: claimed, provider not answered yet. pending: provider accepted, money still on its way.
  status       text not null check (status in ('initiating', 'pending', 'succeeded', 'failed')),
  restock      boolean not null,
  note         text,
  actor_id     uuid,
  raw          jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index refunds_order_idx on public.refunds (order_id);
-- At most one live refund per order: this is what makes the claim atomic.
create unique index refunds_one_active_per_order on public.refunds (order_id)
  where status in ('initiating', 'pending', 'succeeded');

alter table public.refunds enable row level security;
revoke all on public.refunds from anon;
revoke insert, update, delete, truncate on public.refunds from authenticated;
create policy "admins read refunds" on public.refunds
  for select to authenticated using (private.is_admin());

/* ---------- set_order_status: provider-paid orders must go through a refund ---------- */

create or replace function public.set_order_status(
  p_order_number text,
  p_status       public.order_status,
  p_note         text default null,
  p_actor        uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_ok    boolean;
begin
  select * into v_order from public.orders where number = p_order_number for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using detail = p_order_number;
  end if;

  v_ok := case v_order.status
    when 'pending_payment' then p_status in ('paid', 'cancelled')
    when 'paid'            then p_status in ('processing', 'cancelled', 'refunded')
    when 'processing'      then p_status in ('shipped', 'cancelled', 'refunded')
    when 'shipped'         then p_status in ('delivered', 'refunded')
    when 'delivered'       then p_status = 'refunded'
    else false
  end;
  if not v_ok then
    raise exception 'INVALID_TRANSITION' using detail = v_order.status::text || ' -> ' || p_status::text;
  end if;

  if p_status in ('cancelled', 'refunded')
     and exists (select 1 from public.payments where order_id = v_order.id and status = 'succeeded') then
    raise exception 'USE_REFUND' using detail = p_order_number;
  end if;

  if p_status = 'cancelled' then
    perform private.restock_order(v_order.id, 'order_cancelled');
  end if;

  update public.orders set status = p_status where id = v_order.id;
  insert into public.order_events (order_id, status, note, actor_id)
  values (v_order.id, p_status, nullif(trim(p_note), ''), p_actor);

  return jsonb_build_object('number', v_order.number, 'status', p_status, 'previous', v_order.status);
end $$;

/* ---------- begin_refund ---------- */
-- p_manual = true records a refund that was already paid outside the system (e.g. from the provider's own
-- dashboard); it may also clear a claim that has been stuck for more than two minutes.

create function public.begin_refund(
  p_order_number text,
  p_manual       boolean,
  p_restock      boolean,
  p_note         text default null,
  p_actor        uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_pay   public.payments;
  v_id    uuid;
begin
  select * into v_order from public.orders where number = p_order_number for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using detail = p_order_number;
  end if;
  if v_order.status not in ('paid', 'processing', 'shipped', 'delivered') then
    raise exception 'INVALID_TRANSITION' using detail = v_order.status::text || ' -> refunded';
  end if;

  if p_manual then
    update public.refunds set status = 'failed', updated_at = now(),
           raw = jsonb_build_object('reason', 'superseded by a manual refund')
    where order_id = v_order.id and status = 'initiating' and created_at < now() - interval '2 minutes';
  else
    select * into v_pay from public.payments
    where order_id = v_order.id and status = 'succeeded' and provider in ('stripe', 'paystack')
    order by created_at limit 1;
    if not found then
      raise exception 'NO_PAYMENT_TO_REFUND' using detail = p_order_number;
    end if;
  end if;

  begin
    insert into public.refunds (order_id, provider, amount, currency, status, restock, note, actor_id)
    values (v_order.id, case when p_manual then 'manual' else v_pay.provider end, v_order.total, v_order.currency,
            'initiating', p_restock, nullif(trim(p_note), ''), p_actor)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'REFUND_IN_PROGRESS' using detail = p_order_number;
  end;

  return jsonb_build_object(
    'refundId', v_id,
    'provider', case when p_manual then 'manual' else v_pay.provider end,
    'providerRef', v_pay.provider_ref,
    'amount', v_order.total,
    'currency', v_order.currency);
end $$;

/* ---------- complete_refund ---------- */

create function public.complete_refund(
  p_refund_id    uuid,
  p_provider_ref text,
  p_status       text,
  p_raw          jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ref   public.refunds;
  v_order public.orders;
begin
  if p_status not in ('pending', 'succeeded') then
    raise exception 'INVALID_REFUND_STATUS' using detail = p_status;
  end if;

  select * into v_ref from public.refunds where id = p_refund_id for update;
  if not found then
    raise exception 'REFUND_NOT_FOUND';
  end if;
  if v_ref.status <> 'initiating' then
    return jsonb_build_object('duplicate', true, 'status', v_ref.status);
  end if;

  select * into v_order from public.orders where id = v_ref.order_id for update;

  update public.refunds
     set status = p_status, provider_ref = p_provider_ref, raw = p_raw, updated_at = now()
   where id = v_ref.id;
  update public.payments set status = 'refunded' where order_id = v_order.id and status = 'succeeded';

  if v_order.status in ('paid', 'processing', 'shipped', 'delivered') then
    if v_ref.restock then
      perform private.restock_order(v_order.id, 'order_refunded');
    end if;
    update public.orders set status = 'refunded' where id = v_order.id;
    insert into public.order_events (order_id, status, note, actor_id)
    values (v_order.id, 'refunded',
            concat(
              'Refunded ', to_char(v_ref.amount / 100.0, 'FM999999990.00'), ' ', v_ref.currency::text,
              case v_ref.provider when 'manual' then ' (paid back outside the system)' else ' via ' || initcap(v_ref.provider) end,
              case when v_ref.restock then '; items returned to stock' else '' end,
              case when v_ref.note is not null then '. ' || v_ref.note else '' end),
            v_ref.actor_id);
  end if;

  return jsonb_build_object('number', v_order.number, 'status', 'refunded', 'refundStatus', p_status);
end $$;

/* ---------- fail_refund ---------- */

create function public.fail_refund(p_refund_id uuid, p_reason text default null) returns void
language sql security definer set search_path = '' as $$
  update public.refunds
     set status = 'failed', updated_at = now(), raw = jsonb_build_object('reason', left(coalesce(p_reason, ''), 300))
   where id = p_refund_id and status = 'initiating';
$$;

revoke all on function public.begin_refund(text, boolean, boolean, text, uuid) from public, anon, authenticated;
revoke all on function public.complete_refund(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.fail_refund(uuid, text) from public, anon, authenticated;
grant execute on function public.begin_refund(text, boolean, boolean, text, uuid) to service_role;
grant execute on function public.complete_refund(uuid, text, text, jsonb) to service_role;
grant execute on function public.fail_refund(uuid, text) to service_role;
