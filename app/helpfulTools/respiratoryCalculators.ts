/**
 * DutySync Helpful Tools - pure respiratory calculations.
 *
 * Evidence anchors used for wording / formulas:
 * - iNO dilution relationship: INOmax DSIR operation manual (delivery calculation).
 * - Driving pressure: Amato et al., N Engl J Med 2015;372:747-755; Aoyama et al., Crit Care Med 2018.
 * - A-a gradient: standard alveolar gas equation, PH2O 47 mmHg, RQ 0.8; optional room-air age reference 2.5 + 0.21 x age (Mellemgaard-derived bedside estimate).
 * - Oxygenation Index: PALICC-2 executive summary (Pediatr Crit Care Med / PMC9848214).
 * - Arterial oxygen content: CaO2 = 1.34 x Hb x SaO2 + 0.0031 x PaO2.
 * - Static compliance: VT / (Pplat - Total PEEP); dynamic compliance: VT / (PIP - Total PEEP).
 * - P/F ratio: PaO2 / FiO2, with FiO2 expressed as a fraction from 0 to 1.
 * - Anion gap: Na - (Cl + HCO3), potassium excluded.
 * - DutySync predicted IS / PEFR contract: Predicted IS (mL) = IBW (kg) x 20; Predicted PEFR (L/min) = (height cm - 80) x 5.
 *
 * These functions are deliberately pure: no Firebase, network, permissions, timers, or persistence.
 */

export type ClinicalTone = 'info' | 'positive' | 'caution' | 'neutral';

export type ClinicalInterpretation = {
  title: string;
  body: string;
  tone: ClinicalTone;
};

export type AaGradientResult = {
  alveolarOxygen: number;
  gradient: number;
  expectedAgeGradient: number | null;
};

export type OxygenContentResult = {
  total: number;
  hemoglobinBound: number;
  dissolved: number;
};

function isFiniteNumber(value: number) {
  return Number.isFinite(value);
}

export function calculateStaticCompliance(tidalVolumeMl: number, plateauPressure: number, totalPeep: number) {
  if (![tidalVolumeMl, plateauPressure, totalPeep].every(isFiniteNumber)) return null;
  if (tidalVolumeMl <= 0 || plateauPressure <= 0 || totalPeep < 0 || plateauPressure <= totalPeep) return null;
  return tidalVolumeMl / (plateauPressure - totalPeep);
}

export function calculateDynamicCompliance(tidalVolumeMl: number, peakInspiratoryPressure: number, totalPeep: number) {
  if (![tidalVolumeMl, peakInspiratoryPressure, totalPeep].every(isFiniteNumber)) return null;
  if (tidalVolumeMl <= 0 || peakInspiratoryPressure <= 0 || totalPeep < 0 || peakInspiratoryPressure <= totalPeep) return null;
  return tidalVolumeMl / (peakInspiratoryPressure - totalPeep);
}

export function calculatePao2Fio2Ratio(pao2: number, fio2: number) {
  if (![pao2, fio2].every(isFiniteNumber)) return null;
  if (pao2 <= 0 || fio2 <= 0 || fio2 > 1) return null;
  return pao2 / fio2;
}

export function calculateAnionGap(sodium: number, chloride: number, bicarbonate: number) {
  if (![sodium, chloride, bicarbonate].every(isFiniteNumber)) return null;
  if (sodium <= 0 || chloride < 0 || bicarbonate < 0) return null;
  return sodium - (chloride + bicarbonate);
}

export function calculatePredictedIncentiveSpirometryMl(ibwKg: number) {
  if (!isFiniteNumber(ibwKg) || ibwKg <= 0) return null;
  return ibwKg * 20;
}

export function calculatePredictedPefrLpm(heightCm: number) {
  if (!isFiniteNumber(heightCm) || heightCm <= 80) return null;
  return (heightCm - 80) * 5;
}

export function estimateMeanInspiratoryFlow(tidalVolumeMl: number, inspiratoryTimeSeconds: number) {
  if (!isFiniteNumber(tidalVolumeMl) || !isFiniteNumber(inspiratoryTimeSeconds)) return null;
  if (tidalVolumeMl <= 0 || inspiratoryTimeSeconds <= 0) return null;
  return (tidalVolumeMl / inspiratoryTimeSeconds) * 60 / 1000;
}

/**
 * Solves the INOmax dilution relationship for NO source flow:
 * desiredDose = [NO flow / (NO flow + ventilator flow)] * cylinderConcentration.
 * The ventilator-flow input supplied by Helpful Tools is an estimate derived from VT/Ti,
 * so the UI deliberately labels the result as an estimate rather than a device setting.
 */
export function estimateInhaledNitricOxideSourceFlow(
  estimatedVentilatorFlowLpm: number,
  desiredDosePpm: number,
  cylinderConcentrationPpm: number,
) {
  if (![estimatedVentilatorFlowLpm, desiredDosePpm, cylinderConcentrationPpm].every(isFiniteNumber)) return null;
  if (estimatedVentilatorFlowLpm <= 0 || desiredDosePpm <= 0 || cylinderConcentrationPpm <= desiredDosePpm) return null;
  return (desiredDosePpm * estimatedVentilatorFlowLpm) / (cylinderConcentrationPpm - desiredDosePpm);
}

export function calculateDrivingPressure(plateauPressure: number, totalPeep: number) {
  if (!isFiniteNumber(plateauPressure) || !isFiniteNumber(totalPeep)) return null;
  if (plateauPressure <= 0 || totalPeep < 0 || plateauPressure < totalPeep) return null;
  return plateauPressure - totalPeep;
}

export function interpretDrivingPressure(value: number | null): ClinicalInterpretation {
  if (value === null) {
    return {
      title: 'Waiting for valid pressures',
      body: 'Plateau pressure must be greater than or equal to Total PEEP.',
      tone: 'neutral',
    };
  }

  if (value <= 15) {
    return {
      title: 'At or below 15 cmH2O',
      body: 'This sits within a commonly referenced lower driving-pressure range in ARDS literature. It is not a standalone safety target.',
      tone: 'positive',
    };
  }

  return {
    title: 'Above 15 cmH2O',
    body: 'Higher driving pressure is associated with higher mortality in ARDS cohorts. Interpret with ventilator mode, patient effort, plateau reliability, and the full clinical picture.',
    tone: 'caution',
  };
}

export function calculateAaGradient({
  ageYears = null,
  fio2,
  paco2,
  pao2,
  barometricPressure = 760,
  respiratoryQuotient = 0.8,
}: {
  ageYears?: number | null;
  fio2: number;
  paco2: number;
  pao2: number;
  barometricPressure?: number;
  respiratoryQuotient?: number;
}): AaGradientResult | null {
  if (![fio2, paco2, pao2, barometricPressure, respiratoryQuotient].every(isFiniteNumber)) return null;
  if (fio2 <= 0 || fio2 > 1 || paco2 < 0 || pao2 < 0 || barometricPressure <= 47 || respiratoryQuotient <= 0) return null;

  const alveolarOxygen = fio2 * (barometricPressure - 47) - paco2 / respiratoryQuotient;
  const gradient = alveolarOxygen - pao2;
  const hasUsableAge = ageYears !== null && isFiniteNumber(ageYears) && ageYears >= 0 && ageYears <= 120;
  const expectedAgeGradient = hasUsableAge ? 2.5 + (0.21 * ageYears) : null;

  return { alveolarOxygen, gradient, expectedAgeGradient };
}

export function interpretAaGradient(
  result: AaGradientResult | null,
  fio2: number,
  barometricPressure: number,
): ClinicalInterpretation {
  if (!result) {
    return {
      title: 'Waiting for valid ABG inputs',
      body: 'FiO2 must be entered as a decimal between 0 and 1. Barometric pressure must be above water-vapor pressure.',
      tone: 'neutral',
    };
  }

  const nearRoomAir = fio2 >= 0.2 && fio2 <= 0.22;
  const nearSeaLevelPressure = barometricPressure >= 740 && barometricPressure <= 780;

  if (!nearRoomAir) {
    return {
      title: 'Supplemental O2 · age reference hidden',
      body: 'The room-air age reference is not applied on supplemental oxygen.',
      tone: 'info',
    };
  }

  if (!nearSeaLevelPressure) {
    return {
      title: 'Altitude-adjusted result',
      body: 'The room-air sea-level age reference is not applied at this barometric pressure.',
      tone: 'info',
    };
  }

  if (result.expectedAgeGradient === null) {
    return {
      title: 'A-a gradient calculated',
      body: 'Enter age only if a room-air age reference is useful.',
      tone: 'info',
    };
  }

  if (result.gradient > result.expectedAgeGradient) {
    return {
      title: 'Above age reference',
      body: 'The measured gradient is above the optional room-air age reference.',
      tone: 'caution',
    };
  }

  return {
    title: 'Within age reference',
    body: 'The measured gradient is at or below the optional room-air age reference.',
    tone: 'info',
  };
}

export function calculateOxygenationIndex(fio2: number, meanAirwayPressure: number, pao2: number) {
  if (![fio2, meanAirwayPressure, pao2].every(isFiniteNumber)) return null;
  if (fio2 <= 0 || fio2 > 1 || meanAirwayPressure <= 0 || pao2 <= 0) return null;
  return (fio2 * meanAirwayPressure * 100) / pao2;
}

export function interpretOxygenationIndex(
  oi: number | null,
  context: 'adult' | 'pediatric',
): ClinicalInterpretation {
  if (oi === null) {
    return {
      title: 'Waiting for valid oxygenation inputs',
      body: 'Enter FiO2 as a decimal, mean airway pressure in cmH2O, and PaO2 in mmHg.',
      tone: 'neutral',
    };
  }

  if (context === 'adult') {
    return {
      title: 'Adult context',
      body: 'Higher OI reflects greater oxygenation impairment and airway-pressure support. This tool does not apply a universal adult severity cutoff.',
      tone: 'info',
    };
  }

  if (oi >= 16) {
    return {
      title: 'PALICC-2 severe OI band',
      body: 'For pediatric patients on invasive mechanical ventilation, OI >= 16 is the severe oxygenation band when severity is assessed at least 4 hours after PARDS diagnosis and the other diagnostic criteria are met.',
      tone: 'caution',
    };
  }

  if (oi >= 4) {
    return {
      title: 'PALICC-2 mild/moderate OI band',
      body: 'For pediatric patients on invasive mechanical ventilation, OI from 4 to <16 falls in the PALICC-2 oxygenation range used for PARDS, with severity classification applied at least 4 hours after diagnosis.',
      tone: 'info',
    };
  }

  return {
    title: 'Below the PALICC-2 OI threshold',
    body: 'OI is below 4. OI alone does not diagnose or exclude PARDS; timing, imaging, etiology, and the remaining PALICC-2 criteria still apply.',
    tone: 'positive',
  };
}

export function calculateArterialOxygenContent(hemoglobinGdl: number, sao2Percent: number, pao2: number): OxygenContentResult | null {
  if (![hemoglobinGdl, sao2Percent, pao2].every(isFiniteNumber)) return null;
  if (hemoglobinGdl < 0 || sao2Percent < 0 || sao2Percent > 100 || pao2 < 0) return null;

  const hemoglobinBound = 1.34 * hemoglobinGdl * (sao2Percent / 100);
  const dissolved = 0.0031 * pao2;
  return {
    total: hemoglobinBound + dissolved,
    hemoglobinBound,
    dissolved,
  };
}

export function interpretOxygenContent(result: OxygenContentResult | null): ClinicalInterpretation {
  if (!result) {
    return {
      title: 'Waiting for valid oxygen-content inputs',
      body: 'SaO2 must be between 0% and 100%.',
      tone: 'neutral',
    };
  }

  return {
    title: 'Content, not oxygen delivery',
    body: 'Most arterial oxygen content is hemoglobin-bound. Low hemoglobin can reduce CaO2 despite a reassuring saturation. Tissue oxygen delivery also depends on blood flow / cardiac output.',
    tone: 'info',
  };
}
