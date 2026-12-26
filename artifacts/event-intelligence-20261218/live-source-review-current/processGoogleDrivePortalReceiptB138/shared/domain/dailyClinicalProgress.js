'use strict';


const SHA256_K = Object.freeze([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Bytes(value) {
  const text = String(value == null ? '' : value);
  const bytes = [];
  for (let index = 0; index < text.length; index += 1) {
    let codePoint = text.charCodeAt(index);
    if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
      const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + (next - 0xdc00);
        index += 1;
      } else {
        codePoint = 0xfffd;
      }
    } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
      codePoint = 0xfffd;
    }

    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >>> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(0xe0 | (codePoint >>> 12), 0x80 | ((codePoint >>> 6) & 0x3f), 0x80 | (codePoint & 0x3f));
    } else {
      bytes.push(
        0xf0 | (codePoint >>> 18),
        0x80 | ((codePoint >>> 12) & 0x3f),
        0x80 | ((codePoint >>> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return bytes;
}

function rotateRight(value, bits) {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Hex(value) {
  const input = utf8Bytes(value);
  const totalLength = Math.ceil((input.length + 9) / 64) * 64;
  const message = new Uint8Array(totalLength);
  message.set(input);
  message[input.length] = 0x80;

  const bitLength = input.length * 8;
  const bitLengthHigh = Math.floor(bitLength / 0x100000000);
  const bitLengthLow = bitLength >>> 0;
  const end = totalLength - 8;
  message[end] = (bitLengthHigh >>> 24) & 0xff;
  message[end + 1] = (bitLengthHigh >>> 16) & 0xff;
  message[end + 2] = (bitLengthHigh >>> 8) & 0xff;
  message[end + 3] = bitLengthHigh & 0xff;
  message[end + 4] = (bitLengthLow >>> 24) & 0xff;
  message[end + 5] = (bitLengthLow >>> 16) & 0xff;
  message[end + 6] = (bitLengthLow >>> 8) & 0xff;
  message[end + 7] = bitLengthLow & 0xff;

  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);

  for (let offset = 0; offset < message.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      const base = offset + (index * 4);
      words[index] = (
        (message[base] << 24) |
        (message[base + 1] << 16) |
        (message[base + 2] << 8) |
        message[base + 3]
      ) >>> 0;
    }
    for (let index = 16; index < 64; index += 1) {
      const x = words[index - 15];
      const y = words[index - 2];
      const sigma0 = (rotateRight(x, 7) ^ rotateRight(x, 18) ^ (x >>> 3)) >>> 0;
      const sigma1 = (rotateRight(y, 17) ^ rotateRight(y, 19) ^ (y >>> 10)) >>> 0;
      words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
    }

    let a = state[0]; let b = state[1]; let c = state[2]; let d = state[3];
    let e = state[4]; let f = state[5]; let g = state[6]; let h = state[7];

    for (let index = 0; index < 64; index += 1) {
      const sum1 = (rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)) >>> 0;
      const choice = ((e & f) ^ ((~e) & g)) >>> 0;
      const temp1 = (h + sum1 + choice + SHA256_K[index] + words[index]) >>> 0;
      const sum0 = (rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)) >>> 0;
      const majority = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (sum0 + majority) >>> 0;

      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
  }

  return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
}

const TEMPLATE_VERSION = 1;
const MIN_NOTE_CHARACTERS = 50;
const MAX_NOTE_CHARACTERS = 500;
const ELIGIBLE_AREAS = Object.freeze(['ambulatory', 'gc', 'cc']);
const PERFORMANCE_RATINGS = Object.freeze(['excellent', 'above_average', 'average', 'below_average', 'unacceptable']);
const RATING_POINTS = Object.freeze({ excellent: 5, above_average: 4, average: 3, below_average: 2, unacceptable: 1 });
const RATING_LABELS = Object.freeze({
  excellent: 'Excellent',
  above_average: 'Above Average',
  average: 'Average',
  below_average: 'Below Average',
  unacceptable: 'Unacceptable',
});
const RATING_DESCRIPTIONS = Object.freeze({
  excellent: 'Represents outstanding performance and does not require any direction.',
  above_average: 'Reflects solid performance that is noticeably higher than standard practice and requires minimal direction.',
  average: 'Indicates satisfactory performance that meets the standards of practice and requires continued direction.',
  below_average: 'Signifies performance below the standards of practice and requires close direction.',
  unacceptable: 'Failure of performing practice and needs immediate intervention.',
});
const EVALUATION_DOMAINS = Object.freeze([
  { id: 'communication', label: 'Communication', description: 'With staff, preceptor, physicians, other students and allied health personnel.' },
  { id: 'knowledge', label: 'Knowledge', description: 'Patient history, diagnosis, case comprehension, laboratory and radiological interpretation.' },
  { id: 'practical_skills', label: 'Practical Skills', description: 'Assessment, equipment, documentation, time management and critical thinking.' },
  { id: 'professionalism', label: 'Professionalism', description: 'Flexibility, ethics, respect for others and adherence to assignments.' },
]);

function item(id, label, unit = 'count') { return Object.freeze({ id, label, unit }); }
function section(id, label, items) { return Object.freeze({ id, label, items: Object.freeze(items) }); }

const AMBULATORY_SECTIONS = Object.freeze([
  section('patient_education', 'Patient Education', [
    item('patient_visits_assessment', '# of Patients Visit/Assessment'),
    item('family_meetings_minutes', '# of Family meetings attended', 'minutes'),
    item('communication_staff_healthcare', '# of Communication with staff/ other health care professionals'),
    item('patient_education_adult', '# of Patient Education (Adult)'),
    item('difficult_learner', '# of Difficult Learner'),
    item('patient_education_pediatrics', '# of Patient Education (Pediatrics)'),
  ]),
  section('pft', 'PFT', [
    item('pft_machine_calibration', 'PFT Machine Calibration'),
    item('portable_spirometry_calibration', 'Portable Spirometry Calibration'),
    item('adult_pft_performed', 'Total Adult PFT Performed'),
    item('pediatric_pft_performed', 'Total Pediatric PFT Performed'),
    item('adult_pft_not_tolerated', '# Of Adult PFT not Tolerated'),
    item('pediatric_pft_not_tolerated', '# Of Pediatric PFT not Tolerated'),
    item('spirometry_flow_volume_loop', 'Spirometry-Flow Volume Loop'),
    item('spirometry_pre_post_bronchodilator', 'Spirometry Pre-Post Bronchodilator'),
    item('impulse_oscillometry', 'Impulse Oscillometry'),
    item('impulse_oscillometry_pre_post_bronchodilator', 'Impulse Oscillometry Pre-Post Bronchodilator'),
    item('portable_spirometry_flow_volume_loop', 'Portable Spirometry-Flow Volume Loop'),
    item('portable_spirometry_pre_post_bronchodilator', 'Portable Spirometry Pre-Post Bronchodilator'),
    item('body_plethysmography', 'Body Plethysmography'),
    item('body_plethysmography_pre_post_bronchodilator', 'Body Plethysmography Pre-Post Bronchodilator'),
    item('frc_helium', 'FRC-Helium'),
    item('mip_mep', 'MIP/MEP'),
    item('dlco_single_intra_breath', 'DLCO- Single Breath/ Intra Breath'),
    item('six_minute_walk_test', '6 MWT'),
    item('cpet', 'CPET'),
    item('bronchoscopy', '# of Bronchoscopy'),
    item('methacholine_challenge_test', 'Methacholine Challenge Test'),
    item('cf_pcp_clinic_attended', '# of CF - PCP Clinic Attended'),
    item('communication_cooperation_difficulty', "Patient's Communication/ Cooperation Difficulty"),
    item('cf_pcp_meeting_minutes', 'CF - PCP Meeting Attended', 'minutes'),
  ]),
  section('home_care', 'Home Care', [
    item('home_care_visit', '# of Home care visit'),
    item('inpatient_visit', '# of Inpatient visit'),
    item('patient_family_education', '# of patient or family education'),
    item('home_vent_check', '# of Home-Vent Check'),
    item('tracheostomy_tube_cleaning', '# of Tracheostomy Tube Cleaning'),
    item('tracheostomy_tube_change', '# of Tracheostomy Tube Change'),
  ]),
  section('rta', 'RTA', [
    item('machine_calibration', '# of Machine Calibration'),
    item('machine_cleaning', '# of Machine Cleaning'),
    item('refill_store', '# of Refill Store'),
    item('machines_setup', '# of Machines Setup'),
  ]),
  section('sleep_lab', 'Sleep Lab', [
    item('cpap_bipap_setup', 'CPAP/BIPAP setup'),
    item('cpap_bipap_check', 'CPAP/BIPAP check'),
    item('polysomnography_test', '# of Polysomnography Test'),
    item('sleep_test_reporting', '# of Sleep Test Reporting'),
  ]),
  section('or', 'OR', [
    item('intubation', '# of intubation'),
    item('lma_insertion', '# of LMA insertion'),
  ]),
]);


const AMBULATORY_TRACKS = Object.freeze({
  pft: Object.freeze({
    id: 'pft',
    label: 'PFT',
    codePrefixes: Object.freeze(['9OL']),
    exactCodes: Object.freeze([]),
    sectionIds: Object.freeze(['patient_education', 'pft']),
    requiresTrainer: true,
    trainerScheduleCode: '9P',
  }),
  home_care: Object.freeze({
    id: 'home_care',
    label: 'Home Care',
    codePrefixes: Object.freeze(['9OH']),
    exactCodes: Object.freeze([]),
    sectionIds: Object.freeze(['home_care']),
    requiresTrainer: false,
    trainerScheduleCode: '',
  }),
  rta: Object.freeze({
    id: 'rta',
    label: 'RTA',
    codePrefixes: Object.freeze(['9OR']),
    exactCodes: Object.freeze([]),
    sectionIds: Object.freeze(['rta']),
    requiresTrainer: true,
    trainerScheduleCode: '9DA',
  }),
  sleep_lab: Object.freeze({
    id: 'sleep_lab',
    label: 'Sleep Lab',
    codePrefixes: Object.freeze(['9OS']),
    exactCodes: Object.freeze([]),
    sectionIds: Object.freeze(['sleep_lab']),
    requiresTrainer: false,
    trainerScheduleCode: '',
  }),
  operating_room: Object.freeze({
    id: 'operating_room',
    label: 'OR',
    codePrefixes: Object.freeze([]),
    exactCodes: Object.freeze(['OR']),
    sectionIds: Object.freeze(['or']),
    requiresTrainer: false,
    trainerScheduleCode: '',
  }),
});

function normalizeDailyClinicalCode(value) {
  return String(value == null ? '' : value).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function resolveAmbulatoryTrack(value) {
  const code = normalizeDailyClinicalCode(value);
  if (!code) return null;
  for (const track of Object.values(AMBULATORY_TRACKS)) {
    if (track.exactCodes.includes(code) || track.codePrefixes.some((prefix) => code.startsWith(prefix))) return track;
  }
  return null;
}

function getAmbulatoryTrack(trackId) {
  const key = String(trackId || '').trim().toLowerCase();
  return AMBULATORY_TRACKS[key] || null;
}

function ambulatorySectionsForTrack(trackId) {
  const track = getAmbulatoryTrack(trackId);
  if (!track) return [];
  const ids = new Set(track.sectionIds);
  return AMBULATORY_SECTIONS.filter((entry) => ids.has(entry.id));
}

const GC_SECTIONS = Object.freeze([
  section('general_statistics', 'General Statistics', [
    item('total_patients', 'Total Number of Patients'), item('census_hours', 'Census Hours', 'hours'),
    item('patient_admissions', 'Total Number of pt. Admission'), item('transferred_to_icu', '# of Pt. Transferred to ICU'),
    item('signed_off_rcs', '# of Pt. Signed OFF from RCS'), item('shift_handover_minutes', 'Shift Handover', 'minutes'),
    item('transferred_other_legend', '# of Pt. Transferred to other legend'), item('patient_transport_minutes', 'Patient Transport', 'minutes'),
  ]),
  section('ccrt', 'CCRT', [
    item('handled_by_ccrt', '# of Pt. handled by CCRT'), item('signed_off_ccrt_post_mentoring', '# of Pt. Signed OFF from CCRT (Post Mentoring)'),
    item('handled_by_gc', '# of Pt. handled by GC'), item('activation_under_rcs', '# of Activation for Pt. under RCS'),
    item('post_icu_follow_up', '# of Pt Post ICU Follow UP'), item('activation_not_under_rcs', '# of Activation for Pt. Not under RCS'),
    item('total_activation_attended', '# of total Activation Attended'), item('activation_duration_minutes', 'Activation Duration', 'minutes'),
  ]),
  section('patient_education_care_off', 'Patient Education & Care off', [
    item('admitted_cared_off_pht', '# of Pt. Admitted then Cared OFF PHT (in one visit)'),
    item('family_education_pht', '# of Pt. and family education Session PHT'),
    item('admitted_cared_off_mdi_dpi', '# of Pt. Admitted then Cared OFF MDI/DPI Administration (in one visit)'),
    item('family_education_mdi_dpi', '# of Pt. and family education Session MDI/DPI'),
  ]),
  section('patient_assessment', 'Patient Assessment', [
    item('patient_assessment_current_services', 'Patient Assessment (Current under services)'), item('preoperative_assessment', 'Pre-operative Assessment'),
  ]),
  section('blood_gas', 'Blood Gas Sampling and Analysis', [
    item('arterial_puncture_under_rcs', 'Arterial Puncture Under RCS'), item('blood_gas_analysis', 'Blood Gas Analysis'),
    item('arterial_puncture_not_under_rcs', 'Arterial Puncture Not Under RCS'), item('cbg_extraction', 'CBG extraction'),
  ]),
  section('pht_lung_mechanics', 'Pulmonary Hygiene Therapy & Lung Mechanics Evaluation', [
    item('pd_percussion', 'PD/ Percussion'), item('nt_suctioning', 'NT Suctioning'), item('sputum_induction', 'Sputum Induction (Sample Collection)'),
    item('npa_insertion', 'NPA Insertion'), item('incentive_spirometry', 'Incentive Spirometry'), item('dbc_exercise_alone', 'DB&C Exercise alone (without IS / PEP .. etc)'),
    item('pep', 'PEP'), item('flutter_valve_acapella', 'Flutter Valve / Acapella'), item('aerosol_therapy', 'Aerosol Therapy'), item('aerosol_setup', 'Aerosol Set-Up'),
    item('cough_assist', 'Cough Assist'), item('cough_assist_setup', 'Cough Assist Set - Up'), item('vest_therapy', 'Vest Therapy'), item('vest_therapy_setup', 'Vest Therapy Set - Up'),
    item('peak_flow_meter', 'Peak Flow Meter'), item('nif_measurement', 'NIF Measurement'),
  ]),
  section('medication', 'Medication', [
    item('svn', 'SVN'), item('aerochamber_cleaning', 'AEROCHAMBER Cleaning'), item('mdi', 'MDI'), item('dpi', 'DPI'),
    item('mdi_dpi_administration', 'MDI + DPI Administration'), item('small_volume_neb_mdi_dpi', 'Small Volume Neb + MDI/DPI Administration'), item('total_patients_svn', '# of total pt on SVN'),
  ]),
  section('o2_therapy', 'O2 Therapy', [
    item('patients_hfnc', '# of Pt. On HFNC'), item('patients_oxygen_therapy', 'Pt. On Oxygen Therapy'), item('hfnc_setup', 'HFNC Set-Up'),
    item('oxygen_device_setup', 'Oxygen Device Setup'), item('hfnc_check', 'HFNC Check'), item('oxygen_weaning', 'Oxygen Weaning'), item('hfnc_troubleshooting', 'HFNC Troubleshooting'),
  ]),
  section('invasive_mv', 'Invasive Mechanical Ventilation', [
    item('total_patients_mv', '# of Total Pt. on MV'), item('mv_check', 'MV Check'), item('hospital_mv', '# of Pt. on Hospital MV'), item('mv_troubleshooting', 'MV Troubleshooting'),
    item('home_mv', '# of Pt. on Home MV'), item('mv_setup', 'MV Set-Up'), item('ventilator_circuit_change', '# of Ventilator Circuit Change'), item('closed_ett_trach_suctioning', 'Close ETT/Trach Suctioning'),
  ]),
  section('noninvasive_mv', 'Non-Invasive Mechanical Ventilation', [
    item('total_patients_niv', '# of Total Pt. on NIV'), item('niv_check', 'NIV Check'), item('hospital_niv', '# of Pt. on Hospital NIV'), item('niv_troubleshooting', 'NIV Troubleshooting'),
    item('home_niv', '# of Pt. on Home NIV'), item('niv_setup', 'NIV Set-Up'), item('overnight_niv', '# of Pt. on overnight NIV'), item('home_niv_troubleshooting', 'Home NIV Troubleshooting'),
  ]),
  section('tracheostomy', 'Tracheostomy Management', [
    item('patients_tracheostomy', '# of Pt. with Tracheostomy'), item('started_corking', '# of Pt. started on corking'), item('trach_hand_bag_suctioning', 'Tracheostomy Hand Bag & Suctioning'),
    item('ongoing_corking', '# of Pt. on going corking'), item('trach_tie_change', 'Tracheostomy tie Change'), item('corking_visits', 'Corking Visits'), item('trach_bank_update', 'Tracheostomy Bank Update'),
    item('decannulation', 'Decannulation'), item('trach_tube_change', 'Tracheostomy Tube Change'), item('post_decannulation_monitoring', 'Post Decanulation Monitoring'), item('inner_cannula_cleaning', 'Inner Cannula Cleaning'),
    item('tracheostomy_dislodge', '# of Tracheostomy Dislodge'), item('tracheostomy_weaning_assessment', 'Tracheostomy Weaning Assessment'), item('tracheostomy_reinsertion_rt', 'Reinsertion of Tracheostomy by RT'),
  ]),
  section('assignments_others', 'Assignments / others', [
    item('charting_censuses', 'Charting Censuses'), item('new_patient_introduction_sheet', 'Providing New Pt. introduction sheet'), item('bedside_setup', 'Bed side setup'), item('equipment_changes', 'Equipment Changes'),
    item('equipment_tracking_update', 'Equipment Tracking Update'), item('removing_machine_bedside', '# of Removing Machine /other devices from bedside'), item('code_blue_attended', '# of Code Blue Attended'), item('code_blue_minutes', 'CODE Blue', 'minutes'),
  ]),
  section('communications', 'Communications', [
    item('answering_bleeps', 'Answering Bleeps'), item('contacting_physician', 'Contacting Physician'), item('nursing_unavailability', 'Nursing Unavailability'),
  ]),
  section('equipment_supply', 'Equipment / Supply Consumption', [
    item('mdi_chamber_adult', 'MDI Chamber adult'), item('svn_adult', 'SVN adult'), item('mdi_chamber_pediatric', 'MDI Chamber pediatric'), item('svn_pediatric', 'SVN pediatric'),
    item('precursor_adult', 'Precursor adult'), item('resuscitation_bag_adult', 'Resuscitation Bag Adult'), item('precursor_pediatric', 'Precursor pediatric'), item('resuscitation_bag_pediatric', 'Resuscitation Bag Pediatric'),
    item('tracheostomy_tube', 'Tracheostomy tube'), item('abg_syringe', 'ABG Syringe'), item('is_supply', 'IS'), item('o2_devices', 'O2 Devices'),
    item('flutter_valve_acapella_supply', 'Flutter Valve /Acapella'), item('pep_nif_supply', 'PEP / NIF'),
  ]),
]);

const CC_SECTIONS = Object.freeze([
  section('invasive_mv', 'Invasive Mechanical Ventilation', [
    item('ventilated_patients', '# of Ventilated Patients'), item('starting_hfov', '# of Starting HFOV'), item('vent_check', '# of Vent Check'), item('hfov_setup', '# of HFOV Setup'),
    item('conventional_ventilator_setup', '# of Conventional Ventilator Setup / Initiation'), item('starting_aprv', '# of Starting APRV'), item('initiating_sbt', '# of Initiating SBT'),
    item('vent_troubleshooting', '# of Vent. Troubleshooting'), item('extubation_readiness_assessment', '# of Extubation readiness assessment'),
  ]),
  section('niv_hfnc', 'NIV / HFNC', [
    item('patients_niv', '# of Patients on NIV'), item('patients_hfnc', '# of Patients on HFNC'), item('niv_setup_initiation', '# of NIV Setup and Initiation'), item('hfnc_setup_initiation', '# of HFNC Setup and Initiation'),
    item('niv_mv_check', '# of NIV on MV Check'), item('hfnc_mv_vapotherm_check', '# of HFNC on MV/VapoTherm Check'), item('niv_mask_prongs_troubleshooting', '# of NIV Mask/ Nasal Prongs/Troubleshooting'),
    item('hfnc_prongs_vapotherm_troubleshooting', '# of HFNC Prongs/VapoTherm/Troubleshooting'),
  ]),
  section('airway_management', 'Airway Management', [
    item('patients_ett', '# of Patients with ETT'), item('trach_patients', '# of Trach. Patients'), item('intubation_assist', '# of Intubation Assist'), item('trach_tube_change', '# of Tracheostomy Tube Change'),
    item('reintubation_extubation_failure', '# of Re-intubation Assist (Extubation Failure)'), item('trach_care', '# of Trach Care(Tie Change/ Inner cannula cleaning)'), item('reintubation_ett_change', '# of Re-intubation Assist (ETT Change)'),
    item('corking_tracheostomy', '# of Corking Tracheostomy'), item('ett_adjust_retie_adults', '# of ETT Adjust./Re-Tie (Adults)'), item('decannulation', '# of Decannulation'),
    item('ett_adjust_retape_pediatrics_neonates', '# of ETT Adjust./Re-tape (Pediatrics / Noenates)'), item('npa_insertion', '# of NPA Insertion'), item('extubation', '# of Extubation'),
    item('patient_assessment', '# of Patient Assessment'), item('unplanned_extubation', '# of Unplanned Extubation'), item('new_admission_assessment', '# of New Admission Assessment'),
  ]),
  section('transport_procedures', 'Transport Procedures', [
    item('transport_vent_setup', '# of Transport Vent. Setup'), item('intra_unit_vent_transport_assist', '# of Intra-Unit Vent. Transport Assist'), item('or_transport', '# of OR Transport Procedure'),
    item('unit_unit_vent_transport_assist', '# of Unit-Unit Vent. Transport Assist'), item('cath_lab_transport', '# of Cath Lab Transport Procedure'), item('ct_angio_transport', '# of CT/CT Angio Transport Procedure'),
    item('mri_transport', '# of MRI Transport Procedure'), item('fluoroscopy_nuclear_transport', '# of Fluoroscopy/Nuclear Transport Procedure'),
  ]),
  section('code_procedures', 'Code and Procedures', [
    item('nrp', '# of NRP'), item('surfactant_administration', '# of Surfactant Administration'), item('code_blue_attended', '# of Code Blue Attended'), item('bedside_invasive_surgical_procedure', '# of Bedside Invasive/Surgical Procedure'),
    item('apnea_test', '# of Apnea Test Procedure'), item('bronchoscopy_assist', '# of Bronchoscopy Procedure Assist'), item('percutaneous_trach', '# of Perc. Trach. Procedure'), item('proning', '# of Proning Procedure'),
  ]),
  section('pht', 'Pulmonary Hygiene Therapy', [
    item('open_ett_trach_suctioning', '# of Open ETT or Trach Suctioning'), item('closed_ett_trach_suctioning', '# of Close ETT/Trach Suctioning'), item('nt_suctioning', '# of NT Suctioning'), item('pd_percussion', '# of PD/Percussion'),
    item('cough_assist_device', '# of Cough Assist Device Therapy'), item('vest_therapy', '# of Vest Therapy'), item('incentive_spirometry', '# of Incentive Spirometry'), item('flutter_acapella_pep', '# of Flutter Valve / Acapella / PEP Therapy'),
    item('ambulation', '# of Ambulation'), item('sputum_induction', '# of Sputum Induction'),
  ]),
  section('blood_gas', 'Blood Gas Sampling and Analysis', [
    item('abg_sampling_aline', '# of ABG Sampling from A-Line'), item('arterial_puncture', '# of Arterial Puncture'), item('blood_gas_analysis', '# of Blood Gas Analysis'), item('arterial_line_insertion', '# of Arterial line insertion'), item('cbg', '# of CBG'),
  ]),
  section('medication_delivery', 'Medication Delivery', [
    item('neb_administration', '# of NEB Administration'), item('nebulization_via_ventilator', '# of Nebulization via Ventilator'), item('mdi_administration', '# of MDI Administration'), item('mdi_education', '# of MDI Education'),
    item('dpi_administration', '# of DPI Administration'), item('dpi_education', '# of DPI Education'),
  ]),
  section('medical_gases', 'Medical Gases', [
    item('ino_setup', '# of iNO Setup'), item('cylinder_change', '# of Cylinder Change'), item('ino_troubleshooting', '# of iNO Machine Troubleshooting'), item('ino_check', '# of iNO Check'),
  ]),
  section('equipment_changes', 'Equipment Changes', [
    item('nebulizer_kit_change', '# of Nebulizer Kit Change'), item('aerochamber_cleaning', '# of AEROCHAMBER Cleaning'), item('aerosol_o2_setup_change', '# of Aerosol/O2 Setup Change'), item('resuscitation_bag_setup_change', '# of Resuscitation Bag Setup Change'),
    item('ventilator_circuit_change', '# of Ventilator Circuit Change'), item('vent_active_humidifier_switch', '# of Vent. Active Humidifier Switch'), item('equipment_tracking_update', '# of Equipment Tracking Update'),
    item('removing_ventilator_bedside', '# of Removing Ventilator/other devices from bedside'),
  ]),
  section('oxygen_therapy', 'Oxygen Therapy', [
    item('aerosol_setup', '# of Aerosol Setup'), item('oxygen_device_setup', '# of Oxygen Device Setup'), item('nonvented_oxygen_weaning', '# of Non-Vented Oxygen Weaning'), item('nonvented_patient_check', '# of Non-Vented Patient Check'),
  ]),
  section('lung_mechanics', 'Lung Mechanics Evaluation', [
    item('nif_measurement', '# of NIF Measurement'), item('peak_flow_meter_measurement', '# of Peak Flow Meter Measurement'), item('vital_capacity_measurement', '# of Vital Capacity Measurement'), item('one_flow_measurement', '# of One Flow Measurement'),
    item('extubation_readiness_assessment', '# of Extubation Readiness Assessment'),
  ]),
  section('documentation', 'Documentation', [item('patient_notes_updated', '# of Pts. Notes Updated')]),
  section('round_communication', 'Round and Communication', [
    item('patient_transfer_endorsement', '# of Patient Transfer Endorsement'), item('contacting_physician', '# of Contacting Physician'), item('physician_round_attended', "# of Patient's-Physician Round Attended"),
    item('multidisciplinary_round_attended', "# of Patient's-Physician Multidisciplinary Round Attended"), item('answering_bleeps', '# of Answering Bleeps'), item('rta_communication', '# of RTA communication'),
    item('report_received_supervisor_head', '# of Report Received from Unit Supervisor/Head'),
  ]),
  section('others', 'Others', [
    item('etco2_check', '# of ETCO2 Check'), item('full_ventilator_calibration', '# of Full ventilator calibration'), item('heliox_started', '# of Heliox started'), item('starting_nava', '# of Starting NAVA'),
  ]),
]);

const COMMON_EDUCATION_ITEMS = Object.freeze([
  item('spot_check_with_educator', 'Spot check with educator'),
  item('evaluation_with_educator', 'Evaluation with educator'),
  item('meeting_with_educator', 'Meeting with educator'),
]);

const TEMPLATES = Object.freeze({
  ambulatory: Object.freeze({ area: 'ambulatory', sourceForm: 'OPD - Statistics & Daily Evaluation', displayLabel: 'Ambulatory', sections: AMBULATORY_SECTIONS }),
  gc: Object.freeze({ area: 'gc', sourceForm: 'GC - Statistics & Daily Evaluation', displayLabel: 'General Care', sections: GC_SECTIONS }),
  cc: Object.freeze({ area: 'cc', sourceForm: 'CC - Statistics & Daily Evaluation', displayLabel: 'Critical Care', sections: CC_SECTIONS }),
});

function normalizeDailyClinicalArea(value) {
  const text = String(value == null ? '' : value).trim().toLowerCase().replace(/[ _-]+/g, ' ');
  if (text === 'ambulatory' || text === 'ambulatory clinic') return 'ambulatory';
  if (text === 'gc' || text === 'general care' || text === 'generalcare') return 'gc';
  if (text === 'cc' || text === 'critical care' || text === 'criticalcare' || text === 'er') return 'cc';
  return '';
}

function getDailyClinicalTemplate(area, trackId = '') {
  const normalized = normalizeDailyClinicalArea(area);
  const base = TEMPLATES[normalized] || null;
  if (!base) return null;
  if (normalized !== 'ambulatory') return base;
  const track = getAmbulatoryTrack(trackId);
  if (!track) return base;
  return Object.freeze({ ...base, displayLabel: track.label, sections: Object.freeze(ambulatorySectionsForTrack(track.id)), track });
}
function allTemplateItems(area, trackId = '') {
  const template = getDailyClinicalTemplate(area, trackId);
  return template ? template.sections.flatMap((entry) => entry.items) : [];
}
function templateItemIds(area, trackId = '') { return allTemplateItems(area, trackId).map((entry) => entry.id); }
function isPerformanceRating(value) { return PERFORMANCE_RATINGS.includes(String(value || '').trim().toLowerCase()); }
function ratingPoint(value) { const key = String(value || '').trim().toLowerCase(); return Number(RATING_POINTS[key] || 0); }

function dailyClinicalTraineeKey(directoryId) {
  const raw = String(directoryId || '').trim();
  if (!raw) return '';
  return `t_${sha256Hex(raw).slice(0, 40)}`;
}

function dailyClinicalProgressRecordId(directoryId, dateKey) {
  const raw = `${String(directoryId || '').trim()}|${String(dateKey || '').trim()}`;
  return `dcp_${sha256Hex(raw).slice(0, 40)}`;
}

const SUBMITTED_STATUSES = new Set(['pending_trainer', 'returned_to_trainer', 'pending_educator', 'finalized']);

function isDailyClinicalSubmittedStatus(value) {
  return SUBMITTED_STATUSES.has(String(value || '').trim().toLowerCase());
}

module.exports = {
  TEMPLATE_VERSION,
  MIN_NOTE_CHARACTERS,
  MAX_NOTE_CHARACTERS,
  ELIGIBLE_AREAS,
  PERFORMANCE_RATINGS,
  RATING_POINTS,
  RATING_LABELS,
  RATING_DESCRIPTIONS,
  EVALUATION_DOMAINS,
  COMMON_EDUCATION_ITEMS,
  TEMPLATES,
  AMBULATORY_TRACKS,
  normalizeDailyClinicalCode,
  normalizeDailyClinicalArea,
  resolveAmbulatoryTrack,
  getAmbulatoryTrack,
  ambulatorySectionsForTrack,
  getDailyClinicalTemplate,
  allTemplateItems,
  templateItemIds,
  isPerformanceRating,
  ratingPoint,
  isDailyClinicalSubmittedStatus,
  dailyClinicalTraineeKey,
  dailyClinicalProgressRecordId,
};
