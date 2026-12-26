'use strict';
// Staged operational adapter. Reads EVERY source inside the provided Firestore
// transaction when invoked from the Event save guard. UNKNOWN is not OFF.
const {
  readCertifiedEffectiveDuty, verifyV2Attestation, canonicalEmployeeId,
} = require('./newEventRosterEvidenceV2');
const {
  loadActiveEventsForDates, loadConfirmedBookingLeaveEvents, buildEmployeeSlotState,
} = require('./shiftEventMutation');
const { readSchedulePin } = require('./scheduleOperationGuard.cjs');
const VALID_AREAS = new Set(['cc', 'gc', 'admin', 'ambulatory']);
function unknown(reason) { return { status:'UNKNOWN',complete:false,fresh:false,reason }; }
function clean(v) {return String(v ?? '').trim();}
function validDate(s) {return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s+'T12:00:00Z')) && new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;}
function createNewEventEffectiveDutyAdapter({db,canonicalId=canonicalEmployeeId,now=Date.now}) {
  if(!db||typeof canonicalId!=='function') throw Error('trusted_duty_dependencies_required');
  return async function readEffectiveDuty({transaction,identityKey,employeeId,form,manifest}={}) {
    if(!transaction||typeof transaction.get!=='function'||!form || !validDate(form.date)
        ||!VALID_AREAS.has(form.area)||!['day','night'].includes(form.shift)
        ||!clean(identityKey)||clean(identityKey).includes('/')||!canonicalId(employeeId)) return unknown('invalid_slot');
    if(!manifest||manifest.status!=='ready'||manifest.complete!==true||!clean(manifest.sourceRevisionId)
        ||!/^[a-f0-9]{64}$/i.test(clean(manifest.sealDigest))||!clean(manifest.sourceVersion)) return unknown('source_manifest_missing');
    const date=form.date,area=form.area,rosterId=`${date}_${area}`,employee=canonicalId(employeeId);
    try {
      // Protected revision is consulted on every search/save, not just at index build.
      const sourceRef=db.collection('newEventSearchSourceRevisions').doc(manifest.sourceRevisionId);
      const stateRef=db.collection('newEventSearchSourceState').doc('event_global');
      const revisionSnap=await transaction.get(sourceRef);
      const stateSnap=await transaction.get(stateRef);
      const revision=revisionSnap.exists?revisionSnap.data():null;
      const state=stateSnap.exists?stateSnap.data():null;
      if(!revision||revision.certified!==true||revision.sealDigest!==manifest.sealDigest
          ||revision.sourceVersion!==manifest.sourceVersion||state?.status!=='ready'
          ||state?.revisionId!==manifest.sourceRevisionId||state?.sealDigest!==manifest.sealDigest
          ||!Array.isArray(revision.coveredSlots)||!revision.coveredSlots.includes(rosterId)
          ||!Number.isSafeInteger(revision.validUntilMs)||revision.validUntilMs<=now()) return unknown('source_revision_stale');
      const pin = await readSchedulePin(db, transaction, ['roster']);
      let root = '';
      if (pin.mode === 'versioned') {
        const head = (await transaction.get(db.collection('scheduleImportManifests').doc('current'))).data();
        const hash = head?.workbooks?.[area]?.workbookHash;
        if (!/^[a-f0-9]{64}$/.test(hash || '') || hash !== revision.rosterWorkbookHashes?.[area]) {
          return unknown('roster_generation_not_certified');
        }
        root = 'scheduleDatasets/' + pin.versions.roster + '/';
      }
      const [rosterSnap,proofSnap]=await Promise.all([
        transaction.get(db.collection(root + 'rosterDailyCoverage').doc(rosterId)),
        transaction.get(db.collection(root + 'manpowerRosterAttestations').doc(rosterId)),
      ]);
      const roster=rosterSnap.exists?rosterSnap.data():null;
      const proof=proofSnap.exists?proofSnap.data():null;
      if(!verifyV2Attestation(roster,proof,{date,area})) return unknown('roster_not_certified');
      const expectedImportId=revision.rosterImportIds?.[area];
      if(!expectedImportId||roster.importId!==expectedImportId||proof.importId!==expectedImportId) return unknown('roster_revision_mismatch');
      return await readCertifiedEffectiveDuty({roster,proof,
        selection:{identityKey,employeeId:employee},form,
        reconcileEffective:async ({base,selection,form:slot,rosterImportId})=>{
          // Existing Event business logic is reused; do not reimplement status,
          // code change, Booking status or affected-date rules in a new dialect.
          const events=await loadActiveEventsForDates(transaction,db,[slot.date],canonicalId);
          const bookings=await loadConfirmedBookingLeaveEvents(transaction,db,[slot.date],canonicalId);
          const state=buildEmployeeSlotState([...events,...bookings],employee,slot.date,slot.shift,
            base.verified?{code:base.shiftCode,group:slot.area,shift:slot.shift}:null);
          if(state.hasConflict) return null;
          // A roster listing without the person is NOT OFF. A trusted leave may
          // override a verified ON base; an unverified base stays UNKNOWN.
          if(base.verified!==true) return null;
          const sameArea=state.effectiveReservedGroup===slot.area;
          const status=state.removeEvent||!state.effectiveReservedCode||!sameArea?'OFF_DUTY':'ON_DUTY';
          return {certified:true,reconciledEvents:true,reconciledBookings:true,
            rosterImportId,identityKey:selection.identityKey,date:slot.date,shift:slot.shift,
            area:slot.area,status,code:status==='ON_DUTY'?state.effectiveReservedCode:''};
        },
      });
    } catch(_) { return unknown('operational_query_unavailable'); }
  };
}
module.exports={createNewEventEffectiveDutyAdapter};
