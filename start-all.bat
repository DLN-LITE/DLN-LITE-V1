@echo off
echo ===========================================
echo    Starting DLN-Lite Full Stack
echo ===========================================
echo.

echo [1/5] Starting MongoDB (dln-mongo)...
docker start dln-mongo >nul 2>&1 || docker run -d --name dln-mongo -p 27017:27017 -e MONGO_INITDB_ROOT_USERNAME=admin -e MONGO_INITDB_ROOT_PASSWORD=dlnpassword mongo:latest
echo MongoDB is UP!
echo.

echo [2/5] Starting Hyperledger Fabric Network (via WSL Ubuntu)...
echo       This will take a minute or two. Please wait...
wsl -d Ubuntu -e bash -c "cd /mnt/c/Users/sujjw/Desktop/hmm/blockchain/blockchain/network && ./stop-network.sh && ./start-network.sh"
if errorlevel 1 (
    echo ERROR: Failed to start Hyperledger Fabric network.
    pause
    exit /b 1
)
echo Syncing Fabric wallet identities (admin, shipper, carrier, customs)...
node backend\scripts\sync-wallet.js
if errorlevel 1 (
    echo ERROR: Failed to sync Fabric wallet identities.
    pause
    exit /b 1
)
echo Blockchain Network and Wallet are UP!
echo.

echo [3/5] Starting ML Service (Port 5000) in a new window...
start "DLN-Lite ML Service" cmd /c "cd ml && python app.py"
echo ML Service launched!
echo.

echo [4/5] Starting Node.js Backend (Port 4000) in a new window...
start "DLN-Lite Backend" cmd /c "cd backend && npm run dev"
echo Backend launched!
echo.

echo [5/5] Starting React Frontend (Port 3000) in a new window...
start "DLN-Lite Frontend" cmd /c "cd frontend && npm start"
echo Frontend launched!
echo.

echo ===========================================
echo All services have been started!
echo Check the newly opened terminal windows for real-time logs.
echo ===========================================
pause
