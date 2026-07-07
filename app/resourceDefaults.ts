export type ResourceTableConfig = {
  title: string;
  subtitle: string;
  documentId: string;
  rows: string[][];
};

export const RCA_DIRECTORY_RESOURCE: ResourceTableConfig = {
  documentId: 'rcaDirectory',
  title: 'RCA Directory',
  subtitle: 'Respiratory Care Administration phones directory',
  rows: [
    ['Contact Person', 'Extension No.', 'Pager & iPhone No.', 'Contact Person', 'Extension No.', 'Pager & iPhone No.'],
    ['Director, Respiratory Care Administration', '9206', '', 'Respiratory General Care Department', '', ''],
    ['First On-Call iPhone Mobile - +966539418023', '', '', 'Chairperson, Resp. General Care Dept.', '28550', ''],
    ['Respiratory Critical Care Department', '', '', 'Head, Adult Resp. Gen. Care Section', '28562', ''],
    ['Chairperson, Resp. Critical Care Department', '28529', '', 'Head, Pediatric Resp. Gen. Care Section', '28561', ''],
    ['Head, Adult Resp. Critical Care Section', '28518', '', 'RT Supervisors Office', '28554', ''],
    ['Head, Cardiac Resp. Critical Care Section', '28518', '', 'General Care Reporting Room', '28551-52-53', ''],
    ['Head, Ped & Neo Resp. Critical Care Section', '28511', '', 'General Care Shift Supervisor (iPhone)', '966539418024', ''],
    ['GICU RT Supervisor Office', '28515', '5337', 'MH+WSH Supervisor (business hours)', '', '966539417707'],
    ['GICU RT Supervisor Office', '28516', '', 'CSH+RH Supervisor (business hours)', '', '966539417433'],
    ['NCCU (New PICU) RT Supervisor Office', '28517', '7730', 'D/N1 (CSH 2nd floor) Primary', '', '6701'],
    ['New ICU Supervisor Office', '28518', '5745', 'D/N2 (CSH 3rd floor) Primary', '', '6702'],
    ['CARDIAC RT Supervisor Office', '28521', '3231', 'D/N3 (CSH 3rd floor)', '', '6703'],
    ['PCVICU RT Supervisor Office', '28522', '5422', 'D/N4 (CSH 3rd floor)', '', '6704'],
    ['NICU RT Supervisor Office', '28527', '8970', 'D/N5 (CSH 3rd floor)', '', '6705'],
    ['PICU RT Supervisor Office', '28531', '7730', 'D/N6 (CSH 3rd floor)', '', '6706'],
    ['Critical Care Adult Shift Supervisor (iPhone)', '', '966539418025', 'D/N7 (CSH 4th floor) Primary', '', '6707'],
    ['Critical Care Pediatric Shift Supervisor (iPhone)', '', '966539417255', 'D/N8 (CSH 4th floor)', '', '6708'],
    ['PCVICU RT', '28533', '7157', 'D/N9 (CSH 4th floor)', '', '6709'],
    ['CCU RT', '28523', '3123', 'D/N10 (CSH PICU HDU)', '', '6710'],
    ['CVICU RT', '28523', '3124', 'D/N11 (MH 2nd floor) Primary', '', '6711'],
    ['NICU RT', '28526', '3128', 'D/N12 (MH 2nd floor)', '', '6712'],
    ['NICU RT NRP', '', '6579', 'D/N13 (MH 3rd floor) Primary', '', '6713'],
    ['PICU RT', '28532', '3127', 'D/N14 (MH 3rd floor)', '', '6714'],
    ['GICU RT', '', '3122', 'D/N15 (MH 3rd floor)', '', '6715'],
    ['New ICU RT', '28515', '4213', 'D/N16 (MH 3rd floor)', '', '6716'],
    ['NCCU (New PICU) RT', '', '2664', 'D/N17 (MH 4th floor) Primary', '', '6717'],
    ['ICU-D', '28515', '', 'D/N18 (MH 4th floor)', '', '6718'],
    ['Respiratory Ambulatory Care Department', '', '', 'D/N19 (MH 4th floor)', '', '6719'],
    ['Chairperson, Resp. Ambulatory Care Dept.', '28591', '', 'D/N20 (MH 4th floor)', '', '6720'],
    ['Respiratory Care Laboratory Section', '', '', 'D/N21 (RH All) Primary', '', '6721'],
    ['Supervisor Respiratory Lab', '28593', '', 'D/N22 (RH All)', '', '6722'],
    ['Pulmonary Rehab Room', '28594', '', 'D/N23 (WSH All) Primary', '', '6723'],
    ['Adult Respiratory Lab Room', '28584', '', 'D/N24 (WSH All)', '', '6724'],
    ['Respiratory Lab Reception', '28585/28586', '', 'D/N25 CCRT - Adult (MH+WSH)', '', '61-7743'],
    ['Respiratory Lab suite OPD 7th floor Adult', '28581', '', 'D/N25 CCRT - Adult (RH)', '', '61-7030'],
    ['Respiratory Lab suite OPD 5th floor Pedia', '28579', '', 'D/N28 CCRT - Pedia', '', '61-7801'],
    ['Respiratory Care Emergency Section', '', '', 'Respiratory Technical Services Section', '', ''],
    ['Head, Respiratory Care Emergency Section', '28590', '', 'Head of Technical Support Services', '28580', ''],
    ['Emergency Room Day Supervisor (iPhone)', '', '966539417241', 'Supervisor of Operation', '28520', ''],
    ['Adult E.R.', '', '3266/8484', 'Respiratory Care Assistant', '28509', '3129'],
    ['Pediatric E.R.', '', '2744', 'Main Hospital/GC Wards', '', '5231'],
    ['Respiratory Clinical Education Section', '', '', 'Women / Adult-Ped.E.R.', '', '5234'],
    ['Head, Respiratory Clinical Education Section', '28572', '', 'Children / Rehab Hospital', '', '3120'],
    ['Head, Respiratory Clinical Quality', '28505', '', 'Other Services', '', ''],
    ['Supervisor, Resp. Clinical Coordination', '28571', '', 'Home Care RT On-Call', '61-7822', ''],
    ['Supervisor, Resp. Professional Development', '28574', '', 'Sleep Lab Reception', '28598-95', ''],
    ['Educators', '28570', '', 'Respiratory Care Administration Support', '', ''],
    ['', '28573', '', 'Admin Support', '28501/28502/28503/28504', ''],
    ['', '28575', '', '', '', ''],
    ['', '28576', '', '', '', ''],
  ],
};

export const LEAVE_COMMUNICATION_RESOURCE: ResourceTableConfig = {
  documentId: 'leaveCommunication',
  title: 'Leave Communication',
  subtitle: 'Task responsibilities during and after working hours',
  rows: [
    ['Concern', 'Time', 'Staff Action'],
    ['Area Clinical Concern', 'During working hours', 'Area Supervisor - Area Head'],
    ['Area Clinical Concern', 'After working hours', 'Shift Supervisor'],
    ['Administrative Concern', 'During working hours', 'Contact Line Manager'],
    ['Administrative Concern', 'After working hours', 'Contact On call'],
    ['Emergency Leave', 'During working hours', 'Contact Head of Technical Services'],
    ['Emergency Leave', 'After working hours', 'Contact On Duty shift supervisor'],
    ['Sick Leave', 'During working hours', 'Contact On Duty shift supervisor'],
    ['Sick Leave', 'After working hours', 'Contact On Duty shift supervisor'],
    ['Exchange of Duty', 'During working hours', 'Through RCA SharePoint Site'],
    ['Exchange of Duty', 'After working hours', 'Contact On call if the exchange is for the upcoming shift, weekend, or holiday'],
    ['Death leave', 'During working hours', 'Contact Head of Technical Services'],
    ['Death leave', 'After working hours', 'Contact On Duty shift supervisor'],
  ],
};

export const ABOUT_RESOURCE: ResourceTableConfig = {
  documentId: 'about',
  title: 'About',
  subtitle: 'App information and support contact',
  rows: [
    ['Item', 'Details', 'Action'],
    ['Made by', 'Simple Productivity', ''],
    ['Contact', 'simprodcs@gmail.com', 'email'],
  ],
};

export function getDefaultResource(documentId: string): ResourceTableConfig {
  if (documentId === LEAVE_COMMUNICATION_RESOURCE.documentId) return LEAVE_COMMUNICATION_RESOURCE;
  if (documentId === ABOUT_RESOURCE.documentId) return ABOUT_RESOURCE;
  return RCA_DIRECTORY_RESOURCE;
}
