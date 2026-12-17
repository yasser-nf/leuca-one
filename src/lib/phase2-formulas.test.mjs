import test from "node:test";
import assert from "node:assert/strict";
import {
  allocateLandedCosts,
  defaultExchangeRateSnapshot,
  formatReceptionCancelBlockers,
  receptionCancelBlockers,
  restoreAvgAfterCancelReception,
  shipmentTotals,
  unitPriceDzd,
  weightedAverageCost,
} from "./phase2-formulas.mjs";

const LINES = [
  { id: "a", quantity: 10, unitPriceDzd: 550, unitWeightG: 30 },
  { id: "b", quantity: 5, unitPriceDzd: 1100, unitWeightG: 40 },
  { id: "c", quantity: 5, unitPriceDzd: 275, unitWeightG: 20 },
];
const EXTRA = 17000;
const PACK = 50;

test("unit price DZD uses the shipment rate snapshot", () => {
  assert.equal(unitPriceDzd(20, 27.5), 550);
  assert.equal(unitPriceDzd(10.2, 27.5), 281);
  assert.equal(defaultExchangeRateSnapshot("CNY", 27.5, 0.14), 27.5);
  assert.equal(Math.round(defaultExchangeRateSnapshot("USD", 27.5, 0.14) * 100) / 100, 196.43);
});

test("5.1 per_unit splits extra costs evenly", () => {
  const rows = allocateLandedCosts({
    lines: LINES,
    totalExtraCostsDzd: EXTRA,
    packagingCostPerUnit: PACK,
    method: "per_unit",
  });
  assert.deepEqual(
    rows.map((r) => [r.id, r.extraPerUnitDzd, r.landedUnitCost]),
    [
      ["a", 850, 1450],
      ["b", 850, 2000],
      ["c", 850, 1175],
    ]
  );
  assert.equal(shipmentTotals(rows).totalLandedDzd, 1450 * 10 + 2000 * 5 + 1175 * 5);
});

test("5.1 by_value weights extras by unit price", () => {
  const rows = allocateLandedCosts({
    lines: LINES,
    totalExtraCostsDzd: EXTRA,
    packagingCostPerUnit: PACK,
    method: "by_value",
  });
  // total value 12375; A 550/12375, B 1100/12375, C 275/12375
  assert.equal(rows[0].extraPerUnitDzd, Math.round(EXTRA * (550 / 12375)));
  assert.equal(rows[1].extraPerUnitDzd, Math.round(EXTRA * (1100 / 12375)));
  assert.equal(rows[2].extraPerUnitDzd, Math.round(EXTRA * (275 / 12375)));
  assert.equal(rows[0].landedUnitCost, 550 + rows[0].extraPerUnitDzd + PACK);
  assert.equal(rows[1].landedUnitCost, 1100 + rows[1].extraPerUnitDzd + PACK);
  assert.equal(rows[2].landedUnitCost, 275 + rows[2].extraPerUnitDzd + PACK);
});

test("5.1 by_weight weights extras by model weight", () => {
  const rows = allocateLandedCosts({
    lines: LINES,
    totalExtraCostsDzd: EXTRA,
    packagingCostPerUnit: PACK,
    method: "by_weight",
  });
  assert.deepEqual(
    rows.map((r) => [r.id, r.extraPerUnitDzd, r.landedUnitCost]),
    [
      ["a", 850, 1450],
      ["b", 1133, 2283],
      ["c", 567, 892],
    ]
  );
});

test("5.2 weighted average on reception", () => {
  // Empty stock → first landed cost wins (qty ≤ 0 branch).
  assert.equal(weightedAverageCost(0, 0, 10, 1450), 1450);
  // Known average then a new receipt.
  assert.equal(weightedAverageCost(10, 500, 4, 275), 436);
  assert.equal(weightedAverageCost(4, 275, 6, 500), 410);
  // V1 null average with on-hand qty: SQL/replay take the new landed cost
  // as the average (they do not call weightedAverageCost with a null avg).
});

test("cancel reception is blocked when stock is below received qty", () => {
  const blockers = receptionCancelBlockers(
    [
      { sku: "LDZ-S-0012-BK", quantity: 10 },
      { sku: "LDZ-S-0012-EC", quantity: 5 },
    ],
    { "LDZ-S-0012-BK": 10, "LDZ-S-0012-EC": 2 }
  );
  assert.deepEqual(blockers, [
    { sku: "LDZ-S-0012-EC", received: 5, available: 2 },
  ]);
  assert.match(
    formatReceptionCancelBlockers(blockers),
    /Annulation impossible : stock insuffisant pour cette variante — LDZ-S-0012-EC \(reçu 5, stock actuel 2\)/
  );
  assert.deepEqual(
    receptionCancelBlockers(
      [
        { sku: "LDZ-S-0012-BK", quantity: 10 },
        { sku: "LDZ-S-0012-EC", quantity: 5 },
      ],
      { "LDZ-S-0012-BK": 10, "LDZ-S-0012-EC": 5 }
    ),
    []
  );
});

test("cancel reception restores the exact previous average", () => {
  assert.equal(restoreAvgAfterCancelReception(436), 436);
  assert.equal(restoreAvgAfterCancelReception(null), null);
  assert.equal(restoreAvgAfterCancelReception(""), null);
  // Snapshot restore — not a re-weighted figure that could drift (e.g. 436).
  assert.equal(restoreAvgAfterCancelReception(500), 500);
  assert.notEqual(restoreAvgAfterCancelReception(500), 436);
});
