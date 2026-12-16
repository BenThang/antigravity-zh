$ErrorActionPreference = "Stop"

$RepoZip = "https://github.com/BenThang/antigravity-zh/archive/refs/heads/main.zip"
$RepoUrl = "https://github.com/BenThang/antigravity-zh.git"
$DefaultDir = Join-Path $env:USERPROFILE ".antigravity-zh"

$IsLocalRepo = (Test-Path ".\package.json") -and ((Get-Content ".\package.json" -Raw) -match '"name":\s*"antigravity-zh"')

if ($IsLocalRepo) {
  $TargetDir = (Get-Location).Path
} else {
  $TargetDir = if ($env:ANTIGRAVITY_ZH_DIR) { $env:ANTIGRAVITY_ZH_DIR } else { $DefaultDir }
  if (Get-Command git -ErrorAction SilentlyContinue) {
    if (Test-Path (Join-Path $TargetDir ".git")) {
      Write-Host "[antigravity-zh] 正在更新本地仓库: $TargetDir"
      git -C $TargetDir pull --ff-only
    } else {
      Write-Host "[antigravity-zh] 正在克隆仓库到: $TargetDir"
      git clone --depth 1 $RepoUrl $TargetDir
    }
  } else {
    Write-Host "[antigravity-zh] 未检测到 git，正在下载压缩包到: $TargetDir"
    $TmpZip = Join-Path $env:TEMP "antigravity-zh-main.zip"
    $TmpExtract = Join-Path $env:TEMP "antigravity-zh-extract"
    Invoke-WebRequest -Uri $RepoZip -OutFile $TmpZip -UseBasicParsing
    if (Test-Path $TmpExtract) { Remove-Item $TmpExtract -Recurse -Force }
    Expand-Archive -Path $TmpZip -DestinationPath $TmpExtract -Force
    if (-not (Test-Path $TargetDir)) { New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null }
    Copy-Item -Path (Join-Path $TmpExtract "antigravity-zh-main\*") -Destination $TargetDir -Recurse -Force
    Remove-Item $TmpZip, $TmpExtract -Recurse -Force
  }
  Set-Location $TargetDir
}

if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Error "[antigravity-zh] 未检测到 Node.js / npm，请先安装 Node.js (https://nodejs.org/)。"
  exit 1
}

Write-Host "[antigravity-zh] 正在关闭运行中的 Antigravity（避免文件占用）..."
Get-Process -Name "Antigravity" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

Write-Host "[antigravity-zh] 正在安装依赖..."
npm install --no-audit --no-fund

Write-Host "[antigravity-zh] 正在打入汉化补丁..."
npm run patch

Write-Host "[antigravity-zh] 正在安装更新自动检测任务..."
npm run watch:install

Write-Host ""
Write-Host "[antigravity-zh] Windows 汉化安装完成！请重新打开 Antigravity 客户端。"
