param(
  [string]$ToolsDir = ''
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
if (-not $ToolsDir) {
  $ToolsDir = Join-Path (Split-Path -Parent $ProjectRoot) '.tools'
}

$JdkDir = Join-Path $ToolsDir 'jdk'
$SdkDir = Join-Path $ToolsDir 'sdk'
$GradleHome = Join-Path $ToolsDir 'g'

$JdkUrl = 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip'
$CmdToolsUrl = 'https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip'

if (-not (Test-Path (Join-Path $JdkDir 'bin\java.exe'))) {
  Write-Host 'Downloading portable JDK 21...'
  $dlDir = Join-Path $ToolsDir 'dl'
  $extDir = Join-Path $ToolsDir 'jdk-extract'
  New-Item -ItemType Directory -Force -Path $dlDir, $extDir | Out-Null
  $jdkZip = Join-Path $dlDir 'jdk21.zip'
  curl.exe -fL -sS --retry 3 -o $jdkZip $JdkUrl
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  tar.exe -xf $jdkZip -C $extDir
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $inner = Get-ChildItem -Path $extDir -Directory | Select-Object -First 1
  if (Test-Path $JdkDir) { Remove-Item -Recurse -Force $JdkDir }
  Move-Item -Path $inner.FullName -Destination $JdkDir
  Remove-Item -Recurse -Force $extDir, $jdkZip -ErrorAction SilentlyContinue
}

$AndroidExe = Join-Path $SdkDir 'cmdline-tools\latest\bin\android.exe'
if (-not (Test-Path $AndroidExe)) {
  Write-Host 'Downloading Android Command-Line Tools...'
  $dlDir = Join-Path $ToolsDir 'dl'
  $ctParent = Join-Path $SdkDir 'cmdline-tools'
  New-Item -ItemType Directory -Force -Path $dlDir, $ctParent | Out-Null
  $ctZip = Join-Path $dlDir 'cmdline-tools.zip'
  curl.exe -fL -sS --retry 3 -o $ctZip $CmdToolsUrl
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  tar.exe -xf $ctZip -C $ctParent
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $latestDir = Join-Path $ctParent 'latest'
  if (Test-Path $latestDir) { Remove-Item -Recurse -Force $latestDir }
  Rename-Item -Path (Join-Path $ctParent 'cmdline-tools') -NewName 'latest'
  Remove-Item -Force $ctZip -ErrorAction SilentlyContinue
}

$env:JAVA_HOME = $JdkDir
$env:ANDROID_HOME = $SdkDir
$env:ANDROID_SDK_ROOT = $SdkDir
$env:GRADLE_USER_HOME = $GradleHome
$env:PATH = "$JdkDir\bin;$SdkDir\platform-tools;$env:PATH"

if (-not (Test-Path (Join-Path $SdkDir 'ndk\27.1.12297006'))) {
  Write-Host 'Installing Android SDK platforms, build-tools, NDK, and CMake...'
  & $AndroidExe --no-metrics --sdk="$SdkDir" sdk install 'platform-tools' 'platforms;android-36' 'platforms;android-37.0' 'build-tools;37.0.0' 'ndk;27.1.12297006' 'cmake;3.22.1'
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$AndroidDir = Join-Path $ProjectRoot 'android'
if (-not (Test-Path $AndroidDir)) {
  Write-Host 'Running expo prebuild...'
  Push-Location $ProjectRoot
  npx expo prebuild --platform android --no-install
  $preExit = $LASTEXITCODE
  Pop-Location
  if ($preExit -ne 0) { exit $preExit }
}

$escapedSdk = $SdkDir.Replace('\', '\\').Replace(':', '\:')
Set-Content -Path (Join-Path $AndroidDir 'local.properties') -Value "sdk.dir=$escapedSdk" -Encoding ASCII

Write-Host 'Building release APK...'
Push-Location $AndroidDir
.\gradlew.bat assembleRelease --no-daemon
$buildExit = $LASTEXITCODE
Pop-Location
if ($buildExit -ne 0) { exit $buildExit }

$srcApk = Join-Path $AndroidDir 'app\build\outputs\apk\release\app-release.apk'
$dstApk = Join-Path $ProjectRoot 'DudManga.apk'
Copy-Item -Force $srcApk $dstApk

$apkSigner = Join-Path $SdkDir 'build-tools\37.0.0\apksigner.bat'
& $apkSigner verify $dstApk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$sizeMB = [math]::Round((Get-Item $dstApk).Length / 1MB, 2)
Write-Host "DONE: $dstApk ($sizeMB MB)"
