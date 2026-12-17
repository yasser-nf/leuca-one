import { PageHeader } from "@/components/layout/page-header";
import { LabelPrinter, type LabelVariant, type RecentReception } from "@/components/labels/label-printer";
import { createClient } from "@/lib/supabase/server";
import { isSchemaMissing } from "@/lib/schema-errors";
import type { Variant } from "@/lib/types/database";

export const dynamic = "force-dynamic";

type VariantJoin = Variant & {
  products:
    | { name: string; retail_price_dzd: number | null }
    | { name: string; retail_price_dzd: number | null }[]
    | null;
};

export default async function LabelsPage({
  searchParams,
}: {
  searchParams: { variant?: string; model?: string; copies?: string };
}) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("variants")
    .select("*, products(name, retail_price_dzd)")
    .order("sku");

  if (error) {
    return (
      <PageHeader
        title="Étiquettes"
        subtitle={isSchemaMissing(error) ? "Migration 006 puis 007 requise." : error.message}
        backHref="/stock"
      />
    );
  }

  const rows = (data ?? []) as VariantJoin[];
  const variants: LabelVariant[] = rows.map((row) => {
    const product = Array.isArray(row.products) ? row.products[0] : row.products;
    const retail = product?.retail_price_dzd != null ? Math.round(Number(product.retail_price_dzd)) : null;
    return {
      id: row.id,
      sku: row.sku,
      colorName: row.color_name,
      modelName: product?.name ?? "Modèle",
      price: row.sale_price_shop ?? retail,
    };
  });

  const initialCopies: Record<string, number> = {};
  const copies = Math.min(100, Math.max(1, Number(searchParams.copies) || 1));
  if (searchParams.variant) initialCopies[searchParams.variant] = copies;
  if (searchParams.model) {
    for (const row of rows) {
      if (row.model_id === searchParams.model) initialCopies[row.id] = 1;
    }
  }

  const { data: movements } = await supabase
    .from("stock_movements")
    .select("id, variant_id, quantity, created_at, type, status")
    .in("type", ["reception", "Entrée"])
    .eq("status", "active")
    .gt("quantity", 0)
    .order("created_at", { ascending: false })
    .limit(8);

  const byId = new Map(variants.map((variant) => [variant.id, variant]));
  const receptions: RecentReception[] = (movements ?? [])
    .map((movement) => {
      const variant = byId.get(movement.variant_id as string);
      if (!variant) return null;
      return {
        id: movement.id as string,
        variantId: variant.id,
        sku: variant.sku,
        label: `${variant.modelName} · ${variant.colorName}`,
        quantity: movement.quantity as number,
        createdAt: movement.created_at as string,
      };
    })
    .filter(Boolean) as RecentReception[];

  const { data: settings } = await supabase
    .from("settings")
    .select("key, value")
    .in("key", ["label_width_mm", "label_height_mm"]);
  const settingMap = new Map((settings ?? []).map((row) => [row.key as string, Number(row.value)]));

  return (
    <div>
      <PageHeader
        title="Étiquettes"
        subtitle="Code 128, SKU et prix. Les lots d'expédition arrivent avec les réceptions chiffrées."
        backHref="/stock"
      />
      <LabelPrinter
        variants={variants}
        receptions={receptions}
        initialCopies={initialCopies}
        initialWidth={settingMap.get("label_width_mm") || 50}
        initialHeight={settingMap.get("label_height_mm") || 30}
      />
    </div>
  );
}
