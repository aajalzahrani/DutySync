'use strict';
const types=new Set(['cc','gc','ambulatory','admin','staff_data','personnel_file']);
function checkSlotName({fileName,type,classifyName}){
 if(!types.has(type))return{status:'WORKBOOK_SLOT_REQUIRED'};
 if(typeof fileName!=='string'||fileName!==fileName.trim()||fileName.length>240||!(/\.xlsx$/i.test(fileName))||fileName.startsWith('~$')||/[\x00-\x1f\x7f/\\]/.test(fileName)||/^(?:\.|DutySync-B138-)/i.test(fileName))return{status:'WORKBOOK_INVALID'};
 let decoded=fileName;try{decoded=decodeURIComponent(fileName)}catch(_){}
 if(/[\x00-\x1f\x7f/\\]/.test(decoded)||decoded.startsWith('~$'))return{status:'WORKBOOK_INVALID'};
 const match=classifyName({fileName});
 if(match?.confidence!=='filename'||!types.has(match.rosterType))return{status:'WORKBOOK_NAME_UNRECOGNIZED'};
 if(match.rosterType!==type)return{status:'WORKBOOK_TYPE_MISMATCH',detectedType:match.rosterType};
 return{status:'WORKBOOK_NAME_VERIFIED',type};
}
module.exports={checkSlotName};
