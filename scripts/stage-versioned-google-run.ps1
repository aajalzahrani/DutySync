param([Parameter(Mandatory)][string]$Manifest, [Parameter(Mandatory)][guid]$BuildId,
      [Parameter(Mandatory)][string]$EvidenceDirectory,
      [ValidateSet('Google','Swap','Shared','Closure')][string]$RouteGroup = 'Google', [string]$Service)
$ErrorActionPreference = 'Stop'
$project = 'staff-request-app'
$region = 'us-central1'
$candidate = Get-Content -LiteralPath $Manifest -Raw | ConvertFrom-Json -AsHashtable
$allowed = if ($RouteGroup -eq 'Shared') { @('validateactingsupervisoraccess','loadstatsreminder0400','loadstatsreminder0645','loadstatsreminder1600','loadstatsreminder1845','mutateloadstatsshift','issuemanpowerneededat1300','submitmanpowerneededresponse','readeducation9dcoverage','educatorsummativeapi','mutateshifteventoperational','searchneweventemployees') }
           elseif ($RouteGroup -eq 'Closure') { @('readdashboardeventcoverage','personnelfilecontrolapi','mutateemployeedirectory') }
           elseif ($RouteGroup -eq 'Swap') { @('createswaprequest','respondtoswap','finalizeswapdecision') }
           else { @('googledriveschedulesyncapi','processgoogledriveschedulesync') }
if (($RouteGroup -notin @('Shared','Closure') -and $candidate.id -notmatch '^[a-f0-9]{12}$') -or $candidate.routes.Count -ne $allowed.Count -or
    (@($candidate.routes.service | Sort-Object -Unique)).Count -ne $allowed.Count) { throw 'Unexpected candidate manifest' }

function Read-GcloudJson([string[]]$Arguments) {
  $raw = & gcloud @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Cloud read failed for $($Arguments[0..2] -join ' ')" }
  return $raw | ConvertFrom-Json -AsHashtable
}
function Read-Service($name) { Read-GcloudJson @('run','services','describe',$name,"--project=$project","--region=$region",'--format=json') }
function Read-Revision($name) { Read-GcloudJson @('run','revisions','describe',$name,"--project=$project","--region=$region",'--format=json') }
function Get-RevisionSettings($revision) {
  $spec = $revision.spec | ConvertTo-Json -Depth 60 | ConvertFrom-Json -AsHashtable
  $spec.containers[0].Remove('image')
  $annotations = [ordered]@{}
  foreach ($key in ($revision.metadata.annotations.Keys | Sort-Object)) {
    $value = $revision.metadata.annotations[$key]
    if (($key -eq 'autoscaling.knative.dev/minScale' -and $value -eq '0') -or
        ($key -eq 'run.googleapis.com/sessionAffinity' -and $value -eq 'false')) { continue }
    if ($key -match '^(autoscaling\.knative\.dev/|run\.googleapis\.com/(base-images|execution-environment|vpc-access-|cloudsql-instances|container-dependencies|startup-cpu-boost|encryption-key|sessionAffinity))') {
      $annotations[$key] = $value
    }
  }
  return @{spec=$spec;annotations=$annotations} | ConvertTo-Json -Depth 60 -Compress
}
function Assert-Traffic($service, $row) {
  $traffic = @($service.status.traffic | Where-Object { $_.percent -gt 0 -or $_.tag })
  if ($traffic.Count -ne 1 -or $traffic[0].revisionName -ne $row.revision -or $traffic[0].percent -ne 100 -or $traffic[0].tag) {
    throw "Unexpected traffic or tag for $($row.service)"
  }
}

$build = Read-GcloudJson @('builds','describe',"$BuildId", "--project=$project",'--format=json')
if ($build.status -ne 'SUCCESS' -or @($build.results.images).Count -ne $allowed.Count) { throw 'Cloud Build did not qualify the expected images' }
if ($Service -and $Service -notin $allowed) { throw 'Unexpected requested service' }
foreach ($row in ($candidate.routes | Where-Object { -not $Service -or $_.service -ceq $Service })) {
  $name = $row.service
  $suffix = if ($RouteGroup -in @('Shared','Closure') -and $row.stage -match ('^' + [regex]::Escape($name) + '-(unified-[a-f0-9]{12})$')) { $Matches[1] } else { "ver-$($candidate.id)" }
  if ($name -notin $allowed -or $row.stage -ne "$name-$suffix") { throw 'Unexpected service scope' }
  $result = @($build.results.images | Where-Object { $_.name -ceq $row.tag })
  if ($result.Count -ne 1 -or $result[0].digest -notmatch '^sha256:[a-f0-9]{64}$') { throw 'Unexpected image result' }
  $image = ($row.imageDigest -split '@')[0] + '@' + $result[0].digest
  $before = Read-Service $name
  Assert-Traffic $before $row
  $parent = Read-Revision $row.revision
  if ($parent.status.imageDigest -cne $row.imageDigest -or ($row.runtimeIdentity -and $parent.spec.serviceAccountName -cne $row.runtimeIdentity)) { throw 'Baseline digest or runtime identity changed' }
  $recordName = if ($RouteGroup -eq 'Closure') { "$name-closure-stage" } elseif ($RouteGroup -eq 'Shared') { "$name-consolidated-stage" } else { "$name-versioned-stage" }
  $intent = Join-Path $EvidenceDirectory "$recordName-intent.json"
  if ($before.status.latestCreatedRevisionName -ne $row.stage) {
    if (Test-Path -LiteralPath $intent) { throw 'Resolve prior deployment intent before retrying' }
    if ($before.status.latestCreatedRevisionName -ne $row.revision) {
      $inactive = Read-Revision $before.status.latestCreatedRevisionName
      $retired = $inactive.status.conditions | Where-Object { $_.type -eq 'Active' -and $_.status -eq 'False' -and $_.reason -eq 'Retired' }
      if ($RouteGroup -eq 'Google' -or -not $retired -or $before.status.latestReadyRevisionName -ne $row.revision -or
          (Get-RevisionSettings $inactive) -cne (Get-RevisionSettings $parent) -or
          ($before.spec.template.spec.containers[0].image -cne $inactive.spec.containers[0].image)) {
        throw 'Latest inactive revision may change inherited settings'
      }
    }
    @{target=$row.stage;prior=$row.revision;uid=$before.metadata.uid;digest=$image;buildId="$BuildId"} |
      ConvertTo-Json | Set-Content -LiteralPath $intent
    & gcloud run deploy $name "--image=$image" "--revision-suffix=$suffix" --no-traffic "--project=$project" "--region=$region" --quiet '--format=value(status.latestCreatedRevisionName)'
    if ($LASTEXITCODE -ne 0) { throw 'Deployment outcome must be reconciled against the recorded intent' }
  }
  $after = Read-Service $name
  Assert-Traffic $after $row
  $staged = Read-Revision $row.stage
  if ($before.metadata.uid -ne $after.metadata.uid -or $after.status.latestCreatedRevisionName -ne $row.stage -or
      $staged.status.imageDigest -ne $image -or -not ($staged.status.conditions | Where-Object { $_.type -eq 'Ready' -and $_.status -eq 'True' }) -or
      (Get-RevisionSettings $parent) -cne (Get-RevisionSettings $staged)) { throw 'Staged revision readback failed' }
  [ordered]@{service=$name;baseline=$row.revision;staged=$row.stage;image=$image;ready=$true;traffic=0;
    priorTraffic=100;identity=$staged.spec.serviceAccountName;settingsPreserved=$true;buildId="$BuildId"} |
    ConvertTo-Json | Tee-Object -FilePath (Join-Path $EvidenceDirectory "$recordName-evidence.json")
}
