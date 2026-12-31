Write-Host '[LocalGen AI] Stopping cloudflared tunnel (if running)...'
Get-Process -Name cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force

Write-Host '[LocalGen AI] Stopping LocalGen AI Gateway on port 3001 (if running)...'
$conn = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
if ($conn) {
  foreach ($c in $conn) {
    Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
  }
  Write-Host '[LocalGen AI] Gateway stopped.' -ForegroundColor Green
} else {
  Write-Host '[LocalGen AI] No gateway listener found on 127.0.0.1:3001.'
}

Write-Host '[LocalGen AI] Note: ComfyUI (127.0.0.1:8188) was left untouched.'
