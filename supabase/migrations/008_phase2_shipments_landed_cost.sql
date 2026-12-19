-- Phase 2: shipments + landed cost (additive on V1 shipments).
-- UI uses only v2_status. Legacy French status column is never renamed or dropped.
-- V1 status → v2_status mapping (applied below):
--   En préparation → ordered
--   En transit     → shipped
--   À la douane    → customs
--   Arrivé         → received

create type public.shipment_v2_status as enum (
  'ordered',
  'paid',
  'shipped',
  'customs',
  'received'
);

create type public.cost_allocation_method as enum (
  'per_unit',
  'by_value',
  'by_weight'
);

create type public.shipment_cost_kind as enum (
  'shipping',
  'customs',
  'clearance',
  'local_transport',
  'other'
);

create type public.shipment_currency as enum ('CNY', 'USD');

alter table public.shipments
  add column if not exists supplier_id uuid references public.suppliers (id),
  add column if not exists order_date date,
  add column if not exists received_date date,
  add column if not exists currency public.shipment_currency not null default 'CNY',
  add column if not exists exchange_rate_snapshot numeric(12, 6),
  add column if not exists allocation_method public.cost_allocation_method
    not null default 'per_unit',
  add column if not exists packaging_cost_per_unit integer not null default 0
    check (packaging_cost_per_unit >= 0),
  add column if not exists v2_status public.shipment_v2_status not null default 'ordered',
  add column if not exists received_at timestamptz,
  add column if not exists received_location_id uuid references public.locations (id),
  add column if not exists created_by uuid references auth.users (id),
  add column if not exists record_status text not null default 'active'
    check (record_status in ('active', 'cancelled')),
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references auth.users (id),
  add column if not exists cancel_reason text;

comment on column public.shipments.v2_status is
  'Phase 2 timeline. UI reads/writes only this column; legacy status stays for V1.';
comment on column public.shipments.exchange_rate_snapshot is
  'Foreign→DZD rate frozen on the shipment. Defaults from settings; editable until received.';

-- Map any existing V1 French statuses once.
-- Status-only: does NOT create reception movements. Stock for those rows already
-- lives in Phase 1 stock_movements (v1_legacy) — no double count.
update public.shipments
set v2_status = case status::text
  when 'En préparation' then 'ordered'::public.shipment_v2_status
  when 'En transit' then 'shipped'::public.shipment_v2_status
  when 'À la douane' then 'customs'::public.shipment_v2_status
  when 'Arrivé' then 'received'::public.shipment_v2_status
  else 'ordered'::public.shipment_v2_status
end
where true;

update public.shipments
set order_date = coalesce(order_date, ship_date, current_date)
where order_date is null;

update public.shipments s
set exchange_rate_snapshot = coalesce(
  s.exchange_rate_snapshot,
  (
    select nullif(value, '')::numeric
    from public.settings
    where key = 'exchange_rate_cny_dzd'
      and value ~ '^[0-9]+([.][0-9]+)?$'
  ),
  27.5
)
where s.exchange_rate_snapshot is null;

alter table public.shipments
  alter column exchange_rate_snapshot set not null;

create table if not exists public.shipment_lines (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id),
  variant_id uuid not null references public.variants (id),
  quantity integer not null check (quantity > 0),
  unit_price_foreign numeric(12, 4) not null check (unit_price_foreign >= 0),
  unit_price_dzd integer not null check (unit_price_dzd >= 0),
  extra_per_unit_dzd integer,
  landed_unit_cost integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  unique (shipment_id, variant_id)
);

create index if not exists shipment_lines_shipment_idx
  on public.shipment_lines (shipment_id);
create index if not exists shipment_lines_variant_idx
  on public.shipment_lines (variant_id);

create table if not exists public.shipment_costs (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments (id),
  kind public.shipment_cost_kind not null,
  amount_dzd integer not null check (amount_dzd >= 0),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id)
);

create index if not exists shipment_costs_shipment_idx
  on public.shipment_costs (shipment_id);

-- ---------------------------------------------------------------------------
-- Pure helpers
-- ---------------------------------------------------------------------------

create or replace function public.default_shipment_rate(p_currency public.shipment_currency)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  cny_dzd numeric := 27.5;
  cny_usd numeric := 0.14;
  v text;
begin
  select value into v from public.settings where key = 'exchange_rate_cny_dzd';
  if v ~ '^[0-9]+([.][0-9]+)?$' then
    cny_dzd := v::numeric;
  end if;
  select value into v from public.settings where key = 'exchange_rate_cny_usd';
  if v ~ '^[0-9]+([.][0-9]+)?$' then
    cny_usd := v::numeric;
  end if;
  if p_currency = 'USD' then
    if cny_usd <= 0 then
      raise exception 'Taux CNY→USD invalide';
    end if;
    return cny_dzd / cny_usd;
  end if;
  return cny_dzd;
end;
$$;

create or replace function public.recompute_shipment_landed_costs(p_shipment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ship record;
  total_extra integer;
  total_units integer;
  total_value numeric;
  total_weight numeric;
  line record;
  unit_dzd integer;
  extra integer;
  weight_g numeric;
begin
  select * into ship from public.shipments where id = p_shipment_id for update;
  if not found then
    raise exception 'Expédition introuvable';
  end if;
  if ship.v2_status = 'received' then
    return;
  end if;

  select coalesce(sum(amount_dzd), 0)::integer into total_extra
  from public.shipment_costs
  where shipment_id = p_shipment_id;

  select
    coalesce(sum(quantity), 0)::integer,
    coalesce(sum(unit_price_dzd::numeric * quantity), 0),
    coalesce(sum(
      (select p.unit_weight_g from public.variants v
       join public.products p on p.id = v.model_id
       where v.id = sl.variant_id) * sl.quantity
    ), 0)
  into total_units, total_value, total_weight
  from public.shipment_lines sl
  where sl.shipment_id = p_shipment_id;

  for line in
    select sl.*,
      (select p.unit_weight_g
       from public.variants v
       join public.products p on p.id = v.model_id
       where v.id = sl.variant_id) as unit_weight_g
    from public.shipment_lines sl
    where sl.shipment_id = p_shipment_id
  loop
    unit_dzd := round(line.unit_price_foreign * ship.exchange_rate_snapshot)::integer;
    weight_g := coalesce(line.unit_weight_g, 0);

    if total_units = 0 or total_extra = 0 then
      extra := 0;
    elsif ship.allocation_method = 'by_value' then
      if total_value <= 0 then
        extra := 0;
      else
        extra := round(total_extra::numeric * (unit_dzd::numeric / total_value))::integer;
      end if;
    elsif ship.allocation_method = 'by_weight' then
      if total_weight <= 0 or weight_g <= 0 then
        extra := 0;
      else
        extra := round(total_extra::numeric * (weight_g / total_weight))::integer;
      end if;
    else
      extra := round(total_extra::numeric / total_units)::integer;
    end if;

    update public.shipment_lines
    set unit_price_dzd = unit_dzd,
        extra_per_unit_dzd = extra,
        landed_unit_cost = unit_dzd + extra + ship.packaging_cost_per_unit,
        updated_at = now()
    where id = line.id;
  end loop;
end;
$$;

create or replace function public.shipment_is_locked(p_shipment_id uuid)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1 from public.shipments
    where id = p_shipment_id and v2_status = 'received'
  );
$$;

create or replace function public.guard_shipment_edit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_table_name = 'shipments' then
    if tg_op = 'UPDATE'
       and old.v2_status = 'received'
       and (
         new.exchange_rate_snapshot is distinct from old.exchange_rate_snapshot
         or new.allocation_method is distinct from old.allocation_method
         or new.packaging_cost_per_unit is distinct from old.packaging_cost_per_unit
         or new.currency is distinct from old.currency
       ) then
      raise exception 'Expédition réceptionnée : coûts verrouillés';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if public.shipment_is_locked(old.shipment_id) then
      raise exception 'Expédition réceptionnée : lignes/frais verrouillés';
    end if;
    return old;
  end if;

  if public.shipment_is_locked(coalesce(new.shipment_id, old.shipment_id)) then
    raise exception 'Expédition réceptionnée : lignes/frais verrouillés';
  end if;
  return new;
end;
$$;

create or replace function public.shipments_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.exchange_rate_snapshot is null or new.exchange_rate_snapshot <= 0 then
    new.exchange_rate_snapshot := public.default_shipment_rate(new.currency);
  end if;
  if new.order_date is null then
    new.order_date := current_date;
  end if;
  if new.created_by is null then
    new.created_by := auth.uid();
  end if;
  if new.updated_at is null or tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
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
  perform public.recompute_shipment_landed_costs(sid);
  return coalesce(new, old);
end;
$$;

create or replace function public.shipment_child_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  rate numeric;
  currency public.shipment_currency;
begin
  if tg_op = 'INSERT' and new.created_by is null then
    new.created_by := auth.uid();
  end if;
  new.updated_at := now();

  if tg_table_name = 'shipment_lines' then
    select exchange_rate_snapshot, currency
      into rate, currency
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

create or replace function public.shipment_child_after_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  sid uuid;
begin
  sid := coalesce(new.shipment_id, old.shipment_id);
  perform public.recompute_shipment_landed_costs(sid);
  return coalesce(new, old);
end;
$$;

drop trigger if exists shipments_00_guard on public.shipments;
create trigger shipments_00_guard
  before update on public.shipments
  for each row execute function public.guard_shipment_edit();

drop trigger if exists shipments_10_before on public.shipments;
create trigger shipments_10_before
  before insert or update on public.shipments
  for each row execute function public.shipments_before_write();

drop trigger if exists shipments_20_recompute on public.shipments;
create trigger shipments_20_recompute
  after insert or update of exchange_rate_snapshot, allocation_method, packaging_cost_per_unit, currency
  on public.shipments
  for each row execute function public.shipments_after_cost_inputs();

drop trigger if exists shipment_lines_00_guard on public.shipment_lines;
create trigger shipment_lines_00_guard
  before insert or update or delete on public.shipment_lines
  for each row execute function public.guard_shipment_edit();

drop trigger if exists shipment_lines_10_before on public.shipment_lines;
create trigger shipment_lines_10_before
  before insert or update on public.shipment_lines
  for each row execute function public.shipment_child_before_write();

drop trigger if exists shipment_lines_20_recompute on public.shipment_lines;
create trigger shipment_lines_20_recompute
  after insert or update or delete on public.shipment_lines
  for each row execute function public.shipment_child_after_write();

drop trigger if exists shipment_lines_updated_at on public.shipment_lines;
create trigger shipment_lines_updated_at
  before update on public.shipment_lines
  for each row execute function public.set_updated_at();

drop trigger if exists shipment_costs_00_guard on public.shipment_costs;
create trigger shipment_costs_00_guard
  before insert or update or delete on public.shipment_costs
  for each row execute function public.guard_shipment_edit();

drop trigger if exists shipment_costs_10_before on public.shipment_costs;
create trigger shipment_costs_10_before
  before insert or update on public.shipment_costs
  for each row execute function public.shipment_child_before_write();

drop trigger if exists shipment_costs_20_recompute on public.shipment_costs;
create trigger shipment_costs_20_recompute
  after insert or update or delete on public.shipment_costs
  for each row execute function public.shipment_child_after_write();

drop trigger if exists shipment_costs_updated_at on public.shipment_costs;
create trigger shipment_costs_updated_at
  before update on public.shipment_costs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Receive / cancel reception
-- ---------------------------------------------------------------------------

create or replace function public.receive_shipment(
  p_shipment_id uuid,
  p_location_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ship record;
  loc uuid;
  line record;
  movement_ids uuid[] := '{}';
  mid uuid;
  n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;

  select * into ship from public.shipments where id = p_shipment_id for update;
  if not found then
    raise exception 'Expédition introuvable';
  end if;
  if ship.record_status = 'cancelled' then
    raise exception 'Expédition annulée';
  end if;
  if ship.v2_status = 'received' then
    raise exception 'Cette expédition a déjà été réceptionnée';
  end if;

  loc := p_location_id;
  if loc is null then
    select id into loc from public.locations where name = 'Dépôt' limit 1;
  end if;
  if loc is null then
    raise exception 'Lieu de réception introuvable';
  end if;

  perform public.recompute_shipment_landed_costs(p_shipment_id);

  if not exists (select 1 from public.shipment_lines where shipment_id = p_shipment_id) then
    raise exception 'Ajoutez au moins une ligne avant de réceptionner';
  end if;

  for line in
    select * from public.shipment_lines
    where shipment_id = p_shipment_id
    order by created_at, id
  loop
    if line.landed_unit_cost is null then
      raise exception 'Coût de revient manquant sur une ligne';
    end if;
    mid := public.record_stock_movement(
      line.variant_id,
      loc,
      line.quantity,
      'reception',
      'Réception expédition',
      line.landed_unit_cost,
      'shipment',
      p_shipment_id
    );
    movement_ids := movement_ids || mid;
    n := n + 1;
  end loop;

  update public.shipments
  set v2_status = 'received',
      received_at = now(),
      received_date = current_date,
      received_location_id = loc,
      updated_at = now()
  where id = p_shipment_id;

  return jsonb_build_object(
    'shipment_id', p_shipment_id,
    'location_id', loc,
    'movements', n,
    'movement_ids', to_jsonb(movement_ids)
  );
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

  for m in
    select id from public.stock_movements
    where reference_type = 'shipment'
      and reference_id = p_shipment_id
      and status <> 'cancelled'
  loop
    perform public.cancel_stock_movement(m.id, btrim(p_reason));
  end loop;

  -- Unlock cost fields so the shipment can be corrected and received again.
  update public.shipments
  set v2_status = 'customs',
      received_at = null,
      received_date = null,
      received_location_id = null,
      updated_at = now()
  where id = p_shipment_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS + grants
-- ---------------------------------------------------------------------------

alter table public.shipment_lines enable row level security;
alter table public.shipment_costs enable row level security;

drop policy if exists shipment_lines_select_authenticated on public.shipment_lines;
create policy shipment_lines_select_authenticated
  on public.shipment_lines for select to authenticated using (true);
drop policy if exists shipment_lines_insert_authenticated on public.shipment_lines;
create policy shipment_lines_insert_authenticated
  on public.shipment_lines for insert to authenticated with check (true);
drop policy if exists shipment_lines_update_authenticated on public.shipment_lines;
create policy shipment_lines_update_authenticated
  on public.shipment_lines for update to authenticated using (true) with check (true);
drop policy if exists shipment_lines_delete_authenticated on public.shipment_lines;
create policy shipment_lines_delete_authenticated
  on public.shipment_lines for delete to authenticated using (true);

drop policy if exists shipment_costs_select_authenticated on public.shipment_costs;
create policy shipment_costs_select_authenticated
  on public.shipment_costs for select to authenticated using (true);
drop policy if exists shipment_costs_insert_authenticated on public.shipment_costs;
create policy shipment_costs_insert_authenticated
  on public.shipment_costs for insert to authenticated with check (true);
drop policy if exists shipment_costs_update_authenticated on public.shipment_costs;
create policy shipment_costs_update_authenticated
  on public.shipment_costs for update to authenticated using (true) with check (true);
drop policy if exists shipment_costs_delete_authenticated on public.shipment_costs;
create policy shipment_costs_delete_authenticated
  on public.shipment_costs for delete to authenticated using (true);

revoke all on public.shipment_lines from public, anon, authenticated;
grant select, insert, update, delete on public.shipment_lines to authenticated;

revoke all on public.shipment_costs from public, anon, authenticated;
grant select, insert, update, delete on public.shipment_costs to authenticated;

-- Existing shipments table already has RLS from 003; keep grants usable.
grant select, insert, update on public.shipments to authenticated;

revoke all on function public.recompute_shipment_landed_costs(uuid) from public, anon;
grant execute on function public.recompute_shipment_landed_costs(uuid) to authenticated;

revoke all on function public.receive_shipment(uuid, uuid) from public, anon;
grant execute on function public.receive_shipment(uuid, uuid) to authenticated;

revoke all on function public.cancel_shipment_reception(uuid, text) from public, anon;
grant execute on function public.cancel_shipment_reception(uuid, text) to authenticated;

revoke all on function public.default_shipment_rate(public.shipment_currency) from public, anon;
grant execute on function public.default_shipment_rate(public.shipment_currency) to authenticated;

-- Self-check of 5.1 helpers via a transient fixture (rolled back).
do $$
declare
  sid uuid;
  a uuid;
  b uuid;
  c uuid;
  depot uuid;
  landed_a integer;
  landed_b integer;
  landed_c integer;
begin
  select id into depot from public.locations where name = 'Dépôt' limit 1;
  if depot is null then
    return;
  end if;

  insert into public.shipments (
    reference, currency, exchange_rate_snapshot, allocation_method,
    packaging_cost_per_unit, v2_status, order_date
  ) values (
    'SELFTEST-PHASE2', 'CNY', 27.5, 'per_unit', 50, 'ordered', current_date
  ) returning id into sid;

  -- Need three variants; skip if catalogue is empty (fresh project before seed).
  select id into a from public.variants order by sku limit 1;
  select id into b from public.variants order by sku offset 1 limit 1;
  select id into c from public.variants order by sku offset 2 limit 1;
  if a is null or b is null or c is null then
    delete from public.shipments where id = sid;
    return;
  end if;

  insert into public.shipment_lines (shipment_id, variant_id, quantity, unit_price_foreign, unit_price_dzd)
  values
    (sid, a, 10, 20, 550),
    (sid, b, 5, 40, 1100),
    (sid, c, 5, 10, 275);

  insert into public.shipment_costs (shipment_id, kind, amount_dzd)
  values
    (sid, 'shipping', 10000),
    (sid, 'customs', 5000),
    (sid, 'clearance', 2000);

  perform public.recompute_shipment_landed_costs(sid);
  select landed_unit_cost into landed_a from public.shipment_lines where shipment_id = sid and variant_id = a;
  select landed_unit_cost into landed_b from public.shipment_lines where shipment_id = sid and variant_id = b;
  select landed_unit_cost into landed_c from public.shipment_lines where shipment_id = sid and variant_id = c;
  if landed_a <> 1450 or landed_b <> 2000 or landed_c <> 1175 then
    raise exception 'per_unit self-test failed: % % %', landed_a, landed_b, landed_c;
  end if;

  delete from public.shipment_costs where shipment_id = sid;
  delete from public.shipment_lines where shipment_id = sid;
  delete from public.shipments where id = sid;
end $$;
