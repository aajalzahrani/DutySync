'use strict';
const {build}=require('./receiptRawAdapter.cjs');
const {precheckReceiptEvent}=require('./portalReceiptSync.cjs');
const handler=build({precheck:require('./protectedReceiptPrecheck.cjs').combine(precheckReceiptEvent),handle:event=>require('./index.js').__b138ReceiptBusinessHandler(event),log:m=>console.log(m)});
exports.processGoogleDrivePortalReceiptB138=async function(data,context){return handler(data,context);};
