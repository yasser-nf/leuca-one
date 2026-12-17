import Link from "next/link";
import { AlertTriangle, Package, Users, Boxes } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { createClient } from "@/lib/supabase/server";
import { getFxRates } from "@/lib/settings";
import { cnyToDzd, dzdToUsd, formatDzd, formatUsd } from "@/lib/currency";
import { isSchemaMissing } from "@/lib/schema-errors";
import { LOCATION_KIND_RANK } from "@/lib/movements";
import type { Location, Product, ProductStock, Variant } from "@/lib/types/database";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = createClient();
  const rates = await getFxRates();
  const rate = rates.cnyDzd;

  const [
    { count: productCount },
    { count: supplierCount },
    { data: products },
    { data: stockRows },
    locationResult,
    variantStockResult,
    variantResult,
  ] = await Promise.all([
    supabase
      .from("products")
      .select("*", { count: "exact", head: true })
      .neq("status", "Arrêté"),
    supabase
      .from("suppliers")
      .select("*", { count: "exact", head: true })
      .eq("archived", false),
    supabase
      .from("products")
      .select("id, sku, name, unit_price_cny, min_stock_alert, photos, status")
      .neq("status", "Arrêté"),
    supabase.from("product_stock").select("product_id, color, quantity"),
    supabase.from("locations").select("id, name, kind"),
    supabase.from("variant_stock").select("variant_id, location_id, quantity"),
    supabase
      .from("variants")
      .select("id, sku, color_name, model_id, stock_alert_threshold, status, avg_unit_cost"),
  ]);

  const stock = (stockRows ?? []) as ProductStock[];
  const productList = (products ?? []) as Pick<
    Product,
    "id" | "sku" | "name" | "unit_price_cny" | "min_stock_alert" | "photos" | "status"
  >[];

  const piecesInStock = stock.reduce((sum, row) => sum + (row.quantity || 0), 0);

  const stockByProduct = new Map<string, number>();
  for (const row of stock) {
    stockByProduct.set(
      row.product_id,
      (stockByProduct.get(row.product_id) ?? 0) + row.quantity
    );
  }

  let stockValueDzd = 0;
  let unitsWithCost = 0;
  let unitsWithoutCost = 0;
  const variantQtyPreview = new Map<string, number>();
  for (const row of variantStockResult.data ?? []) {
    const variantId = row.variant_id as string;
    const quantity = Number(row.quantity) || 0;
    variantQtyPreview.set(variantId, (variantQtyPreview.get(variantId) ?? 0) + quantity);
  }
  const hasVariantCosts =
    !isSchemaMissing(variantResult.error) &&
    !variantResult.error &&
    (variantResult.data?.some((row) => "avg_unit_cost" in (row as object)) ?? false);

  if (hasVariantCosts && (variantResult.data?.length ?? 0) > 0) {
    for (const row of variantResult.data ?? []) {
      const variant = row as Pick<Variant, "id" | "avg_unit_cost" | "status">;
      if (variant.status === "Arrêté") continue;
      const qty = variantQtyPreview.get(variant.id) ?? 0;
      if (qty <= 0) continue;
      if (variant.avg_unit_cost != null) {
        stockValueDzd += variant.avg_unit_cost * qty;
        unitsWithCost += qty;
      } else {
        unitsWithoutCost += qty;
      }
    }
  } else {
    for (const p of productList) {
      const qty = stockByProduct.get(p.id) ?? 0;
      stockValueDzd += cnyToDzd(Number(p.unit_price_cny), rate) * qty;
    }
  }

  const phase1 =
    !isSchemaMissing(locationResult.error) &&
    !locationResult.error &&
    !variantResult.error &&
    !variantStockResult.error;

  const locations = phase1
    ? ((locationResult.data ?? []) as Pick<Location, "id" | "name" | "kind">[]).sort(
        (a, b) =>
          (LOCATION_KIND_RANK[a.kind] ?? 9) - (LOCATION_KIND_RANK[b.kind] ?? 9) ||
          a.name.localeCompare(b.name, "fr")
      )
    : [];
  const locationQty = new Map<string, number>();
  const variantQty = new Map<string, number>();
  if (phase1) {
    for (const row of variantStockResult.data ?? []) {
      const locationId = row.location_id as string;
      const variantId = row.variant_id as string;
      const quantity = Number(row.quantity) || 0;
      locationQty.set(locationId, (locationQty.get(locationId) ?? 0) + quantity);
      variantQty.set(variantId, (variantQty.get(variantId) ?? 0) + quantity);
    }
  }

  const productById = new Map(productList.map((p) => [p.id, p]));
  const variantAlerts = phase1
    ? ((variantResult.data ?? []) as Pick<
        Variant,
        | "id"
        | "sku"
        | "color_name"
        | "model_id"
        | "stock_alert_threshold"
        | "status"
        | "avg_unit_cost"
      >[])
        .map((variant) => {
          const product = productById.get(variant.model_id);
          if (!product || variant.status === "Arrêté") return null;
          const qty = variantQty.get(variant.id) ?? 0;
          const threshold = variant.stock_alert_threshold ?? product.min_stock_alert;
          return {
            id: variant.id,
            href: `/variants/${variant.id}`,
            name: `${product.name} · ${variant.color_name}`,
            sku: variant.sku,
            photos: product.photos,
            qty,
            threshold,
          };
        })
        .filter((row): row is NonNullable<typeof row> => row != null && row.qty <= row.threshold)
        .sort((a, b) => a.qty - b.qty)
        .slice(0, 12)
    : [];

  const lowStock = productList
    .map((p) => ({
      ...p,
      href: `/products/${p.id}`,
      qty: stockByProduct.get(p.id) ?? 0,
    }))
    .filter((p) => p.qty <= p.min_stock_alert)
    .sort((a, b) => a.qty - b.qty)
    .slice(0, 8);

  const alerts = phase1 ? variantAlerts : lowStock;

  const stats = [
    {
      label: "Modèles actifs",
      value: productCount ?? 0,
      icon: Package,
      href: "/products",
    },
    {
      label: "Fournisseurs",
      value: supplierCount ?? 0,
      icon: Users,
      href: "/suppliers",
    },
    {
      label: "Pièces en stock",
      value: piecesInStock,
      icon: Boxes,
      href: "/stock",
    },
  ];

  return (
    <div>
      <PageHeader
        title="Tableau de bord"
        subtitle={`CNY→DZD ${rates.cnyDzd} · CNY→USD ${rates.cnyUsd}`}
        action={
          <Button asChild size="sm" variant="outline">
            <Link href="/scan">Scanner</Link>
          </Button>
        }
      />

      <div className="grid grid-cols-3 gap-2">
        {stats.map((s) => {
          const Icon = s.icon;
          return (
            <Link key={s.label} href={s.href}>
              <Card className="h-full border-border/80 shadow-none transition hover:border-accent/40">
                <CardContent className="space-y-2 p-3">
                  <Icon className="h-4 w-4 text-accent" />
                  <p className="text-2xl font-semibold tabular-nums">{s.value}</p>
                  <p className="text-[11px] leading-tight text-muted-foreground">
                    {s.label}
                  </p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <Card className="mt-3 border-border/80 shadow-none">
        <CardHeader className="pb-2 pt-4">
          <CardTitle className="text-base">Valeur du stock</CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          <p className="text-2xl font-semibold tabular-nums">
            {formatDzd(stockValueDzd)}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">
            ≈ {formatUsd(dzdToUsd(stockValueDzd, rates))}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {hasVariantCosts
              ? "Coût moyen (frais inclus) quand il est connu."
              : "Prix d'achat CNY × taux settings."}
          </p>
          {hasVariantCosts && unitsWithoutCost > 0 ? (
            <p className="mt-1 text-xs text-amber-700">
              {unitsWithoutCost.toLocaleString("fr-DZ")} pièce
              {unitsWithoutCost > 1 ? "s" : ""} sans coût moyen
              {unitsWithCost > 0
                ? ` · ${unitsWithCost.toLocaleString("fr-DZ")} valorisée${unitsWithCost > 1 ? "s" : ""}`
                : ""}
              .
            </p>
          ) : null}
        </CardContent>
      </Card>

      {locations.length > 0 ? (
        <section className="mt-4">
          <h2 className="mb-2 text-sm font-semibold">Stock par lieu</h2>
          <div className="grid grid-cols-3 gap-2">
            {locations.map((location) => (
              <Link key={location.id} href={`/stock?location=${location.id}`}>
                <Card className="h-full border-border/80 shadow-none">
                  <CardContent className="space-y-1 p-3">
                    <p className="text-xl font-semibold tabular-nums">
                      {locationQty.get(location.id) ?? 0}
                    </p>
                    <p className="text-[11px] leading-tight text-muted-foreground">{location.name}</p>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section className="mt-6">
        <div className="mb-2 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-destructive" />
          <h2 className="text-sm font-semibold">
            {phase1 ? "Sous le seuil (variantes)" : "Sous le seuil d'alerte"}
          </h2>
        </div>
        {alerts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {phase1 ? "Aucune variante sous le seuil." : "Aucun modèle sous le seuil."}
          </p>
        ) : (
          <ul className="space-y-2">
            {alerts.map((p) => (
              <li key={p.id}>
                <Link
                  href={p.href}
                  className="flex items-center gap-3 rounded-lg border border-border/80 bg-card p-2.5"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.photos?.[0] ? `/api/signed-url?path=${encodeURIComponent(p.photos[0])}&bucket=products` : "/placeholder-product.svg"}
                    alt=""
                    className="h-12 w-12 rounded-md object-cover bg-muted"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{p.sku}</p>
                  </div>
                  <Badge variant="destructive" className="tabular-nums">
                    {p.qty}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
