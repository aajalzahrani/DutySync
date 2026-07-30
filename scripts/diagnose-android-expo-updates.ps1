param(
  [string]$PackageName = "com.aajalzahrani.staffreqsnew",
  [string]$BuildProfile = "production"
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$tempRoot = Join-Path $env:TEMP "DutySync-expo-updates-diagnostic"
New-Item -ItemType Directory -Force -Path $tempRoot | Out-Null

function Find-Executable {
  param([string]$Name)

  $command = Get-Command $Name -ErrorAction SilentlyContinue
  if ($command) {
    return $command.Source
  }

  return $null
}

function Find-AndroidTool {
  param([string]$Name)

  $direct = Find-Executable $Name
  if ($direct) {
    return $direct
  }

  $sdkRoots = @(
    $env:ANDROID_SDK_ROOT,
    $env:ANDROID_HOME,
    (Join-Path $env:LOCALAPPDATA "Android\Sdk")
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique

  foreach ($sdkRoot in $sdkRoots) {
    if ($Name -eq "adb") {
      $candidate = Join-Path $sdkRoot "platform-tools\adb.exe"
      if (Test-Path -LiteralPath $candidate) {
        return $candidate
      }
    }

    if ($Name -eq "aapt") {
      $buildToolsRoot = Join-Path $sdkRoot "build-tools"
      if (Test-Path -LiteralPath $buildToolsRoot) {
        $candidate = Get-ChildItem -LiteralPath $buildToolsRoot -Directory |
          Sort-Object { [version]$_.Name } -Descending |
          ForEach-Object { Join-Path $_.FullName "aapt.exe" } |
          Where-Object { Test-Path -LiteralPath $_ } |
          Select-Object -First 1
        if ($candidate) {
          return $candidate
        }
      }
    }
  }

  throw "Required Android tool not found: $Name"
}

function Get-MetaDataValue {
  param(
    [string[]]$ManifestLines,
    [string]$Key
  )

  for ($index = 0; $index -lt $ManifestLines.Count; $index++) {
    if ($ManifestLines[$index] -notlike "*$Key*") {
      continue
    }

    $lastIndex = [Math]::Min($index + 4, $ManifestLines.Count - 1)
    for ($valueIndex = $index + 1; $valueIndex -le $lastIndex; $valueIndex++) {
      $line = $ManifestLines[$valueIndex]
      if ($line -notmatch "android:value") {
        continue
      }
      if ($line -match '="((?:\\.|[^"])*)"\s+\(Raw:') {
        return $Matches[1].Replace('\"', '"').Replace('\\', '\')
      }
      if ($line -match '=@(0x[0-9a-fA-F]+)') {
        return "@$($Matches[1])"
      }
      if ($line -match '="([^"]*)"') {
        return $Matches[1]
      }
      return $line.Trim()
    }
  }

  return $null
}

function Resolve-StringResource {
  param(
    [string[]]$ResourceLines,
    [string]$ResourceName
  )

  for ($index = 0; $index -lt $ResourceLines.Count; $index++) {
    $line = $ResourceLines[$index]
    if ($line -match "resource 0x[0-9a-fA-F]+ .*:string/$([regex]::Escape($ResourceName)):") {
      $lastIndex = [Math]::Min($index + 3, $ResourceLines.Count - 1)
      for ($valueIndex = $index + 1; $valueIndex -le $lastIndex; $valueIndex++) {
        if ($ResourceLines[$valueIndex] -match '\(string8?\) "([^"]*)"') {
          return $Matches[1]
        }
      }
    }
  }

  return $null
}

$adb = Find-AndroidTool "adb"
$aapt = Find-AndroidTool "aapt"
$curl = Find-Executable "curl.exe"
if (-not $curl) {
  throw "Required HTTP tool not found: curl.exe"
}

Push-Location $projectRoot
try {
  $configJson = (& npx.cmd expo config --type public --json 2>$null) -join "`n"
  $config = $configJson | ConvertFrom-Json
  $easConfig = Get-Content -Raw -LiteralPath (Join-Path $projectRoot "eas.json") | ConvertFrom-Json
} finally {
  Pop-Location
}

$localVersion = [string]$config.version
$localUrl = [string]$config.updates.url
$runtimeConfig = if ($config.android.runtimeVersion) { $config.android.runtimeVersion } else { $config.runtimeVersion }
if ($runtimeConfig -is [string]) {
  $localRuntime = $runtimeConfig
} elseif ($runtimeConfig.policy -eq "appVersion") {
  $localRuntime = $localVersion
} else {
  $localRuntime = "<unresolved>"
}
$localChannel = [string]$easConfig.build.$BuildProfile.channel
if (-not $localChannel) {
  $localChannel = [string]$config.updates.requestHeaders."expo-channel-name"
}
if (-not $localChannel) {
  $localChannel = "<missing>"
}

if ((& $adb get-state 2>$null) -ne "device") {
  throw "No authorized Android device is connected"
}

$packagePaths = & $adb shell pm path $PackageName
$basePackagePath = $packagePaths |
  ForEach-Object { $_.Trim() -replace '^package:', '' } |
  Where-Object { $_ -match '/base\.apk$' } |
  Select-Object -First 1
if (-not $basePackagePath) {
  throw "Installed base APK not found for package: $PackageName"
}

$apkPath = Join-Path $tempRoot "installed-base.apk"
$pullOutputPath = Join-Path $tempRoot "adb-pull-output.txt"
$pullErrorPath = Join-Path $tempRoot "adb-pull-error.txt"
$pullProcess = Start-Process -FilePath $adb `
  -ArgumentList @("pull", $basePackagePath, $apkPath) `
  -Wait -PassThru -NoNewWindow `
  -RedirectStandardOutput $pullOutputPath `
  -RedirectStandardError $pullErrorPath
if ($pullProcess.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $apkPath)) {
  throw "Failed to pull installed base APK"
}

$badging = (& $aapt dump badging $apkPath) -join "`n"
if ($badging -notmatch "package: name='[^']+' versionCode='([^']+)' versionName='([^']+)'") {
  throw "Unable to read installed app version"
}
$installedVersionCode = $Matches[1]
$installedVersionName = $Matches[2]

$manifestLines = @(& $aapt dump xmltree $apkPath AndroidManifest.xml)
$resourceLines = @(& $aapt dump --values resources $apkPath)
$installedUrl = Get-MetaDataValue $manifestLines "expo.modules.updates.EXPO_UPDATE_URL"
$installedRuntimeReference = Get-MetaDataValue $manifestLines "expo.modules.updates.EXPO_RUNTIME_VERSION"
$installedRuntime = $installedRuntimeReference
if ($installedRuntimeReference -like "@0x*") {
  $installedRuntime = Resolve-StringResource $resourceLines "expo_runtime_version"
}
if (-not $installedRuntime) {
  $installedRuntime = "<missing>"
}

$requestHeadersJson = Get-MetaDataValue $manifestLines "expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY"
$installedChannel = "<missing>"
if ($requestHeadersJson) {
  try {
    $requestHeaders = $requestHeadersJson | ConvertFrom-Json
    if ($requestHeaders."expo-channel-name") {
      $installedChannel = [string]$requestHeaders."expo-channel-name"
    }
  } catch {
    $installedChannel = "<invalid>"
  }
}

$responseHeadersPath = Join-Path $tempRoot "response-headers.txt"
$responseBodyPath = Join-Path $tempRoot "response-body.bin"
$clientId = [guid]::NewGuid().ToString()
$curlArguments = @(
  "-sS", "-D", $responseHeadersPath, "-o", $responseBodyPath, "-w", "%{http_code}",
  "-H", "Accept: multipart/mixed,application/expo+json,application/json",
  "-H", "Expo-Platform: android",
  "-H", "Expo-Protocol-Version: 1",
  "-H", "Expo-API-Version: 1",
  "-H", "Expo-Updates-Environment: BARE",
  "-H", "Expo-JSON-Error: true",
  "-H", "EAS-Client-ID: $clientId",
  "-H", "Expo-Runtime-Version: $installedRuntime"
)
if ($installedChannel -notlike "<*") {
  $curlArguments += @("-H", "expo-channel-name: $installedChannel")
}
$curlArguments += $installedUrl
$httpStatus = (& $curl @curlArguments).Trim()

$proxy = ((& $adb shell settings get global http_proxy) -join "").Trim()
$privateDnsMode = ((& $adb shell settings get global private_dns_mode) -join "").Trim()
$privateDnsSpecifier = ((& $adb shell settings get global private_dns_specifier) -join "").Trim()

$configMatches =
  $installedUrl -eq $localUrl -and
  $installedRuntime -eq $localRuntime -and
  $installedChannel -eq $localChannel
$manifestRequestPasses = $httpStatus -eq "200"
$networkSettingsPass =
  ($proxy -eq "null" -or [string]::IsNullOrWhiteSpace($proxy)) -and
  ($privateDnsMode -in @("null", "off", "automatic", ""))
$overallPass = $configMatches -and $manifestRequestPasses -and $networkSettingsPass

Write-Output "INSTALLED APP VERSION: $installedVersionName ($installedVersionCode)"
Write-Output "LOCAL UPDATE URL: $localUrl"
Write-Output "LOCAL RUNTIME: $localRuntime"
Write-Output "LOCAL CHANNEL: $localChannel"
Write-Output "INSTALLED APK UPDATE URL: $installedUrl"
Write-Output "INSTALLED APK RUNTIME: $installedRuntime"
Write-Output "INSTALLED APK CHANNEL: $installedChannel"
Write-Output "EXACT NATIVE HTTP STATUS: $httpStatus"
Write-Output "DEVICE PROXY: $proxy; PRIVATE DNS: $privateDnsMode ($privateDnsSpecifier)"
Write-Output "CONFIG MATCH: $(if ($configMatches) { 'PASS' } else { 'FAIL' })"
Write-Output "MANIFEST REQUEST: $(if ($manifestRequestPasses) { 'PASS' } else { 'FAIL' })"
Write-Output "DEVICE NETWORK SETTINGS: $(if ($networkSettingsPass) { 'PASS' } else { 'FAIL' })"
Write-Output "FINAL: $(if ($overallPass) { 'PASS' } else { 'FAIL' })"
