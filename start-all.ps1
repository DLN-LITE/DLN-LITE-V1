Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "   Starting DLN-Lite Full Stack" -ForegroundColor Cyan
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host ""

# 1. Start MongoDB
Write-Host "[1/5] Starting MongoDB (dln-mongo)..." -ForegroundColor Yellow
docker start dln-mongo 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    docker run -d --name dln-mongo -p 27017:27017 -e MONGO_INITDB_ROOT_USERNAME=admin -e MONGO_INITDB_ROOT_PASSWORD=dlnpassword mongo:latest | Out-Null
}
Write-Host "MongoDB is UP!" -ForegroundColor Green
Write-Host ""

# 2. Start Blockchain (in WSL Ubuntu) and sync wallet identities
Write-Host "[2/5] Starting Hyperledger Fabric Network (via WSL Ubuntu)..." -ForegroundColor Yellow
Write-Host "      This will take a minute or two. Please wait..." -ForegroundColor Gray
wsl -d Ubuntu -e bash -c "cd /mnt/c/Users/sujjw/Desktop/hmm/blockchain/blockchain/network && ./stop-network.sh && ./start-network.sh"
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Failed to start Hyperledger Fabric network." -ForegroundColor Red
    exit 1
}

Write-Host "Syncing Fabric wallet identities (admin, shipper, carrier, customs)..." -ForegroundColor Yellow
node backend\scripts\sync-wallet.js
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: Failed to sync Fabric wallet identities." -ForegroundColor Red
    exit 1
}
Write-Host "Blockchain Network and Wallet are UP!" -ForegroundColor Green
Write-Host ""

# 3. Start ML Service (FastAPI) in a new window
Write-Host "[3/5] Starting ML Service (Port 5000) in a new window..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd ml; python app.py"
Write-Host "ML Service launched!" -ForegroundColor Green
Write-Host ""

# 4. Start Backend in a new window
Write-Host "[4/5] Starting Node.js Backend (Port 4000) in a new window..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd backend; npm run dev"
Write-Host "Backend launched!" -ForegroundColor Green
Write-Host ""

# 5. Start Frontend in a new window
Write-Host "[5/5] Starting React Frontend (Port 3000) in a new window..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd frontend; npm start"
Write-Host "Frontend launched!" -ForegroundColor Green
Write-Host ""

Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "All services have been started!" -ForegroundColor Green
Write-Host "Check the newly opened terminal windows for real-time logs." -ForegroundColor Gray
Write-Host "===========================================" -ForegroundColor Cyan
