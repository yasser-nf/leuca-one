"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function VariantPicker({
  variants,
  value,
  onChange,
}: {
  variants: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const selected = variants.find((v) => v.id === value);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle
      ? variants.filter((v) => v.label.toLowerCase().includes(needle))
      : variants;
    return list.slice(0, 20);
  }, [q, variants]);

  return (
    <div className="space-y-2">
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Nom, SKU ou code…"
      />
      {selected ? (
        <p className="text-xs text-muted-foreground">Sélection : {selected.label}</p>
      ) : null}
      <ul className="max-h-40 overflow-auto rounded-lg border border-border/80">
        {filtered.length === 0 ? (
          <li className="px-2 py-2 text-sm text-muted-foreground">Aucun résultat.</li>
        ) : (
          filtered.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                className={cn(
                  "w-full px-2 py-1.5 text-left text-sm",
                  v.id === value ? "bg-secondary font-medium" : "hover:bg-muted"
                )}
                onClick={() => onChange(v.id)}
              >
                {v.label}
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
