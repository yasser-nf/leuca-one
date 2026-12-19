/**
 * Phase 1 formulas. The SQL migration mirrors these rules
 * (color codes, SKU, weighted average). Keep the two in sync.
 */

export const VARIANT_SKU_PATTERN = /^LDZ-[SOCA]-[0-9]{4}-[A-Z0-9]{1,8}$/;

const COLOR_CODES = {
  noir: "BK",
  black: "BK",
  blanc: "WH",
  white: "WH",
  marron: "BR",
  brown: "BR",
  brun: "BR",
  bleu: "BL",
  blue: "BL",
  rouge: "RD",
  red: "RD",
  vert: "GN",
  green: "GN",
  gris: "GY",
  grey: "GY",
  gray: "GY",
  or: "GD",
  gold: "GD",
  dore: "GD",
  doree: "GD",
  argent: "SV",
  silver: "SV",
  rose: "PK",
  pink: "PK",
  violet: "VT",
  purple: "VT",
  mauve: "VT",
  jaune: "YL",
  yellow: "YL",
  orange: "OR",
  beige: "BG",
  transparent: "CL",
  clear: "CL",
  cristal: "CL",
  tortue: "TT",
  tortoise: "TT",
  ecaille: "EC",
  champagne: "CH",
  bordeaux: "BD",
  marine: "NV",
  navy: "NV",
  kaki: "KK",
  camel: "CM",
  havane: "HV",
  degrade: "DG",
  miroir: "MR",
  gun: "GU",
  gunmetal: "GU",
};

export function foldLabel(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function colorCodeFromName(name) {
  const folded = foldLabel(name);
  if (!folded) return "XX";
  if (COLOR_CODES[folded]) return COLOR_CODES[folded];
  const words = folded.split(" ");
  if (words.length >= 2 && words[0][0] && words[1][0]) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  const letters = folded.replace(/[^a-z0-9]/g, "");
  if (!letters) return "XX";
  if (letters.length === 1) return `${letters.toUpperCase()}X`;
  return letters.slice(0, 2).toUpperCase();
}

export function buildVariantSku(type, internalCode, colorCode) {
  const kind = String(type || "S").toUpperCase();
  const digits = String(internalCode ?? "").replace(/\D/g, "");
  const code = (digits || "0").padStart(4, "0").slice(-4);
  const color = String(colorCode ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") || "XX";
  return `LDZ-${kind}-${code}-${color}`;
}

/**
 * Section 5.2. Quantities are pieces, costs are whole DZD.
 * Half dinars round away from zero (same as PostgreSQL round()).
 */
export function weightedAverageCost(currentQty, currentAvgCost, receivedQty, landedUnitCost) {
  const qty = Number(currentQty) || 0;
  const received = Number(receivedQty) || 0;
  const current = Number(currentAvgCost) || 0;
  const landed = Number(landedUnitCost) || 0;
  if (received <= 0) return Math.round(current);
  if (qty <= 0) return Math.round(landed);
  return Math.round((qty * current + received * landed) / (qty + received));
}

export function sumActiveQuantities(rows) {
  return (rows ?? []).reduce((sum, row) => {
    if (row?.status === "cancelled") return sum;
    return sum + (Number(row?.quantity) || 0);
  }, 0);
}

/**
 * Replay the ledger in the given order. Receptions with a unit cost
 * move the weighted average; every active row moves the quantity.
 */
export function replayLedger(rows) {
  let onHand = 0;
  let avg = null;
  for (const row of rows ?? []) {
    if (row?.status === "cancelled") continue;
    const qty = Number(row.quantity) || 0;
    const isReceipt =
      (row.type === "reception" || row.type === "Entrée") &&
      qty > 0 &&
      row.unitCost != null &&
      !Number.isNaN(Number(row.unitCost));
    if (isReceipt) {
      const landed = Math.round(Number(row.unitCost));
      avg = onHand <= 0 || avg == null ? landed : weightedAverageCost(onHand, avg, qty, landed);
    }
    onHand += qty;
  }
  return { onHand, avgCost: avg };
}

export function marginOnPrice(price, cost) {
  const sale = Number(price);
  const unit = Number(cost);
  if (!(sale > 0) || !Number.isFinite(unit)) return null;
  return (sale - unit) / sale;
}
