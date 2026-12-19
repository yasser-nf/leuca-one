import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { LegacyStockPage } from "@/components/stock/legacy-stock-page";
import { StockDesk, type DeskVariant } from "@/components/stock/stock-desk";
import { createClient } from "@/lib/supabase/server";
import { isSchemaMissing } from "@/lib/schema-errors";
import type { Location, Variant, VariantStock } from "@/lib/types/database";

export const dynamic = "force-dynamic";

type VariantJoin = Variant & {
  products:
    | { id: string; name: string; min_stock_alert: number; status: string }
    | { id: string; name: string; min_stock_alert: number; status: string }[]
    | null;
};

function productOf(row: VariantJoin) {
  if (!row.products) return null;
  return Array.isArray(row.products) ? row.products[0] ?? null : row.products;
}

export default async function StockPage({
  searchParams,
}: {
  searchParams: { product?: string; location?: string };
}) {
  const supabase = createClient();
  const { data: variantRows, error } = await supabase
    .from("variants")
    .select("*, products(id, name, min_stock_alert, status)")
    .order("sku");

  if (isSchemaMissing(error)) {
    return <LegacyStockPage searchParams={searchParams} />;
  }
  if (error) {
    return <PageHeader title="Stock" subtitle={error.message} />;
  }

  const [{ data: locationRows }, { data: stockRows }] = await Promise.all([
    supabase.from("locations").select("*"),
    supabase.from("variant_stock").select("variant_id, location_id, quantity"),
  ]);

  const locations = (locationRows ?? []) as Location[];
  const stock = (stockRows ?? []) as VariantStock[];
  const byVariant = new Map<string, { locationId: string; quantity: number }[]>();
  for (const row of stock) {
    const list = byVariant.get(row.variant_id) ?? [];
    list.push({ locationId: row.location_id, quantity: row.quantity });
    byVariant.set(row.variant_id, list);
  }

  let variants = ((variantRows ?? []) as VariantJoin[]).map((row) => {
    const product = productOf(row);
    const byLocation = byVariant.get(row.id) ?? [];
    return {
      id: row.id,
      sku: row.sku,
      colorName: row.color_name,
      modelName: product?.name ?? "Modèle",
      modelId: row.model_id,
      status: row.status,
      threshold: row.stock_alert_threshold ?? product?.min_stock_alert ?? 3,
      total: byLocation.reduce((sum, item) => sum + item.quantity, 0),
      byLocation,
    };
  });

  if (searchParams.product) {
    variants = variants.filter((variant) => variant.modelId === searchParams.product);
  }

  variants.sort((a, b) => a.modelName.localeCompare(b.modelName, "fr") || a.colorName.localeCompare(b.colorName, "fr"));

  const deskVariants: DeskVariant[] = variants.map((variant) => ({
    id: variant.id,
    sku: variant.sku,
    colorName: variant.colorName,
    modelName: variant.modelName,
    status: variant.status,
    threshold: variant.threshold,
    total: variant.total,
    byLocation: variant.byLocation,
  }));

  return (
    <div>
      <PageHeader
        title="Stock"
        subtitle="Par lieu. L'historique V1 est au Dépôt."
        action={
          <Button asChild size="sm" variant="outline">
            <Link href="/scan">Scanner</Link>
          </Button>
        }
      />
      <div className="mb-3 grid grid-cols-2 gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href="/labels">Étiquettes</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href="/stock/inventaire">Inventaire</Link>
        </Button>
      </div>
      <StockDesk
        locations={locations.map((location) => ({
          id: location.id,
          name: location.name,
          kind: location.kind,
        }))}
        variants={deskVariants}
        initialLocationId={searchParams.location}
      />
    </div>
  );
}
