param([Parameter(Mandatory=$true)][string]$ConfigPath)

$ErrorActionPreference = 'Stop'
$releases = 'https://raw.githubusercontent.com/hackedmylife/HizirBey-projeleri/main/'
$package = 'com.hizir.mutfak'
$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json

function Write-Status([string]$message) {
    $path = Join-Path $config.workingDirectory 'status.json'
    @{at=(Get-Date).ToString('o'); message=$message} | ConvertTo-Json -Compress |
        Set-Content -LiteralPath $path -Encoding UTF8
}

$candidate = $null
try {
    $env:JAVA_HOME = $config.javaHome
    $env:ANDROID_USER_HOME = $config.adbHome
    $env:PATH = (Join-Path $config.javaHome 'bin') + ';' + $env:PATH
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $target = @('-P', [string]$config.adbPort, '-s', [string]$config.serial)
    if ($config.signerSha256 -notmatch '^[0-9a-f]{64}$') { throw 'Signing certificate pin is invalid.' }
    $state = & $config.adb @target get-state 2>$null
    if ($LASTEXITCODE -or $state -ne 'device') {
        Write-Status 'Waiting for the authorized Android device.'
        exit 0
    }

    $details = & $config.adb @target shell dumpsys package $package
    $installed = [regex]::Match(($details -join [Environment]::NewLine), '(?m)^\s*versionCode=(\d+)')
    if (!$installed.Success) { throw 'Installed Hızır Bey package not found.' }
    $url = $releases + 'akilli-mutfak/update.json?check=' + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $manifest = (Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 15 -MaximumRedirection 0).Content |
        ConvertFrom-Json
    $code = 0
    if ($manifest.schema -ne 1 -or $manifest.package -cne $package -or
        ![int]::TryParse([string]$manifest.versionCode, [ref]$code) -or $code -lt 1 -or
        $manifest.versionName -notmatch '^\d+\.\d+\.\d+$' -or
        $manifest.sha256 -notmatch '^[0-9a-f]{64}$' -or $manifest.signerSha256 -ne $config.signerSha256) {
        throw 'Update manifest did not match the expected package and signature.'
    }
    $fileName = 'Hizir-Bey-Akilli-Mutfak-v' + $manifest.versionName + '-debug.apk'
    if ($manifest.apk -cne ('paketler/' + $fileName)) { throw 'Unexpected APK path.' }
    if ($code -le [int]$installed.Groups[1].Value) {
        Write-Status ('Current release is installed. Release version code: ' + $code)
        exit 0
    }

    $candidate = Join-Path $config.workingDirectory ($fileName + '.part.apk')
    Invoke-WebRequest -UseBasicParsing -Uri ($releases + $manifest.apk) -OutFile $candidate -TimeoutSec 35 -MaximumRedirection 0
    if ((Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash -ne $manifest.sha256) {
        throw 'APK SHA-256 verification failed.'
    }
    $signature = & $config.apksigner verify --print-certs $candidate
    if ($LASTEXITCODE -or !($signature -match ('^Signer #1 certificate SHA-256 digest: ' + $config.signerSha256 + '$')) -or
        @($signature -match '^Signer #\d+ certificate SHA-256 digest:').Count -ne 1) {
        throw 'APK signer verification failed.'
    }
    $badging = & $config.aapt dump badging $candidate
    $metadata = "package: name='$package' versionCode='$code' versionName='$($manifest.versionName)'"
    if ($LASTEXITCODE -or !($badging -like ($metadata + '*'))) {
        throw 'APK package and version verification failed.'
    }
    $result = & $config.adb @target install -r $candidate 2>&1
    if ($LASTEXITCODE -or !($result -match '^Success\s*$')) { throw 'ADB did not install the verified APK.' }
    $updated = & $config.adb @target shell dumpsys package $package
    if ($LASTEXITCODE -or !(($updated -join [Environment]::NewLine) -match "(?m)^\s*versionCode=$code\b")) {
        throw 'Installed version did not match after update.'
    }
    Write-Status ('Installed: ' + $manifest.versionName + ' (version code ' + $code + ')')
} catch {
    Write-Status $_.Exception.Message
    exit 1
} finally {
    if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
        Remove-Item -LiteralPath $candidate
    }
}
