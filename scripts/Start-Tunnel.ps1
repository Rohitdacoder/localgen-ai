$ErrorActionPreference = 'Stop'

$Cloudflared = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $Cloudflared) {
  throw 'cloudflared is not installed. Install it with: winget install --id Cloudflare.cloudflared'
}

Write-Host '[LocalGen AI] Checking Gateway health at http://127.0.0.1:3001/api/health ...'
try {
  $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3001/api/health' -TimeoutSec 4
  Write-Host "[LocalGen AI] Gateway OK (ComfyUI connected: $($health.comfyuiConnected))." -ForegroundColor Green
} catch {
  throw 'LocalGen AI Gateway is not running on http://127.0.0.1:3001. Run Start-Gateway.ps1 first.'
}

Write-Host '[LocalGen AI] Starting Cloudflare Quick Tunnel -> http://127.0.0.1:3001 (ONLY gateway, never :8188 or :5173)...'
Write-Host '[LocalGen AI] Note: Quick Tunnel URLs (*.trycloudflare.com) are temporary and change on restart.' -ForegroundColor Yellow
& cloudflared tunnel --url http://127.0.0.1:3001
