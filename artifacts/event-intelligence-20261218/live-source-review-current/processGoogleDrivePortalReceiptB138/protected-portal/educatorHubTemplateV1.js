'use strict';

const DOMAIN_ITEMS = Object.freeze({
  general: [
    'general.activeSelfDirection', 'general.orrAndUnitRules', 'general.hospitalWorkflowTimeStandards',
    'general.professionalCommunication', 'general.professionalMannerism', 'general.teamCollaboration',
    'general.evaluationResponsiveness', 'general.infectionControl', 'general.fullAssignmentResponsibility',
    'general.physicianInteraction',
  ],
  bedsideCheck: ['bedsideCheck.chartReview', 'bedsideCheck.headToToeAssessment'],
  bloodGas: [
    'bloodGas.abgDirectPuncture', 'bloodGas.cbgDirectPuncture', 'bloodGas.abgArterialLine',
    'bloodGas.arterialLineInsertion', 'bloodGas.vbgCbgAnalysis', 'bloodGas.respiratoryLabsAbg',
  ],
  labsAndCxr: ['labsAndCxr.labsSputum', 'labsAndCxr.systematicCxr', 'labsAndCxr.advancedCxr'],
  oxygenTherapyAndPht: [
    'oxygenTherapyAndPht.oxygenTherapy', 'oxygenTherapyAndPht.highLowFlow', 'oxygenTherapyAndPht.hfnc',
    'oxygenTherapyAndPht.aerosolHumidity', 'oxygenTherapyAndPht.inhalerTechniques', 'oxygenTherapyAndPht.pulmonaryHygiene',
  ],
  airwayAndVentilation: [
    'airwayAndVentilation.airwayAssessment', 'airwayAndVentilation.initialVentSettings', 'airwayAndVentilation.opaNpa',
    'airwayAndVentilation.suctioning', 'airwayAndVentilation.resuscitationEquipment', 'airwayAndVentilation.intubationAssistance',
    'airwayAndVentilation.weaningCriteria', 'airwayAndVentilation.extubation', 'airwayAndVentilation.basicVentModes',
    'airwayAndVentilation.advancedVentModes', 'airwayAndVentilation.respiratoryMechanics',
    'airwayAndVentilation.restrictiveObstructiveTracking', 'airwayAndVentilation.apneaTesting', 'airwayAndVentilation.tracheostomy',
  ],
  procedures: ['procedures.ctMriTransport', 'procedures.codeBlue', 'procedures.transportVentilator', 'procedures.proning'],
  diseases: ['diseases.respiratoryPathophysiology', 'diseases.nonRespiratoryPathophysiology'],
  medications: [
    'medications.surfactant', 'medications.inoSystem', 'medications.bronchodilators', 'medications.mucolytics',
    'medications.pulmonaryVasodilators', 'medications.antiInfectives', 'medications.sedatives', 'medications.analgesicsOpioids',
    'medications.nmbas', 'medications.vasopressors', 'medications.cardiovascularSupport', 'medications.fluidBalance',
  ],
  other: ['other.hfov', 'other.capnography', 'other.ecmoVentilation'],
});

const ITEM_TO_DOMAIN = new Map();
Object.entries(DOMAIN_ITEMS).forEach(([domainId, itemIds]) => itemIds.forEach((itemId) => ITEM_TO_DOMAIN.set(itemId, domainId)));
const ALL_ITEM_IDS = Object.freeze(Array.from(ITEM_TO_DOMAIN.keys()));
const ALL_ITEM_ID_SET = new Set(ALL_ITEM_IDS);

module.exports = {
  TEMPLATE_VERSION: 1,
  DOMAIN_ITEMS,
  ITEM_TO_DOMAIN,
  ALL_ITEM_IDS,
  ALL_ITEM_ID_SET,
};
