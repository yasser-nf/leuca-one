import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SignedImage } from "@/components/signed-image";
import { PriceCnyDzd } from "@/components/price-display";
import { VariantTools } from "@/components/variants/variant-tools";
import { createClient } from "@/lib/supabase/server";
import { getFxRates } from "@/lib/settings";
import { formatDzd } from "@/lib/currency";
import { marginOnPrice } from "@/lib/phase1-formulas";
import type { Location, Product, StockMovement, Variant, VariantStock } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function VariantPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const rates = await getFxRates();
  const { data: variantRow } = await supabase
    .from("variants")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();

  if (!variantRow) notFound();
  const variant = variantRow as Variant;

  const [{ data: productRow }, { data: stockRows }, { data: locations }, { data: movementRows }] =
    await Promise.all([
      supabase.from("products").select("*, suppliers(id, name)").eq("id", variant.model_id).maybeSingle(),
      supabase.from("variant_stock").select("variant_id, location_id, quantity").eq("variant_id", variant.id),
      supabase.from("locations").select("*"),
      supabase
        .from("stock_movements")
        .select("*")
        .eq("variant_id", variant.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

  if (!productRow) notFound();
  const product = productRow as Product;
  const locationList = (locations ?? []) as Location[];
  const locationName = new Map(locationList.map((location) => [location.id, location.name]));
  const stock = (stockRows ?? []) as VariantStock[];
  const total = stock.reduce((sum, row) => sum + row.quantity, 0);
  const photos = variant.photos?.length ? variant.photos : product.photos ?? [];
  const shopPrice = variant.sale_price_shop;
  const margin = shopPrice != null && variant.avg_unit_cost != null
    ? marginOnPrice(shopPrice, variant.avg_unit_cost)
    : null;

  return (
    <div>
      <PageHeader
        title={`${product.name} · ${variant.color_name}`}
        subtitle={variant.sku}
        backHref={`/products/${product.id}`}
        action={
          <Button asChild size="sm" variant="outline">
            <Link href={`/labels?variant=${variant.id}`}>Étiquette</Link>
          </Button>
        }
      />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {photos.map((photo, index) => (
          <SignedImage
            key={`${photo}-${index}`}
            path={photo}
            className="h-40 w-40 shrink-0 rounded-xl"
            alt={`${product.name} ${variant.color_name}`}
          />
        ))}
      </div>

      <div className="mt-4 space-y-3 rounded-xl border border-border/80 bg-card p-4">
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary">{variant.color_code}</Badge>
          <Badge>{variant.status}</Badge>
          <Badge variant="outline" className="tabular-nums">
            Stock {total}
          </Badge>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <div>
            <dt className="text-muted-foreground">Prix boutique</dt>
            <dd>{shopPrice != null ? formatDzd(shopPrice) : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Prix en ligne</dt>
            <dd>{variant.sale_price_online != null ? formatDzd(variant.sale_price_online) : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Coût moyen</dt>
            <dd>{variant.avg_unit_cost != null ? formatDzd(variant.avg_unit_cost) : "—"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Marge sur coût moyen</dt>
            <dd>{margin != null ? `${Math.round(margin * 1000) / 10} %` : "—"}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted-foreground">Prix d&apos;achat modèle</dt>
            <dd>
              <PriceCnyDzd cny={Number(product.unit_price_cny)} rates={rates} />
            </dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">
          Le coût moyen suit les réceptions. Les frais d&apos;approche ne sont pas encore dedans.
        </p>
      </div>

      <section className="mt-5">
        <h2 className="mb-2 text-sm font-semibold">Stock par lieu</h2>
        <ul className="space-y-1.5">
          {locationList.map((location) => {
            const qty = stock.find((row) => row.location_id === location.id)?.quantity ?? 0;
            return (
              <li
                key={location.id}
                className="flex items-center justify-between rounded-lg border border-border/60 bg-card px-3 py-2 text-sm"
              >
                <span>{location.name}</span>
                <Badge variant="secondary" className="tabular-nums">
                  {qty}
                </Badge>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="mt-5">
        <VariantTools
          variant={{
            id: variant.id,
            sku: variant.sku,
            salePriceShop: variant.sale_price_shop,
            salePriceOnline: variant.sale_price_online,
            threshold: variant.stock_alert_threshold,
            supplierColorRef: variant.supplier_color_ref,
            status: variant.status,
          }}
          movements={((movementRows ?? []) as StockMovement[]).map((movement) => ({
            id: movement.id,
            type: movement.type,
            quantity: movement.quantity,
            note: movement.note,
            createdAt: movement.created_at,
            status: movement.status ?? "active",
            locationName: movement.location_id
              ? locationName.get(movement.location_id) ?? "Lieu"
              : "—",
            cancelReason: movement.cancel_reason ?? null,
          }))}
        />
      </div>
    </div>
  );
}
