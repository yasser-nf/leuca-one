import assert from "node:assert/strict";
import test from "node:test";
import {
  VARIANT_SKU_PATTERN,
  buildVariantSku,
  colorCodeFromName,
  marginOnPrice,
  replayLedger,
  sumActiveQuantities,
  weightedAverageCost,
} from "./phase1-formulas.mjs";

test("SKU is LDZ-type-code-color", () => {
  assert.equal(buildVariantSku("S", "12", "bk"), "LDZ-S-0012-BK");
  assert.equal(buildVariantSku("O", "0012", "BK"), "LDZ-O-0012-BK");
  assert.equal(buildVariantSku("C", "7", "nv"), "LDZ-C-0007-NV");
  assert.match(buildVariantSku("A", "3", "ec"), VARIANT_SKU_PATTERN);
});

test("color codes fold accents and known names", () => {
  assert.equal(colorCodeFromName("Noir"), "BK");
  assert.equal(colorCodeFromName("Écaille"), "EC");
  assert.equal(colorCodeFromName("Tortue"), "TT");
  assert.equal(colorCodeFromName("bleu marine"), "BM");
  assert.equal(colorCodeFromName("Dégradé"), "DG");
  assert.equal(colorCodeFromName(""), "XX");
});

test("weighted average cost (section 5.2) rounds to the dinar", () => {
  assert.equal(weightedAverageCost(10, 1000, 10, 2000), 1500);
  assert.equal(weightedAverageCost(0, 0, 4, 1950), 1950);
  assert.equal(weightedAverageCost(1, 100, 1, 151), 126);
  assert.equal(weightedAverageCost(7, 1000, 5, 1600), 1250);
  assert.equal(weightedAverageCost(4, 275, 6, 500), 410);
});

test("stock on hand is the sum of active movements", () => {
  const rows = [
    { quantity: 4, type: "Entrée", unitCost: 275, locationId: "depot" },
    { quantity: 6, type: "reception", unitCost: 500, locationId: "depot" },
    { quantity: -3, type: "transfer_out", locationId: "depot" },
    { quantity: 3, type: "transfer_in", locationId: "shop" },
    { quantity: -1, type: "damage", locationId: "shop" },
    { quantity: 9, type: "adjustment", status: "cancelled", locationId: "depot" },
  ];
  assert.equal(sumActiveQuantities(rows), 9);
  const replay = replayLedger(rows);
  assert.equal(replay.onHand, 9);
  assert.equal(replay.avgCost, 410);
  assert.equal(replay.onHand, sumActiveQuantities(rows));
});

test("margin is profit over sale price", () => {
  assert.equal(marginOnPrice(3900, 1950), 0.5);
  assert.equal(marginOnPrice(0, 100), null);
});
