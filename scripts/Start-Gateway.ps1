$ErrorActionPreference = 'Stop'

$GatewayDir = Resolve-Path (Join-Path $PSScriptRoot '..\gateway')
Write-Host '[LocalGen AI] Checking ComfyUI health at http://127.0.0.1:8188/system_stats ...'
try {
  $stats = Invoke-RestMethod -Uri 'http://127.0.0.1:8188/system_stats' -TimeoutSec 4
  Write-Host "[LocalGen AI] ComfyUI v$($stats.system.comfyui_version) is online." -ForegroundColor Green
} catch {
  Write-Warning 'ComfyUI is not reachable at 127.0.0.1:8188. Gateway will start in disconnected state until ComfyUI is launched.'
}

Set-Location $GatewayDir
if (-not (Test-Path 'dist\server.js')) {
  Write-Host '[LocalGen AI] Building gateway...'
  npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw 'Gateway build failed' }
}

Write-Host '[LocalGen AI] Starting LocalGen AI Gateway on http://127.0.0.1:3001 ...'
node dist/server.js
