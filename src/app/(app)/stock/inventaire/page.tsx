import { PageHeader } from "@/components/layout/page-header";
import { InventoryCounter } from "@/components/stock/inventory-counter";
import { createClient } from "@/lib/supabase/server";
import { isSchemaMissing } from "@/lib/schema-errors";
import type { Location, Variant, VariantStock } from "@/lib/types/database";

export const dynamic = "force-dynamic";

type VariantJoin = Variant & {
  products: { name: string } | { name: string }[] | null;
};

export default async function InventoryPage() {
  const supabase = createClient();
  const { data: locations, error } = await supabase.from("locations").select("*");
  if (isSchemaMissing(error) || error) {
    return (
      <PageHeader
        title="Inventaire"
        subtitle={error && !isSchemaMissing(error) ? error.message : "Migration 006 puis 007 requise."}
        backHref="/stock"
      />
    );
  }

  const [{ data: variantRows }, { data: stockRows }] = await Promise.all([
    supabase.from("variants").select("*, products(name)").order("sku"),
    supabase.from("variant_stock").select("variant_id, location_id, quantity"),
  ]);

  const variants = ((variantRows ?? []) as VariantJoin[]).map((row) => {
    const product = Array.isArray(row.products) ? row.products[0] : row.products;
    return {
      id: row.id,
      sku: row.sku,
      barcodeValue: row.barcode_value,
      colorName: row.color_name,
      modelName: product?.name ?? "Modèle",
    };
  });

  return (
    <div>
      <PageHeader
        title="Inventaire"
        subtitle="Scannez, puis validez les écarts."
        backHref="/stock"
      />
      <InventoryCounter
        locations={(locations as Location[]).map((location) => ({
          id: location.id,
          name: location.name,
          kind: location.kind,
        }))}
        variants={variants}
        stock={((stockRows ?? []) as VariantStock[]).map((row) => ({
          variantId: row.variant_id,
          locationId: row.location_id,
          quantity: row.quantity,
        }))}
      />
    </div>
  );
}
