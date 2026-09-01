export const SPOT_CHECK_TEMPLATE_VERSION = 1 as const;

export type SpotCheckItemDefinition = Readonly<{
  id: string;
  label: string;
}>;

export type SpotCheckDomainDefinition = Readonly<{
  id: string;
  label: string;
  items: readonly SpotCheckItemDefinition[];
}>;

export const SPOT_CHECK_TEMPLATE_V1: readonly SpotCheckDomainDefinition[] = [
  {
    id: 'general',
    label: 'General',
    items: [
      { id: 'general.activeSelfDirection', label: 'Active self-direction to achieve objectives was demonstrated by the preceptee' },
      { id: 'general.orrAndUnitRules', label: 'Orientee Rules and Regulations (ORR) and unit rules were strictly followed' },
      { id: 'general.hospitalWorkflowTimeStandards', label: 'Compliance with hospital structure, clinical workflow, and time standards was maintained' },
      { id: 'general.professionalCommunication', label: 'Professional communication channels and structured, timely email etiquette were utilized' },
      { id: 'general.professionalMannerism', label: 'Professional mannerism, responsibility, and workplace dignity were maintained' },
      { id: 'general.teamCollaboration', label: 'Active communication and collaboration with other healthcare team was initiated' },
      { id: 'general.evaluationResponsiveness', label: 'Effective responsiveness to daily and summative evaluations was observed' },
      { id: 'general.infectionControl', label: 'Strict adherence to infection control settings was maintained throughout the check' },
      { id: 'general.fullAssignmentResponsibility', label: 'Full assignment responsibility and heavy workload were handled with minimal to no assistance' },
      { id: 'general.physicianInteraction', label: 'Direct physician interaction and detailed clinical reporting during the round' },
    ],
  },
  {
    id: 'bedsideCheck',
    label: 'Bedside check',
    items: [
      { id: 'bedsideCheck.chartReview', label: 'Chart review to obtain full patient history (HPI, PMH, Procedures) was performed by the preceptee' },
      { id: 'bedsideCheck.headToToeAssessment', label: 'Daily patient assessment head to toe was completed' },
    ],
  },
  {
    id: 'bloodGas',
    label: 'Blood Gas',
    items: [
      { id: 'bloodGas.abgDirectPuncture', label: 'Arterial Blood Gas sampling via direct puncture was safely executed' },
      { id: 'bloodGas.cbgDirectPuncture', label: 'Capillary Blood Gas sampling via direct puncture was safely executed' },
      { id: 'bloodGas.abgArterialLine', label: 'Arterial Blood Gas sampling via an arterial line was performed successfully' },
      { id: 'bloodGas.arterialLineInsertion', label: 'Arterial line (A-line) insertion techniques and system troubleshooting' },
      { id: 'bloodGas.vbgCbgAnalysis', label: 'Comprehensive VBG and CBG analysis and interventions' },
      { id: 'bloodGas.respiratoryLabsAbg', label: 'Respiratory-related laboratory data and Arterial blood gas analysis were interpreted' },
    ],
  },
  {
    id: 'labsAndCxr',
    label: 'Labs & CXR',
    items: [
      { id: 'labsAndCxr.labsSputum', label: 'Full laboratory panels and sputum cultures' },
      { id: 'labsAndCxr.systematicCxr', label: 'Systematic chest X-ray interpretation was demonstrated by the preceptee' },
      { id: 'labsAndCxr.advancedCxr', label: 'Advanced chest X-ray analysis and clinical correlations' },
    ],
  },
  {
    id: 'oxygenTherapyAndPht',
    label: 'Oxygen Therapy & PHT',
    items: [
      { id: 'oxygenTherapyAndPht.oxygenTherapy', label: 'Oxygen therapy indications, devices, and complications' },
      { id: 'oxygenTherapyAndPht.highLowFlow', label: 'High vs. Low flow oxygen therapy concepts and setups were clearly explained' },
      { id: 'oxygenTherapyAndPht.hfnc', label: 'HFNC initiation, connection, and parameter adjustments' },
      { id: 'oxygenTherapyAndPht.aerosolHumidity', label: 'Aerosol and humidity therapy devices and indications' },
      { id: 'oxygenTherapyAndPht.inhalerTechniques', label: 'Inhaler techniques (MDI, spacer, DPI) and patient education' },
      { id: 'oxygenTherapyAndPht.pulmonaryHygiene', label: 'Lung expansion and pulmonary hygiene therapies (CPT, PEP, Vest)' },
    ],
  },
  {
    id: 'airwayAndVentilation',
    label: 'Airway Management and Mechanical ventilation',
    items: [
      { id: 'airwayAndVentilation.airwayAssessment', label: 'Complete airway assessment (ETT size, lip level, skin integrity, cuff care)' },
      { id: 'airwayAndVentilation.initialVentSettings', label: 'Mechanical ventilation initial settings and stabilization' },
      { id: 'airwayAndVentilation.opaNpa', label: 'Oropharyngeal or nasopharyngeal airway insertion, securement, and sizing' },
      { id: 'airwayAndVentilation.suctioning', label: 'NT, ET, or Tracheostomy suctioning' },
      { id: 'airwayAndVentilation.resuscitationEquipment', label: 'Airway management equipment and manual resuscitation equipment' },
      { id: 'airwayAndVentilation.intubationAssistance', label: 'Intubation assistance and complete equipment setup' },
      { id: 'airwayAndVentilation.weaningCriteria', label: 'Ventilator weaning criteria and baseline readiness' },
      { id: 'airwayAndVentilation.extubation', label: 'Extubation procedures and readiness parameters' },
      { id: 'airwayAndVentilation.basicVentModes', label: 'Basic ventilator modes (VC/PC/PRVC/PSV/VS) and routine assessments' },
      { id: 'airwayAndVentilation.advancedVentModes', label: 'Advanced ventilation mode management (APRV, NAVA,MMV,HFOV)' },
      { id: 'airwayAndVentilation.respiratoryMechanics', label: 'Respiratory mechanics measurements (NIF, FVC, MIP)' },
      { id: 'airwayAndVentilation.restrictiveObstructiveTracking', label: 'Advanced restrictive and obstructive disease tracking (PIP, Pplat, Raw, Compliance, Driving Pressure)' },
      { id: 'airwayAndVentilation.apneaTesting', label: 'Apnea testing procedures and protocols' },
      { id: 'airwayAndVentilation.tracheostomy', label: 'Tracheostomy tube changes, corking, and decannulation' },
    ],
  },
  {
    id: 'procedures',
    label: 'Procedures',
    items: [
      { id: 'procedures.ctMriTransport', label: 'CT/MRI clinical overview and high-acuity transport stabilization' },
      { id: 'procedures.codeBlue', label: 'Active participation and role assumption during a Code Blue' },
      { id: 'procedures.transportVentilator', label: 'Patient transport and transport ventilator calibration' },
      { id: 'procedures.proning', label: 'Patient proning protocols and safety maneuvers' },
    ],
  },
  {
    id: 'diseases',
    label: 'Diseases',
    items: [
      { id: 'diseases.respiratoryPathophysiology', label: 'Pathophysiology of common respiratory diseases' },
      { id: 'diseases.nonRespiratoryPathophysiology', label: 'Pathophysiology of common non-respiratory diseases' },
    ],
  },
  {
    id: 'medications',
    label: 'Medications',
    items: [
      { id: 'medications.surfactant', label: 'Surfactant administration techniques and delivery methods' },
      { id: 'medications.inoSystem', label: 'Inhaled Nitric Oxide (iNO) system setup, dosing, and weaning' },
      { id: 'medications.bronchodilators', label: 'Bronchodilators and asthma controller medications' },
      { id: 'medications.mucolytics', label: 'Mucolytics and hydrating agents (Dornase Alpha, Hypertonic Saline)' },
      { id: 'medications.pulmonaryVasodilators', label: 'Inhaled pulmonary vasodilators (iNO, Iloprost)' },
      { id: 'medications.antiInfectives', label: 'Inhaled anti-infectives and antibiotic' },
      { id: 'medications.sedatives', label: 'Continuous sedatives and anesthetic agents' },
      { id: 'medications.analgesicsOpioids', label: 'Analgesics, continuous opioid infusions, and reversals' },
      { id: 'medications.nmbas', label: 'Neuromuscular blocking agents (NMBAs)' },
      { id: 'medications.vasopressors', label: 'Vasopressors and inotropes' },
      { id: 'medications.cardiovascularSupport', label: 'Cardiovascular and circulatory support medications (Anti-hypertensives, Antiarrhythmics)' },
      { id: 'medications.fluidBalance', label: 'Fluid balance management agents (Diuretics and systemic Corticosteroids)' },
    ],
  },
  {
    id: 'other',
    label: 'Other',
    items: [
      { id: 'other.hfov', label: 'HFOV setup, stabilization, and active strategy adjustments' },
      { id: 'other.capnography', label: 'Continuous capnography monitoring and waveform' },
      { id: 'other.ecmoVentilation', label: 'ECMO patient ventilator settings and specialized lung management' },
    ],
  },
] as const;

export const SPOT_CHECK_ITEM_COUNT = SPOT_CHECK_TEMPLATE_V1.reduce(
  (total, domain) => total + domain.items.length,
  0,
);

export const SPOT_CHECK_ITEM_BY_ID = new Map(
  SPOT_CHECK_TEMPLATE_V1.flatMap((domain) => domain.items.map((item) => [item.id, item] as const)),
);

export const SPOT_CHECK_DOMAIN_BY_ITEM_ID = new Map(
  SPOT_CHECK_TEMPLATE_V1.flatMap((domain) => domain.items.map((item) => [item.id, domain.id] as const)),
);

export function spotCheckItemLabel(itemId: string) {
  return SPOT_CHECK_ITEM_BY_ID.get(itemId)?.label || itemId;
}
