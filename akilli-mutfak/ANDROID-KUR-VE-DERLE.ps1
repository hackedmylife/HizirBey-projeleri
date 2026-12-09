$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = Join-Path $env:LOCALAPPDATA 'HizirMutfakBuild'
$sdk = Join-Path $root 'sdk'
$gradle = Join-Path $root 'gradle-8.9\bin\gradle.bat'
New-Item -ItemType Directory -Force $root,$sdk | Out-Null
function Run($exe, [string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe failed: $LASTEXITCODE" }
}
function Download-Checked($url,$hash,$dest) {
  if (!(Test-Path $dest) -or (Get-FileHash $dest -Algorithm SHA256).Hash -ne $hash) {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $dest
  }
  if ((Get-FileHash $dest -Algorithm SHA256).Hash -ne $hash) { Remove-Item $dest; throw 'SHA256 mismatch.' }
}
function Find-Jdk {
  $candidates = @($env:JAVA_HOME, "$env:ProgramFiles\Android\Android Studio\jbr") + @(Get-ChildItem "$env:ProgramFiles\Eclipse Adoptium\jdk-17*" -Directory -ErrorAction SilentlyContinue | ForEach-Object FullName)
  foreach ($j in $candidates) {
    if (!$j -or !(Test-Path "$j\bin\javac.exe")) { continue }
    $v = (& "$j\bin\javac.exe" -version | Out-String).Trim()
    if ($v -match 'javac (17|18|19|20|21|22)(\.|$)') { return $j }
  }
}
try {
  $jdk = Find-Jdk
  if (!$jdk) {
    if (!(Get-Command winget -ErrorAction SilentlyContinue)) { throw 'Install Temurin JDK 17 manually and set JAVA_HOME.' }
    if ((Read-Host 'Install Eclipse Temurin JDK 17 with winget? (E/H)') -ne 'E') { throw 'JDK installation cancelled.' }
    Run 'winget' @('install','--id','EclipseAdoptium.Temurin.17.JDK','-e')
    $jdk = Find-Jdk
    if (!$jdk) { throw 'JDK not found. Set JAVA_HOME and rerun.' }
  }
  $env:JAVA_HOME = $jdk
  $env:PATH = "$jdk\bin;$env:PATH"
  $env:ANDROID_HOME = $sdk
  $env:ANDROID_SDK_ROOT = $sdk
  $manager = Join-Path $sdk 'cmdline-tools\latest\bin\sdkmanager.bat'
  if (!(Test-Path $manager)) {
    $zip = Join-Path $root 'android-tools.zip'
    Download-Checked 'https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip' '90ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a' $zip
    $temp = Join-Path $root 'android-tools-extract'
    Expand-Archive $zip $temp -Force
    New-Item -ItemType Directory -Force (Join-Path $sdk 'cmdline-tools') | Out-Null
    $latest = Join-Path $sdk 'cmdline-tools\latest'
    if (Test-Path $latest) { throw "Incomplete SDK folder: $latest. Remove it manually and retry." }
    Move-Item (Join-Path $temp 'cmdline-tools') $latest
  }
  Write-Host 'Review and accept Android SDK licenses if you agree.'
  Run $manager @("--sdk_root=$sdk",'--licenses')
  Run $manager @("--sdk_root=$sdk",'platform-tools','platforms;android-35','build-tools;35.0.0')
  if (!(Test-Path $gradle)) {
    $zip = Join-Path $root 'gradle-8.9-bin.zip'
    Download-Checked 'https://services.gradle.org/distributions/gradle-8.9-bin.zip' 'd725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab' $zip
    Expand-Archive $zip $root -Force
  }
  if (Test-Path 'android\local.properties') { throw 'android/local.properties exists. Check sdk.dir or temporarily move this file before running.' }
  Run $gradle @('--no-daemon','-p','android','assembleDebug')
  $apk = 'android\app\build\outputs\apk\debug\app-debug.apk'
  if (!(Test-Path $apk)) { throw 'APK missing after build.' }
  Run (Join-Path $sdk 'build-tools\35.0.0\apksigner.bat') @('verify','--verbose',$apk)
  Copy-Item $apk 'Hizir-Bey-Akilli-Mutfak-v0.5.4-debug.apk' -Force
  Write-Host 'APK built and signature verified: Hizir-Bey-Akilli-Mutfak-v0.5.4-debug.apk'
} catch { Write-Host $_ -ForegroundColor Red; exit 1 }
