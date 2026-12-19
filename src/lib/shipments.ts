export const SHIPMENT_STATUS_LABELS = {
  ordered: "Commandé",
  paid: "Payé",
  shipped: "Expédié",
  customs: "Douane",
  received: "Reçu",
} as const;

export type ShipmentV2Status = keyof typeof SHIPMENT_STATUS_LABELS;

export const SHIPMENT_STATUS_ORDER: ShipmentV2Status[] = [
  "ordered",
  "paid",
  "shipped",
  "customs",
  "received",
];

export const ALLOCATION_LABELS = {
  per_unit: "Par pièce",
  by_value: "Par valeur",
  by_weight: "Par poids",
} as const;

export type AllocationMethod = keyof typeof ALLOCATION_LABELS;

export const COST_KIND_LABELS = {
  shipping: "Transport",
  customs: "Douane",
  clearance: "Dédouanement",
  local_transport: "Transport local",
  other: "Autre",
} as const;

export type ShipmentCostKind = keyof typeof COST_KIND_LABELS;

export const CURRENCY_LABELS = {
  CNY: "CNY",
  USD: "USD",
} as const;
