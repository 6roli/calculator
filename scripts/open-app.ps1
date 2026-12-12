# Opens the calculator as its own window (Edge app mode), starting a local server if needed.
# Used by the Windows shortcut "Calculadora" (Ctrl + Alt + C). See README "Keyboard shortcut".
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 4176
$url = "http://localhost:$port/"

function Test-Server {
  try { (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200 } catch { $false }
}

if (-not (Test-Server)) {
  # Build once if there is no build yet (npm run build also runs the tests).
  if (-not (Test-Path (Join-Path $root 'dist\index.html'))) {
    Start-Process -FilePath 'npm.cmd' -ArgumentList 'run', 'build' -WorkingDirectory $root -WindowStyle Hidden -Wait
  }
  Start-Process -FilePath 'npx.cmd' -ArgumentList 'vite', 'preview', '--port', $port, '--strictPort' `
    -WorkingDirectory $root -WindowStyle Hidden
  for ($i = 0; $i -lt 40 -and -not (Test-Server); $i++) { Start-Sleep -Milliseconds 250 }
}

$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (Test-Path $edge) {
  Start-Process -FilePath $edge -ArgumentList "--app=$url", '--window-size=420,720'
} else {
  Start-Process $url
}
