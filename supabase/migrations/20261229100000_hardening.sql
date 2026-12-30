-- Checkout, refund and privacy hardening. Safe to run more than once.
-- Run this whole file in the Supabase SQL Editor.

create table if not exists public.payment_attempts (
  id           uuid primary key default gen_random_uuid(),
  order_number text not null references public.orders (number) on delete cascade,
  provider     text not null check (provider in ('stripe', 'paystack')),
  method       text not null check (method in ('card', 'momo')),
  reference    text not null,
  url          text,
  created_at   timestamptz not null default now(),
  unique (provider, reference)
);
create index if not exists payment_attempts_order_idx on public.payment_attempts (order_number, created_at desc);
alter table public.payment_attempts enable row level security;
revoke all on public.payment_attempts from anon, authenticated;

alter table public.refunds add column if not exists payment_id uuid references public.payments (id) on delete set null;
-- One refund in flight per order, and never two live refunds of the same payment.
drop index if exists public.refunds_one_active_per_order;
create unique index if not exists refunds_one_initiating_per_order on public.refunds (order_id) where status = 'initiating';
create unique index if not exists refunds_one_active_per_payment on public.refunds ((coalesce(payment_id, order_id)))
  where status in ('initiating', 'pending', 'succeeded');

create or replace function public.admin_upsert_product(p_product jsonb, p_original_slug text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cat       uuid;
  v_id        uuid;
  v_old_stock int;
  v_new_stock int := coalesce((p_product ->> 'stock')::int, 0);
  v_slug      text := p_product ->> 'slug';
begin
  select id into v_cat from public.categories where slug = p_product ->> 'category';
  if v_cat is null then
    raise exception 'UNKNOWN_CATEGORY' using detail = p_product ->> 'category';
  end if;

  if p_original_slug is not null then
    select id, stock into v_id, v_old_stock from public.products where slug = p_original_slug for update;
    if v_id is null then
      raise exception 'PRODUCT_NOT_FOUND' using detail = p_original_slug;
    end if;
    -- Refuse the save if orders changed the stock after the form was opened.
    if p_product ->> 'expectedStock' is not null and (p_product ->> 'expectedStock')::int <> v_old_stock then
      raise exception 'STOCK_CHANGED' using detail = v_old_stock::text;
    end if;
    update public.products set
      slug = v_slug, name = p_product ->> 'name', tagline = coalesce(p_product ->> 'tagline', ''),
      category_id = v_cat, size_ml = (p_product ->> 'sizeMl')::int,
      skin_types = array(select jsonb_array_elements_text(coalesce(p_product -> 'skinTypes', '[]'))),
      concerns = array(select jsonb_array_elements_text(coalesce(p_product -> 'concerns', '[]'))),
      ingredients = coalesce(p_product ->> 'ingredients', ''), how_to_use = coalesce(p_product ->> 'howToUse', ''),
      image_path = coalesce(p_product ->> 'imagePath', ''),
      is_new = coalesce((p_product ->> 'isNew')::boolean, false),
      best_seller = coalesce((p_product ->> 'bestSeller')::boolean, false),
      status = (p_product ->> 'status')::public.product_status, stock = v_new_stock
    where id = v_id;
  else
    v_old_stock := 0;
    insert into public.products (
      slug, name, tagline, category_id, size_ml, skin_types, concerns, ingredients, how_to_use,
      image_path, is_new, best_seller, status, stock
    ) values (
      v_slug, p_product ->> 'name', coalesce(p_product ->> 'tagline', ''), v_cat, (p_product ->> 'sizeMl')::int,
      array(select jsonb_array_elements_text(coalesce(p_product -> 'skinTypes', '[]'))),
      array(select jsonb_array_elements_text(coalesce(p_product -> 'concerns', '[]'))),
      coalesce(p_product ->> 'ingredients', ''), coalesce(p_product ->> 'howToUse', ''),
      coalesce(p_product ->> 'imagePath', ''),
      coalesce((p_product ->> 'isNew')::boolean, false), coalesce((p_product ->> 'bestSeller')::boolean, false),
      (p_product ->> 'status')::public.product_status, v_new_stock
    ) returning id into v_id;
  end if;

  insert into public.product_prices (product_id, currency, amount, compare_at) values
    (v_id, 'GBP', (p_product -> 'price' ->> 'GBP')::int, (p_product -> 'compareAt' ->> 'GBP')::int),
    (v_id, 'GHS', (p_product -> 'price' ->> 'GHS')::int, (p_product -> 'compareAt' ->> 'GHS')::int)
  on conflict (product_id, currency) do update
    set amount = excluded.amount, compare_at = excluded.compare_at;

  if v_new_stock <> v_old_stock then
    insert into public.inventory_movements (product_id, delta, reason)
    values (v_id, v_new_stock - v_old_stock, case when p_original_slug is null then 'initial' else 'admin_adjustment' end);
  end if;

  return jsonb_build_object('id', v_id, 'slug', v_slug);
end $$;

create or replace function public.admin_dashboard(p_currency public.currency_code, p_days int default 30)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with bounds as (
    select ((now() at time zone 'utc')::date - (greatest(p_days, 1) - 1)) as from_day
  ),
  days as (
    select generate_series(b.from_day, (now() at time zone 'utc')::date, interval '1 day')::date as day
    from bounds b
  ),
  sales as (
    select o.id, o.total, (o.created_at at time zone 'utc')::date as day
    from public.orders o, bounds b
    where o.currency = p_currency
      and o.status in ('paid', 'processing', 'shipped', 'delivered')
      and o.created_at >= (b.from_day::timestamp at time zone 'utc')
  ),
  series as (
    select d.day, coalesce(sum(s.total), 0)::int as revenue, count(s.id)::int as orders
    from days d left join sales s on s.day = d.day
    group by d.day
  ),
  top as (
    select i.slug, max(i.name) as name, sum(i.qty)::int as units, sum(i.qty * i.unit_price)::int as revenue
    from public.order_items i join sales s on s.id = i.order_id
    group by i.slug
    order by revenue desc
    limit 5
  )
  select jsonb_build_object(
    'currency', p_currency,
    'revenue', coalesce((select sum(revenue) from series), 0),
    'orders', coalesce((select sum(orders) from series), 0),
    'series', coalesce((select jsonb_agg(jsonb_build_object('date', day, 'revenue', revenue, 'orders', orders) order by day) from series), '[]'::jsonb),
    'topProducts', coalesce((select jsonb_agg(to_jsonb(top)) from top), '[]'::jsonb),
    'toFulfil', (select count(*) from public.orders where status in ('paid', 'processing')),
    'awaitingPayment', (select count(*) from public.orders where status = 'pending_payment'),
    'lowStock', coalesce((select jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'stock', stock) order by stock)
                          from public.products where stock <= 10), '[]'::jsonb)
  );
$$;

create or replace function public.admin_customers() returns jsonb
language sql stable security definer set search_path = '' as $$
  with per as (
    select email, currency, count(*) as n,
           coalesce(sum(total) filter (where status in ('paid', 'processing', 'shipped', 'delivered')), 0) as spent,
           max(created_at) as last
    from public.orders
    group by email, currency
  ),
  totals as (
    select email, sum(n) as orders, jsonb_object_agg(currency::text, spent) as spent, max(last) as last
    from per
    group by email
  ),
  latest as (
    select distinct on (email) email, shipping_address, region
    from public.orders
    order by email, created_at desc
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'email', t.email,
           'name', concat_ws(' ', l.shipping_address ->> 'firstName', l.shipping_address ->> 'lastName'),
           'region', l.region,
           'orders', t.orders,
           'spent', t.spent,
           'last', t.last) order by t.last desc), '[]'::jsonb)
  from totals t join latest l using (email);
$$;

create or replace function public.begin_refund(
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
  -- A cancelled order can still hold money: a payment that arrived after it was cancelled.
  if v_order.status not in ('paid', 'processing', 'shipped', 'delivered')
     and not (v_order.status = 'cancelled'
              and exists (select 1 from public.payments where order_id = v_order.id and status = 'succeeded')) then
    raise exception 'INVALID_TRANSITION' using detail = v_order.status::text || ' -> refunded';
  end if;

  -- A claim whose provider call never got an answer can be retried after 10 minutes
  -- (both providers refuse to refund the same money twice).
  update public.refunds set status = 'failed', updated_at = now(),
         raw = jsonb_build_object('reason', 'no answer from the provider')
  where order_id = v_order.id and status = 'initiating' and created_at < now() - interval '10 minutes';

  if p_manual then
    update public.refunds set status = 'failed', updated_at = now(),
           raw = jsonb_build_object('reason', 'superseded by a manual refund')
    where order_id = v_order.id and status = 'initiating' and created_at < now() - interval '2 minutes';
  else
    select * into v_pay from public.payments
    where order_id = v_order.id and status = 'succeeded' and provider in ('stripe', 'paystack')
    order by created_at desc, id desc limit 1;
    if not found then
      raise exception 'NO_PAYMENT_TO_REFUND' using detail = p_order_number;
    end if;
  end if;

  begin
    insert into public.refunds (order_id, payment_id, provider, amount, currency, status, restock, note, actor_id)
    values (v_order.id, v_pay.id, case when p_manual then 'manual' else v_pay.provider end, v_order.total, v_order.currency,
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

create or replace function public.complete_refund(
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
  -- Mark only the money that was actually returned. A manual refund covers whatever is left.
  update public.payments set status = 'refunded'
   where order_id = v_order.id and status = 'succeeded' and (v_ref.payment_id is null or id = v_ref.payment_id);

  if exists (select 1 from public.payments where order_id = v_order.id and status = 'succeeded') then
    -- The customer paid more than once: one payment went back, the order itself stands.
    insert into public.order_events (order_id, status, note, actor_id)
    values (v_order.id, v_order.status,
            concat('Refunded a duplicate payment of ', to_char(v_ref.amount / 100.0, 'FM999999990.00'), ' ', v_ref.currency::text),
            v_ref.actor_id);
    return jsonb_build_object('number', v_order.number, 'status', v_order.status, 'refundStatus', p_status, 'duplicatePayment', true);
  end if;

  if v_order.status = 'cancelled' then
    -- Stock was already returned when the order was cancelled.
    update public.orders set status = 'refunded' where id = v_order.id;
    insert into public.order_events (order_id, status, note, actor_id)
    values (v_order.id, 'refunded', 'Refunded a payment received after the order was cancelled', v_ref.actor_id);
  end if;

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

-- The browser may read the catalogue, but not exact stock, reviewer ids or internal order notes.
revoke select on public.products, public.reviews, public.order_events from anon, authenticated;
grant select (id, slug, name, tagline, category_id, size_ml, skin_types, concerns, ingredients, how_to_use, image_path,
              is_new, best_seller, status, rating_value, rating_count, created_at, updated_at)
  on public.products to anon, authenticated;
grant select (id, product_id, rating, title, body, display_name, status, created_at) on public.reviews to anon, authenticated;
-- Signed-in customers need user_id for the "read own reviews" rule.
grant select (user_id) on public.reviews to authenticated;
grant select (id, order_id, status, created_at) on public.order_events to authenticated;

-- Release unpaid orders every 5 minutes (the Vercel cron only runs once a day).
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('release-expired', '*/5 * * * *', 'select public.release_expired_orders()');
exception when others then
  raise notice 'pg_cron is not available, so expired orders are released by the API only: %', sqlerrm;
end $$;
