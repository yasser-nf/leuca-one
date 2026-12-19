"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { formatDzd } from "@/lib/currency";
import { LABEL_PRESETS } from "@/lib/movements";
import { errorText } from "@/lib/schema-errors";

export type LabelVariant = {
  id: string;
  sku: string;
  colorName: string;
  modelName: string;
  price: number | null;
};

export type RecentReception = {
  id: string;
  variantId: string;
  sku: string;
  label: string;
  quantity: number;
  createdAt: string;
};

function BarcodeSvg({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    let alive = true;
    import("jsbarcode")
      .then((mod) => {
        if (!alive || !ref.current) return;
        mod.default(ref.current, value, {
          format: "CODE128",
          displayValue: false,
          margin: 0,
          height: 42,
          width: 1.6,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [value]);

  return <svg ref={ref} data-barcode={value} className="h-12 w-full" />;
}

export function LabelPrinter({
  variants,
  receptions,
  initialCopies,
  initialWidth,
  initialHeight,
}: {
  variants: LabelVariant[];
  receptions: RecentReception[];
  initialCopies: Record<string, number>;
  initialWidth: number;
  initialHeight: number;
}) {
  const [query, setQuery] = useState("");
  const [copies, setCopies] = useState<Record<string, number>>(initialCopies);
  const [widthMm, setWidthMm] = useState(initialWidth);
  const [heightMm, setHeightMm] = useState(initialHeight);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? variants.filter((v) =>
          `${v.modelName} ${v.colorName} ${v.sku}`.toLowerCase().includes(q)
        )
      : variants;
    return list.slice(0, 40);
  }, [query, variants]);

  const selected = variants.flatMap((v) => {
    const n = copies[v.id] ?? 0;
    return n > 0 ? Array.from({ length: n }, (_, i) => ({ ...v, key: `${v.id}-${i}` })) : [];
  });

  async function persistSize(width: number, height: number) {
    setWidthMm(width);
    setHeightMm(height);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const now = new Date().toISOString();
      const { error } = await supabase.from("settings").upsert([
        {
          key: "label_width_mm",
          value: String(width),
          updated_at: now,
          updated_by: user?.id ?? null,
        },
        {
          key: "label_height_mm",
          value: String(height),
          updated_at: now,
          updated_by: user?.id ?? null,
        },
      ]);
      if (error) throw error;
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  function setCopy(id: string, qty: number) {
    setCopies((prev) => {
      const next = { ...prev };
      if (qty <= 0) delete next[id];
      else next[id] = Math.min(100, qty);
      return next;
    });
  }

  function print() {
    if (selected.length === 0) {
      toast.error("Choisissez au moins une variante.");
      return;
    }
    if (selected.length > 200) {
      toast.error("200 étiquettes maximum à la fois.");
      return;
    }
    window.print();
  }

  return (
    <div className="space-y-4">
      <div className="no-print space-y-3">
        <div className="space-y-2">
          <Label>Format</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {LABEL_PRESETS.map((preset) => {
              const active = preset.widthMm === widthMm && preset.heightMm === heightMm;
              return (
                <Button
                  key={preset.id}
                  type="button"
                  size="sm"
                  variant={active ? "default" : "outline"}
                  onClick={() => persistSize(preset.widthMm, preset.heightMm)}
                >
                  {preset.label}
                </Button>
              );
            })}
          </div>
        </div>

        {receptions.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Dernières réceptions</p>
            <ul className="space-y-1.5">
              {receptions.map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm">{row.label}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {row.sku} · {row.quantity} pcs
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCopies({ [row.variantId]: row.quantity })}
                  >
                    Étiquettes
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="label-search">Variantes</Label>
          <Input
            id="label-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Nom, SKU ou code…"
          />
          <ul className="max-h-72 space-y-1.5 overflow-auto">
            {filtered.map((v) => {
              const qty = copies[v.id] ?? 0;
              return (
                <li
                  key={v.id}
                  className="flex items-center gap-2 rounded-lg border border-border/70 bg-card px-2 py-2"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={qty > 0}
                    onChange={(e) => setCopy(v.id, e.target.checked ? Math.max(qty, 1) : 0)}
                    aria-label={v.sku}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{v.modelName}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {v.colorName} · {v.sku}
                    </p>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={qty}
                    onChange={(e) => setCopy(v.id, Number(e.target.value))}
                    className="h-8 w-16"
                    aria-label={`Quantité ${v.sku}`}
                  />
                </li>
              );
            })}
          </ul>
          {variants.length > filtered.length ? (
            <p className="text-[11px] text-muted-foreground">
              Affinez la recherche pour voir les autres variantes.
            </p>
          ) : null}
        </div>

        <Button type="button" className="w-full" onClick={print}>
          Imprimer {selected.length || ""} étiquette{selected.length > 1 ? "s" : ""}
        </Button>
      </div>

      <div
        className="label-sheet flex flex-wrap gap-2"
        style={{ ["--label-w" as string]: `${widthMm}mm`, ["--label-h" as string]: `${heightMm}mm` }}
      >
        {selected.map((label) => (
          <article
            key={label.key}
            data-barcode={label.sku}
            className="label-card flex flex-col justify-between overflow-hidden rounded-md border border-dashed border-border bg-white p-1.5 text-black"
            style={{ width: `${widthMm}mm`, height: `${heightMm}mm` }}
          >
            <BarcodeSvg value={label.sku} />
            <div className="min-w-0">
              <p className="truncate font-mono text-[10px] leading-tight">{label.sku}</p>
              <p className="truncate text-[10px] leading-tight">
                {label.modelName} · {label.colorName}
              </p>
              <p className="text-[11px] font-semibold leading-tight">
                {label.price != null ? formatDzd(label.price) : "Prix —"}
              </p>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
