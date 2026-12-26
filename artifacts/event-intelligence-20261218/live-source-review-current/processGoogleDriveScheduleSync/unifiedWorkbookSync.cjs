'use strict';

const {createHash} = require('node:crypto');
const {GOOGLE,policy}=require('./providerPolicy.cjs');
const {TYPES,SCHEDULE,TIME_ZONE,synchronize} = require('./workbookFreshness.cjs');

// This service is composed with the server-only provider ports. Existing
// authorization, B137 parsing, reader safety and the transactional writer
// remain prerequisites of the composition.
function createUnifiedWorkbookSync({
  ports, classifyOneDriveFile, getOfficialScope, getControl, requireManualAuthority,
  validateManualWorkbook, acceptManualReceipt, getStatus,
}) {
  async function scopeFor(type) {
    if (!TYPES.includes(type)) throw Error('UNSUPPORTED_WORKBOOK_TYPE');
    const scope = await getOfficialScope(type);
    if (scope?.type !== type) throw Error('OFFICIAL_SCOPE_REQUIRED');
    return scope;
  }

  async function coordinated(type,expectedScope) {
    const control = await getControl();
    if (!control.unifiedEnabled || control.oneDriveIndependent || control.googleDriveIndependent) {
      return {status:'execution_gate_closed',type};
    }
    const scope = await scopeFor(type);
    if(expectedScope&&(scope.type!==expectedScope.type||scope.year!==expectedScope.year||scope.period!==expectedScope.period))return {status:'official_scope_changed',type};
    return {...await synchronize(scope,ports),type};
  }

  async function scheduled() {
    const control = await getControl();
    if (!control.unifiedEnabled || !control.automatic) return {status:'disabled'};
    if (control.oneDriveIndependent || control.googleDriveIndependent) {
      return {status:'competing_automatic_execution',results:[]};
    }
    const results = [];
    for (const type of TYPES) {
      try {
        const result=await coordinated(type);
        results.push(result);
        if(result.status==='commit_pending'||result.status==='execution_gate_closed')break;
      } catch(error) {
        const code=String(error?.message||'');
        results.push({type,status:'failed',code:/^(FRESHNESS_|IMPORT_|WORKBOOK_|OFFICIAL_|COMPATIBLE_|PROVIDER_)[A-Z0-9_]+$/.test(code)
          ?code:'COORDINATED_IMPORT_FAILED'});
      }
    }
    return {status:'checked',results};
  }

  async function manualUpload(actor, upload) {
    await requireManualAuthority(actor);
    if (!upload?.id || !Buffer.isBuffer(upload.bytes) || !upload.bytes.length) throw Error('MANUAL_UPLOAD_INVALID');
    const classification = classifyOneDriveFile({fileName:upload.fileName,rosterTypeHint:upload.rosterTypeHint});
    const scope = await scopeFor(classification.rosterType);
    const control = await getControl();
    const draining = control.mode === 'draining';
    // Existing manual receipts remain eligible for reconciliation; new manual
    // uploads must go through the approved web channel in Google-only mode.
    if(policy(control.providerPolicy)===GOOGLE) return {status:draining?'execution_gate_closed':'use_upload_portal',type:scope.type};
    if (!draining && (!control.unifiedEnabled || control.oneDriveIndependent || control.googleDriveIndependent)) {
      return {status:'execution_gate_closed',type:scope.type};
    }
    const evidence = await validateManualWorkbook(scope,upload.bytes,classification);
    if (!evidence?.valid || evidence.type !== scope.type || evidence.period !== scope.period || evidence.year !== scope.year) {
      return {status:'latest_invalid',type:scope.type};
    }
    // The receipt port persists an authorized upload and its server acceptance
    // timestamp under a stable request ID. Retrying that ID reuses the receipt.
    const receipt = await acceptManualReceipt({scope,actor,id:upload.id,bytes:upload.bytes,
      fileName:classification.fileName,sha256:createHash('sha256').update(upload.bytes).digest('hex'),
      contentHash:evidence.contentHash});
    if (receipt.status !== 'accepted') return {status:'manual_acceptance_unconfirmed',type:scope.type};
    return draining ? {status:'accepted_for_transition',type:scope.type} : coordinated(scope.type);
  }

  return Object.freeze({scheduled,manualUpload,coordinated,status:getStatus,schedule:SCHEDULE,timeZone:TIME_ZONE});
}

module.exports={createUnifiedWorkbookSync};
