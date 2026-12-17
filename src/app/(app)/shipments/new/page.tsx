"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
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
import { errorText } from "@/lib/schema-errors";
import { defaultExchangeRateSnapshot } from "@/lib/phase2-formulas";
import type { ShipmentCurrency } from "@/lib/types/database";

export default function NewShipmentPage() {
  const router = useRouter();
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [reference, setReference] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [currency, setCurrency] = useState<ShipmentCurrency>("CNY");
  const [rate, setRate] = useState("27.5");
  const [orderDate, setOrderDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    void (async () => {
      const [{ data: supplierRows }, { data: settings }] = await Promise.all([
        supabase.from("suppliers").select("id, name").eq("archived", false).order("name"),
        supabase
          .from("settings")
          .select("key, value")
          .in("key", ["exchange_rate_cny_dzd", "exchange_rate_cny_usd"]),
      ]);
      setSuppliers((supplierRows ?? []) as { id: string; name: string }[]);
      const map = new Map((settings ?? []).map((row) => [row.key as string, row.value as string]));
      const cnyDzd = Number(map.get("exchange_rate_cny_dzd") ?? 27.5);
      const cnyUsd = Number(map.get("exchange_rate_cny_usd") ?? 0.14);
      setRate(String(defaultExchangeRateSnapshot("CNY", cnyDzd, cnyUsd)));
    })();
  }, []);

  useEffect(() => {
    const supabase = createClient();
    void (async () => {
      const { data: settings } = await supabase
        .from("settings")
        .select("key, value")
        .in("key", ["exchange_rate_cny_dzd", "exchange_rate_cny_usd"]);
      const map = new Map((settings ?? []).map((row) => [row.key as string, row.value as string]));
      const cnyDzd = Number(map.get("exchange_rate_cny_dzd") ?? 27.5);
      const cnyUsd = Number(map.get("exchange_rate_cny_usd") ?? 0.14);
      setRate(String(Math.round(defaultExchangeRateSnapshot(currency, cnyDzd, cnyUsd) * 1e6) / 1e6));
    })();
  }, [currency]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("shipments")
        .insert({
          reference: reference.trim() || null,
          supplier_id: supplierId || null,
          currency,
          exchange_rate_snapshot: Number(rate),
          allocation_method: "per_unit",
          packaging_cost_per_unit: 0,
          v2_status: "ordered",
          order_date: orderDate || null,
        })
        .select("id")
        .single();
      if (error) throw error;
      toast.success("Expédition créée.");
      router.replace(`/shipments/${data.id}`);
      router.refresh();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader title="Nouvelle expédition" backHref="/shipments" />
      <form onSubmit={onSubmit} className="space-y-3 rounded-xl border border-border/80 bg-card p-3">
        <div className="space-y-1.5">
          <Label>Référence</Label>
          <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="LOT-2026-01" />
        </div>
        <div className="space-y-1.5">
          <Label>Fournisseur</Label>
          <Select value={supplierId || "__none"} onValueChange={(v) => setSupplierId(v === "__none" ? "" : v)}>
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
            <Label>Date</Label>
            <Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Devise</Label>
            <Select value={currency} onValueChange={(v) => setCurrency(v as ShipmentCurrency)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CNY">CNY</SelectItem>
                <SelectItem value="USD">USD</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Taux → DZD (modifiable)</Label>
          <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        </div>
        <Button type="submit" className="w-full" disabled={saving}>
          Créer
        </Button>
      </form>
    </div>
  );
}
