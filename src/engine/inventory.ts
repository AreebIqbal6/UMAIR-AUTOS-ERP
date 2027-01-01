import {
  BrandMeta,
  DEFAULT_GODAM_IDS,
  GodamId,
  Invoice,
  PRODUCT_CATEGORIES,
  Product,
  ProductCategory,
  Warehouse,
} from '../schemas/erpSchemas.js';
import { getBrandInitialCode } from '../data/inventoryCatalog.js';

export function getTotalStock(product: Product): number {
  return Object.values(product.stockByGodam).reduce((sum, q) => sum + (Number(q) || 0), 0);
}

export interface CategoryValuation {
  category: ProductCategory;
  amount: number;
  pct: number;
  units: number;
  color: string;
}

export interface GodamValuation {
  godam: GodamId;
  amount: number;
  units: number;
  skus: number;
}

const CATEGORY_COLORS: Record<ProductCategory, string> = {
  Radiator: '#0f2a4d',
  Aluminium: '#1e4f8a',
  'Aluminium Core': '#0d7a4e',
  'Frame & Patti': '#9a6d16',
  Tank: '#15803d',
  'Hose Pipe': '#b45309',
  'Heat Exchanger': '#c62828',
  'Oil Cooler': '#0369a1',
  'Condenser Coil': '#6b7280',
  'Coolant & Misc': '#7c3aed',
  Scrap: '#64748b',
};

/**
 * Computes total warehouse inventory valuation across all configured warehouses.
 */
export function getStockValuation(
  products: Product[],
  warehouseIds?: readonly GodamId[]
): {
  totalAmount: number;
  totalUnits: number;
  totalSkus: number;
  byCategory: CategoryValuation[];
  byGodam: GodamValuation[];
} {
  let totalAmount = 0;
  let totalUnits = 0;

  const catTotals = Object.fromEntries(
    PRODUCT_CATEGORIES.map((cat) => [cat, { amount: 0, units: 0 }])
  ) as Record<ProductCategory, { amount: number; units: number }>;

  const orderedSet = new Set<GodamId>(
    warehouseIds && warehouseIds.length > 0 ? warehouseIds : DEFAULT_GODAM_IDS
  );
  for (const p of products) {
    for (const g of Object.keys(p.stockByGodam)) {
      if (warehouseIds && warehouseIds.length > 0 && !orderedSet.has(g) && (p.stockByGodam[g] || 0) <= 0) {
        continue;
      }
      orderedSet.add(g);
    }
  }
  const orderedIds = [...orderedSet];

  const godamTotals: Record<GodamId, { amount: number; units: number; skus: number }> = {};
  for (const g of orderedIds) {
    godamTotals[g] = { amount: 0, units: 0, skus: 0 };
  }

  for (const p of products) {
    const qty = getTotalStock(p);
    const valMultiplier = p.unitMode === 'kg' ? Number(p.kgPerPc) || 0 : 1;
    const unitCost = Number(p.avgCost) || 0;
    const itemValue = Math.round(qty * valMultiplier * unitCost);

    totalUnits += qty;
    totalAmount += itemValue;
    if (catTotals[p.category]) {
      catTotals[p.category].units += qty;
      catTotals[p.category].amount += itemValue;
    }

    for (const [g, rawQty] of Object.entries(p.stockByGodam)) {
      const gQty = Number(rawQty) || 0;
      if (gQty > 0) {
        if (!godamTotals[g]) {
          godamTotals[g] = { amount: 0, units: 0, skus: 0 };
        }
        godamTotals[g].units += gQty;
        godamTotals[g].amount += Math.round(gQty * valMultiplier * unitCost);
        godamTotals[g].skus += 1;
      }
    }
  }

  const byCategory: CategoryValuation[] = PRODUCT_CATEGORIES.filter(
    (category) => catTotals[category].units > 0 || catTotals[category].amount > 0
  )
    .map((category) => ({
      category,
      amount: catTotals[category].amount,
      units: catTotals[category].units,
      pct: totalAmount > 0 ? Math.round((catTotals[category].amount / totalAmount) * 100) : 0,
      color: CATEGORY_COLORS[category],
    }))
    .sort((a, b) => b.amount - a.amount);

  const byGodam: GodamValuation[] = orderedIds.map((godam) => ({
    godam,
    ...(godamTotals[godam] ?? { amount: 0, units: 0, skus: 0 }),
  }));

  return {
    totalAmount,
    totalUnits,
    totalSkus: products.length,
    byCategory,
    byGodam,
  };
}

export interface AlternateGodamStock {
  godam: GodamId;
  available: number;
}

export interface GodamAvailabilityCheck {
  canFulfillFromSelected: boolean;
  availableInSelected: number;
  shortfall: number;
  alternateGodams: AlternateGodamStock[];
  totalAcrossAllGodams: number;
}

/**
 * Strictly checks stock inside selectedGodam without silent automatic splitting.
 * Lists alternate warehouses holding remaining inventory so the operator chooses explicitly.
 */
export function checkGodamStockAvailability(
  product: Product,
  selectedGodam: GodamId,
  requestedQty: number,
  warehouseIds?: readonly GodamId[]
): GodamAvailabilityCheck {
  const safeReq = Math.max(0, requestedQty);
  const availableInSelected = Math.max(0, product.stockByGodam[selectedGodam] || 0);
  const shortfall = Math.max(0, safeReq - availableInSelected);
  const candidateIds = new Set<GodamId>([
    ...(warehouseIds ?? []),
    ...Object.keys(product.stockByGodam),
  ]);
  const alternateGodams: AlternateGodamStock[] = [...candidateIds]
    .filter((g) => g !== selectedGodam && (product.stockByGodam[g] || 0) > 0)
    .map((g) => ({ godam: g, available: product.stockByGodam[g] || 0 }))
    .sort((a, b) => b.available - a.available);

  return {
    canFulfillFromSelected: availableInSelected >= safeReq,
    availableInSelected,
    shortfall,
    alternateGodams,
    totalAcrossAllGodams: getTotalStock(product),
  };
}

export interface FulfillmentSlice {
  godam: GodamId;
  qty: number;
}

export interface FulfillmentPlan {
  canFulfill: boolean;
  requiresFallback: boolean;
  shortfall: number;
  slices: FulfillmentSlice[];
}

/**
 * Allocates requested quantity starting from preferredGodam, then automatically
 * falls back across remaining warehouses if preferredGodam is short.
 */
export function planGodamFulfillment(
  product: Product,
  preferredGodam: GodamId,
  requestedQty: number,
  warehouseIds?: readonly GodamId[]
): FulfillmentPlan {
  const safeReq = Math.max(0, requestedQty);
  if (safeReq === 0) {
    return { canFulfill: true, requiresFallback: false, shortfall: 0, slices: [] };
  }

  const allIds = new Set<GodamId>([
    ...(warehouseIds ?? Object.keys(product.stockByGodam)),
    ...Object.keys(product.stockByGodam),
  ]);
  const order: GodamId[] = [preferredGodam, ...[...allIds].filter((g) => g !== preferredGodam)];
  let remaining = safeReq;
  const slices: FulfillmentSlice[] = [];

  for (const g of order) {
    if (remaining <= 0) break;
    const avail = Math.max(0, product.stockByGodam[g] || 0);
    if (avail > 0) {
      const take = Math.min(avail, remaining);
      slices.push({ godam: g, qty: take });
      remaining -= take;
    }
  }

  return {
    canFulfill: remaining === 0,
    requiresFallback: slices.some((s) => s.godam !== preferredGodam),
    shortfall: remaining,
    slices,
  };
}

export function pickBestGodam(
  product: Product | undefined,
  warehouses: readonly { id: GodamId }[]
): GodamId {
  if (product) {
    for (const w of warehouses) {
      if ((product.stockByGodam[w.id] || 0) > 0) {
        return w.id;
      }
    }
    const positiveKey = Object.keys(product.stockByGodam).find(
      (k) => (product.stockByGodam[k] || 0) > 0
    );
    if (positiveKey) return positiveKey;
  }
  return warehouses[0]?.id ?? '1FA';
}

export function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/(\d)\s*[*×xX]\s*(\d)/g, '$1 $2')
    .replace(/[*,×/"'`.,()+]+/g, ' ')
    .replace(/-/g, '')
    .replace(/\b(\d+)\s+row\b/g, '$1r')
    .replace(/\b(\d+)\s+rows\b/g, '$1r')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesProductQuery(
  product: Product,
  rawQuery: string,
  warehouses?: readonly Warehouse[],
  brandConfigs?: Record<string, BrandMeta>
): boolean {
  const q = rawQuery.trim();
  if (!q) return true;

  const qLower = q.toLowerCase();
  const brandCode = (
    brandConfigs?.[product.brand]?.code || getBrandInitialCode(product.brand)
  ).toLowerCase();
  const normTokens = normalizeSearchText(q).split(' ').filter(Boolean);

  // Exact brand initial code match (e.g. "AC" -> Allwin Classic only, "AP" -> Allwin Pakistan only)
  if (normTokens.length === 1 && normTokens[0] === brandCode) {
    return true;
  }

  const stockedIds = Object.keys(product.stockByGodam).filter(
    (g) => (product.stockByGodam[g] || 0) > 0
  );
  const warehouseText = stockedIds
    .map((id) => {
      const meta = warehouses?.find((w) => w.id === id);
      return meta ? `${meta.code} ${meta.name}` : id;
    })
    .join(' ');

  const rawHay = `${product.sku} ${product.brand} ${product.name} ${product.size} ${product.rows ?? ''} ${product.category} ${warehouseText}`;
  if (rawHay.toLowerCase().includes(qLower)) return true;

  const normHay = normalizeSearchText(rawHay);
  const compactDimHay = normHay.replace(/(\d+)\s+(\d+)/g, '$1$2');
  if (normTokens.length === 0) return true;

  // Support shorthand like "26,5" -> size 26 + 5R (or 26x25 / 26 5)
  if (
    normTokens.length === 2 &&
    /^\d{2}$/.test(normTokens[0]) &&
    /^[2-8]$/.test(normTokens[1])
  ) {
    const dimPrefix = normTokens[0];
    const rowDigit = `${normTokens[1]}r`;
    const hasDimAndRow = normHay.includes(dimPrefix) && normHay.includes(rowDigit);
    const hasBothNums = normHay.includes(dimPrefix) && normHay.includes(normTokens[1]);
    if (hasDimAndRow || hasBothNums) return true;
  }

  return normTokens.every((tok) => {
    if (tok === brandCode) return true;
    if (normHay.includes(tok) || compactDimHay.includes(tok)) return true;
    // Support 1-2 letter brand prefix + 4-digit size shorthand (e.g. "k2625" -> King 26x25)
    const shortMatch = tok.match(/^([a-z]{1,2})(\d{4})$/);
    if (shortMatch) {
      const [, prefix, digits] = shortMatch;
      return (
        (brandCode === prefix || product.brand.toLowerCase().startsWith(prefix)) &&
        compactDimHay.includes(digits)
      );
    }
    return false;
  });
}

export function getProductMaxSellingPrice(
  invoices: readonly Invoice[],
  product: Pick<Product, 'id' | 'sellPrice'>
): number {
  let maxRate = product.sellPrice;
  for (const inv of invoices) {
    for (const l of inv.lines) {
      if (l.productId === product.id && l.sellRate > maxRate) {
        maxRate = l.sellRate;
      }
    }
  }
  return maxRate;
}

export function getProductAvgSellingPrice(
  invoices: readonly Invoice[],
  product: Product
): number {
  let totalAmt = 0;
  let totalQty = 0;
  for (const inv of invoices) {
    for (const l of inv.lines) {
      if (l.productId === product.id && l.qty > 0) {
        totalAmt += l.sellRate * l.qty;
        totalQty += l.qty;
      }
    }
  }
  return totalQty > 0 ? Math.round(totalAmt / totalQty) : product.sellPrice;
}

export function getCustomerLastRate(
  invoices: readonly Invoice[],
  customerId: string,
  productId: string
): { rate: number; date: string; invoiceId: string } | null {
  if (!customerId || !productId) return null;
  for (const inv of invoices) {
    if (inv.customerId !== customerId) continue;
    const match = inv.lines.find((l) => l.productId === productId);
    if (match) {
      return { rate: match.sellRate, date: inv.date, invoiceId: inv.id };
    }
  }
  return null;
}

export interface ProductFilterCriteria {
  search?: string;
  brand?: string;
  category?: ProductCategory | 'All';
  size?: string;
  godam?: GodamId | 'All';
  warehouses?: readonly Warehouse[];
  brandConfigs?: Record<string, BrandMeta>;
}

export function filterProducts(products: Product[], criteria: ProductFilterCriteria): Product[] {
  const q = (criteria.search ?? '').trim();
  const brand = criteria.brand ?? 'All';
  const category = criteria.category ?? 'All';
  const size = (criteria.size ?? '').trim();
  const normSizeFilter = size && size !== 'All' ? normalizeSearchText(size) : '';
  const godam = criteria.godam ?? 'All';

  return products.filter((p) => {
    if (brand !== 'All' && p.brand !== brand) return false;
    if (category !== 'All' && p.category !== category) return false;
    if (normSizeFilter && !normalizeSearchText(p.size).includes(normSizeFilter)) return false;
    if (godam !== 'All' && (p.stockByGodam[godam] || 0) <= 0) return false;
    if (q && !matchesProductQuery(p, q, criteria.warehouses, criteria.brandConfigs)) return false;
    return true;
  });
}
