param([switch]$Release,[switch]$Personal)
if($Personal) { $Release=$true }
$ErrorActionPreference='Stop'
$project=(Resolve-Path $PSScriptRoot).Path
$repository=(Resolve-Path (Join-Path $project '../..')).Path
$tools=Join-Path $repository '.context/android-tools'
$nodeDir=Join-Path $repository '../tools/node-v24.22.1-win-x64'
if(Test-Path -LiteralPath (Join-Path $nodeDir 'node.exe')) { $env:PATH="$nodeDir;$env:PATH" }
if(-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Test-Path -LiteralPath (Join-Path $repository 'apps/web/node_modules/esbuild'))) { throw 'The bundled Agents editor requires Node.js and pnpm install at the repository root.' }
if(-not $env:JAVA_HOME -and (Test-Path -LiteralPath (Join-Path $tools 'jdk/bin/java.exe'))) { $env:JAVA_HOME=Join-Path $tools 'jdk' }
if(-not $env:ANDROID_HOME -and (Test-Path -LiteralPath (Join-Path $tools 'sdk/platforms/android-35/android.jar'))) { $env:ANDROID_HOME=Join-Path $tools 'sdk' }
$gradle=Join-Path $tools 'gradle/bin/gradle.bat'
if(-not (Test-Path -LiteralPath $gradle)) { $gradle=(Get-Command gradle -ErrorAction Stop).Source }
if(-not $env:JAVA_HOME -or -not $env:ANDROID_HOME) { throw 'Set JAVA_HOME to JDK 17 and ANDROID_HOME to an Android SDK with API 35. See docs/ANDROID.md.' }
$testDir=Join-Path $project 'build/address-tests'
New-Item -ItemType Directory -Force -Path $testDir | Out-Null
& (Join-Path $env:JAVA_HOME 'bin/javac.exe') -d $testDir (Join-Path $project 'app/src/main/java/app/oneatwoo/ServerAddress.java') (Join-Path $project 'app/src/test/java/app/oneatwoo/ServerAddressTest.java')
if($LASTEXITCODE -ne 0) { throw 'Server address test compilation failed.' }
& (Join-Path $env:JAVA_HOME 'bin/java.exe') -cp $testDir app.oneatwoo.ServerAddressTest
if($LASTEXITCODE -ne 0) { throw 'Server address tests failed.' }
if($Release -and -not $env:ANDROID_KEYSTORE_PATH) {
    $signingFile=Join-Path $repository '.context/android-signing/signing.json'
    if(-not (Test-Path -LiteralPath $signingFile)) { throw 'Release signing is required. Set the ANDROID_KEYSTORE_PATH/PASSWORD, ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD environment variables. Keep your private key outside Git.' }
    $signing=Get-Content -LiteralPath $signingFile -Raw | ConvertFrom-Json
    $env:ANDROID_KEYSTORE_PATH=$signing.storeFile
    $env:ANDROID_KEYSTORE_PASSWORD=$signing.storePassword
    $env:ANDROID_KEY_ALIAS=$signing.keyAlias
    $env:ANDROID_KEY_PASSWORD=$signing.keyPassword
}
$variant=if($Personal) {'Personal'} elseif($Release) {'Release'} else {'Debug'}
& $gradle -p $project --no-daemon --no-configuration-cache "assemble$variant" "lint$variant" ":app:testRelay"
if($LASTEXITCODE -ne 0) { throw 'Android build or lint failed.' }
$artifacts=Join-Path $repository '.context/artifacts'
New-Item -ItemType Directory -Force -Path $artifacts | Out-Null
$name=if($Personal) {'1a2o-android-personal.apk'} else {'1a2o-android.apk'}
$artifact=Join-Path $artifacts $name
$folder=$variant.ToLowerInvariant()
$apk="app/build/outputs/apk/$folder/app-$folder.apk"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[System.IO.Compression.ZipFile]::OpenRead((Join-Path $project $apk))
try {
    $hasShortcut=$null -ne $zip.GetEntry('assets/display.json')
    $hasPanelKey=$null -ne $zip.GetEntry('assets/panel-key.der')
    if ($hasShortcut -ne [bool]$Personal -or $hasPanelKey -ne [bool]$Personal) { throw 'The pairing and update configuration does not match this Android build variant.' }
} finally { $zip.Dispose() }
Copy-Item -LiteralPath (Join-Path $project $apk) -Destination $artifact -Force
Write-Host "Installable APK: $artifact"
$checksum = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash.ToLowerInvariant()
"$checksum  $(Split-Path -Leaf $artifact)" | Set-Content -LiteralPath "$artifact.sha256" -Encoding ascii
Write-Host "SHA-256: $checksum"
if ($Personal) {
    $output = Get-Content -Raw -LiteralPath (Join-Path $project "app/build/outputs/apk/$folder/output-metadata.json") | ConvertFrom-Json
    $entry = $output.elements | Where-Object { $_.outputFile -eq "app-$folder.apk" }
    if ($output.applicationId -ne 'app.oneatwoo' -or !$entry.versionCode -or !$entry.versionName) { throw 'Invalid APK metadata.' }
    # Publish a new offer only after the signed APK, its tests and its digest are ready.
    [ordered]@{
        version = $entry.versionName
        code = [int]$entry.versionCode
        size = (Get-Item -LiteralPath $artifact).Length
        sha256 = $checksum
    } | ConvertTo-Json -Compress | Set-Content -LiteralPath "$artifact.json.tmp" -Encoding ascii
    Move-Item -Force -LiteralPath "$artifact.json.tmp" -Destination "$artifact.json"
}
