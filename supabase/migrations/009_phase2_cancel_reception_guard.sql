-- Phase 2 fix: cancel reception stock guard + exact avg restore.
-- Additive: previous_avg_unit_cost on stock_movements.
--
-- Confirm: migration 008 only maps V1 French status → v2_status. It does NOT
-- call receive_shipment and creates no stock_movements for those rows, so
-- Phase 1 legacy stock is never double-counted.

alter table public.stock_movements
  add column if not exists previous_avg_unit_cost integer;

comment on column public.stock_movements.previous_avg_unit_cost is
  'Snapshot of variants.avg_unit_cost immediately before this reception. Restored on cancel.';

-- Capture the prior average on every costed reception insert.
create or replace function public.prepare_stock_movement()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_model uuid;
  v_color text;
  v_rate numeric := 27.5;
  v_price numeric;
  v_setting text;
  v_prev integer;
begin
  if new.status is null or btrim(new.status) = '' then
    new.status := 'active';
  end if;

  if new.variant_id is not null then
    select model_id, color_name into v_model, v_color
    from public.variants
    where id = new.variant_id;
    new.product_id := coalesce(new.product_id, v_model);
    new.color := coalesce(nullif(btrim(new.color), ''), v_color);
  end if;

  if new.variant_id is null and new.product_id is not null and new.color is not null then
    select id into new.variant_id
    from public.variants
    where model_id = new.product_id
      and lower(color_name) = lower(btrim(new.color))
    order by created_at
    limit 1;
  end if;

  if new.location_id is null then
    select id into new.location_id
    from public.locations
    where name = 'Dépôt'
    limit 1;
  end if;

  if new.variant_id is null then
    raise exception 'Variante introuvable pour ce mouvement';
  end if;
  if new.location_id is null then
    raise exception 'Lieu de stock introuvable';
  end if;
  if new.created_by is null then
    new.created_by := auth.uid();
  end if;
  if new.updated_at is null then
    new.updated_at := now();
  end if;

  if new.type in ('reception', 'Entrée')
     and new.quantity > 0
     and new.unit_cost is null then
    select value into v_setting
    from public.settings
    where key = 'exchange_rate_cny_dzd';
    if v_setting ~ '^[0-9]+([.][0-9]+)?$' then
      v_rate := v_setting::numeric;
    end if;
    select unit_price_cny into v_price
    from public.products
    where id = new.product_id;
    if v_price is not null then
      new.unit_cost := round(v_price * v_rate)::integer;
    end if;
  end if;

  -- Snapshot avg before this reception so cancel can restore it exactly.
  if new.type in ('reception', 'Entrée')
     and new.quantity > 0
     and new.previous_avg_unit_cost is null then
    select avg_unit_cost into v_prev
    from public.variants
    where id = new.variant_id;
    new.previous_avg_unit_cost := v_prev;
  end if;

  return new;
end;
$$;

create or replace function public.cancel_shipment_reception(
  p_shipment_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ship record;
  m record;
  on_hand integer;
  blockers text := '';
  blocker_count integer := 0;
  label text;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Un motif d''annulation est obligatoire';
  end if;

  select * into ship from public.shipments where id = p_shipment_id for update;
  if not found then
    raise exception 'Expédition introuvable';
  end if;
  if ship.v2_status is distinct from 'received' then
    raise exception 'Aucune réception à annuler';
  end if;

  -- Block if any received quantity is no longer fully available at the location.
  for m in
    select sm.id, sm.variant_id, sm.location_id, sm.quantity, sm.previous_avg_unit_cost,
           v.sku, v.color_name
    from public.stock_movements sm
    join public.variants v on v.id = sm.variant_id
    where sm.reference_type = 'shipment'
      and sm.reference_id = p_shipment_id
      and sm.status <> 'cancelled'
      and sm.type in ('reception', 'Entrée')
      and sm.quantity > 0
    order by v.sku, sm.id
  loop
    select coalesce(sum(quantity), 0)::integer into on_hand
    from public.stock_movements
    where variant_id = m.variant_id
      and location_id = m.location_id
      and status <> 'cancelled';

    if on_hand < m.quantity then
      blocker_count := blocker_count + 1;
      label := format(
        '%s (reçu %s, stock actuel %s)',
        m.sku,
        m.quantity,
        on_hand
      );
      if blockers = '' then
        blockers := label;
      else
        blockers := blockers || ', ' || label;
      end if;
    end if;
  end loop;

  if blocker_count > 0 then
    raise exception
      'Annulation impossible : stock insuffisant pour % — %',
      case when blocker_count = 1 then 'cette variante' else 'ces variantes' end,
      blockers;
  end if;

  for m in
    select id, variant_id, previous_avg_unit_cost
    from public.stock_movements
    where reference_type = 'shipment'
      and reference_id = p_shipment_id
      and status <> 'cancelled'
  loop
    perform public.cancel_stock_movement(m.id, btrim(p_reason));
  end loop;

  -- Exact restore (avoids weighted-average rounding drift after cancel).
  for m in
    select distinct on (variant_id)
      variant_id, previous_avg_unit_cost
    from public.stock_movements
    where reference_type = 'shipment'
      and reference_id = p_shipment_id
      and type in ('reception', 'Entrée')
    order by variant_id, created_at desc, id desc
  loop
    update public.variants
    set avg_unit_cost = m.previous_avg_unit_cost,
        updated_at = now()
    where id = m.variant_id
      and avg_unit_cost is distinct from m.previous_avg_unit_cost;
  end loop;

  update public.shipments
  set v2_status = 'customs',
      received_at = null,
      received_date = null,
      received_location_id = null,
      updated_at = now()
  where id = p_shipment_id;
end;
$$;

-- Fix ambiguous currency in 008's child trigger (PL/pgSQL var vs column).
create or replace function public.shipment_child_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  rate numeric;
begin
  if tg_op = 'INSERT' and new.created_by is null then
    new.created_by := auth.uid();
  end if;
  new.updated_at := now();

  if tg_table_name = 'shipment_lines' then
    select exchange_rate_snapshot into rate
    from public.shipments
    where id = new.shipment_id;
    if rate is null then
      raise exception 'Expédition introuvable';
    end if;
    new.unit_price_dzd := round(new.unit_price_foreign * rate)::integer;
  end if;
  return new;
end;
$$;

-- Prevent recompute → update lines → recompute recursion.
create or replace function public.shipment_child_after_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sid uuid;
begin
  if coalesce(current_setting('leuca.recomputing_landed', true), '') = '1' then
    return coalesce(new, old);
  end if;
  sid := coalesce(new.shipment_id, old.shipment_id);
  perform set_config('leuca.recomputing_landed', '1', true);
  perform public.recompute_shipment_landed_costs(sid);
  perform set_config('leuca.recomputing_landed', '0', true);
  return coalesce(new, old);
end;
$$;

create or replace function public.shipments_after_cost_inputs()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sid uuid;
begin
  if tg_op = 'DELETE' then
    sid := old.id;
  else
    sid := new.id;
  end if;
  if sid is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE'
     and old.v2_status = 'received'
     and new.v2_status = 'received' then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and not (
       new.exchange_rate_snapshot is distinct from old.exchange_rate_snapshot
       or new.allocation_method is distinct from old.allocation_method
       or new.packaging_cost_per_unit is distinct from old.packaging_cost_per_unit
       or new.currency is distinct from old.currency
     ) then
    return new;
  end if;
  if coalesce(current_setting('leuca.recomputing_landed', true), '') = '1' then
    return coalesce(new, old);
  end if;
  perform set_config('leuca.recomputing_landed', '1', true);
  perform public.recompute_shipment_landed_costs(sid);
  perform set_config('leuca.recomputing_landed', '0', true);
  return coalesce(new, old);
end;
$$;

revoke all on function public.cancel_shipment_reception(uuid, text) from public, anon;
grant execute on function public.cancel_shipment_reception(uuid, text) to authenticated;
