$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ScriptDir

Write-Host "[antigravity-zh] 正在关闭运行中的 Antigravity..."
Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

Write-Host "[antigravity-zh] 正在卸载更新自动检测任务..."
npm run watch:uninstall

Write-Host "[antigravity-zh] 正在还原官方原版 app.asar..."
npm run restore

Write-Host "[antigravity-zh] 已还原完成，请重新打开 Antigravity 客户端。"
