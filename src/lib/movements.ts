export const MOVEMENT_LABELS: Record<string, string> = {
  reception: "Réception",
  Entrée: "Réception",
  sale: "Vente",
  "Vente boutique": "Vente boutique",
  "Vente en ligne": "Vente en ligne",
  return: "Retour",
  Retour: "Retour",
  damage: "Casse",
  "Casse/défaut": "Casse",
  adjustment: "Ajustement",
  Ajustement: "Ajustement",
  transfer_in: "Transfert (entrée)",
  transfer_out: "Transfert (sortie)",
  order_reserved: "Réservation",
  order_released: "Réservation levée",
};

export function movementLabel(type: string): string {
  return MOVEMENT_LABELS[type] ?? type;
}

export const LABEL_PRESETS = [
  { id: "50x30", label: "50 × 30 mm", widthMm: 50, heightMm: 30 },
  { id: "40x30", label: "40 × 30 mm", widthMm: 40, heightMm: 30 },
  { id: "38x25", label: "38 × 25 mm", widthMm: 38, heightMm: 25 },
] as const;

export const LOCATION_KIND_RANK: Record<string, number> = {
  shop: 0,
  warehouse: 1,
  courier: 2,
};
