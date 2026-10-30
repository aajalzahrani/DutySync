'use strict';
// Reconstruct only the four reviewed cleanup edits. The original audited SHA
// remains the authority; any other byte change must still fail its caller.
module.exports=function originalEducationSource(bytes){
  let source=bytes.toString('utf8');
  const edits=[
    ['  attendanceStatusIsResolved,\n  deterministicOperationId,','  attendanceStatusIsResolved,\n  completionBlockers,\n  deterministicOperationId,'],
    ["const {\n  attendancePolicyWindowState,","const {\n  EDUCATIONAL_ACTIVITY_SCHEMA_VERSION,\n  attendancePolicyWindowState,"],
    ['    const response = { ...result };\n    delete response.reminders;','    const { reminders: ignoredReminders, ...response } = result;'],
    ['    const cancellationRecipients = await notificationRecipients({','    const activity = { ref: activityRef, id: activityId, data: claim.activityData };\n    const cancellationRecipients = await notificationRecipients({'],
  ];
  for(const [after,before]of edits){if(source.split(after).length!==2)throw Error('Missing or ambiguous reviewed Education cleanup boundary');source=source.replace(after,before);}
  return Buffer.from(source,'utf8');
};
