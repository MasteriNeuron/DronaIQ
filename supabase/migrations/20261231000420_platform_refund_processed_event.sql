-- M11/M12: a gateway refund that the provider reports as paid out must reach the ledger. payment_refund_processed only audited it; this emits an outbox event
-- when a refund first becomes 'processed', once per refund (dedupe key). Forward only, adds a trigger. No backfill: refunds processed before this post nothing.
-- Recovery: drop trigger payment_refunds_emit_processed on public.payment_refunds; drop function private.payment_refund_emit_processed().
create function private.payment_refund_emit_processed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.emit_domain_event(new.tenant_id, 'payment.refund_processed',
    jsonb_build_object('refund_id', new.id, 'order_id', new.gateway_order_id, 'student_id', new.student_id, 'amount_paise', new.amount_paise),
    'payment.refund_processed:' || new.id::text);
  return new;
end $$;
revoke all on function private.payment_refund_emit_processed() from public, anon, authenticated;

create trigger payment_refunds_emit_processed after update of status on public.payment_refunds
  for each row when (new.status = 'processed' and old.status is distinct from 'processed') execute function private.payment_refund_emit_processed();
