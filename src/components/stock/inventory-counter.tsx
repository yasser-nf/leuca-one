"use client";

import { useMemo, useState } from "react";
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
import { BarcodeScanner } from "@/components/scan/barcode-scanner";
import { createClient } from "@/lib/supabase/client";
import { errorText } from "@/lib/schema-errors";
import type { LocationKind } from "@/lib/types/database";

type CountVariant = {
  id: string;
  sku: string;
  barcodeValue: string;
  colorName: string;
  modelName: string;
};

type Line = { variantId: string; counted: number };

type ValidatedLine = {
  variant_id: string;
  expected_qty: number;
  counted_qty: number;
  difference: number;
};

export function InventoryCounter({
  locations,
  variants,
  stock,
}: {
  locations: { id: string; name: string; kind: LocationKind }[];
  variants: CountVariant[];
  stock: { variantId: string; locationId: string; quantity: number }[];
}) {
  const router = useRouter();
  const [locationId, setLocationId] = useState(
    locations.find((l) => l.kind === "shop")?.id ?? locations[0]?.id ?? ""
  );
  const [camera, setCamera] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [manual, setManual] = useState("");
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ id: string; lines: ValidatedLine[] } | null>(null);

  const byCode = useMemo(() => {
    const map = new Map<string, CountVariant>();
    for (const variant of variants) {
      map.set(variant.sku.toUpperCase(), variant);
      map.set(variant.barcodeValue.toUpperCase(), variant);
    }
    return map;
  }, [variants]);

  const names = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);

  function expected(variantId: string) {
    return (
      stock.find((row) => row.variantId === variantId && row.locationId === locationId)?.quantity ??
      0
    );
  }

  function addCode(raw: string, delta = 1) {
    const variant = byCode.get(raw.trim().toUpperCase());
    if (!variant) {
      toast.error("Aucune variante pour ce code.");
      return;
    }
    setLines((prev) => {
      const existing = prev.find((line) => line.variantId === variant.id);
      if (!existing) return [...prev, { variantId: variant.id, counted: Math.max(0, delta) }];
      return prev.map((line) =>
        line.variantId === variant.id
          ? { ...line, counted: Math.max(0, line.counted + delta) }
          : line
      );
    });
    setResult(null);
  }

  const suggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return variants
      .filter((v) => `${v.modelName} ${v.colorName} ${v.sku}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [search, variants]);

  async function validate() {
    if (!locationId || lines.length === 0) {
      toast.error("Choisissez un lieu et comptez au moins une variante.");
      return;
    }
    setSaving(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("submit_inventory_count", {
        p_location_id: locationId,
        p_lines: lines.map((line) => ({
          variant_id: line.variantId,
          counted_qty: line.counted,
        })),
        p_note: note.trim() || null,
      });
      if (error) throw error;
      const payload = data as { id: string; lines: ValidatedLine[]; adjustments: number };
      setResult({ id: payload.id, lines: payload.lines ?? [] });
      toast.success(`Inventaire validé · ${payload.adjustments ?? 0} ajustement(s).`);
      router.refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  async function cancelCount() {
    if (!result) return;
    const reason = window.prompt("Motif d'annulation de l'inventaire");
    if (!reason?.trim()) return;
    setSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("cancel_inventory_count", {
        p_id: result.id,
        p_reason: reason.trim(),
      });
      if (error) throw error;
      toast.success("Inventaire annulé.");
      setResult(null);
      setLines([]);
      router.refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Lieu compté</Label>
        <Select
          value={locationId}
          onValueChange={(value) => {
            setLocationId(value);
            setLines([]);
            setResult(null);
          }}
        >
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

      <Button type="button" variant="outline" className="w-full" onClick={() => setCamera((v) => !v)}>
        {camera ? "Fermer la caméra" : "Scanner pour compter"}
      </Button>
      {cameraError ? <p className="text-sm text-destructive">{cameraError}</p> : null}
      <BarcodeScanner
        active={camera}
        onDetect={(code) => addCode(code, 1)}
        onError={setCameraError}
      />

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          addCode(manual, 1);
          setManual("");
        }}
      >
        <Input
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          placeholder="Saisir un SKU"
          className="flex-1"
        />
        <Button type="submit" variant="outline">
          +1
        </Button>
      </form>

      <div className="space-y-2">
        <Label>Ajouter par recherche</Label>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Nom ou code 0012…"
        />
        {suggestions.length > 0 ? (
          <ul className="rounded-lg border border-border/80">
            {suggestions.map((variant) => (
              <li key={variant.id}>
                <button
                  type="button"
                  className="w-full px-2 py-1.5 text-left text-sm hover:bg-muted"
                  onClick={() => {
                    addCode(variant.sku, 1);
                    setSearch("");
                  }}
                >
                  {variant.sku} · {variant.modelName} · {variant.colorName}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Scannez chaque pièce. Le même code ajoute 1. Le stock attendu est indicatif : la
          validation relit le ledger.
        </p>
      ) : (
        <ul className="space-y-2">
          {lines.map((line) => {
            const variant = names.get(line.variantId);
            const exp = expected(line.variantId);
            const diff = line.counted - exp;
            return (
              <li key={line.variantId} className="rounded-xl border border-border/80 bg-card p-3">
                <p className="text-sm font-medium">{variant?.modelName}</p>
                <p className="text-xs text-muted-foreground">
                  {variant?.sku} · {variant?.colorName}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <label className="text-xs text-muted-foreground">
                    Compté
                    <Input
                      type="number"
                      min={0}
                      value={line.counted}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row) =>
                            row.variantId === line.variantId
                              ? { ...row, counted: Math.max(0, Number(e.target.value)) }
                              : row
                          )
                        )
                      }
                      className="mt-1 h-8 w-20"
                    />
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Attendu {exp} · écart{" "}
                    <span className={diff === 0 ? "" : "font-semibold text-destructive"}>
                      {diff > 0 ? `+${diff}` : diff}
                    </span>
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="space-y-2">
        <Label>Note</Label>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Inventaire du soir…" />
      </div>
      <Button type="button" className="w-full" disabled={saving || lines.length === 0} onClick={validate}>
        {saving ? "…" : "Valider les écarts"}
      </Button>

      {result ? (
        <div className="space-y-2 rounded-xl border border-border/80 bg-card p-3">
          <p className="text-sm font-semibold">Écarts enregistrés</p>
          <ul className="space-y-1 text-sm">
            {result.lines.map((line) => (
              <li key={line.variant_id} className="flex justify-between gap-2">
                <span className="truncate">{names.get(line.variant_id)?.sku}</span>
                <span className="tabular-nums">
                  {line.counted_qty} / {line.expected_qty} ({line.difference > 0 ? "+" : ""}
                  {line.difference})
                </span>
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" className="w-full" onClick={cancelCount}>
            Annuler cet inventaire
          </Button>
        </div>
      ) : null}
    </div>
  );
}
