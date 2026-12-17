-- Phase 1 — variants, SKU, locations, stock ledger.
-- Non-destructive: no column or table is dropped or renamed.
-- products stays the V1 model table. colors stays the colour list.
-- Existing stock_movements rows are kept, linked to a variant, and
-- placed at Dépôt (reference_type = v1_legacy). Quantities are unchanged.
-- Historical unit costs are not invented. A new reception stores unit_cost
-- and refreshes variants.avg_unit_cost with the section 5.2 weighted average.
-- Clip-on → C and Accessoire → A so those V1 categories keep their own SKU letter.
-- S = soleil, O = optique, as in the spec.

-- ---------------------------------------------------------------------------
-- Formulas (also covered by src/lib/phase1-formulas.test.mjs)
-- ---------------------------------------------------------------------------

create or replace function public.model_type_for_category(p_category public.product_category)
returns text
language sql
immutable
as $$
  select case p_category
    when 'Soleil' then 'S'
    when 'Optique' then 'O'
    when 'Clip-on' then 'C'
    when 'Accessoire' then 'A'
    else 'S'
  end;
$$;

create or replace function public.color_code_for(p_name text)
returns text
language plpgsql
immutable
as $$
declare
  n text;
  word1 text;
  word2 text;
  letters text;
begin
  n := translate(
    lower(btrim(coalesce(p_name, ''))),
    'àáâãäåèéêëìíîïòóôõöùúûüýÿçñ',
    'aaaaaaeeeeiiiioooooouuuuyycn'
  );
  n := btrim(regexp_replace(n, '[^a-z0-9]+', ' ', 'g'));
  if n = '' then
    return 'XX';
  end if;

  if n = 'noir' or n = 'black' then return 'BK'; end if;
  if n = 'blanc' or n = 'white' then return 'WH'; end if;
  if n = 'marron' or n = 'brown' or n = 'brun' then return 'BR'; end if;
  if n = 'bleu' or n = 'blue' then return 'BL'; end if;
  if n = 'rouge' or n = 'red' then return 'RD'; end if;
  if n = 'vert' or n = 'green' then return 'GN'; end if;
  if n = 'gris' or n = 'grey' or n = 'gray' then return 'GY'; end if;
  if n = 'or' or n = 'gold' or n = 'dore' or n = 'doree' then return 'GD'; end if;
  if n = 'argent' or n = 'silver' then return 'SV'; end if;
  if n = 'rose' or n = 'pink' then return 'PK'; end if;
  if n = 'violet' or n = 'purple' or n = 'mauve' then return 'VT'; end if;
  if n = 'jaune' or n = 'yellow' then return 'YL'; end if;
  if n = 'orange' then return 'OR'; end if;
  if n = 'beige' then return 'BG'; end if;
  if n = 'transparent' or n = 'clear' or n = 'cristal' then return 'CL'; end if;
  if n = 'tortue' or n = 'tortoise' then return 'TT'; end if;
  if n = 'ecaille' then return 'EC'; end if;
  if n = 'champagne' then return 'CH'; end if;
  if n = 'bordeaux' then return 'BD'; end if;
  if n = 'marine' or n = 'navy' then return 'NV'; end if;
  if n = 'kaki' then return 'KK'; end if;
  if n = 'camel' then return 'CM'; end if;
  if n = 'havane' then return 'HV'; end if;
  if n = 'degrade' then return 'DG'; end if;
  if n = 'miroir' then return 'MR'; end if;
  if n = 'gun' or n = 'gunmetal' then return 'GU'; end if;

  word1 := split_part(n, ' ', 1);
  word2 := split_part(n, ' ', 2);
  if word2 <> '' then
    return upper(substr(word1, 1, 1) || substr(word2, 1, 1));
  end if;
  letters := regexp_replace(n, '[^a-z0-9]', '', 'g');
  if letters = '' then
    return 'XX';
  elsif length(letters) = 1 then
    return upper(letters || 'X');
  end if;
  return upper(substr(letters, 1, 2));
end;
$$;

create or replace function public.build_variant_sku(
  p_type text,
  p_internal_code text,
  p_color_code text
)
returns text
language sql
immutable
as $$
  select 'LDZ-'
    || upper(coalesce(nullif(btrim(p_type), ''), 'S'))
    || '-'
    || lpad(right(coalesce(nullif(regexp_replace(p_internal_code, '\D', '', 'g'), ''), '0'), 4), 4, '0')
    || '-'
    || upper(coalesce(nullif(regexp_replace(p_color_code, '[^A-Za-z0-9]', '', 'g'), ''), 'XX'));
$$;

-- Section 5.2. Whole dinars. round() half away from zero.
create or replace function public.weighted_average_cost(
  p_current_qty integer,
  p_current_avg integer,
  p_received_qty integer,
  p_landed integer
)
returns integer
language sql
immutable
as $$
  select case
    when coalesce(p_received_qty, 0) <= 0 then coalesce(p_current_avg, 0)
    when coalesce(p_current_qty, 0) <= 0 then round(coalesce(p_landed, 0))::integer
    else round(
      (
        p_current_qty::numeric * coalesce(p_current_avg, 0)
        + p_received_qty::numeric * coalesce(p_landed, 0)
      ) / (p_current_qty + p_received_qty)
    )::integer
  end;
$$;

do $$
begin
  if public.color_code_for('Noir') <> 'BK' then
    raise exception 'color code Noir';
  end if;
  if public.color_code_for('Écaille') <> 'EC' then
    raise exception 'color code Écaille';
  end if;
  if public.color_code_for('Tortue') <> 'TT' then
    raise exception 'color code Tortue';
  end if;
  if public.color_code_for('bleu marine') <> 'BM' then
    raise exception 'color code bleu marine';
  end if;
  if public.color_code_for('Dégradé') <> 'DG' then
    raise exception 'color code Dégradé';
  end if;
  if public.build_variant_sku('S', '12', 'bk') <> 'LDZ-S-0012-BK' then
    raise exception 'SKU format';
  end if;
  if public.build_variant_sku('O', '0012', 'BK') <> 'LDZ-O-0012-BK' then
    raise exception 'SKU optique';
  end if;
  if public.model_type_for_category('Soleil') <> 'S'
     or public.model_type_for_category('Optique') <> 'O'
     or public.model_type_for_category('Clip-on') <> 'C'
     or public.model_type_for_category('Accessoire') <> 'A' then
    raise exception 'model type mapping';
  end if;
  if public.weighted_average_cost(10, 1000, 10, 2000) <> 1500
     or public.weighted_average_cost(0, 0, 4, 1950) <> 1950
     or public.weighted_average_cost(1, 100, 1, 151) <> 126
     or public.weighted_average_cost(7, 1000, 5, 1600) <> 1250
     or public.weighted_average_cost(4, 275, 6, 500) <> 410 then
    raise exception 'weighted average';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- products: internal code + type. Existing columns stay.
-- ---------------------------------------------------------------------------

alter table public.products add column if not exists internal_code text;
alter table public.products add column if not exists "type" text;

do $$
declare
  r record;
  candidate text;
begin
  for r in
    select id, sku, category
    from public.products
    order by created_at, id
  loop
    if r.sku ~ '[0-9]+$' then
      candidate := lpad(substring(r.sku from '([0-9]+)$'), 4, '0');
      if length(candidate) > 4 then
        candidate := right(candidate, 4);
      end if;
    else
      candidate := lpad(nextval('public.product_sku_seq')::text, 4, '0');
    end if;

    while exists (
      select 1 from public.products
      where internal_code = candidate and id <> r.id
    ) loop
      candidate := lpad(nextval('public.product_sku_seq')::text, 4, '0');
    end loop;

    update public.products
    set internal_code = candidate,
        "type" = public.model_type_for_category(r.category)
    where id = r.id;
  end loop;

  if exists (select 1 from public.products) then
    perform setval(
      'public.product_sku_seq',
      greatest(
        (select last_value from public.product_sku_seq),
        coalesce((select max(internal_code::integer) from public.products), 1)
      )
    );
  end if;
end $$;

alter table public.products alter column internal_code set not null;
alter table public.products alter column "type" set not null;
alter table public.products
  drop constraint if exists products_internal_code_format;
alter table public.products
  add constraint products_internal_code_format check (internal_code ~ '^[0-9]{4}$');
alter table public.products
  drop constraint if exists products_type_check;
alter table public.products
  add constraint products_type_check check ("type" in ('S', 'O', 'C', 'A'));
create unique index if not exists products_internal_code_uidx
  on public.products (internal_code);

comment on column public.products.internal_code is
  '4-digit model code used in LDZ SKUs. Search 0012 lists every colour.';
comment on column public.products."type" is
  'S soleil, O optique, C clip-on, A accessoire.';

-- ---------------------------------------------------------------------------
-- locations, variants, ledger columns, counts, audit
-- ---------------------------------------------------------------------------

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null check (kind in ('shop', 'warehouse', 'courier')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id)
);

insert into public.locations (name, kind)
values
  ('Boutique Bordj El Bahri', 'shop'),
  ('Dépôt', 'warehouse'),
  ('Chez le livreur', 'courier')
on conflict (name) do nothing;

create table if not exists public.variants (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.products (id),
  color_name text not null,
  color_code text not null,
  sku text not null unique,
  barcode_value text not null unique,
  supplier_color_ref text,
  photos text[] not null default '{}',
  sale_price_shop integer,
  sale_price_online integer,
  stock_alert_threshold integer,
  avg_unit_cost integer,
  status text not null default 'Actif' check (status in ('Actif', 'Arrêté')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  constraint variants_color_code_format check (color_code ~ '^[A-Z0-9]{1,8}$'),
  constraint variants_sku_format check (sku ~ '^LDZ-[SOCA]-[0-9]{4}-[A-Z0-9]{1,8}$'),
  unique (model_id, color_code)
);

create unique index if not exists variants_model_color_name_uidx
  on public.variants (model_id, lower(color_name));
create index if not exists variants_model_id_idx on public.variants (model_id);

alter table public.stock_movements add column if not exists variant_id uuid;
alter table public.stock_movements add column if not exists location_id uuid;
alter table public.stock_movements add column if not exists unit_cost integer;
alter table public.stock_movements add column if not exists reference_type text;
alter table public.stock_movements add column if not exists status text;
alter table public.stock_movements add column if not exists cancelled_by uuid references auth.users (id);
alter table public.stock_movements add column if not exists cancelled_at timestamptz;
alter table public.stock_movements add column if not exists cancel_reason text;
alter table public.stock_movements add column if not exists updated_at timestamptz;

update public.stock_movements
set status = 'active'
where status is null;

update public.stock_movements
set updated_at = created_at
where updated_at is null;

alter table public.stock_movements alter column status set default 'active';
alter table public.stock_movements alter column status set not null;
alter table public.stock_movements alter column updated_at set default now();
alter table public.stock_movements alter column updated_at set not null;

alter table public.stock_movements drop constraint if exists stock_movements_status_check;
alter table public.stock_movements
  add constraint stock_movements_status_check
  check (
    status in ('active', 'cancelled')
    and (
      status <> 'cancelled'
      or (cancelled_at is not null and coalesce(btrim(cancel_reason), '') <> '')
    )
  );

create table if not exists public.inventory_counts (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations (id),
  status text not null default 'draft'
    check (status in ('draft', 'validated', 'cancelled')),
  note text,
  validated_at timestamptz,
  validated_by uuid references auth.users (id),
  cancelled_by uuid references auth.users (id),
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id)
);

create table if not exists public.inventory_count_lines (
  id uuid primary key default gen_random_uuid(),
  inventory_count_id uuid not null references public.inventory_counts (id),
  variant_id uuid not null references public.variants (id),
  expected_qty integer not null,
  counted_qty integer not null check (counted_qty >= 0),
  difference integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  unique (inventory_count_id, variant_id),
  check (difference = counted_qty - expected_qty)
);

create index if not exists inventory_count_lines_count_idx
  on public.inventory_count_lines (inventory_count_id);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id),
  action text not null check (action in ('create', 'update', 'cancel')),
  entity text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id)
);

create index if not exists audit_log_entity_idx
  on public.audit_log (entity, entity_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Variant sync + barcode
-- ---------------------------------------------------------------------------

create or replace function public.allocate_color_code(p_model_id uuid, p_color_name text)
returns text
language plpgsql
as $$
declare
  base text;
  candidate text;
  n integer := 2;
begin
  base := public.color_code_for(p_color_name);
  candidate := base;
  while exists (
    select 1 from public.variants
    where model_id = p_model_id and color_code = candidate
  ) loop
    candidate := base || n::text;
    n := n + 1;
    if n > 90 then
      candidate := base || substr(md5(p_color_name || n::text), 1, 3);
      exit;
    end if;
  end loop;
  return candidate;
end;
$$;

create or replace function public.sync_variants_for_product(
  p_product_id uuid,
  p_prev_type text default null,
  p_prev_internal_code text default null,
  p_prev_colors text[] default null,
  p_prev_status public.product_status default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
  v_code text;
  v_colors text[];
  v_status public.product_status;
  v_price numeric;
  v_alert integer;
  c text;
  code text;
  v_sku text;
  v_shop integer;
begin
  select "type", internal_code, colors, status, retail_price_dzd, min_stock_alert
  into v_type, v_code, v_colors, v_status, v_price, v_alert
  from public.products
  where id = p_product_id;

  if v_type is null then
    return;
  end if;

  v_colors := coalesce(v_colors, '{}'::text[]);
  v_shop := case when v_price is null then null else round(v_price)::integer end;
  v_alert := coalesce(v_alert, 3);

  foreach c in array v_colors loop
    c := btrim(c);
    if c = '' then
      continue;
    end if;
    if exists (
      select 1 from public.variants
      where model_id = p_product_id and lower(color_name) = lower(c)
    ) then
      continue;
    end if;

    code := public.allocate_color_code(p_product_id, c);
    v_sku := public.build_variant_sku(v_type, v_code, code);
    while exists (
      select 1 from public.variants
      where sku = v_sku or barcode_value = v_sku
    ) loop
      code := code || 'X';
      v_sku := public.build_variant_sku(v_type, v_code, code);
    end loop;

    insert into public.variants (
      model_id, color_name, color_code, sku, barcode_value,
      sale_price_shop, stock_alert_threshold, status, created_by
    ) values (
      p_product_id,
      c,
      code,
      v_sku,
      v_sku,
      v_shop,
      v_alert,
      case when v_status = 'Arrêté' then 'Arrêté' else 'Actif' end,
      auth.uid()
    );
  end loop;

  update public.variants v
  set sku = s.next_sku,
      barcode_value = s.next_sku
  from (
    select
      id,
      public.build_variant_sku(v_type, v_code, color_code) as next_sku,
      public.build_variant_sku(
        coalesce(p_prev_type, v_type),
        coalesce(p_prev_internal_code, v_code),
        color_code
      ) as prev_sku
    from public.variants
    where model_id = p_product_id
  ) s
  where v.id = s.id
    and v.sku = s.prev_sku
    and v.barcode_value = v.sku
    and v.sku is distinct from s.next_sku
    and not exists (
      select 1 from public.variants other
      where other.id <> v.id
        and (other.sku = s.next_sku or other.barcode_value = s.next_sku)
    );

  update public.variants v
  set status = 'Arrêté'
  where v.model_id = p_product_id
    and v.status <> 'Arrêté'
    and (
      v_status = 'Arrêté'
      or not exists (
        select 1 from unnest(v_colors) as listed(name)
        where lower(btrim(listed.name)) = lower(v.color_name)
      )
    );

  if p_prev_status = 'Arrêté' and v_status is distinct from 'Arrêté' then
    update public.variants v
    set status = 'Actif'
    where v.model_id = p_product_id
      and v.status = 'Arrêté'
      and exists (
        select 1 from unnest(v_colors) as listed(name)
        where lower(btrim(listed.name)) = lower(v.color_name)
      );
  end if;

  if p_prev_colors is not null then
    update public.variants v
    set status = 'Actif'
    where v.model_id = p_product_id
      and v.status = 'Arrêté'
      and v_status is distinct from 'Arrêté'
      and exists (
        select 1 from unnest(v_colors) as listed(name)
        where lower(btrim(listed.name)) = lower(v.color_name)
      )
      and not exists (
        select 1 from unnest(p_prev_colors) as previous(name)
        where lower(btrim(previous.name)) = lower(v.color_name)
      );
  end if;
end;
$$;

create or replace function public.variants_force_barcode()
returns trigger
language plpgsql
as $$
begin
  new.barcode_value := new.sku;
  return new;
end;
$$;

drop trigger if exists variants_force_barcode on public.variants;
create trigger variants_force_barcode
  before insert or update of sku, barcode_value on public.variants
  for each row execute function public.variants_force_barcode();

drop trigger if exists variants_updated_at on public.variants;
create trigger variants_updated_at
  before update on public.variants
  for each row execute function public.set_updated_at();

create or replace function public.products_before_save()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  candidate text;
begin
  if tg_op = 'INSERT' then
    if new."type" is null or btrim(new."type") = '' then
      new."type" := public.model_type_for_category(new.category);
    end if;
  else
    if new.category is distinct from old.category
       and old."type" = public.model_type_for_category(old.category) then
      new."type" := public.model_type_for_category(new.category);
    elsif new."type" is null or btrim(new."type") = '' then
      new."type" := public.model_type_for_category(new.category);
    end if;
  end if;

  if new.internal_code is null or btrim(new.internal_code) = '' then
    if new.sku is not null and new.sku ~ '[0-9]+$' then
      candidate := lpad(substring(new.sku from '([0-9]+)$'), 4, '0');
      if length(candidate) > 4 then
        candidate := right(candidate, 4);
      end if;
    else
      candidate := lpad(nextval('public.product_sku_seq')::text, 4, '0');
    end if;
    while exists (
      select 1 from public.products
      where internal_code = candidate and id is distinct from new.id
    ) loop
      candidate := lpad(nextval('public.product_sku_seq')::text, 4, '0');
    end loop;
    new.internal_code := candidate;
  else
    new.internal_code := lpad(right(regexp_replace(new.internal_code, '\D', '', 'g'), 4), 4, '0');
  end if;

  select coalesce(array_agg(d.c order by d.ord), '{}'::text[])
  into new.colors
  from (
    select distinct on (lower(btrim(t.x))) btrim(t.x) as c, t.ord
    from unnest(coalesce(new.colors, '{}'::text[])) with ordinality as t(x, ord)
    where btrim(t.x) <> ''
    order by lower(btrim(t.x)), t.ord
  ) d;

  return new;
end;
$$;

create or replace function public.products_after_save()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('leuca.syncing_variants', true), '') = '1' then
    return new;
  end if;
  perform set_config('leuca.syncing_variants', '1', true);
  if tg_op = 'INSERT' then
    perform public.sync_variants_for_product(new.id);
  else
    perform public.sync_variants_for_product(
      new.id,
      old."type",
      old.internal_code,
      old.colors,
      old.status
    );
  end if;
  perform set_config('leuca.syncing_variants', '0', true);
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migrate colours and existing movements. Triggers are not attached yet,
-- so this backfill is the only writer.
-- ---------------------------------------------------------------------------

update public.stock_movements
set color = 'Sans couleur'
where btrim(color) = '';

do $$
declare
  r record;
begin
  for r in
    select distinct product_id, btrim(color) as color
    from public.stock_movements
    where color is not null and btrim(color) <> ''
  loop
    if not exists (
      select 1
      from public.products p
      cross join lateral unnest(p.colors) as c(name)
      where p.id = r.product_id
        and lower(btrim(c.name)) = lower(r.color)
    ) then
      update public.products
      set colors = coalesce(colors, '{}'::text[]) || array[r.color]
      where id = r.product_id;
    end if;
  end loop;
end $$;

select public.sync_variants_for_product(id) from public.products;

update public.stock_movements sm
set variant_id = v.id
from public.variants v
where sm.variant_id is null
  and v.model_id = sm.product_id
  and lower(v.color_name) = lower(btrim(sm.color));

update public.stock_movements
set location_id = (select id from public.locations where name = 'Dépôt')
where location_id is null;

update public.stock_movements
set reference_type = 'v1_legacy'
where reference_type is null;

do $$
begin
  if exists (
    select 1 from public.stock_movements
    where variant_id is null or location_id is null
  ) then
    raise exception 'Phase 1: un mouvement existant n''a pas de variante ou de lieu';
  end if;
end $$;

alter table public.stock_movements alter column variant_id set not null;
alter table public.stock_movements alter column location_id set not null;

alter table public.stock_movements
  drop constraint if exists stock_movements_variant_id_fkey;
alter table public.stock_movements
  add constraint stock_movements_variant_id_fkey
  foreign key (variant_id) references public.variants (id);

alter table public.stock_movements
  drop constraint if exists stock_movements_location_id_fkey;
alter table public.stock_movements
  add constraint stock_movements_location_id_fkey
  foreign key (location_id) references public.locations (id);

create index if not exists stock_movements_variant_location_idx
  on public.stock_movements (variant_id, location_id)
  where status <> 'cancelled';

-- ---------------------------------------------------------------------------
-- Ledger behaviour
-- ---------------------------------------------------------------------------

create or replace function public.recompute_variant_avg_cost(p_variant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m record;
  on_hand integer := 0;
  avg integer := null;
begin
  for m in
    select quantity, type, unit_cost
    from public.stock_movements
    where variant_id = p_variant_id
      and status <> 'cancelled'
    order by created_at, id
  loop
    if m.type in ('reception', 'Entrée')
       and m.quantity > 0
       and m.unit_cost is not null then
      if on_hand <= 0 or avg is null then
        avg := m.unit_cost;
      else
        avg := public.weighted_average_cost(on_hand, avg, m.quantity, m.unit_cost);
      end if;
    end if;
    on_hand := on_hand + m.quantity;
  end loop;

  update public.variants
  set avg_unit_cost = avg
  where id = p_variant_id
    and avg_unit_cost is distinct from avg;
end;
$$;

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
    if v_rate is null or v_rate <= 0 then
      v_rate := 27.5;
    end if;
    select pr.unit_price_cny into v_price
    from public.variants v
    join public.products pr on pr.id = v.model_id
    where v.id = new.variant_id;
    if v_price is not null then
      new.unit_cost := round(v_price * v_rate)::integer;
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.enforce_non_negative_stock()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  current_qty integer;
  loc_name text;
begin
  if new.quantity >= 0 or new.status = 'cancelled' then
    return new;
  end if;

  select coalesce(sum(quantity), 0)::integer into current_qty
  from public.stock_movements
  where variant_id = new.variant_id
    and location_id = new.location_id
    and status <> 'cancelled';

  if current_qty + new.quantity < 0 then
    select name into loc_name from public.locations where id = new.location_id;
    raise exception 'Stock insuffisant à % : stock %, mouvement %',
      coalesce(loc_name, 'ce lieu'), current_qty, new.quantity
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace function public.guard_stock_movement_update()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  current_qty integer;
begin
  if old.status = 'cancelled' then
    raise exception 'Un mouvement annulé reste dans l''historique';
  end if;

  if new.quantity is distinct from old.quantity
     or new.type is distinct from old.type
     or new.variant_id is distinct from old.variant_id
     or new.location_id is distinct from old.location_id
     or new.product_id is distinct from old.product_id
     or new.color is distinct from old.color
     or new.unit_cost is distinct from old.unit_cost
     or new.created_by is distinct from old.created_by
     or new.reference_id is distinct from old.reference_id
     or new.reference_type is distinct from old.reference_type
     or new.note is distinct from old.note
     or new.created_at is distinct from old.created_at
  then
    raise exception 'Un mouvement de stock est immuable. Annulez-le avec un motif.';
  end if;

  if new.status is distinct from old.status and new.status <> 'cancelled' then
    raise exception 'Statut de mouvement invalide';
  end if;

  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    if coalesce(btrim(new.cancel_reason), '') = '' then
      raise exception 'Un motif d''annulation est obligatoire';
    end if;
    new.cancelled_at := coalesce(new.cancelled_at, now());
    new.cancelled_by := coalesce(new.cancelled_by, auth.uid());

    select coalesce(sum(quantity), 0)::integer into current_qty
    from public.stock_movements
    where variant_id = old.variant_id
      and location_id = old.location_id
      and status <> 'cancelled';

    if current_qty - old.quantity < 0 then
      raise exception 'Annulation refusée : le stock du lieu deviendrait négatif'
        using errcode = 'P0001';
    end if;

    if coalesce(current_setting('leuca.cancelling', true), '') <> '1'
       and old.reference_type = 'transfer'
       and old.reference_id is not null then
      perform set_config('leuca.cancelling', '1', true);
      update public.stock_movements
      set status = 'cancelled',
          cancelled_by = new.cancelled_by,
          cancelled_at = new.cancelled_at,
          cancel_reason = new.cancel_reason
      where reference_type = 'transfer'
        and reference_id = old.reference_id
        and id <> old.id
        and status <> 'cancelled';
      perform set_config('leuca.cancelling', '0', true);
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.touch_stock_movement_cost()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT'
     or (tg_op = 'UPDATE' and new.status is distinct from old.status) then
    perform public.recompute_variant_avg_cost(new.variant_id);
  end if;
  return new;
end;
$$;

create or replace function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text := case when tg_op = 'INSERT' then 'create' else 'update' end;
  v_row_id uuid;
begin
  if tg_op = 'UPDATE'
     and new.status is not distinct from 'cancelled'
     and old.status is distinct from 'cancelled' then
    v_action := 'cancel';
  end if;
  v_row_id := new.id;
  insert into public.audit_log (user_id, action, entity, entity_id, before, after, created_by)
  values (
    auth.uid(),
    v_action,
    tg_table_name,
    v_row_id,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    to_jsonb(new),
    auth.uid()
  );
  return new;
end;
$$;

drop trigger if exists stock_movements_00_prepare on public.stock_movements;
create trigger stock_movements_00_prepare
  before insert on public.stock_movements
  for each row execute function public.prepare_stock_movement();

drop trigger if exists stock_movements_00_guard on public.stock_movements;
create trigger stock_movements_00_guard
  before update on public.stock_movements
  for each row execute function public.guard_stock_movement_update();

drop trigger if exists stock_movements_zz_touch on public.stock_movements;
create trigger stock_movements_zz_touch
  before update on public.stock_movements
  for each row execute function public.set_updated_at();

drop trigger if exists stock_movements_after_cost on public.stock_movements;
create trigger stock_movements_after_cost
  after insert or update on public.stock_movements
  for each row execute function public.touch_stock_movement_cost();

drop trigger if exists products_before_save on public.products;
create trigger products_before_save
  before insert or update on public.products
  for each row execute function public.products_before_save();

drop trigger if exists products_after_save on public.products;
create trigger products_after_save
  after insert or update on public.products
  for each row execute function public.products_after_save();

drop trigger if exists variants_audit on public.variants;
create trigger variants_audit
  after insert or update on public.variants
  for each row execute function public.write_audit_log();

drop trigger if exists stock_movements_audit on public.stock_movements;
create trigger stock_movements_audit
  after insert or update on public.stock_movements
  for each row execute function public.write_audit_log();

drop trigger if exists inventory_counts_updated_at on public.inventory_counts;
create trigger inventory_counts_updated_at
  before update on public.inventory_counts
  for each row execute function public.set_updated_at();

drop trigger if exists inventory_counts_audit on public.inventory_counts;
create trigger inventory_counts_audit
  after insert or update on public.inventory_counts
  for each row execute function public.write_audit_log();

drop trigger if exists inventory_lines_updated_at on public.inventory_count_lines;
create trigger inventory_lines_updated_at
  before update on public.inventory_count_lines
  for each row execute function public.set_updated_at();

drop trigger if exists locations_updated_at on public.locations;
create trigger locations_updated_at
  before update on public.locations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

create or replace function public.record_stock_movement(
  p_variant_id uuid,
  p_location_id uuid,
  p_quantity integer,
  p_type text,
  p_note text default null,
  p_unit_cost integer default null,
  p_reference_type text default null,
  p_reference_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qty integer;
  v_type public.stock_movement_type;
  v_id uuid;
  v_model uuid;
  v_color text;
  v_note text;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;
  if p_variant_id is null or p_location_id is null then
    raise exception 'Variante et lieu obligatoires';
  end if;

  perform 1 from public.variants where id = p_variant_id for update;
  if not found then
    raise exception 'Variante introuvable';
  end if;
  if not exists (select 1 from public.locations where id = p_location_id) then
    raise exception 'Lieu introuvable';
  end if;

  begin
    v_type := p_type::public.stock_movement_type;
  exception
    when invalid_text_representation then
      raise exception 'Type de mouvement inconnu: %', p_type;
  end;

  if p_type in ('adjustment', 'Ajustement') then
    v_qty := p_quantity;
  elsif p_type in (
    'damage', 'Casse/défaut', 'sale', 'Vente boutique', 'Vente en ligne',
    'transfer_out', 'order_reserved'
  ) then
    v_qty := -abs(p_quantity);
  elsif p_type in (
    'reception', 'Entrée', 'return', 'Retour', 'transfer_in', 'order_released'
  ) then
    v_qty := abs(p_quantity);
  else
    raise exception 'Type de mouvement inconnu: %', p_type;
  end if;

  if v_qty = 0 then
    raise exception 'La quantité doit être différente de zéro';
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if p_type in ('adjustment', 'Ajustement', 'damage', 'Casse/défaut') and v_note is null then
    raise exception 'Un motif est obligatoire';
  end if;

  select model_id, color_name into v_model, v_color
  from public.variants
  where id = p_variant_id;

  insert into public.stock_movements (
    product_id, color, variant_id, location_id, type, quantity,
    unit_cost, note, reference_type, reference_id, created_by, created_at
  ) values (
    v_model, v_color, p_variant_id, p_location_id, v_type, v_qty,
    p_unit_cost, v_note, p_reference_type, p_reference_id, auth.uid(), clock_timestamp()
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.transfer_stock(
  p_variant_id uuid,
  p_from_location_id uuid,
  p_to_location_id uuid,
  p_quantity integer,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref uuid := gen_random_uuid();
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;
  if p_from_location_id = p_to_location_id then
    raise exception 'Le lieu de départ et d''arrivée sont identiques';
  end if;
  if coalesce(p_quantity, 0) <= 0 then
    raise exception 'La quantité doit être positive';
  end if;

  perform public.record_stock_movement(
    p_variant_id, p_from_location_id, p_quantity, 'transfer_out',
    p_note, null, 'transfer', v_ref
  );
  perform public.record_stock_movement(
    p_variant_id, p_to_location_id, p_quantity, 'transfer_in',
    p_note, null, 'transfer', v_ref
  );
  return v_ref;
end;
$$;

create or replace function public.submit_inventory_count(
  p_location_id uuid,
  p_lines jsonb,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  line record;
  v_id uuid;
  v_expected integer;
  v_diff integer;
  v_note text;
  v_adjustments integer := 0;
  v_lines jsonb := '[]'::jsonb;
  v_dup uuid;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;
  if not exists (select 1 from public.locations where id = p_location_id) then
    raise exception 'Lieu introuvable';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Ajoutez au moins une ligne d''inventaire';
  end if;

  select x.variant_id into v_dup
  from jsonb_to_recordset(p_lines) as x(variant_id uuid, counted_qty integer)
  group by x.variant_id
  having count(*) > 1
  limit 1;
  if v_dup is not null then
    raise exception 'Variante en double dans l''inventaire';
  end if;

  insert into public.inventory_counts (
    location_id, status, note, created_by, validated_at, validated_by
  ) values (
    p_location_id, 'validated', nullif(btrim(coalesce(p_note, '')), ''),
    auth.uid(), now(), auth.uid()
  )
  returning id into v_id;

  v_note := 'Inventaire';
  if coalesce(btrim(p_note), '') <> '' then
    v_note := v_note || ' — ' || btrim(p_note);
  end if;

  for line in
    select x.variant_id, x.counted_qty
    from jsonb_to_recordset(p_lines) as x(variant_id uuid, counted_qty integer)
    order by x.variant_id
  loop
    if line.counted_qty is null or line.counted_qty < 0 then
      raise exception 'La quantité comptée ne peut pas être négative';
    end if;
    perform 1 from public.variants where id = line.variant_id for update;
    if not found then
      raise exception 'Variante introuvable';
    end if;

    select coalesce(sum(quantity), 0)::integer into v_expected
    from public.stock_movements
    where variant_id = line.variant_id
      and location_id = p_location_id
      and status <> 'cancelled';

    v_diff := line.counted_qty - v_expected;

    insert into public.inventory_count_lines (
      inventory_count_id, variant_id, expected_qty, counted_qty, difference, created_by
    ) values (
      v_id, line.variant_id, v_expected, line.counted_qty, v_diff, auth.uid()
    );

    if v_diff <> 0 then
      perform public.record_stock_movement(
        line.variant_id, p_location_id, v_diff, 'adjustment',
        v_note, null, 'inventory_count', v_id
      );
      v_adjustments := v_adjustments + 1;
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', line.variant_id,
      'expected_qty', v_expected,
      'counted_qty', line.counted_qty,
      'difference', v_diff
    ));
  end loop;

  return jsonb_build_object(
    'id', v_id,
    'adjustments', v_adjustments,
    'location_id', p_location_id,
    'lines', v_lines
  );
end;
$$;

create or replace function public.cancel_stock_movement(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Un motif d''annulation est obligatoire';
  end if;

  update public.stock_movements
  set status = 'cancelled',
      cancel_reason = btrim(p_reason),
      cancelled_at = now(),
      cancelled_by = auth.uid()
  where id = p_id
    and status <> 'cancelled';

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'Mouvement introuvable ou déjà annulé';
  end if;
end;
$$;

create or replace function public.cancel_inventory_count(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m record;
begin
  if auth.uid() is null then
    raise exception 'Non authentifié';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Un motif d''annulation est obligatoire';
  end if;

  update public.inventory_counts
  set status = 'cancelled',
      cancel_reason = btrim(p_reason),
      cancelled_at = now(),
      cancelled_by = auth.uid()
  where id = p_id
    and status = 'validated';

  if not found then
    raise exception 'Inventaire introuvable ou déjà annulé';
  end if;

  for m in
    select id
    from public.stock_movements
    where reference_type = 'inventory_count'
      and reference_id = p_id
      and status <> 'cancelled'
    order by created_at, id
  loop
    perform public.cancel_stock_movement(m.id, btrim(p_reason));
  end loop;
end;
$$;

create or replace function public.find_variant_by_code(p_code text)
returns uuid
language sql
stable
security invoker
set search_path = public
as $$
  select v.id
  from public.variants v
  where upper(v.sku) = upper(btrim(coalesce(p_code, '')))
     or upper(v.barcode_value) = upper(btrim(coalesce(p_code, '')))
  limit 1;
$$;

create or replace function public.search_product_ids(p_query text)
returns setof uuid
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  q text;
begin
  q := btrim(coalesce(p_query, ''));
  if q = '' then
    return;
  end if;
  if length(q) > 80 then
    q := substr(q, 1, 80);
  end if;
  q := replace(q, chr(92), chr(92) || chr(92));
  q := replace(q, '%', chr(92) || '%');
  q := replace(q, '_', chr(92) || '_');

  return query
  select distinct p.id
  from public.products p
  left join public.variants v on v.model_id = p.id
  where p.name ilike '%' || q || '%' escape chr(92)
     or p.sku ilike '%' || q || '%' escape chr(92)
     or p.internal_code ilike '%' || q || '%' escape chr(92)
     or coalesce(v.sku, '') ilike '%' || q || '%' escape chr(92)
     or coalesce(v.color_name, '') ilike '%' || q || '%' escape chr(92)
     or coalesce(v.color_code, '') ilike '%' || q || '%' escape chr(92)
     or coalesce(v.barcode_value, '') ilike '%' || q || '%' escape chr(92);
end;
$$;

-- ---------------------------------------------------------------------------
-- Views. product_stock keeps the V1 shape and ignores cancelled rows.
-- ---------------------------------------------------------------------------

create or replace view public.product_stock
with (security_invoker = true)
as
select
  product_id,
  color,
  coalesce(sum(quantity), 0)::integer as quantity
from public.stock_movements
where status <> 'cancelled'
group by product_id, color;

comment on view public.product_stock is
  'Current stock per product × color = sum of active stock_movements.quantity';

create or replace view public.variant_stock
with (security_invoker = true)
as
select
  variant_id,
  location_id,
  coalesce(sum(quantity), 0)::integer as quantity
from public.stock_movements
where status <> 'cancelled'
group by variant_id, location_id;

comment on view public.variant_stock is
  'Current stock per variant × location = sum of active stock_movements.quantity';

create or replace view public.stock_ledger_totals
with (security_invoker = true)
as
select
  (select coalesce(sum(quantity), 0)::integer
   from public.stock_movements
   where status <> 'cancelled') as movement_sum,
  (select coalesce(sum(quantity), 0)::integer
   from public.variant_stock) as located_sum;

comment on view public.stock_ledger_totals is
  'Acceptance check: movement_sum must equal located_sum.';

do $$
declare
  movement_sum integer;
  located_sum integer;
begin
  select coalesce(sum(quantity), 0)::integer into movement_sum
  from public.stock_movements
  where status <> 'cancelled';
  select coalesce(sum(quantity), 0)::integer into located_sum
  from public.variant_stock;
  if movement_sum is distinct from located_sum then
    raise exception 'Phase 1: somme des mouvements % <> stock localisé %',
      movement_sum, located_sum;
  end if;
end $$;

insert into public.settings (key, value)
values
  ('label_width_mm', '50'),
  ('label_height_mm', '30')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Privileges and RLS. Stock rows are cancelled via RPC, not updated by clients.
-- ---------------------------------------------------------------------------

alter table public.locations enable row level security;
alter table public.variants enable row level security;
alter table public.inventory_counts enable row level security;
alter table public.inventory_count_lines enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists locations_select_authenticated on public.locations;
create policy locations_select_authenticated
  on public.locations for select to authenticated using (true);

drop policy if exists variants_select_authenticated on public.variants;
create policy variants_select_authenticated
  on public.variants for select to authenticated using (true);
drop policy if exists variants_insert_authenticated on public.variants;
create policy variants_insert_authenticated
  on public.variants for insert to authenticated with check (true);
drop policy if exists variants_update_authenticated on public.variants;
create policy variants_update_authenticated
  on public.variants for update to authenticated using (true) with check (true);

drop policy if exists inventory_counts_select_authenticated on public.inventory_counts;
create policy inventory_counts_select_authenticated
  on public.inventory_counts for select to authenticated using (true);

drop policy if exists inventory_lines_select_authenticated on public.inventory_count_lines;
create policy inventory_lines_select_authenticated
  on public.inventory_count_lines for select to authenticated using (true);

drop policy if exists audit_log_select_authenticated on public.audit_log;
create policy audit_log_select_authenticated
  on public.audit_log for select to authenticated using (true);

revoke all on public.locations from public, anon, authenticated;
grant select on public.locations to authenticated;

revoke all on public.variants from public, anon, authenticated;
grant select, insert, update on public.variants to authenticated;

revoke all on public.stock_movements from public, anon, authenticated;
grant select, insert on public.stock_movements to authenticated;

revoke all on public.inventory_counts from public, anon, authenticated;
grant select on public.inventory_counts to authenticated;

revoke all on public.inventory_count_lines from public, anon, authenticated;
grant select on public.inventory_count_lines to authenticated;

revoke all on public.audit_log from public, anon, authenticated;
grant select on public.audit_log to authenticated;

grant select on public.variant_stock to authenticated;
grant select on public.stock_ledger_totals to authenticated;
grant select on public.product_stock to authenticated;

revoke all on function public.record_stock_movement(uuid, uuid, integer, text, text, integer, text, uuid) from public, anon;
grant execute on function public.record_stock_movement(uuid, uuid, integer, text, text, integer, text, uuid) to authenticated;

revoke all on function public.transfer_stock(uuid, uuid, uuid, integer, text) from public, anon;
grant execute on function public.transfer_stock(uuid, uuid, uuid, integer, text) to authenticated;

revoke all on function public.submit_inventory_count(uuid, jsonb, text) from public, anon;
grant execute on function public.submit_inventory_count(uuid, jsonb, text) to authenticated;

revoke all on function public.cancel_stock_movement(uuid, text) from public, anon;
grant execute on function public.cancel_stock_movement(uuid, text) to authenticated;

revoke all on function public.cancel_inventory_count(uuid, text) from public, anon;
grant execute on function public.cancel_inventory_count(uuid, text) to authenticated;

revoke all on function public.find_variant_by_code(text) from public, anon;
grant execute on function public.find_variant_by_code(text) to authenticated;

revoke all on function public.search_product_ids(text) from public, anon;
grant execute on function public.search_product_ids(text) to authenticated;

revoke all on function public.sync_variants_for_product(uuid, text, text, text[], public.product_status) from public, anon;
grant execute on function public.sync_variants_for_product(uuid, text, text, text[], public.product_status) to authenticated;
