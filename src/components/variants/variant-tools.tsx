"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { VARIANT_SKU_PATTERN } from "@/lib/phase1-formulas";
import { movementLabel } from "@/lib/movements";
import { errorText } from "@/lib/schema-errors";

type Movement = {
  id: string;
  type: string;
  quantity: number;
  note: string | null;
  createdAt: string;
  status: string;
  locationName: string;
  cancelReason: string | null;
};

export function VariantTools({
  variant,
  movements,
}: {
  variant: {
    id: string;
    sku: string;
    salePriceShop: number | null;
    salePriceOnline: number | null;
    threshold: number | null;
    supplierColorRef: string | null;
    status: string;
  };
  movements: Movement[];
}) {
  const router = useRouter();
  const [sku, setSku] = useState(variant.sku);
  const [shop, setShop] = useState(variant.salePriceShop?.toString() ?? "");
  const [online, setOnline] = useState(variant.salePriceOnline?.toString() ?? "");
  const [threshold, setThreshold] = useState(variant.threshold?.toString() ?? "");
  const [supplierRef, setSupplierRef] = useState(variant.supplierColorRef ?? "");
  const [status, setStatus] = useState(variant.status);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextSku = sku.trim().toUpperCase();
    if (!VARIANT_SKU_PATTERN.test(nextSku)) {
      toast.error("SKU attendu : LDZ-S-0012-BK");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("variants")
        .update({
          sku: nextSku,
          sale_price_shop: shop.trim() === "" ? null : Math.round(Number(shop)),
          sale_price_online: online.trim() === "" ? null : Math.round(Number(online)),
          stock_alert_threshold: threshold.trim() === "" ? null : Math.round(Number(threshold)),
          supplier_color_ref: supplierRef.trim() || null,
          status,
        })
        .eq("id", variant.id);
      if (error) throw error;
      toast.success("Variante enregistrée.");
      router.refresh();
    } catch (err) {
      const message = errorText(err);
      toast.error(message.includes("duplicate") || message.includes("unique") ? "Ce SKU existe déjà." : message);
    } finally {
      setSaving(false);
    }
  }

  async function cancelMovement(id: string) {
    const reason = window.prompt("Motif d'annulation");
    if (!reason?.trim()) return;
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_stock_movement", {
        p_id: id,
        p_reason: reason.trim(),
      });
      if (error) throw error;
      toast.success("Mouvement annulé.");
      router.refresh();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={onSubmit} className="space-y-3 rounded-xl border border-border/80 bg-card p-4">
        <p className="text-sm font-semibold">Fiche variante</p>
        <div className="space-y-2">
          <Label htmlFor="sku">SKU</Label>
          <Input id="sku" value={sku} onChange={(e) => setSku(e.target.value)} className="font-mono" />
          <p className="text-[11px] text-muted-foreground">
            Le code-barres reprend le SKU. Modifiable par les associés.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-2">
            <Label htmlFor="shop">Prix boutique</Label>
            <Input id="shop" inputMode="numeric" value={shop} onChange={(e) => setShop(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="online">Prix en ligne</Label>
            <Input id="online" inputMode="numeric" value={online} onChange={(e) => setOnline(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="threshold">Seuil d&apos;alerte</Label>
            <Input
              id="threshold"
              inputMode="numeric"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Statut</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Actif">Actif</SelectItem>
                <SelectItem value="Arrêté">Arrêté</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="supplier-ref">Réf. couleur fournisseur</Label>
          <Input id="supplier-ref" value={supplierRef} onChange={(e) => setSupplierRef(e.target.value)} />
        </div>
        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? "…" : "Enregistrer"}
        </Button>
      </form>

      <section>
        <h2 className="mb-2 text-sm font-semibold">Mouvements</h2>
        {movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun mouvement.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {movements.map((movement) => {
              const cancelled = movement.status === "cancelled";
              return (
                <li key={movement.id} className="rounded-lg bg-muted/50 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={cancelled ? "text-muted-foreground line-through" : ""}>
                      {movementLabel(movement.type)} · {movement.locationName}
                    </span>
                    <span className={movement.quantity > 0 ? "text-accent tabular-nums" : "text-destructive tabular-nums"}>
                      {movement.quantity > 0 ? `+${movement.quantity}` : movement.quantity}
                    </span>
                  </div>
                  {movement.note ? (
                    <p className="text-xs text-muted-foreground">{movement.note}</p>
                  ) : null}
                  {cancelled ? (
                    <p className="text-xs text-muted-foreground">Annulé · {movement.cancelReason}</p>
                  ) : (
                    <button
                      type="button"
                      className="mt-1 text-xs text-destructive underline"
                      onClick={() => cancelMovement(movement.id)}
                    >
                      Annuler
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
