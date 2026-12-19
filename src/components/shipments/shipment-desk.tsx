"use client";

import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { VariantPicker } from "@/components/stock/variant-picker";
import { createClient } from "@/lib/supabase/client";
import { errorText } from "@/lib/schema-errors";
import { formatDzd } from "@/lib/currency";
import {
  ALLOCATION_LABELS,
  COST_KIND_LABELS,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_STATUS_ORDER,
  type AllocationMethod,
  type ShipmentCostKind,
  type ShipmentV2Status,
} from "@/lib/shipments";
import type { LocationKind, ShipmentCurrency } from "@/lib/types/database";

type LineRow = {
  id: string;
  variantId: string;
  sku: string;
  label: string;
  weightG: number;
  quantity: number;
  unitPriceForeign: number;
  unitPriceDzd: number;
  extraPerUnitDzd: number | null;
  landedUnitCost: number | null;
};

type CostRow = {
  id: string;
  kind: ShipmentCostKind;
  amountDzd: number;
  note: string | null;
};

export function ShipmentDesk({
  shipment,
  suppliers,
  locations,
  variants,
  lines: initialLines,
  costs: initialCosts,
}: {
  shipment: {
    id: string;
    reference: string | null;
    supplierId: string | null;
    orderDate: string | null;
    currency: ShipmentCurrency;
    exchangeRateSnapshot: number;
    allocationMethod: AllocationMethod;
    packagingCostPerUnit: number;
    v2Status: ShipmentV2Status;
    notes: string | null;
    forwarder: string | null;
  };
  suppliers: { id: string; name: string }[];
  locations: { id: string; name: string; kind: LocationKind }[];
  variants: { id: string; label: string; sku: string; weightG: number }[];
  lines: LineRow[];
  costs: CostRow[];
}) {
  const router = useRouter();
  const depotId =
    locations.find((l) => l.kind === "warehouse")?.id ?? locations[0]?.id ?? "";

  const [reference, setReference] = useState(shipment.reference ?? "");
  const [supplierId, setSupplierId] = useState(shipment.supplierId ?? "");
  const [orderDate, setOrderDate] = useState(shipment.orderDate ?? "");
  const [currency, setCurrency] = useState<ShipmentCurrency>(shipment.currency);
  const [rate, setRate] = useState(String(shipment.exchangeRateSnapshot));
  const [method, setMethod] = useState<AllocationMethod>(shipment.allocationMethod);
  const [packaging, setPackaging] = useState(String(shipment.packagingCostPerUnit));
  const [status, setStatus] = useState<ShipmentV2Status>(shipment.v2Status);
  const locked = status === "received";
  const [notes, setNotes] = useState(shipment.notes ?? "");
  const [forwarder, setForwarder] = useState(shipment.forwarder ?? "");
  const [lines, setLines] = useState(initialLines);
  const [costs, setCosts] = useState(initialCosts);
  const [saving, setSaving] = useState(false);

  const [lineVariant, setLineVariant] = useState("");
  const [lineQty, setLineQty] = useState(1);
  const [linePrice, setLinePrice] = useState("");
  const [costKind, setCostKind] = useState<ShipmentCostKind>("shipping");
  const [costAmount, setCostAmount] = useState("");
  const [costNote, setCostNote] = useState("");
  const [receiveLocation, setReceiveLocation] = useState(depotId);

  const picker = variants.map((v) => ({ id: v.id, label: v.label }));

  const totals = useMemo(() => {
    const units = lines.reduce((sum, line) => sum + line.quantity, 0);
    const goods = lines.reduce((sum, line) => sum + line.unitPriceDzd * line.quantity, 0);
    const extras = costs.reduce((sum, cost) => sum + cost.amountDzd, 0);
    const pack = Math.round(Number(packaging) || 0) * units;
    const landed = lines.reduce(
      (sum, line) => sum + (line.landedUnitCost ?? 0) * line.quantity,
      0
    );
    return { units, goods, extras, pack, landed };
  }, [lines, costs, packaging]);

  async function refreshLocal() {
    const supabase = createClient();
    const [{ data: lineRows }, { data: costRows }] = await Promise.all([
      supabase.from("shipment_lines").select("*").eq("shipment_id", shipment.id).order("created_at"),
      supabase.from("shipment_costs").select("*").eq("shipment_id", shipment.id).order("created_at"),
    ]);
    const byId = new Map(variants.map((v) => [v.id, v]));
    setLines(
      (lineRows ?? []).map((row) => {
        const variant = byId.get(row.variant_id as string);
        return {
          id: row.id as string,
          variantId: row.variant_id as string,
          sku: variant?.sku ?? "",
          label: variant?.label ?? "Variante",
          weightG: variant?.weightG ?? 0,
          quantity: row.quantity as number,
          unitPriceForeign: Number(row.unit_price_foreign),
          unitPriceDzd: row.unit_price_dzd as number,
          extraPerUnitDzd: (row.extra_per_unit_dzd as number | null) ?? null,
          landedUnitCost: (row.landed_unit_cost as number | null) ?? null,
        };
      })
    );
    setCosts(
      (costRows ?? []).map((row) => ({
        id: row.id as string,
        kind: row.kind as ShipmentCostKind,
        amountDzd: row.amount_dzd as number,
        note: (row.note as string | null) ?? null,
      }))
    );
    router.refresh();
  }

  async function saveHeader(e: FormEvent) {
    e.preventDefault();
    if (locked) return;
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("shipments")
        .update({
          reference: reference.trim() || null,
          supplier_id: supplierId || null,
          order_date: orderDate || null,
          currency,
          exchange_rate_snapshot: Number(rate),
          allocation_method: method,
          packaging_cost_per_unit: Math.max(0, Math.round(Number(packaging) || 0)),
          v2_status: status,
          notes: notes.trim() || null,
          forwarder: forwarder.trim() || null,
        })
        .eq("id", shipment.id);
      if (error) throw error;
      toast.success("Expédition enregistrée.");
      await refreshLocal();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function addLine(e: FormEvent) {
    e.preventDefault();
    if (locked) return;
    if (!lineVariant || !(Number(linePrice) >= 0) || lineQty <= 0) {
      toast.error("Variante, quantité et prix requis.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const foreign = Number(linePrice);
      const { error } = await supabase.from("shipment_lines").insert({
        shipment_id: shipment.id,
        variant_id: lineVariant,
        quantity: lineQty,
        unit_price_foreign: foreign,
        unit_price_dzd: Math.round(foreign * Number(rate)),
      });
      if (error) throw error;
      setLineQty(1);
      setLinePrice("");
      setLineVariant("");
      toast.success("Ligne ajoutée.");
      await refreshLocal();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function removeLine(id: string) {
    if (locked) return;
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("shipment_lines").delete().eq("id", id);
      if (error) throw error;
      toast.success("Ligne retirée.");
      await refreshLocal();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function addCost(e: FormEvent) {
    e.preventDefault();
    if (locked) return;
    const amount = Math.round(Number(costAmount));
    if (!(amount >= 0)) {
      toast.error("Montant DZD requis.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("shipment_costs").insert({
        shipment_id: shipment.id,
        kind: costKind,
        amount_dzd: amount,
        note: costNote.trim() || null,
      });
      if (error) throw error;
      setCostAmount("");
      setCostNote("");
      toast.success("Frais ajoutés.");
      await refreshLocal();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function removeCost(id: string) {
    if (locked) return;
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("shipment_costs").delete().eq("id", id);
      if (error) throw error;
      toast.success("Frais retirés.");
      await refreshLocal();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function receive() {
    if (locked) return;
    if (lines.length === 0) {
      toast.error("Ajoutez au moins une ligne.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("receive_shipment", {
        p_shipment_id: shipment.id,
        p_location_id: receiveLocation || null,
      });
      if (error) throw error;
      toast.success("Réception enregistrée.");
      router.refresh();
      router.push(`/shipments/${shipment.id}`);
      setStatus("received");
      await refreshLocal();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function cancelReception() {
    const reason = window.prompt("Motif d'annulation de la réception");
    if (!reason?.trim()) return;
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_shipment_reception", {
        p_shipment_id: shipment.id,
        p_reason: reason.trim(),
      });
      if (error) throw error;
      toast.success("Réception annulée.");
      setStatus("customs");
      await refreshLocal();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-border/80 bg-card p-3">
        <p className="mb-2 text-sm font-semibold">Statut</p>
        <ol className="flex flex-wrap gap-1.5">
          {SHIPMENT_STATUS_ORDER.map((step) => {
            const activeIndex = SHIPMENT_STATUS_ORDER.indexOf(status);
            const stepIndex = SHIPMENT_STATUS_ORDER.indexOf(step);
            const done = stepIndex <= activeIndex;
            return (
              <li key={step}>
                <Badge variant={done ? "default" : "outline"} className="text-[11px]">
                  {SHIPMENT_STATUS_LABELS[step]}
                </Badge>
              </li>
            );
          })}
        </ol>
        {locked ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Réceptionnée — coûts et lignes verrouillés.
          </p>
        ) : null}
      </section>

      <form onSubmit={saveHeader} className="space-y-3 rounded-xl border border-border/80 bg-card p-3">
        <p className="text-sm font-semibold">Expédition</p>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label>Référence</Label>
            <Input value={reference} onChange={(e) => setReference(e.target.value)} disabled={locked} />
          </div>
          <div className="space-y-1.5">
            <Label>Date commande</Label>
            <Input
              type="date"
              value={orderDate ?? ""}
              onChange={(e) => setOrderDate(e.target.value)}
              disabled={locked}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Fournisseur</Label>
          <Select value={supplierId || "__none"} onValueChange={(v) => setSupplierId(v === "__none" ? "" : v)} disabled={locked}>
            <SelectTrigger>
              <SelectValue placeholder="Fournisseur" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none">—</SelectItem>
              {suppliers.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label>Devise</Label>
            <Select
              value={currency}
              onValueChange={(v) => setCurrency(v as ShipmentCurrency)}
              disabled={locked}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CNY">CNY</SelectItem>
                <SelectItem value="USD">USD</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Taux → DZD</Label>
            <Input
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              disabled={locked}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Répartition</Label>
            <Select
              value={method}
              onValueChange={(v) => setMethod(v as AllocationMethod)}
              disabled={locked}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(ALLOCATION_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Packaging / pièce</Label>
            <Input
              inputMode="numeric"
              value={packaging}
              onChange={(e) => setPackaging(e.target.value)}
              disabled={locked}
            />
          </div>
        </div>
        {!locked ? (
          <div className="space-y-1.5">
            <Label>Statut</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as ShipmentV2Status)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SHIPMENT_STATUS_ORDER.filter((s) => s !== "received").map((s) => (
                  <SelectItem key={s} value={s}>
                    {SHIPMENT_STATUS_LABELS[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label>Transitaire</Label>
          <Input value={forwarder} onChange={(e) => setForwarder(e.target.value)} disabled={locked} />
        </div>
        <div className="space-y-1.5">
          <Label>Notes</Label>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} disabled={locked} rows={2} />
        </div>
        {!locked ? (
          <Button type="submit" className="w-full" disabled={saving}>
            Enregistrer
          </Button>
        ) : null}
      </form>

      <section className="space-y-3 rounded-xl border border-border/80 bg-card p-3">
        <p className="text-sm font-semibold">Lignes</p>
        {!locked ? (
          <form onSubmit={addLine} className="space-y-2 border-b border-border/60 pb-3">
            <VariantPicker variants={picker} value={lineVariant} onChange={setLineVariant} />
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Quantité</Label>
                <Input
                  type="number"
                  min={1}
                  value={lineQty}
                  onChange={(e) => setLineQty(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Prix unit. ({currency})</Label>
                <Input
                  inputMode="decimal"
                  value={linePrice}
                  onChange={(e) => setLinePrice(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" variant="outline" className="w-full" disabled={saving}>
              Ajouter la ligne
            </Button>
          </form>
        ) : null}
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucune ligne.</p>
        ) : (
          <ul className="space-y-2">
            {lines.map((line) => (
              <li key={line.id} className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{line.label}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">{line.sku}</p>
                  </div>
                  {!locked ? (
                    <button
                      type="button"
                      className="text-xs text-destructive underline"
                      onClick={() => removeLine(line.id)}
                    >
                      Retirer
                    </button>
                  ) : null}
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <div>
                    Qté <span className="text-foreground tabular-nums">{line.quantity}</span>
                  </div>
                  <div>
                    Prix {currency}{" "}
                    <span className="text-foreground tabular-nums">{line.unitPriceForeign}</span>
                  </div>
                  <div>
                    Prix DZD <span className="text-foreground tabular-nums">{formatDzd(line.unitPriceDzd)}</span>
                  </div>
                  <div>
                    Extra / u.{" "}
                    <span className="text-foreground tabular-nums">
                      {line.extraPerUnitDzd != null ? formatDzd(line.extraPerUnitDzd) : "—"}
                    </span>
                  </div>
                  <div>
                    Packaging <span className="text-foreground tabular-nums">{formatDzd(Math.round(Number(packaging) || 0))}</span>
                  </div>
                  <div>
                    Revient{" "}
                    <span className="font-medium text-foreground tabular-nums">
                      {line.landedUnitCost != null ? formatDzd(line.landedUnitCost) : "—"}
                    </span>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border/80 bg-card p-3">
        <p className="text-sm font-semibold">Frais d&apos;approche</p>
        {!locked ? (
          <form onSubmit={addCost} className="space-y-2 border-b border-border/60 pb-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={costKind} onValueChange={(v) => setCostKind(v as ShipmentCostKind)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(COST_KIND_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Montant DZD</Label>
                <Input
                  inputMode="numeric"
                  value={costAmount}
                  onChange={(e) => setCostAmount(e.target.value)}
                />
              </div>
            </div>
            <Input
              placeholder="Note (optionnel)"
              value={costNote}
              onChange={(e) => setCostNote(e.target.value)}
            />
            <Button type="submit" variant="outline" className="w-full" disabled={saving}>
              Ajouter les frais
            </Button>
          </form>
        ) : null}
        {costs.length === 0 ? (
          <p className="text-sm text-muted-foreground">Aucun frais.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {costs.map((cost) => (
              <li key={cost.id} className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
                <span>
                  {COST_KIND_LABELS[cost.kind]}
                  {cost.note ? ` · ${cost.note}` : ""}
                </span>
                <span className="flex items-center gap-2 tabular-nums">
                  {formatDzd(cost.amountDzd)}
                  {!locked ? (
                    <button
                      type="button"
                      className="text-xs text-destructive underline"
                      onClick={() => removeCost(cost.id)}
                    >
                      ×
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border/80 bg-card p-3 text-sm">
        <p className="mb-2 font-semibold">Totaux</p>
        <dl className="grid grid-cols-2 gap-2 text-muted-foreground">
          <div>
            Pièces <span className="text-foreground tabular-nums">{totals.units}</span>
          </div>
          <div>
            Marchandises <span className="text-foreground tabular-nums">{formatDzd(totals.goods)}</span>
          </div>
          <div>
            Frais <span className="text-foreground tabular-nums">{formatDzd(totals.extras)}</span>
          </div>
          <div>
            Packaging <span className="text-foreground tabular-nums">{formatDzd(totals.pack)}</span>
          </div>
          <div className="col-span-2">
            Coût de revient total{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {formatDzd(totals.landed)}
            </span>
          </div>
        </dl>
      </section>

      {!locked ? (
        <section className="space-y-2 rounded-xl border border-accent/30 bg-card p-3">
          <p className="text-sm font-semibold">Réceptionner</p>
          <div className="space-y-1.5">
            <Label>Lieu (défaut Dépôt)</Label>
            <Select value={receiveLocation} onValueChange={setReceiveLocation}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {locations.map((location) => (
                  <SelectItem key={location.id} value={location.id}>
                    {location.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="button" className="w-full" disabled={saving} onClick={receive}>
            Réceptionner en stock
          </Button>
        </section>
      ) : (
        <section className="space-y-2 rounded-xl border border-border/80 bg-card p-3">
          <p className="text-sm text-muted-foreground">
            Stock mis à jour. Annuler la réception annule les mouvements (pas de suppression).
          </p>
          <Button type="button" variant="outline" className="w-full" disabled={saving} onClick={cancelReception}>
            Annuler la réception
          </Button>
          <Button asChild variant="secondary" className="w-full">
            <Link href={`/labels`}>Imprimer des étiquettes</Link>
          </Button>
        </section>
      )}
    </div>
  );
}
