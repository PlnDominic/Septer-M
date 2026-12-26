/* ---------- settle_refund ----------
   Paystack refunds finish in the background. Its refund.* webhooks call this to say how one ended.
   Only a refund that is still 'pending' can be settled, so repeated webhooks do nothing.
   The order is already marked Refunded at that point; a refund that FAILED means the customer has not
   been repaid, so it is written to the order's timeline for the admin to act on. */

create function public.settle_refund(
  p_provider   text,
  p_order_number text,
  p_refund_ref text,
  p_outcome    text,
  p_detail     text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ref   public.refunds;
  v_order public.orders;
  v_money text;
begin
  if p_outcome not in ('succeeded', 'failed', 'attention') then
    raise exception 'INVALID_REFUND_STATUS' using detail = p_outcome;
  end if;

  select r.* into v_ref
  from public.refunds r
  join public.orders o on o.id = r.order_id
  where r.provider = p_provider and r.status = 'pending'
    and ((p_refund_ref is not null and r.provider_ref = p_refund_ref) or (p_order_number is not null and o.number = p_order_number))
  order by (p_refund_ref is not null and r.provider_ref = p_refund_ref) desc, r.created_at desc
  limit 1
  for update of r;
  if not found then
    return jsonb_build_object('ignored', true);
  end if;

  select * into v_order from public.orders where id = v_ref.order_id for update;
  v_money := to_char(v_ref.amount / 100.0, 'FM999999990.00') || ' ' || v_ref.currency::text;

  if p_outcome = 'succeeded' then
    update public.refunds set status = 'succeeded', updated_at = now() where id = v_ref.id;
    insert into public.order_events (order_id, status, note)
    values (v_order.id, v_order.status, format('%s confirmed the refund of %s has been paid out', initcap(p_provider), v_money));
  elsif p_outcome = 'failed' then
    update public.refunds set status = 'failed', updated_at = now(),
           raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object('settled', left(coalesce(p_detail, ''), 300))
     where id = v_ref.id;
    insert into public.order_events (order_id, status, note)
    values (v_order.id, v_order.status,
            format('ACTION NEEDED: %s could not complete the refund of %s, so the customer has NOT been repaid. Refund them from the %s dashboard.', initcap(p_provider), v_money, initcap(p_provider)));
  else
    insert into public.order_events (order_id, status, note)
    values (v_order.id, v_order.status,
            format('ACTION NEEDED: %s needs attention on the refund of %s. Check it in the %s dashboard.', initcap(p_provider), v_money, initcap(p_provider)));
  end if;

  return jsonb_build_object('number', v_order.number, 'outcome', p_outcome);
end $$;

revoke all on function public.settle_refund(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.settle_refund(text, text, text, text, text) to service_role;
