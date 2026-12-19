/**
 * Phase 2 landed-cost formulas (spec 5.1 + 5.2).
 * Keep in sync with supabase/migrations/008_phase2_shipments_landed_cost.sql.
 */

import { weightedAverageCost } from "./phase1-formulas.mjs";

export { weightedAverageCost };

/** Round half away from zero — same as PostgreSQL round(numeric). */
export function roundDzd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

/**
 * Snapshot rate to convert foreign unit prices into DZD.
 * CNY: settings CNY→DZD. USD: CNY→DZD / CNY→USD.
 */
export function defaultExchangeRateSnapshot(currency, cnyDzd, cnyUsd) {
  const cny = Number(cnyDzd);
  const usd = Number(cnyUsd);
  if (String(currency).toUpperCase() === "USD") {
    if (!(usd > 0) || !(cny > 0)) return 0;
    return cny / usd;
  }
  return cny > 0 ? cny : 0;
}

export function unitPriceDzd(unitPriceForeign, exchangeRateSnapshot) {
  return roundDzd(Number(unitPriceForeign) * Number(exchangeRateSnapshot));
}

/**
 * Section 5.1 — returns per-line extras and landed unit costs (DZD integers).
 * lines: { id?, quantity, unitPriceDzd, unitWeightG }
 */
export function allocateLandedCosts({
  lines,
  totalExtraCostsDzd,
  packagingCostPerUnit = 0,
  method = "per_unit",
}) {
  const rows = (lines ?? []).map((line) => ({
    id: line.id ?? null,
    quantity: Math.max(0, Math.trunc(Number(line.quantity) || 0)),
    unitPriceDzd: roundDzd(line.unitPriceDzd),
    unitWeightG: Number(line.unitWeightG) || 0,
  }));
  const packaging = Math.max(0, roundDzd(packagingCostPerUnit));
  const totalExtra = Math.max(0, roundDzd(totalExtraCostsDzd));
  const totalUnits = rows.reduce((sum, row) => sum + row.quantity, 0);
  const totalValue = rows.reduce((sum, row) => sum + row.unitPriceDzd * row.quantity, 0);
  const totalWeight = rows.reduce((sum, row) => sum + row.unitWeightG * row.quantity, 0);

  return rows.map((row) => {
    let extra = 0;
    if (totalUnits > 0 && totalExtra > 0) {
      if (method === "by_value") {
        if (totalValue <= 0) extra = 0;
        else extra = roundDzd(totalExtra * (row.unitPriceDzd / totalValue));
      } else if (method === "by_weight") {
        if (totalWeight <= 0 || !(row.unitWeightG > 0)) extra = 0;
        else extra = roundDzd(totalExtra * (row.unitWeightG / totalWeight));
      } else {
        extra = roundDzd(totalExtra / totalUnits);
      }
    }
    const landed = row.unitPriceDzd + extra + packaging;
    return {
      id: row.id,
      quantity: row.quantity,
      unitPriceDzd: row.unitPriceDzd,
      extraPerUnitDzd: extra,
      packagingCostPerUnit: packaging,
      landedUnitCost: landed,
      lineGoodsDzd: row.unitPriceDzd * row.quantity,
      lineExtraDzd: extra * row.quantity,
      lineLandedDzd: landed * row.quantity,
    };
  });
}

export function shipmentTotals(allocated) {
  const rows = allocated ?? [];
  return {
    totalUnits: rows.reduce((sum, row) => sum + row.quantity, 0),
    totalGoodsDzd: rows.reduce((sum, row) => sum + row.lineGoodsDzd, 0),
    totalExtraDzd: rows.reduce((sum, row) => sum + row.lineExtraDzd, 0),
    totalPackagingDzd: rows.reduce(
      (sum, row) => sum + row.packagingCostPerUnit * row.quantity,
      0
    ),
    totalLandedDzd: rows.reduce((sum, row) => sum + row.lineLandedDzd, 0),
  };
}

/**
 * Cancel-reception stock guard.
 * received: [{ sku, quantity }] quantities from this shipment's receptions.
 * stockAtLocation: { [sku]: onHand } active sum at the receive location.
 */
export function receptionCancelBlockers(received, stockAtLocation) {
  const stock = stockAtLocation ?? {};
  const blockers = [];
  for (const row of received ?? []) {
    const qty = Math.trunc(Number(row.quantity) || 0);
    if (qty <= 0) continue;
    const onHand = Math.trunc(Number(stock[row.sku]) || 0);
    if (onHand < qty) {
      blockers.push({
        sku: row.sku,
        received: qty,
        available: onHand,
      });
    }
  }
  return blockers;
}

export function formatReceptionCancelBlockers(blockers) {
  if (!blockers?.length) return "";
  const list = blockers
    .map((b) => `${b.sku} (reçu ${b.received}, stock actuel ${b.available})`)
    .join(", ");
  const noun = blockers.length === 1 ? "cette variante" : "ces variantes";
  return `Annulation impossible : stock insuffisant pour ${noun} — ${list}`;
}

/** Exact restore of avg_unit_cost after cancelling a reception (null stays null). */
export function restoreAvgAfterCancelReception(previousAvgUnitCost) {
  if (previousAvgUnitCost == null || previousAvgUnitCost === "") return null;
  const n = Number(previousAvgUnitCost);
  if (!Number.isFinite(n)) return null;
  return Math.round(n);
}
