import type {
  BuildingDimensions,
  ComplianceCheck,
  FloorPlan2D,
  MaterialSelections,
  OverrideImpact,
  SoilType,
} from '../types/building';
import { SOIL_PROFILES } from './kenyaPrices';

/**
 * Recommended minimum foundation excavation depth (m) based on Kenyan soil type and building storeys.
 * Aligned with Kenya National Building Code 2024 (NCA) & BS 8004 geotechnical guidance.
 */
export function getRecommendedFoundationDepth(
  soilType: SoilType,
  storeys: 1 | 2 | 3,
): number {
  switch (soilType) {
    case 'black_cotton':
      if (storeys === 1) return 1.8;
      if (storeys === 2) return 2.1;
      return 2.4;
    case 'red_coffee':
      if (storeys === 1) return 1.2;
      if (storeys === 2) return 1.5;
      return 1.8;
    case 'murram':
      if (storeys === 1) return 1.0;
      if (storeys === 2) return 1.2;
      return 1.5;
    case 'rocky':
      if (storeys === 1) return 0.6;
      if (storeys === 2) return 0.8;
      return 1.0;
    default:
      return 1.2;
  }
}

function safePos(n: number, fallback: number): number {
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Evaluates a residential design against Kenya National Building Code (2024 NCA) clauses
 * and surfaces any warning/critical engineer quantity override alerts.
 */
export function evaluateKenyaBuildingCode(
  dimensions: BuildingDimensions,
  materials: MaterialSelections,
  floorPlan?: FloorPlan2D,
  overrideImpacts?: OverrideImpact[],
): ComplianceCheck[] {
  const checks: ComplianceCheck[] = [];

  // -------------------------------------------------------------------------
  // 0. Surface Warning & Critical Quantity Override Impacts First (High Priority)
  // -------------------------------------------------------------------------
  if (overrideImpacts && overrideImpacts.length > 0) {
    for (const impact of overrideImpacts) {
      if (impact.severity === 'critical' || impact.severity === 'warning') {
        checks.push({
          id: `override-${impact.key}`,
          codeRef: 'IQSK SMM / Quantity Override Audit',
          title: `Quantity Override: ${impact.label}`,
          status: impact.severity === 'critical' ? 'fail' : 'warning',
          measuredValue: `${impact.overrideQty.toFixed(1)} ${impact.unit} (${impact.deltaPct >= 0 ? '+' : ''}${impact.deltaPct.toFixed(1)}%)`,
          requiredValue: `${impact.computedQty.toFixed(1)} ${impact.unit} (QS calculated)`,
          message: impact.engineeringNote,
          recommendation:
            'Review the Quantity Lab override or reset to the calculated IQSK SMM quantity to restore code compliance.',
        });
      }
    }
  }

  const buildingLengthM =
    floorPlan && floorPlan.bounds.widthM > 0
      ? floorPlan.bounds.widthM
      : safePos(dimensions.footprintLengthM, 10);
  const buildingWidthM =
    floorPlan && floorPlan.bounds.depthM > 0
      ? floorPlan.bounds.depthM
      : safePos(dimensions.footprintWidthM, 8);
  const footprintAreaSqm =
    floorPlan && floorPlan.bounds.footprintAreaSqm > 0
      ? floorPlan.bounds.footprintAreaSqm
      : buildingLengthM * buildingWidthM;

  const plotLengthM = safePos(dimensions.plotLengthM, buildingLengthM + 3);
  const plotWidthM = safePos(dimensions.plotWidthM, buildingWidthM + 3);
  const plotAreaSqm = plotLengthM * plotWidthM;

  // -------------------------------------------------------------------------
  // 1. Plot Boundary Setbacks (>= 1.5m all sides)
  // -------------------------------------------------------------------------
  const sideSetbackXM = (plotLengthM - buildingLengthM) / 2;
  const sideSetbackYM = (plotWidthM - buildingWidthM) / 2;
  const minSetbackM = Math.min(sideSetbackXM, sideSetbackYM);

  checks.push({
    id: 'nca-plot-setback',
    codeRef: 'NCA 2024 Clause 47 (Building Lines & Setbacks)',
    title: 'Plot Boundary Setbacks',
    status: minSetbackM >= 1.5 ? 'pass' : 'fail',
    measuredValue: `${minSetbackM.toFixed(2)} m min clearance`,
    requiredValue: '>= 1.50 m on all sides',
    message:
      minSetbackM >= 1.5
        ? `Building footprint clears all plot boundaries by at least ${minSetbackM.toFixed(2)}m (X: ${sideSetbackXM.toFixed(2)}m, Y: ${sideSetbackYM.toFixed(2)}m).`
        : `Minimum clearance of ${minSetbackM.toFixed(2)}m breaches the 1.50m mandatory residential setback.`,
    recommendation:
      minSetbackM < 1.5
        ? 'Reduce footprint dimensions or increase plot size so every elevation maintains at least 1.50m clearance.'
        : undefined,
  });

  // -------------------------------------------------------------------------
  // 2. Plot Coverage (<= 50% pass, 50-65% warning, > 65% fail)
  // -------------------------------------------------------------------------
  const plotCoveragePct = (footprintAreaSqm / plotAreaSqm) * 100;
  const coverageStatus =
    plotCoveragePct <= 50 ? 'pass' : plotCoveragePct <= 65 ? 'warning' : 'fail';

  checks.push({
    id: 'nca-plot-coverage',
    codeRef: 'NCA 2024 Part III / County Physical Planning',
    title: 'Plot Ground Coverage Ratio',
    status: coverageStatus,
    measuredValue: `${plotCoveragePct.toFixed(1)}% (${footprintAreaSqm.toFixed(1)} / ${plotAreaSqm.toFixed(1)} m²)`,
    requiredValue: '<= 50% (max 65% in high-density zones)',
    message:
      coverageStatus === 'pass'
        ? `Ground coverage of ${plotCoveragePct.toFixed(1)}% complies with standard low/medium-density Kenyan residential zoning.`
        : coverageStatus === 'warning'
          ? `Coverage (${plotCoveragePct.toFixed(1)}%) exceeds the 50% residential guideline; verify county zoning allowance.`
          : `Coverage (${plotCoveragePct.toFixed(1)}%) exceeds the 65% maximum threshold and leaves inadequate site drainage and open yard space.`,
    recommendation:
      coverageStatus !== 'pass'
        ? 'Consider building upwards (2 storeys) or reducing ground footprint to stay within 50% plot coverage.'
        : undefined,
  });

  // -------------------------------------------------------------------------
  // 3. Habitable Ceiling Height (>= 2.7m)
  // -------------------------------------------------------------------------
  const floorHeightM = safePos(dimensions.floorHeightM, 2.7);
  checks.push({
    id: 'nca-ceiling-height',
    codeRef: 'NCA 2024 Clause 88 (Habitable Room Height)',
    title: 'Habitable Room Ceiling Height',
    status: floorHeightM >= 2.7 ? 'pass' : 'fail',
    measuredValue: `${floorHeightM.toFixed(2)} m`,
    requiredValue: '>= 2.70 m clear floor-to-ceiling',
    message:
      floorHeightM >= 2.7
        ? `Clear storey height of ${floorHeightM.toFixed(2)}m meets Kenya National Building Code 2024 habitable room headroom and thermal comfort standards.`
        : `Storey height of ${floorHeightM.toFixed(2)}m is below the mandatory 2.70m minimum for habitable rooms in Kenya.`,
    recommendation:
      floorHeightM < 2.7
        ? 'Increase floor-to-ceiling height to at least 2.70m (2.80m–3.00m recommended for thermal comfort).'
        : undefined,
  });

  // -------------------------------------------------------------------------
  // 4. Natural Light & Ventilation (Window-to-Floor Ratio >= 10%)
  // -------------------------------------------------------------------------
  let perFloorWindowAreaSqm = 0;
  if (floorPlan && floorPlan.openings.some((o) => o.type === 'window')) {
    perFloorWindowAreaSqm = floorPlan.openings
      .filter((o) => o.type === 'window')
      .reduce((sum, o) => sum + Math.max(0, o.widthM) * Math.max(0, o.heightM), 0);
  } else {
    perFloorWindowAreaSqm =
      Math.max(0, dimensions.windowCount) *
      Math.max(0, dimensions.avgWindowWidthM) *
      Math.max(0, dimensions.avgWindowHeightM);
  }
  const windowToFloorPct =
    footprintAreaSqm > 0 ? (perFloorWindowAreaSqm / footprintAreaSqm) * 100 : 0;
  const lightStatus =
    windowToFloorPct >= 10 ? 'pass' : windowToFloorPct >= 8 ? 'warning' : 'fail';

  checks.push({
    id: 'nca-natural-light',
    codeRef: 'NCA 2024 Clause 94 (Natural Lighting & Ventilation)',
    title: 'Window-to-Floor Daylighting Ratio',
    status: lightStatus,
    measuredValue: `${windowToFloorPct.toFixed(1)}% (${perFloorWindowAreaSqm.toFixed(1)} m² glazing / ${footprintAreaSqm.toFixed(1)} m² floor)`,
    requiredValue: '>= 10.0% of habitable floor area',
    message:
      lightStatus === 'pass'
        ? `Glazed window area (${windowToFloorPct.toFixed(1)}% of floor area) satisfies the 10% Kenyan daylighting requirement.`
        : `Window-to-floor ratio (${windowToFloorPct.toFixed(1)}%) falls below the mandatory 10% minimum for natural lighting and cross-ventilation.`,
    recommendation:
      lightStatus !== 'pass'
        ? 'Add more windows in the 2D CAD floor plan or increase average window dimensions to reach >= 10%.'
        : undefined,
  });

  // -------------------------------------------------------------------------
  // 5. Soil-Specific Foundation Depth (Black Cotton Soil Compliance!)
  // -------------------------------------------------------------------------
  const soilProfile = SOIL_PROFILES[dimensions.soilType];
  const recommendedDepthM = getRecommendedFoundationDepth(
    dimensions.soilType,
    dimensions.storeys,
  );
  const actualDepthM = Number.isFinite(dimensions.foundationDepthM)
    ? dimensions.foundationDepthM
    : 0;

  let foundationStatus: 'pass' | 'warning' | 'fail' = 'pass';
  if (actualDepthM < soilProfile.minFoundationDepthM) {
    foundationStatus = 'fail';
  } else if (actualDepthM < recommendedDepthM) {
    foundationStatus = 'warning';
  }

  checks.push({
    id: 'nca-soil-foundation',
    codeRef: 'NCA 2024 Part VI (Foundations & Expansive Soils)',
    title: `Foundation Depth (${soilProfile.label})`,
    status: foundationStatus,
    measuredValue: `${actualDepthM.toFixed(2)} m`,
    requiredValue: `>= ${recommendedDepthM.toFixed(2)} m (${dimensions.storeys}-storey on ${soilProfile.label})`,
    message:
      foundationStatus === 'pass'
        ? `Foundation depth (${actualDepthM.toFixed(2)}m) penetrates the stable bearing stratum for ${soilProfile.label}.`
        : dimensions.soilType === 'black_cotton'
          ? `CRITICAL: ${actualDepthM.toFixed(2)}m excavation on Black Cotton Soil risks severe foundation heave & wall cracking! Must excavate >= ${soilProfile.minFoundationDepthM.toFixed(1)}m (${recommendedDepthM.toFixed(1)}m for ${dimensions.storeys} storeys) and backfill with compacted murram.`
          : `Foundation depth (${actualDepthM.toFixed(2)}m) is shallower than the ${recommendedDepthM.toFixed(2)}m requirement for ${dimensions.storeys}-storey construction on ${soilProfile.label}.`,
    recommendation:
      foundationStatus !== 'pass'
        ? `Increase foundation depth to at least ${recommendedDepthM.toFixed(2)}m${dimensions.soilType === 'black_cotton' ? ' and specify reinforced deep strip/raft footings with murram backfill' : ''}.`
        : undefined,
  });

  // -------------------------------------------------------------------------
  // 6. Concrete Water-to-Cement Ratio (0.45-0.55 pass; <0.42 or >0.58 fail)
  // -------------------------------------------------------------------------
  const wc = Number.isFinite(materials.waterCementRatio)
    ? materials.waterCementRatio
    : 0.5;
  let wcStatus: 'pass' | 'warning' | 'fail' = 'pass';
  if (wc < 0.42 || wc > 0.58) {
    wcStatus = 'fail';
  } else if (wc < 0.45 || wc > 0.55) {
    wcStatus = 'warning';
  }

  checks.push({
    id: 'nca-water-cement-ratio',
    codeRef: 'KS EAS 18-1 / BS 8110 Concrete Durability',
    title: 'Concrete Water-to-Cement (w/c) Ratio',
    status: wcStatus,
    measuredValue: `${wc.toFixed(2)} (${(wc * 50).toFixed(1)} L / 50kg bag)`,
    requiredValue: '0.45 – 0.55 optimal structural range',
    message:
      wcStatus === 'pass'
        ? `Water-cement ratio of ${wc.toFixed(2)} (${(wc * 50).toFixed(1)}L per 50kg bag) achieves optimal hydration and 28-day target strength.`
        : wc > 0.55
          ? `High water-cement ratio (${wc.toFixed(2)}) causes concrete segregation, excess porosity, shrinkage cracking, and reduced compressive strength.`
          : `Low water-cement ratio (${wc.toFixed(2)}) causes stiff unworkable concrete with honeycombing risk unless superplasticizers are used.`,
    recommendation:
      wcStatus !== 'pass'
        ? 'Adjust site mixing water to 0.45–0.55 w/c (22.5–27.5 litres per 50kg cement bag).'
        : undefined,
  });

  // -------------------------------------------------------------------------
  // 7. Roof Pitch & Stormwater Guttering Compliance
  // -------------------------------------------------------------------------
  const isFlatRoof =
    dimensions.roofType === 'flat_rc' || materials.roofCover === 'flat_rc_slab';
  const pitchDeg = Number.isFinite(dimensions.roofPitchDeg)
    ? dimensions.roofPitchDeg
    : 25;

  let roofStatus: 'pass' | 'warning' | 'fail' = 'pass';
  let roofMessage = '';
  let roofRequired = '';
  let roofRec: string | undefined;

  if (isFlatRoof) {
    roofStatus = 'pass';
    roofRequired = 'Flat RC slab w/ >=1:60 waterproof screed fall & downpipes';
    roofMessage =
      'Flat reinforced concrete roof specified with waterproofing membrane allowance and stormwater downpipes.';
  } else {
    const minTilePitch = materials.roofCover === 'concrete_tile' ? 20 : 15;
    roofRequired = `>= ${minTilePitch}° pitch + PVC stormwater gutters`;
    if (pitchDeg < 15) {
      roofStatus = 'fail';
      roofMessage = `Pitched roof angle (${pitchDeg}°) is below the 15° minimum required for tropical Kenyan rainfall runoff.`;
      roofRec = 'Increase roof pitch to at least 15° (22°–30° recommended).';
    } else if (materials.roofCover === 'concrete_tile' && pitchDeg < 20) {
      roofStatus = 'warning';
      roofMessage = `Roof pitch (${pitchDeg}°) is low for interlocking concrete tiles; wind-driven rain ingress may occur below 20°.`;
      roofRec = 'Increase roof pitch to >= 20° for concrete roof tiles or switch to box-profile/versatile mabati.';
    } else {
      roofStatus = 'pass';
      roofMessage = `Roof pitch (${pitchDeg}°) meets rainwater shedding requirements and includes PVC stormwater gutters & downpipes.`;
    }
  }

  checks.push({
    id: 'nca-roof-stormwater',
    codeRef: 'NCA 2024 Part VIII (Roofing & Stormwater Drainage)',
    title: 'Roof Pitch & Stormwater Drainage',
    status: roofStatus,
    measuredValue: isFlatRoof ? 'Flat RC Deck (0°)' : `${pitchDeg}° pitched + PVC gutters`,
    requiredValue: roofRequired,
    message: roofMessage,
    recommendation: roofRec,
  });

  // -------------------------------------------------------------------------
  // 8. Multi-Storey Concrete Structural Grade
  // -------------------------------------------------------------------------
  const needsClass25 = dimensions.storeys >= 2;
  const gradePass = !needsClass25 || materials.concreteGrade === 'class_25';
  checks.push({
    id: 'nca-concrete-grade',
    codeRef: 'NCA 2024 Part VII / BS 8110 Structural Concrete',
    title: 'Structural Concrete Class',
    status: gradePass ? 'pass' : 'warning',
    measuredValue:
      materials.concreteGrade === 'class_25'
        ? 'Class 25 (1:1.5:3, 42.5N)'
        : 'Class 20 (1:2:4, 32.5N)',
    requiredValue: needsClass25
      ? 'Class 25 (1:1.5:3) recommended for >= 2 storeys'
      : 'Class 20 (1:2:4) minimum for single-storey',
    message: gradePass
      ? `Selected ${materials.concreteGrade === 'class_25' ? 'Class 25' : 'Class 20'} structural concrete is appropriate for a ${dimensions.storeys}-storey residential frame.`
      : `Multi-storey (${dimensions.storeys}-storey) buildings should use Class 25 (1:1.5:3) concrete with 42.5N structural cement for columns, ring beams, and suspended slabs.`,
    recommendation: !gradePass
      ? 'Upgrade concrete grade to Class 25 (1:1.5:3) with 42.5N cement for multi-storey structural safety.'
      : undefined,
  });

  return checks;
}
