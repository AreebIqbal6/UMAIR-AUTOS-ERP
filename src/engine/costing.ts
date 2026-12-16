import { UnitMode } from '../schemas/erpSchemas.js';

/**
 * Calculates the moving weighted average unit cost when new stock is received.
 * Example from spec: (400,000 + 520,000) / 18 = 51,111.11 -> 51,111
 */
export function computeWeightedAverageCost(
  currentQty: number,
  currentAvgCost: number,
  incomingQty: number,
  incomingUnitCost: number
): number {
  const safeCurQty = Math.max(0, Number.isFinite(currentQty) ? currentQty : 0);
  const safeCurAvg = Math.max(0, Number.isFinite(currentAvgCost) ? currentAvgCost : 0);
  const safeIncQty = Math.max(0, Number.isFinite(incomingQty) ? incomingQty : 0);
  const safeIncCost = Math.max(0, Number.isFinite(incomingUnitCost) ? incomingUnitCost : 0);

  const totalQty = safeCurQty + safeIncQty;
  if (totalQty <= 0) return Math.round(safeIncCost);

  const totalValue = safeCurQty * safeCurAvg + safeIncQty * safeIncCost;
  return Math.round(totalValue / totalQty);
}

export interface LineAmountInput {
  unitMode: UnitMode;
  qty: number;
  weightKg: number;
  sellRate: number;
  avgCost: number;
}

export interface LineAmountResult {
  billableUnits: number;
  lineTotal: number;
  costBasis: number;
  lineProfit: number;
}

/**
 * Computes exact revenue, cost basis, and profit for both per-piece (pc)
 * and per-kg (kg) billing modes.
 */
export function computeLineAmounts(input: LineAmountInput): LineAmountResult {
  const safeQty = Math.max(0, Number.isFinite(input.qty) ? input.qty : 0);
  const safeWeight = Math.max(0, Number.isFinite(input.weightKg) ? input.weightKg : 0);
  const safeRate = Math.max(0, Number.isFinite(input.sellRate) ? input.sellRate : 0);
  const safeCost = Math.max(0, Number.isFinite(input.avgCost) ? input.avgCost : 0);

  const billableUnits = input.unitMode === 'kg' ? safeWeight : safeQty;
  const lineTotal = Math.round(billableUnits * safeRate);
  const costBasis = Math.round(billableUnits * safeCost);
  const lineProfit = lineTotal - costBasis;

  return {
    billableUnits,
    lineTotal,
    costBasis,
    lineProfit,
  };
}
