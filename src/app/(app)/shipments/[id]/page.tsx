import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { ShipmentDesk } from "@/components/shipments/shipment-desk";
import { createClient } from "@/lib/supabase/server";
import { isSchemaMissing } from "@/lib/schema-errors";
import { LOCATION_KIND_RANK } from "@/lib/movements";
import { SHIPMENT_STATUS_LABELS } from "@/lib/shipments";
import type {
  Location,
  Shipment,
  ShipmentCost,
  ShipmentLine,
  Variant,
} from "@/lib/types/database";
import type { AllocationMethod, ShipmentV2Status } from "@/lib/shipments";

export const dynamic = "force-dynamic";

export default async function ShipmentDetailPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: shipmentRow, error } = await supabase
    .from("shipments")
    .select("*, suppliers(id, name)")
    .eq("id", params.id)
    .maybeSingle();

  if (error && isSchemaMissing(error)) {
    return <PageHeader title="Expédition" subtitle="Migration 008 requise." backHref="/shipments" />;
  }
  if (!shipmentRow) notFound();
  const shipment = shipmentRow as Shipment;

  const [
    { data: lineRows },
    { data: costRows },
    { data: supplierRows },
    { data: locationRows },
    { data: variantRows },
  ] = await Promise.all([
    supabase.from("shipment_lines").select("*").eq("shipment_id", shipment.id).order("created_at"),
    supabase.from("shipment_costs").select("*").eq("shipment_id", shipment.id).order("created_at"),
    supabase.from("suppliers").select("id, name").eq("archived", false).order("name"),
    supabase.from("locations").select("id, name, kind"),
    supabase.from("variants").select("id, sku, color_name, model_id, status, products(name, unit_weight_g)"),
  ]);

  const locations = ((locationRows ?? []) as Pick<Location, "id" | "name" | "kind">[]).sort(
    (a, b) =>
      (LOCATION_KIND_RANK[a.kind] ?? 9) - (LOCATION_KIND_RANK[b.kind] ?? 9) ||
      a.name.localeCompare(b.name, "fr")
  );

  type VariantJoin = Variant & {
    products:
      | { name: string; unit_weight_g: number }
      | { name: string; unit_weight_g: number }[]
      | null;
  };

  const variants = ((variantRows ?? []) as VariantJoin[])
    .filter((row) => row.status !== "Arrêté")
    .map((row) => {
      const product = Array.isArray(row.products) ? row.products[0] : row.products;
      return {
        id: row.id,
        sku: row.sku,
        label: `${row.sku} — ${product?.name ?? "Modèle"} · ${row.color_name}`,
        weightG: Number(product?.unit_weight_g) || 0,
      };
    });

  const byId = new Map(variants.map((variant) => [variant.id, variant]));
  const lines = ((lineRows ?? []) as ShipmentLine[]).map((row) => {
    const variant = byId.get(row.variant_id);
    return {
      id: row.id,
      variantId: row.variant_id,
      sku: variant?.sku ?? "",
      label: variant?.label ?? "Variante",
      weightG: variant?.weightG ?? 0,
      quantity: row.quantity,
      unitPriceForeign: Number(row.unit_price_foreign),
      unitPriceDzd: row.unit_price_dzd,
      extraPerUnitDzd: row.extra_per_unit_dzd,
      landedUnitCost: row.landed_unit_cost,
    };
  });

  const costs = ((costRows ?? []) as ShipmentCost[]).map((row) => ({
    id: row.id,
    kind: row.kind,
    amountDzd: row.amount_dzd,
    note: row.note,
  }));

  const status = (shipment.v2_status ?? "ordered") as ShipmentV2Status;

  return (
    <div>
      <PageHeader
        title={shipment.reference || "Expédition"}
        subtitle={SHIPMENT_STATUS_LABELS[status]}
        backHref="/shipments"
      />
      <ShipmentDesk
        shipment={{
          id: shipment.id,
          reference: shipment.reference,
          supplierId: shipment.supplier_id,
          orderDate: shipment.order_date,
          currency: shipment.currency ?? "CNY",
          exchangeRateSnapshot: Number(shipment.exchange_rate_snapshot),
          allocationMethod: (shipment.allocation_method ?? "per_unit") as AllocationMethod,
          packagingCostPerUnit: shipment.packaging_cost_per_unit ?? 0,
          v2Status: status,
          notes: shipment.notes,
          forwarder: shipment.forwarder,
        }}
        suppliers={(supplierRows ?? []) as { id: string; name: string }[]}
        locations={locations}
        variants={variants}
        lines={lines}
        costs={costs}
      />
    </div>
  );
}
