param (
    [Parameter(Mandatory=$true)]
    [ValidateSet("puma", "tydo", "phongcach")]
    [string]$Client
)

$ErrorActionPreference = "Stop"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "   DEPLOYING FOR CLIENT: $Client" -ForegroundColor Cyan
Write-Host "=========================================="

# 1. Switch Environment
$EnvFile = ".env.$Client"
if (-not (Test-Path $EnvFile)) {
    Write-Error "Environment file $EnvFile not found!"
}

Write-Host "-> Switching .env configuration..."
Copy-Item -Path $EnvFile -Destination ".env" -Force

# 2. Build
Write-Host "-> Building application..."
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Error "Build failed!"
}

# 3. Deploy
Write-Host "-> Deploying to Firebase ($Client)..."
firebase deploy --only hosting --project $Client

Write-Host "==========================================" -ForegroundColor Green
Write-Host "   DEPLOYMENT SUCCESSFUL!" -ForegroundColor Green
Write-Host "=========================================="
