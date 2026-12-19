export type SupplierPlatform =
  | "1688"
  | "Alibaba"
  | "Yiwu market"
  | "Guangzhou market"
  | "Autre";

export type ProductCategory = "Soleil" | "Optique" | "Clip-on" | "Accessoire";
export type ProductGender = "Homme" | "Femme" | "Unisexe" | "Enfant";
export type FrameShape =
  | "Rond"
  | "Carré"
  | "Rectangle"
  | "Aviateur"
  | "Cat-eye"
  | "Oversize"
  | "Autre";
export type FrameMaterial =
  | "Acétate"
  | "Métal"
  | "TR90"
  | "Plastique"
  | "Titane"
  | "Mixte";
export type ProductStatus = "Actif" | "À recommander" | "Arrêté";

export type StockMovementType =
  | "Entrée"
  | "Vente boutique"
  | "Vente en ligne"
  | "Retour"
  | "Casse/défaut"
  | "Ajustement";

export type LedgerMovementType =
  | "reception"
  | "sale"
  | "return"
  | "damage"
  | "adjustment"
  | "transfer_in"
  | "transfer_out"
  | "order_reserved"
  | "order_released";

export type MovementType = StockMovementType | LedgerMovementType;

export type ModelType = "S" | "O" | "C" | "A";

export type LocationKind = "shop" | "warehouse" | "courier";

export interface Supplier {
  id: string;
  name: string;
  company_name: string | null;
  contact_person: string | null;
  wechat: string | null;
  whatsapp: string | null;
  phone: string | null;
  email: string | null;
  platform: SupplierPlatform | null;
  store_url: string | null;
  city: string | null;
  address: string | null;
  business_card_front_url: string | null;
  business_card_back_url: string | null;
  rating: number | null;
  notes: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  sku: string;
  supplier_ref: string | null;
  supplier_id: string;
  name: string;
  category: ProductCategory;
  gender: ProductGender | null;
  frame_shape: FrameShape | null;
  frame_material: FrameMaterial | null;
  lens_type: string | null;
  colors: string[];
  size_mm: string | null;
  photos: string[];
  unit_price_cny: number;
  unit_price_usd: number | null;
  unit_weight_g: number;
  moq: number;
  packaging: string | null;
  retail_price_dzd: number | null;
  status: ProductStatus;
  min_stock_alert: number;
  notes: string | null;
  /** 4-digit code. Absent until migration 007. */
  internal_code?: string | null;
  /** S soleil, O optique, C clip-on, A accessoire. */
  type?: ModelType | null;
  created_at: string;
  updated_at: string;
  suppliers?: Pick<Supplier, "id" | "name"> | null;
}

export interface Variant {
  id: string;
  model_id: string;
  color_name: string;
  color_code: string;
  sku: string;
  barcode_value: string;
  supplier_color_ref: string | null;
  photos: string[];
  sale_price_shop: number | null;
  sale_price_online: number | null;
  stock_alert_threshold: number | null;
  avg_unit_cost: number | null;
  status: "Actif" | "Arrêté";
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export interface Location {
  id: string;
  name: string;
  kind: LocationKind;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export interface VariantStock {
  variant_id: string;
  location_id: string;
  quantity: number;
}

export interface ProductStock {
  product_id: string;
  color: string;
  quantity: number;
}

export interface StockMovement {
  id: string;
  product_id: string;
  color: string;
  type: MovementType;
  quantity: number;
  reference_id: string | null;
  reference_type?: string | null;
  variant_id?: string | null;
  location_id?: string | null;
  unit_cost?: number | null;
  /** Avg on the variant just before this reception; restored on cancel. */
  previous_avg_unit_cost?: number | null;
  status?: "active" | "cancelled";
  cancel_reason?: string | null;
  created_by: string;
  created_at: string;
  note: string | null;
}

export interface Setting {
  key: string;
  value: string;
  updated_at: string;
  updated_by: string | null;
}

export type ShipmentV2Status = "ordered" | "paid" | "shipped" | "customs" | "received";
export type CostAllocationMethod = "per_unit" | "by_value" | "by_weight";
export type ShipmentCostKind =
  | "shipping"
  | "customs"
  | "clearance"
  | "local_transport"
  | "other";
export type ShipmentCurrency = "CNY" | "USD";

export interface Shipment {
  id: string;
  reference: string | null;
  /** V1 column kept; still editable on the shipment form. */
  forwarder: string | null;
  supplier_id: string | null;
  order_date: string | null;
  received_date: string | null;
  currency: ShipmentCurrency;
  exchange_rate_snapshot: number;
  allocation_method: CostAllocationMethod;
  packaging_cost_per_unit: number;
  v2_status: ShipmentV2Status;
  received_at: string | null;
  received_location_id: string | null;
  notes: string | null;
  record_status: "active" | "cancelled";
  created_at: string;
  updated_at: string;
  created_by: string | null;
  suppliers?: Pick<Supplier, "id" | "name"> | null;
}

export interface ShipmentLine {
  id: string;
  shipment_id: string;
  variant_id: string;
  quantity: number;
  unit_price_foreign: number;
  unit_price_dzd: number;
  extra_per_unit_dzd: number | null;
  landed_unit_cost: number | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

export interface ShipmentCost {
  id: string;
  shipment_id: string;
  kind: ShipmentCostKind;
  amount_dzd: number;
  note: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}
