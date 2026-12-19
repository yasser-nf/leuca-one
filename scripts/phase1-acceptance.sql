-- After 006 and 007. The V1 seed already inserted the model and one reception.
\set ON_ERROR_STOP on

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select '11111111-1111-1111-1111-111111111111'::uuid;
$$;

do $$
declare
  v_type text;
  v_code text;
  n integer;
  depot integer;
  cost integer;
  legacy text;
  sums record;
begin
  select "type", internal_code, cardinality(colors)
  into v_type, v_code, n
  from public.products
  where sku = 'LEU-SUN-0012';
  if v_type <> 'S' or v_code <> '0012' or n <> 2 then
    raise exception 'V1 model changed: % % colors %', v_type, v_code, n;
  end if;
  if not exists (
    select 1 from public.products
    where sku = 'LEU-SUN-0012' and colors @> array['Noir', 'Écaille']
  ) then
    raise exception 'V1 colours were not kept';
  end if;

  if not exists (
    select 1 from public.variants
    where sku = 'LDZ-S-0012-BK' and color_name = 'Noir' and sale_price_shop = 4500
  ) then
    raise exception 'missing BK variant';
  end if;
  if not exists (
    select 1 from public.variants
    where sku = 'LDZ-S-0012-EC' and color_name = 'Écaille'
  ) then
    raise exception 'missing EC variant';
  end if;

  select vs.quantity, sm.unit_cost, sm.reference_type
  into depot, cost, legacy
  from public.variant_stock vs
  join public.variants v on v.id = vs.variant_id
  join public.locations l on l.id = vs.location_id
  join public.stock_movements sm on sm.variant_id = v.id and sm.note = 'ouverture v1'
  where v.sku = 'LDZ-S-0012-BK' and l.name = 'Dépôt';
  if depot <> 4 then
    raise exception 'migrated qty expected 4 at Dépôt, got %', depot;
  end if;
  if cost is not null then
    raise exception 'V1 movement should not gain an invented unit cost, got %', cost;
  end if;
  if legacy <> 'v1_legacy' then
    raise exception 'legacy reference expected v1_legacy, got %', legacy;
  end if;

  select avg_unit_cost into cost from public.variants where sku = 'LDZ-S-0012-BK';
  if cost is not null then
    raise exception 'avg should stay empty until a costed reception, got %', cost;
  end if;

  if (select name from public.suppliers where name = 'Atelier test') is null then
    raise exception 'supplier missing';
  end if;
  if (select value from public.settings where key = 'exchange_rate_cny_dzd') is distinct from '27.5' then
    raise exception 'CNY→DZD setting changed';
  end if;

  select * into sums from public.stock_ledger_totals;
  if sums.movement_sum <> 4 or sums.located_sum <> 4 then
    raise exception 'opening ledger % / %', sums.movement_sum, sums.located_sum;
  end if;
  if (select coalesce(sum(quantity), 0) from public.product_stock) <> 4 then
    raise exception 'product_stock lost the V1 quantity';
  end if;
end $$;

-- Previous average is unknown, so this reception becomes the average. Qty 4+6 = 10.
select public.record_stock_movement(
  (select id from public.variants where sku = 'LDZ-S-0012-BK'),
  (select id from public.locations where name = 'Dépôt'),
  6,
  'reception',
  'réception 500',
  500,
  null,
  null
);

-- Section 5.2: (10 × 500 + 4 × 275) / 14 = 436.
select public.record_stock_movement(
  (select id from public.variants where sku = 'LDZ-S-0012-BK'),
  (select id from public.locations where name = 'Dépôt'),
  4,
  'reception',
  'réception 275',
  275,
  null,
  null
);

do $$
declare
  avg integer;
  qty integer;
begin
  select avg_unit_cost into avg from public.variants where sku = 'LDZ-S-0012-BK';
  if avg <> 436 then
    raise exception 'weighted average expected 436, got %', avg;
  end if;
  select coalesce(sum(quantity), 0) into qty
  from public.stock_movements sm
  join public.variants v on v.id = sm.variant_id
  where v.sku = 'LDZ-S-0012-BK' and sm.status <> 'cancelled';
  if qty <> 14 then
    raise exception 'qty expected 14, got %', qty;
  end if;
end $$;

select public.transfer_stock(
  (select id from public.variants where sku = 'LDZ-S-0012-BK'),
  (select id from public.locations where name = 'Dépôt'),
  (select id from public.locations where name = 'Boutique Bordj El Bahri'),
  3,
  'vers boutique'
);

select public.record_stock_movement(
  (select id from public.variants where sku = 'LDZ-S-0012-BK'),
  (select id from public.locations where name = 'Boutique Bordj El Bahri'),
  1,
  'damage',
  'verre fêlé',
  null,
  null,
  null
);

select public.record_stock_movement(
  (select id from public.variants where sku = 'LDZ-S-0012-BK'),
  (select id from public.locations where name = 'Dépôt'),
  2,
  'adjustment',
  'écart comptage',
  null,
  null,
  null
);

do $$
declare
  depot integer;
  shop integer;
  sums record;
begin
  select quantity into depot
  from public.variant_stock vs
  join public.variants v on v.id = vs.variant_id
  join public.locations l on l.id = vs.location_id
  where v.sku = 'LDZ-S-0012-BK' and l.name = 'Dépôt';
  select quantity into shop
  from public.variant_stock vs
  join public.variants v on v.id = vs.variant_id
  join public.locations l on l.id = vs.location_id
  where v.sku = 'LDZ-S-0012-BK' and l.name = 'Boutique Bordj El Bahri';
  if depot <> 13 or shop <> 2 then
    raise exception 'expected depot 13 boutique 2, got % %', depot, shop;
  end if;
  select * into sums from public.stock_ledger_totals;
  if sums.movement_sum <> 15 or sums.located_sum <> 15 then
    raise exception 'ledger expected 15, got % / %', sums.movement_sum, sums.located_sum;
  end if;
end $$;

do $$
begin
  begin
    perform public.record_stock_movement(
      (select id from public.variants where sku = 'LDZ-S-0012-BK'),
      (select id from public.locations where name = 'Dépôt'),
      1, 'damage', '   ', null, null, null
    );
    raise exception 'damage without reason was accepted';
  exception
    when others then
      if sqlerrm not like '%motif%' then
        raise;
      end if;
  end;

  begin
    perform public.transfer_stock(
      (select id from public.variants where sku = 'LDZ-S-0012-BK'),
      (select id from public.locations where name = 'Chez le livreur'),
      (select id from public.locations where name = 'Dépôt'),
      1,
      null
    );
    raise exception 'transfer from empty location was accepted';
  exception
    when others then
      if sqlerrm not like '%insuffisant%' then
        raise;
      end if;
  end;
end $$;

select public.submit_inventory_count(
  (select id from public.locations where name = 'Boutique Bordj El Bahri'),
  jsonb_build_array(jsonb_build_object(
    'variant_id', (select id from public.variants where sku = 'LDZ-S-0012-BK'),
    'counted_qty', 5
  )),
  'comptage test'
);

do $$
declare
  shop integer;
  sums record;
begin
  select quantity into shop
  from public.variant_stock vs
  join public.variants v on v.id = vs.variant_id
  join public.locations l on l.id = vs.location_id
  where v.sku = 'LDZ-S-0012-BK' and l.name = 'Boutique Bordj El Bahri';
  if shop <> 5 then
    raise exception 'inventory expected boutique 5, got %', shop;
  end if;
  select * into sums from public.stock_ledger_totals;
  if sums.movement_sum <> 18 or sums.located_sum <> 18 then
    raise exception 'after inventory ledger % / %', sums.movement_sum, sums.located_sum;
  end if;
  if (select coalesce(sum(quantity), 0) from public.product_stock) <> 18 then
    raise exception 'product_stock diverges from the ledger';
  end if;
end $$;

select public.cancel_stock_movement(
  (
    select sm.id
    from public.stock_movements sm
    where sm.type = 'adjustment'
      and sm.note = 'écart comptage'
      and sm.status = 'active'
    limit 1
  ),
  'saisie en double'
);

do $$
declare
  sums record;
  depot integer;
  avg integer;
begin
  select quantity into depot
  from public.variant_stock vs
  join public.variants v on v.id = vs.variant_id
  join public.locations l on l.id = vs.location_id
  where v.sku = 'LDZ-S-0012-BK' and l.name = 'Dépôt';
  if depot <> 11 then
    raise exception 'cancel adjustment expected depot 11, got %', depot;
  end if;
  select * into sums from public.stock_ledger_totals;
  if sums.movement_sum <> 16 or sums.located_sum <> 16 then
    raise exception 'after cancel ledger % / %', sums.movement_sum, sums.located_sum;
  end if;
  select avg_unit_cost into avg from public.variants where sku = 'LDZ-S-0012-BK';
  if avg <> 436 then
    raise exception 'cancel must not rewrite the average, got %', avg;
  end if;
end $$;

do $$
declare
  found uuid;
  hits integer;
begin
  found := public.find_variant_by_code('ldz-s-0012-bk');
  if found is distinct from (select id from public.variants where sku = 'LDZ-S-0012-BK') then
    raise exception 'barcode lookup failed';
  end if;
  select count(*) into hits from public.search_product_ids('0012');
  if hits <> 1 then
    raise exception 'search 0012 expected 1 model, got %', hits;
  end if;
end $$;

update public.products
set colors = array['Noir']
where sku = 'LEU-SUN-0012';

do $$
declare
  bk text;
  ec text;
  qty integer;
begin
  select status into bk from public.variants where sku = 'LDZ-S-0012-BK';
  select status into ec from public.variants where sku = 'LDZ-S-0012-EC';
  if bk <> 'Actif' or ec <> 'Arrêté' then
    raise exception 'color removal statuses % %', bk, ec;
  end if;
  select movement_sum into qty from public.stock_ledger_totals;
  if qty <> 16 then
    raise exception 'archiving a colour changed stock to %', qty;
  end if;
  if (select colors from public.products where sku = 'LEU-SUN-0012') @> array['Noir'] is not true then
    raise exception 'V1 colors column lost Noir';
  end if;
end $$;
