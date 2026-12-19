import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/server";
import { isSchemaMissing } from "@/lib/schema-errors";
import { SHIPMENT_STATUS_LABELS, type ShipmentV2Status } from "@/lib/shipments";
import type { Shipment } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function ShipmentsPage() {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("shipments")
    .select("*, suppliers(id, name)")
    .order("created_at", { ascending: false });

  if (error && isSchemaMissing(error)) {
    return (
      <div>
        <PageHeader title="Expéditions" subtitle="Migration 008 requise." backHref="/more" />
      </div>
    );
  }

  const rows = (data ?? []) as Shipment[];

  return (
    <div>
      <PageHeader
        title="Expéditions"
        subtitle="Lots Chine → coût de revient"
        backHref="/more"
        action={
          <Button asChild size="sm">
            <Link href="/shipments/new">Nouveau</Link>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune expédition.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((shipment) => {
            const status = (shipment.v2_status ?? "ordered") as ShipmentV2Status;
            return (
              <li key={shipment.id}>
                <Link
                  href={`/shipments/${shipment.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {shipment.reference || "Sans référence"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {shipment.suppliers?.name ?? "Fournisseur —"}
                      {shipment.order_date ? ` · ${shipment.order_date}` : ""}
                      {` · ${shipment.currency}`}
                    </p>
                  </div>
                  <Badge variant={status === "received" ? "default" : "secondary"}>
                    {SHIPMENT_STATUS_LABELS[status]}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
