-- V1 rows inserted before Phase 1 migrations, so the migration has something to keep.
insert into auth.users (id)
values ('11111111-1111-1111-1111-111111111111')
on conflict (id) do nothing;

insert into public.suppliers (name, wechat)
values ('Atelier test', 'wechat-test');

insert into public.products (
  sku, supplier_id, name, category, colors, photos,
  unit_price_cny, unit_weight_g, moq, retail_price_dzd, min_stock_alert
)
select
  'LEU-SUN-0012',
  id,
  'Aviateur test',
  'Soleil',
  array['Noir', 'Écaille'],
  array['placeholder.jpg'],
  10,
  30,
  2,
  4500,
  3
from public.suppliers
where name = 'Atelier test';

insert into public.stock_movements (product_id, color, type, quantity, created_by, note)
select id, 'Noir', 'Entrée', 4, '11111111-1111-1111-1111-111111111111', 'ouverture v1'
from public.products
where sku = 'LEU-SUN-0012';
