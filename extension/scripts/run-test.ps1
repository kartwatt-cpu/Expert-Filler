param(
  [string]$BrowserPath = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  [int]$CdpPort = 9225,
  [int]$HttpPort = 18765,
  [switch]$KeepProfile
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$logDirectory = Join-Path $root "log"
$logPath = Join-Path $logDirectory ("e2e-" + (Get-Date -Format "yyyyMMdd-HHmmssfff") + ".log")
$profile = Join-Path $env:TEMP ("resume-filler-e2e-" + [guid]::NewGuid().ToString("N"))
$browser = $null
$server = $null

New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null

function Write-RunLog([object]$message) {
  $line = [string]$message
  Write-Host $line
  Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
}

function Wait-Url([string]$url, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    try {
      return Invoke-RestMethod -Uri $url -TimeoutSec 2
    } catch {
      Start-Sleep -Milliseconds 300
    }
  }
  throw "Timed out waiting for $url"
}

try {
  Write-RunLog "E2E log: $logPath"

  New-Item -ItemType Directory -Path $profile -Force | Out-Null

  $server = Start-Process -FilePath "python" `
    -ArgumentList "-m", "http.server", "$HttpPort", "--bind", "127.0.0.1" `
    -WorkingDirectory $root -PassThru -WindowStyle Hidden

  Start-Sleep -Milliseconds 500
  Wait-Url "http://127.0.0.1:$HttpPort/test/form.html" 8 | Out-Null

  $browserArgs = @(
    "--user-data-dir=$profile",
    "--load-extension=$root",
    "--remote-debugging-port=$CdpPort",
    "--remote-allow-origins=*",
    "--no-first-run",
    "--no-default-browser-check",
    "--headless=new",
    "--disable-gpu",
    "--disable-sync",
    "--window-size=1280,900",
    "about:blank"
  )
  $browser = Start-Process -FilePath $BrowserPath -ArgumentList $browserArgs -PassThru -WindowStyle Hidden
  Wait-Url "http://127.0.0.1:$CdpPort/json/version" 15 | Out-Null

  $env:CDP_HTTP = "http://127.0.0.1:$CdpPort"
  $env:TEST_URL = "http://127.0.0.1:$HttpPort/test/form.html"
  $testOutput = & node (Join-Path $PSScriptRoot "test.mjs") 2>&1
  $testExitCode = $LASTEXITCODE
  foreach ($line in $testOutput) {
    Write-RunLog $line
  }
  if ($testExitCode -ne 0) { throw "E2E test failed with exit code $testExitCode" }
  Write-RunLog "Test process exit code: 0"
} catch {
  Write-RunLog "ERROR: $($_.Exception.Message)"
  throw
} finally {
  if ($browser) {
    Stop-Process -Id $browser.Id -Force -ErrorAction SilentlyContinue
  }
  if ($server) {
    Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
  }
  if (-not $KeepProfile -and (Test-Path $profile)) {
    Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
  } elseif (Test-Path $profile) {
    Write-RunLog "Test profile kept at: $profile"
  }
  Write-RunLog "E2E process finished."
}
