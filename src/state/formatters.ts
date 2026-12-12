import type { MaterialCategory } from '../types/building';

const kesIntegerFormatter = new Intl.NumberFormat('en-KE', {
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat('en-KE', {
  maximumFractionDigits: 2,
});

const integerFormatter = new Intl.NumberFormat('en-KE', {
  maximumFractionDigits: 0,
});

/**
 * Formats a numeric value strictly in Kenyan Shillings (KES).
 * Example: 1234567 -> "KES 1,234,567"
 */
export function formatKes(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}KES ${kesIntegerFormatter.format(Math.abs(safe))}`;
}

/**
 * Formats a signed KES delta for cost-impact indicators.
 * Example: +14500 -> "+KES 14,500", -8200 -> "-KES 8,200"
 */
export function formatKesDelta(delta: number): string {
  const safe = Number.isFinite(delta) ? Math.round(delta) : 0;
  if (safe === 0) return 'KES 0';
  const sign = safe > 0 ? '+' : '-';
  return `${sign}KES ${kesIntegerFormatter.format(Math.abs(safe))}`;
}

/**
 * Compact KES display for charts and tight KPI cards (e.g. "KES 2.45M" or "KES 480K").
 */
export function formatKesCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}KES ${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}KES ${Math.round(abs / 1_000)}K`;
  }
  return `${sign}KES ${Math.round(abs)}`;
}

export function formatQty(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value - Math.round(value)) < 0.001) {
    return integerFormatter.format(Math.round(value));
  }
  if (decimals === 0) {
    return integerFormatter.format(Math.round(value));
  }
  return new Intl.NumberFormat('en-KE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatArea(sqm: number): string {
  if (!Number.isFinite(sqm)) return '0 m²';
  return `${numberFormatter.format(Math.round(sqm * 10) / 10)} m²`;
}

export function formatMetres(m: number): string {
  if (!Number.isFinite(m)) return '0.0 m';
  return `${(Math.round(m * 100) / 100).toFixed(2).replace(/\.00$/, '.0')} m`;
}

export const MATERIAL_CATEGORY_LABELS: Record<MaterialCategory, string> = {
  cement_aggregates: 'Cement, Sand & Ballast',
  masonry: 'Masonry & Walling',
  steel_reinforcement: 'Steel & Reinforcement',
  waterproofing_earthworks: 'DPM, DPC & Earthworks',
  timber_roofing: 'Timber, Trusses & Roofing',
  openings: 'Doors & Windows',
  finishes_paint: 'Tiles, Ceiling & Paint',
  mep: 'Electrical & Plumbing Kits',
};

export const MATERIAL_CATEGORY_ORDER: MaterialCategory[] = [
  'cement_aggregates',
  'masonry',
  'steel_reinforcement',
  'waterproofing_earthworks',
  'timber_roofing',
  'openings',
  'finishes_paint',
  'mep',
];

export const STAGE_LABELS: Record<number, string> = {
  1: 'Substructure & Foundations',
  2: 'Ground Slab & Damp Proofing',
  3: 'Walling & RC Columns',
  4: 'Ring Beam & Suspended Slabs',
  5: 'Roof Trusses & Cover',
  6: 'Doors & Windows',
  7: 'Plaster, Finishes & Paint',
};
