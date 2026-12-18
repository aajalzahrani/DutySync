exec(open(r'C:\projects\DutySync\artifacts\consumption-attendance-20261217\diagnose-404.py').read().split("f='resource.type")[0])
from collections import Counter
import datetime
f='resource.type="cloud_run_revision" AND resource.labels.service_name="traineeattendanceapi" AND httpRequest.status=404 AND timestamp>="2026-12-16T10:45:00Z"'
r=query(f); es=r.get('entries',[]); counts=Counter(e.get('resource',{}).get('labels',{}).get('revision_name') for e in es)
result={'retrievedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'filter':f,'entryCount':len(es),'truncated':bool(r.get('nextPageToken')),'byRevision':dict(counts),'first':es[0].get('timestamp') if es else None,'last':es[-1].get('timestamp') if es else None,'interpretation':'Historical presence does not prove cause or equivalence of the two target requests. Log retrieval is metadata-only; no payload/error response available.'}
(D/'404-history-metadata.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
