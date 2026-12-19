"use client";

import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { LOCATION_KIND_RANK } from "@/lib/movements";
import type { LocationKind } from "@/lib/types/database";

export type DeskLocation = { id: string; name: string; kind: LocationKind };

export type DeskVariant = {
  id: string;
  sku: string;
  colorName: string;
  modelName: string;
  status: string;
  threshold: number;
  total: number;
  byLocation: { locationId: string; quantity: number }[];
};

const ACTIONS = [
  { id: "reception", label: "Réception" },
  { id: "transfer", label: "Transfert" },
  { id: "damage", label: "Casse" },
  { id: "adjustment", label: "Ajustement" },
  { id: "sale", label: "Vente" },
  { id: "return", label: "Retour" },
] as const;

type ActionId = (typeof ACTIONS)[number]["id"];

export function StockDesk({
  locations,
  variants,
  initialLocationId,
}: {
  locations: DeskLocation[];
  variants: DeskVariant[];
  initialLocationId?: string;
}) {
  const router = useRouter();
  const orderedLocations = useMemo(
    () =>
      [...locations].sort(
        (a, b) =>
          (LOCATION_KIND_RANK[a.kind] ?? 9) - (LOCATION_KIND_RANK[b.kind] ?? 9) ||
          a.name.localeCompare(b.name, "fr")
      ),
    [locations]
  );
  const depotId =
    orderedLocations.find((l) => l.kind === "warehouse")?.id ?? orderedLocations[0]?.id ?? "";

  const [filter, setFilter] = useState("");
  const [receptionVariant, setReceptionVariant] = useState("");
  const [receptionLocation, setReceptionLocation] = useState(initialLocationId || depotId);
  const [receptionQty, setReceptionQty] = useState(1);
  const [saving, setSaving] = useState(false);

  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<DeskVariant | null>(null);
  const [action, setAction] = useState<ActionId>("transfer");
  const [locationId, setLocationId] = useState(initialLocationId || depotId);
  const [fromId, setFromId] = useState(depotId);
  const [toId, setToId] = useState(orderedLocations.find((l) => l.kind === "shop")?.id ?? "");
  const [qty, setQty] = useState(1);
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [reason, setReason] = useState("");

  const pickerOptions = variants.map((v) => ({
    id: v.id,
    label: `${v.sku} — ${v.modelName} · ${v.colorName}`,
  }));

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return variants.filter((v) => {
      if (v.status === "Arrêté" && v.total === 0) return false;
      if (!q) return true;
      return `${v.modelName} ${v.colorName} ${v.sku}`.toLowerCase().includes(q);
    });
  }, [filter, variants]);

  function qtyAt(variant: DeskVariant, id: string) {
    return variant.byLocation.find((row) => row.locationId === id)?.quantity ?? 0;
  }

  async function receive(e: FormEvent) {
    e.preventDefault();
    if (!receptionVariant || !receptionLocation || receptionQty <= 0) {
      toast.error("Variante, lieu et quantité requis.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("record_stock_movement", {
        p_variant_id: receptionVariant,
        p_location_id: receptionLocation,
        p_quantity: receptionQty,
        p_type: "reception",
        p_note: "Réception manuelle",
      });
      if (error) throw error;
      toast.success("Réception enregistrée.");
      setReceptionQty(1);
      router.refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  function openAction(variant: DeskVariant) {
    setCurrent(variant);
    setAction("transfer");
    setQty(1);
    setReason("");
    setDirection("in");
    setLocationId(initialLocationId || depotId);
    setOpen(true);
  }

  async function confirmAction() {
    if (!current) return;
    if (qty <= 0) {
      toast.error("Quantité > 0 requise.");
      return;
    }
    if ((action === "damage" || action === "adjustment") && !reason.trim()) {
      toast.error("Un motif est obligatoire.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      if (action === "transfer") {
        const { error } = await supabase.rpc("transfer_stock", {
          p_variant_id: current.id,
          p_from_location_id: fromId,
          p_to_location_id: toId,
          p_quantity: qty,
          p_note: reason.trim() || null,
        });
        if (error) throw error;
      } else {
        const signed = action === "adjustment" ? (direction === "in" ? qty : -qty) : qty;
        const { error } = await supabase.rpc("record_stock_movement", {
          p_variant_id: current.id,
          p_location_id: locationId,
          p_quantity: signed,
          p_type: action,
          p_note: reason.trim() || null,
        });
        if (error) throw error;
      }
      toast.success("Mouvement enregistré.");
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <form onSubmit={receive} className="mb-4 space-y-3 rounded-xl border border-border/80 bg-card p-3">
        <p className="text-sm font-semibold">Entrée stock (réception)</p>
        <div className="space-y-2">
          <Label>Variante</Label>
          <VariantPicker
            variants={pickerOptions}
            value={receptionVariant}
            onChange={setReceptionVariant}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-2">
            <Label>Lieu</Label>
            <Select value={receptionLocation} onValueChange={setReceptionLocation}>
              <SelectTrigger>
                <SelectValue placeholder="Lieu" />
              </SelectTrigger>
              <SelectContent>
                {orderedLocations.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Quantité</Label>
            <Input
              type="number"
              min={1}
              value={receptionQty}
              onChange={(e) => setReceptionQty(Number(e.target.value))}
            />
          </div>
        </div>
        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? "…" : "Enregistrer l'entrée"}
        </Button>
      </form>

      <Input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filtrer nom, SKU ou code…"
        className="mb-3"
      />

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucune variante.</p>
      ) : (
        <ul className="space-y-2">
          {visible.map((variant) => {
            const low = variant.total <= variant.threshold;
            return (
              <li key={variant.id} className="rounded-xl border border-border/80 bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{variant.modelName}</p>
                    <p className="text-xs text-muted-foreground">
                      {variant.sku} · {variant.colorName}
                    </p>
                  </div>
                  <Badge variant={low ? "destructive" : "secondary"} className="tabular-nums">
                    {variant.total}
                  </Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {orderedLocations.map((location) => (
                    <span
                      key={location.id}
                      className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                    >
                      {location.name.split(" ")[0]} {qtyAt(variant, location.id)}
                    </span>
                  ))}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => openAction(variant)}>
                    Mouvement
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/variants/${variant.id}`}>Fiche</Link>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {current?.modelName} · {current?.colorName}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label>Type</Label>
              <Select value={action} onValueChange={(v) => setAction(v as ActionId)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACTIONS.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {action === "transfer" ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <Label>De</Label>
                  <Select value={fromId} onValueChange={setFromId}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {orderedLocations.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Vers</Label>
                  <Select value={toId} onValueChange={setToId}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {orderedLocations.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label>Lieu</Label>
                <Select value={locationId} onValueChange={setLocationId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {orderedLocations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {action === "adjustment" ? (
              <div className="space-y-2">
                <Label>Sens</Label>
                <Select value={direction} onValueChange={(v) => setDirection(v as "in" | "out")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="in">Entrée (+)</SelectItem>
                    <SelectItem value="out">Sortie (−)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-2">
              <Label>Quantité</Label>
              <Input type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
            </div>
            <div className="space-y-2">
              <Label>
                {action === "damage" || action === "adjustment" ? "Motif *" : "Note"}
              </Label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button onClick={confirmAction} disabled={saving}>
              {saving ? "…" : "Confirmer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
