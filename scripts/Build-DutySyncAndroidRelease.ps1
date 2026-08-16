param(
    [switch]$SkipNativeCacheReset,
    [switch]$AuditOnly
)

$ErrorActionPreference = "Stop"

if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
    $PSNativeCommandUseErrorActionPreference = $false
}

$project = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $project

function Invoke-NativeChecked {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $false)][string[]]$Arguments = @()
    )

    & $FilePath @Arguments
    $exitCode = $LASTEXITCODE
    if ($exitCode -ne 0) {
        throw "Command failed with exit code $($exitCode): $FilePath $($Arguments -join ' ')"
    }
}

function Invoke-ToolCaptured {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $false)][string[]]$Arguments = @(),
        [Parameter(Mandatory = $true)][string]$Label
    )

    $previousErrorActionPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = "Continue"
        $output = & $FilePath @Arguments 2>&1
        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    $text = ($output | Out-String).Trim()
    if ($exitCode -ne 0) {
        throw "$Label failed ($exitCode).`n$text"
    }
    return $text
}

function Get-RegexValue {
    param(
        [Parameter(Mandatory = $true)][string]$Text,
        [Parameter(Mandatory = $true)][string]$Pattern,
        [Parameter(Mandatory = $true)][string]$Label
    )

    $match = [regex]::Match($Text, $Pattern)
    if (-not $match.Success) {
        throw "Compiled artifact audit could not prove $Label."
    }
    return $match.Groups[1].Value.Trim()
}

function Normalize-CertificateDigest {
    param([Parameter(Mandatory = $true)][string]$Value)
    return ($Value -replace "[^0-9A-Fa-f]", "").ToLowerInvariant()
}

function Get-Sha256 {
    param([Parameter(Mandatory = $true)][string]$Path)

    $stream = [System.IO.File]::OpenRead($Path)
    try {
        $sha256 = [System.Security.Cryptography.SHA256]::Create()
        try {
            return ([System.BitConverter]::ToString($sha256.ComputeHash($stream)) -replace "-", "")
        }
        finally {
            $sha256.Dispose()
        }
    }
    finally {
        $stream.Dispose()
    }
}

function Get-VerifiedBundleTool {
    $bundleToolVersion = "1.18.3"
    $expectedSha256 = "A099CFA1543F55593BC2ED16A70A7C67FE54B1747BB7301F37FDFD6D91028E29"
    $fileName = "bundletool-all-$bundleToolVersion.jar"
    $cacheDirectory = Join-Path $env:LOCALAPPDATA "DutySync\release-tools"
    $cachePath = Join-Path $cacheDirectory $fileName
    $downloadUrl = "https://github.com/google/bundletool/releases/download/$bundleToolVersion/$fileName"

    function Test-BundleToolCandidate {
        param([string]$Path)
        if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) {
            return $false
        }
        return (Get-Sha256 -Path $Path) -eq $expectedSha256
    }

    if (Test-BundleToolCandidate -Path $cachePath) {
        return $cachePath
    }

    $candidates = @(
        $env:BUNDLETOOL_JAR,
        (Join-Path $env:TEMP $fileName)
    ) | Where-Object { $_ } | Select-Object -Unique

    foreach ($candidate in $candidates) {
        if (Test-BundleToolCandidate -Path $candidate) {
            New-Item -ItemType Directory -Path $cacheDirectory -Force | Out-Null
            Copy-Item -LiteralPath $candidate -Destination $cachePath -Force
            if (-not (Test-BundleToolCandidate -Path $cachePath)) {
                throw "The verified bundletool copy failed its SHA256 check."
            }
            return $cachePath
        }
    }

    New-Item -ItemType Directory -Path $cacheDirectory -Force | Out-Null
    $downloadPath = "$cachePath.download"
    Remove-Item -LiteralPath $downloadPath -Force -ErrorAction SilentlyContinue
    try {
        Write-Host "Installing pinned official bundletool $bundleToolVersion for compiled AAB verification..."
        Invoke-WebRequest -Uri $downloadUrl -OutFile $downloadPath -UseBasicParsing
        if (-not (Test-BundleToolCandidate -Path $downloadPath)) {
            throw "Downloaded bundletool failed the pinned SHA256 verification."
        }
        Move-Item -LiteralPath $downloadPath -Destination $cachePath -Force
    }
    finally {
        Remove-Item -LiteralPath $downloadPath -Force -ErrorAction SilentlyContinue
    }

    if (-not (Test-BundleToolCandidate -Path $cachePath)) {
        throw "bundletool is unavailable, so the compiled AAB metadata cannot be proven. Release remains blocked."
    }
    return $cachePath
}

function Add-Check {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][bool]$Passed,
        [Parameter(Mandatory = $false)][string]$Actual = ""
    )

    $script:checks += [pscustomobject]@{
        name = $Name
        passed = $Passed
        actual = $Actual
    }

    if ($Passed) {
        Write-Host "PASS: $Name" -ForegroundColor Green
    }
    else {
        Write-Host "FAIL: $Name -- $Actual" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "============================================================"
Write-Host " DUTYSYNC LOCAL ANDROID PRODUCTION RELEASE"
Write-Host "============================================================"

Write-Host ""
Write-Host "-> Release preflight"
Invoke-NativeChecked -FilePath "node" -Arguments @("scripts/release-preflight.js")

$appConfig = Get-Content -LiteralPath ".\app.json" -Raw | ConvertFrom-Json
$expo = $appConfig.expo
$version = [string]$expo.version
$versionCode = [int]$expo.android.versionCode
$iosBuildNumber = [string]$expo.ios.buildNumber
$packageName = [string]$expo.android.package

$buildPropertiesPlugin = $expo.plugins |
    Where-Object { $_ -is [System.Array] -and $_[0] -eq "expo-build-properties" } |
    Select-Object -First 1

if (-not $buildPropertiesPlugin) {
    throw "expo-build-properties configuration was not found."
}

$expectedMinSdk = [int]$buildPropertiesPlugin[1].android.minSdkVersion
$expectedTargetSdk = [int]$buildPropertiesPlugin[1].android.targetSdkVersion

$mobileAdsPlugin = $expo.plugins |
    Where-Object { $_ -is [System.Array] -and $_[0] -eq "react-native-google-mobile-ads" } |
    Select-Object -First 1
$expectedAdMobAppId = if ($mobileAdsPlugin) { [string]$mobileAdsPlugin[1].androidAppId } else { "" }
if (-not $expectedAdMobAppId) {
    throw "The Android AdMob application ID is missing from the Expo config plugin."
}

Write-Host ""
Write-Host "Release identity:"
Write-Host "  Version : $version"
Write-Host "  Build   : $versionCode"
Write-Host "  Package : $packageName"

if ($versionCode -ne [int]$iosBuildNumber) {
    throw "Unified build-number policy failed before build: Android $versionCode vs iOS $iosBuildNumber."
}

Write-Host ""
Write-Host "-> Production signing preflight"

$credentialsPath = Join-Path $project "credentials.json"
if (-not (Test-Path -LiteralPath $credentialsPath)) {
    throw "credentials.json is required for the local signed Android release and was not found. No credential data should be uploaded."
}

$credentials = Get-Content -LiteralPath $credentialsPath -Raw | ConvertFrom-Json
$keystore = $credentials.android.keystore
if (-not $keystore -or -not $keystore.keystorePath) {
    throw "credentials.json does not contain android.keystore.keystorePath."
}

$configuredKeystorePath = [string]$keystore.keystorePath
if ([System.IO.Path]::IsPathRooted($configuredKeystorePath)) {
    $resolvedKeystore = $configuredKeystorePath
}
else {
    $resolvedKeystore = Join-Path $project $configuredKeystorePath
}

if (-not (Test-Path -LiteralPath $resolvedKeystore)) {
    throw "The configured production Android keystore file was not found."
}

Write-Host "PASS: Production signing credentials are present locally (secrets not printed)." -ForegroundColor Green

$gradleWrapper = Join-Path $project "android\gradlew.bat"
if (-not (Test-Path -LiteralPath $gradleWrapper)) {
    throw "android\gradlew.bat was not found."
}

function Invoke-GradleReleaseStep {
    param(
        [Parameter(Mandatory = $true)][string]$Label,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )

    Write-Host ""
    Write-Host "-> $Label"

    Push-Location (Join-Path $project "android")
    try {
        & ".\gradlew.bat" @Arguments
        $gradleExit = $LASTEXITCODE
        if ($gradleExit -ne 0) {
            throw "$($Label) failed with exit code $($gradleExit)."
        }
    }
    finally {
        Pop-Location
    }
}

$nodeCommand = Get-Command "node.exe" -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
    $nodeCommand = Get-Command "node" -ErrorAction Stop
}
$nodeExecutable = $nodeCommand.Source

function Remove-NativeBuildDirectory {
    param([Parameter(Mandatory = $true)][string]$Path)

    if (-not (Test-Path -LiteralPath $Path)) {
        return
    }

    Write-Host "  Reset: $Path"

    # PowerShell Remove-Item -Recurse can fail on deep/transient Android build trees on
    # Windows while enumerating children. Delegate recursive removal to Node's filesystem
    # implementation instead. force makes vanished descendants harmless; maxRetries and
    # retryDelay make temporary Windows locks recoverable without changing source files.
    $removeScript = @'
const fs = require('fs');
const target = process.argv[1];
try {
  fs.rmSync(target, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 250,
  });
} catch (error) {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
}
'@

    & $nodeExecutable -e $removeScript $Path
    $removeExit = $LASTEXITCODE
    if ($removeExit -ne 0) {
        throw "Native cache reset failed for $($Path) with exit code $($removeExit)."
    }

    if (Test-Path -LiteralPath $Path) {
        throw "Native cache reset returned success but the directory still exists: $($Path)"
    }

    Write-Host "    PASS: removed" -ForegroundColor DarkGreen
}

if (-not $AuditOnly) {
    $previousNodeEnv = $env:NODE_ENV
    $env:NODE_ENV = "production"

    try {
    # Stop Gradle before touching generated native output. This avoids Windows file locks
    # and keeps cleanup outside the Gradle task graph.
    Invoke-GradleReleaseStep `
        -Label "Stop Gradle daemons before deterministic native reset" `
        -Arguments @("--stop")

    if (-not $SkipNativeCacheReset) {
        Write-Host ""
        Write-Host "-> Reset generated native build caches (source and dependencies are preserved)"

        $nativeBuildDirectories = @(
            (Join-Path $project "android\build"),
            (Join-Path $project "android\.cxx"),
            (Join-Path $project "android\app\build"),
            (Join-Path $project "android\app\.cxx"),
            (Join-Path $project "node_modules\react-native-worklets\android\build"),
            (Join-Path $project "node_modules\react-native-worklets\android\.cxx"),
            (Join-Path $project "node_modules\react-native-reanimated\android\build"),
            (Join-Path $project "node_modules\react-native-reanimated\android\.cxx")
        )

        foreach ($directory in $nativeBuildDirectories) {
            Remove-NativeBuildDirectory -Path $directory
        }
    }
    else {
        Write-Host ""
        Write-Host "-> Native cache reset skipped by explicit caller request" -ForegroundColor Yellow
    }

    # Expo SDK 54 uses Reanimated 4.1.x with Worklets 0.5.1. Worklets publishes a Prefab
    # native package consumed by Reanimated. Build the producer first and verify the
    # publication before Reanimated is allowed to configure its CMake consumer.
    Invoke-GradleReleaseStep `
        -Label "Prime React Native Worklets release Prefab producer" `
        -Arguments @(
            ":react-native-worklets:assembleRelease",
            "--no-parallel",
            "--no-daemon",
            "--console=plain"
        )

    $workletsPrefab = Join-Path `
        $project `
        "node_modules\react-native-worklets\android\build\intermediates\prefab_package\release\prefab"

    if (-not (Test-Path -LiteralPath $workletsPrefab -PathType Container)) {
        throw "Worklets release Prefab publication was not generated at $($workletsPrefab). App release build is blocked."
    }

    $workletsNativeLibraries = @(
        Get-ChildItem `
            -LiteralPath $workletsPrefab `
            -Recurse `
            -File `
            -Filter "libworklets.so" `
            -ErrorAction SilentlyContinue
    )

    if ($workletsNativeLibraries.Count -eq 0) {
        throw "Worklets release Prefab exists but contains no libworklets.so. App release build is blocked."
    }

    Write-Host "PASS: Worklets release Prefab is readable and contains native libraries." -ForegroundColor Green

    # The Play Store consumes the AAB directly. No APK task is required for release approval;
    # bundletool validates the compiled manifest and resources from the signed store artifact.
    Invoke-GradleReleaseStep `
        -Label "Build signed production AAB" `
        -Arguments @(
            ":app:bundleRelease",
            "--no-parallel",
            "--no-daemon",
            "--console=plain"
        )
    }
    finally {
        if ($null -eq $previousNodeEnv) {
            Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue
        }
        else {
            $env:NODE_ENV = $previousNodeEnv
        }
    }
}
else {
    Write-Host ""
    Write-Host "-> Build skipped; auditing the existing signed production AAB" -ForegroundColor Yellow
}

$aab = Join-Path $project "android\app\build\outputs\bundle\release\app-release.aab"

if (-not (Test-Path -LiteralPath $aab)) {
    throw "Gradle completed but the release AAB was not found at $aab."
}

Write-Host ""
Write-Host "-> Post-build artifact audit"

$java = (Get-Command "java" -ErrorAction SilentlyContinue).Source
if (-not $java) {
    throw "Java was not found, so bundletool cannot verify the compiled AAB. Release remains blocked."
}
$bundleTool = Get-VerifiedBundleTool
$bundleToolSha256 = Get-Sha256 -Path $bundleTool
Write-Host "AAB metadata : bundletool $bundleTool"
Write-Host "  SHA256     : $bundleToolSha256"

$jarsigner = (Get-Command "jarsigner" -ErrorAction SilentlyContinue).Source
if (-not $jarsigner) {
    throw "The signed AAB was built, but release approval is BLOCKED because jarsigner was not found in the JDK."
}
$aabSignatureOutput = & $jarsigner -verify $aab 2>&1
$aabSignatureExit = $LASTEXITCODE
$aabSignatureText = ($aabSignatureOutput | Out-String).Trim()
if ($aabSignatureExit -ne 0) {
    throw "AAB signature verification failed.`n$aabSignatureText"
}

$keytool = (Get-Command "keytool" -ErrorAction SilentlyContinue).Source
if (-not $keytool) {
    throw "keytool was not found, so production signer identity cannot be verified. Release remains blocked."
}

$aabCertificateText = Invoke-ToolCaptured `
    -FilePath $keytool `
    -Arguments @("-printcert", "-jarfile", $aab) `
    -Label "AAB signer certificate inspection"
$aabSignerSha256 = Get-RegexValue `
    -Text $aabCertificateText `
    -Pattern "(?im)SHA256:\s*([0-9A-F:]+)" `
    -Label "the AAB signer certificate SHA256"

$storePasswordEnvironmentName = "DUTYSYNC_RELEASE_KEYSTORE_PASSWORD"
$previousStorePassword = [Environment]::GetEnvironmentVariable($storePasswordEnvironmentName, "Process")
try {
    [Environment]::SetEnvironmentVariable(
        $storePasswordEnvironmentName,
        [string]$keystore.keystorePassword,
        "Process"
    )
    $productionCertificateText = Invoke-ToolCaptured `
        -FilePath $keytool `
        -Arguments @(
            "-list", "-v",
            "-keystore", $resolvedKeystore,
            "-alias", [string]$keystore.keyAlias,
            "-storepass:env", $storePasswordEnvironmentName
        ) `
        -Label "Production keystore certificate inspection"
}
finally {
    [Environment]::SetEnvironmentVariable(
        $storePasswordEnvironmentName,
        $previousStorePassword,
        "Process"
    )
}
$productionSignerSha256 = Get-RegexValue `
    -Text $productionCertificateText `
    -Pattern "(?im)SHA256:\s*([0-9A-F:]+)" `
    -Label "the configured production signer certificate SHA256"

$bundleValidationText = Invoke-ToolCaptured `
    -FilePath $java `
    -Arguments @("-jar", $bundleTool, "validate", "--bundle=$aab") `
    -Label "Android App Bundle structural validation"
$aabManifestText = Invoke-ToolCaptured `
    -FilePath $java `
    -Arguments @("-jar", $bundleTool, "dump", "manifest", "--bundle=$aab", "--module=base") `
    -Label "AAB compiled manifest inspection"
$aabRuntimeText = Invoke-ToolCaptured `
    -FilePath $java `
    -Arguments @("-jar", $bundleTool, "dump", "resources", "--bundle=$aab", "--resource=string/expo_runtime_version", "--values") `
    -Label "AAB compiled runtime resource inspection"

$aabPackage = Get-RegexValue -Text $aabManifestText -Pattern '<manifest[^>]*\bpackage="([^"]+)"' -Label "the AAB applicationId"
$aabVersion = Get-RegexValue -Text $aabManifestText -Pattern '<manifest[^>]*android:versionName="([^"]+)"' -Label "the AAB versionName"
$aabCode = Get-RegexValue -Text $aabManifestText -Pattern '<manifest[^>]*android:versionCode="([^"]+)"' -Label "the AAB versionCode"
$aabMinSdk = Get-RegexValue -Text $aabManifestText -Pattern '<uses-sdk[^>]*android:minSdkVersion="([^"]+)"' -Label "the AAB minSdk"
$aabTargetSdk = Get-RegexValue -Text $aabManifestText -Pattern '<uses-sdk[^>]*android:targetSdkVersion="([^"]+)"' -Label "the AAB targetSdk"
$aabRuntimeValue = Get-RegexValue -Text $aabRuntimeText -Pattern '\[STR\]\s*"([^"]+)"' -Label "the AAB Expo runtime resource"
$aabDebuggable = if ($aabManifestText -match 'android:debuggable="true"') { "true" } else { "false" }

$aabUpdatesEnabled = $aabManifestText -match 'expo\.modules\.updates\.ENABLED' -and (
    $aabManifestText -match '(?s)expo\.modules\.updates\.ENABLED.{0,300}android:value="true"'
)

$normalizedAabSigner = Normalize-CertificateDigest -Value $aabSignerSha256
$normalizedProductionSigner = Normalize-CertificateDigest -Value $productionSignerSha256

$checks = @()

Add-Check -Name "AAB structure validates with bundletool" -Passed $true -Actual ($bundleValidationText -replace "\r?\n", " ")
Add-Check -Name "AAB applicationId matches app.json" -Passed ($aabPackage -eq $packageName) -Actual $aabPackage
Add-Check -Name "AAB versionName matches unified release version" -Passed ($aabVersion -eq $version) -Actual $aabVersion
Add-Check -Name "AAB versionCode matches unified build number" -Passed ([int]$aabCode -eq $versionCode) -Actual $aabCode
Add-Check -Name "AAB minSdk matches app configuration" -Passed ([int]$aabMinSdk -eq $expectedMinSdk) -Actual $aabMinSdk
Add-Check -Name "AAB targetSdk matches app configuration" -Passed ([int]$aabTargetSdk -eq $expectedTargetSdk) -Actual $aabTargetSdk
Add-Check -Name "AAB is not debuggable" -Passed ($aabDebuggable -eq "false") -Actual $aabDebuggable
Add-Check -Name "AAB Expo runtime equals app version" -Passed ($aabRuntimeValue -eq $version) -Actual $aabRuntimeValue
Add-Check -Name "AAB manifest contains production update channel" -Passed ($aabManifestText -match "expo-channel-name" -and $aabManifestText -match "production") -Actual "manifest inspected"
Add-Check -Name "AAB manifest contains DutySync Expo update URL" -Passed ($aabManifestText -match [regex]::Escape([string]$expo.updates.url)) -Actual "manifest inspected"
Add-Check -Name "AAB manifest enables Expo Updates" -Passed $aabUpdatesEnabled -Actual "manifest inspected"
Add-Check -Name "AAB manifest contains biometric permission" -Passed ($aabManifestText -match "android\.permission\.USE_BIOMETRIC") -Actual "manifest inspected"
Add-Check -Name "AAB manifest contains configured AdMob application ID" -Passed ($aabManifestText -match [regex]::Escape($expectedAdMobAppId)) -Actual "compiled manifest inspected"

Add-Check -Name "Signed release AAB verifies" -Passed ($aabSignatureExit -eq 0) -Actual "jarsigner exit code 0"
Add-Check -Name "AAB signer matches configured production keystore" -Passed ($normalizedAabSigner -eq $normalizedProductionSigner) -Actual $aabSignerSha256

$aabHash = Get-Sha256 -Path $aab
$gitHead = (& git rev-parse HEAD 2>$null | Out-String).Trim()
$gitStatus = (& git status --short 2>$null | Out-String).Trim()
$failedChecks = @($checks | Where-Object { -not $_.passed })

$releaseDir = Join-Path $project ("release-artifacts\DutySync-{0}-{1}" -f $version, $versionCode)
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null

$releaseAab = Join-Path $releaseDir ("DutySync-{0}-{1}-production.aab" -f $version, $versionCode)

Copy-Item -LiteralPath $aab -Destination $releaseAab -Force

$report = [ordered]@{
    generatedAtUtc = [DateTime]::UtcNow.ToString("o")
    release = [ordered]@{
        version = $version
        androidVersionCode = $versionCode
        iosBuildNumber = $iosBuildNumber
        runtimeVersion = $version
        channel = "production"
    }
    android = [ordered]@{
        applicationId = $aabPackage
        versionName = $aabVersion
        versionCode = $aabCode
        minSdk = $aabMinSdk
        targetSdk = $aabTargetSdk
        debuggable = $aabDebuggable
        runtimeResource = $aabRuntimeValue
        updateChannel = "production"
        updateUrl = [string]$expo.updates.url
        expoUpdatesEnabled = $aabUpdatesEnabled
        adMobApplicationIdVerified = ($aabManifestText -match [regex]::Escape($expectedAdMobAppId))
        aabMetadataTool = "bundletool"
        bundletoolPath = $bundleTool
        bundletoolSha256 = $bundleToolSha256
        aabMetadata = [ordered]@{
            applicationId = $aabPackage
            versionName = $aabVersion
            versionCode = $aabCode
            minSdk = $aabMinSdk
            targetSdk = $aabTargetSdk
            debuggable = $aabDebuggable
            runtimeResource = $aabRuntimeValue
            expoUpdatesEnabled = $aabUpdatesEnabled
            adMobApplicationIdVerified = ($aabManifestText -match [regex]::Escape($expectedAdMobAppId))
        }
        aab = $releaseAab
        aabSha256 = $aabHash
        aabSignerCertificateSha256 = $aabSignerSha256
        productionSignerCertificateSha256 = $productionSignerSha256
        aabSignatureVerified = ($aabSignatureExit -eq 0)
        productionSigningVerified = ($normalizedAabSigner -eq $normalizedProductionSigner)
        artifactAuditPassed = ($failedChecks.Count -eq 0)
    }
    source = [ordered]@{
        gitHead = $gitHead
        gitStatus = $gitStatus
    }
    checks = $checks
}

$reportPath = Join-Path $releaseDir "android-release-audit.json"
$reportJson = $report | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText(
    $reportPath,
    $reportJson,
    [System.Text.UTF8Encoding]::new($false)
)

Write-Host ""
Write-Host "AAB SHA256 : $aabHash"
Write-Host "Audit      : $reportPath"

if ($failedChecks.Count -gt 0) {
    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Red
    Write-Host " RELEASE ARTIFACT REJECTED" -ForegroundColor Red
    Write-Host "============================================================" -ForegroundColor Red
    throw "$($failedChecks.Count) post-build artifact audit check(s) failed. Do NOT upload this AAB."
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host " ANDROID RELEASE APPROVED LOCALLY" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "Version : $version ($versionCode)"
Write-Host "Runtime : $version"
Write-Host "Channel : production"
Write-Host "AAB     : $releaseAab"
Write-Host "Audit   : $reportPath"
Write-Host ""
Write-Host "No store upload was performed."
Write-Host "============================================================"
