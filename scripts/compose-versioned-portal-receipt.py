import hashlib
import pathlib
import shutil
import sys
import zipfile

archive, overlay, target = map(pathlib.Path, sys.argv[1:])
expected = "578d66294bf29290db35575d6100fa6135fbc4385b09dea27516aa22e9da5e51"
if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
    raise ValueError("The Gen1 version 10 serving source has changed")
target.mkdir()
with zipfile.ZipFile(archive) as source:
    for member in source.infolist():
        name = pathlib.PurePosixPath(member.filename)
        if name.is_absolute() or ".." in name.parts or ":" in member.filename or "\\" in member.filename:
            raise ValueError("Unexpected source archive path")
    source.extractall(target)

versioned = target / "versioned-b138"
shutil.copytree(overlay / "versioned-b138", versioned)
shutil.copyfile(
    pathlib.Path(__file__).resolve().parent.parent / "functions/scheduleVersionedPortalReceipt.cjs",
    versioned / "scheduleVersionedPortalReceipt.cjs",
)

binding = (overlay / "legacyProtectedBindings.cjs").read_text(encoding="utf-8")
begin = " const loadRuntime=state=>"
end = "\n return bindVersionedGoogleRoute("
start = binding.index(begin)
load_runtime = binding[start:binding.index(end, start)]
receiver = target / "protectedReceiptDispatch.cjs"
existing = receiver.read_text(encoding="utf-8")
legacy_export = "module.exports={dispatch};"
if existing.count(legacy_export) != 1:
    raise ValueError("Unexpected Gen1 receipt dispatch source")
wrapper = """function versionedDispatch({event,db,admin,classify,legacy,provider,recovery}){
 const xlsx=require('xlsx');
 const {acquireOneDriveImportLease,releaseOneDriveImportLease}=require('./protected-google/rosterImportLease');
""" + load_runtime + """
 return require('./versioned-b138/scheduleVersionedPortalReceipt.cjs').bindVersionedPortalReceipt({
  db, legacy: input=>dispatch({event:input,db,legacy,provider,recovery}),
  syncVerified:require('./portalReceiptSync.cjs').createPortalReceiptSync({db,loadRuntime}),
  recovery:()=>require('./versioned-b138/legacyPortalRecovery.cjs').bind({db,admin}),
  qualifyRelease:require('./versioned-b138/googleOnlyPortalChannel.cjs').readQualifiedRelease,
  scopeKey:require('./versioned-b138/versionedFreshnessFence.cjs').scopeKey,
 })(event);
}
module.exports={dispatch:versionedDispatch};
"""
receiver.write_text(existing.replace(legacy_export, wrapper), encoding="utf-8", newline="\n")
entry = target / "index.js"
index = entry.read_text(encoding="utf-8")
old = "protectedReceiptDispatch.cjs').dispatch({event,db,admin,legacy:"
if index.count(old) != 1:
    raise ValueError("Unexpected raw Gen1 handler binding")
entry.write_text(index.replace(old, "protectedReceiptDispatch.cjs').dispatch({event,db,admin,classify:classifyOneDriveFile,legacy:"),
                 encoding="utf-8", newline="\n")


def exact_replace(file, old, new):
    text = file.read_text(encoding="utf-8")
    if text.count(old) != 1:
        raise ValueError("Unexpected Gen1 source: " + file.name)
    file.write_text(text.replace(old, new), encoding="utf-8", newline="\n")


adapter = target / "receiptRawAdapter.cjs"
precheck = target / "protectedReceiptPrecheck.cjs"
coordinator = versioned / "unifiedWorkbookSync.cjs"
exact_replace(adapter, "'sha256','acceptanceOrder','canonicalReleaseId'", "'sha256','acceptanceOrder','recoveryAttempt','canonicalReleaseId'")
exact_replace(precheck, "a.status==='ACCEPTED_PRIVATE'&&b?.status!=='ACCEPTED_PRIVATE'",
              "a.status==='ACCEPTED_PRIVATE'&&(b?.status!=='ACCEPTED_PRIVATE'||(Number.isSafeInteger(a.recoveryAttempt)&&a.recoveryAttempt>(b.recoveryAttempt??0)))")
exact_replace(coordinator, "async function coordinated(type)", "async function coordinated(type,expectedScope)")
exact_replace(coordinator, "    return {...await synchronize(scope,ports),type};",
              """    if(expectedScope&&(scope.type!==expectedScope.type||scope.year!==expectedScope.year||scope.period!==expectedScope.period)){
      return {status:'official_scope_changed',type};
    }
    return {...await synchronize(scope,ports),type};""")
for modified in (receiver, entry, adapter, precheck, coordinator):
    print(modified.name, hashlib.sha256(modified.read_bytes()).hexdigest())
