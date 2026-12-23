# DLN-Lite: Decentralised Logistics Network

DLN-Lite is a full-stack hybrid blockchain logistics platform combining **Hyperledger Fabric 2.5** (immutable shipment ledger with real X.509 Attribute-Based Access Control), **MongoDB** (off-chain metadata and encrypted identities), a **Node.js / Express** API gateway, a **Python FastAPI + XGBoost** delay prediction service enriched with live **Open-Meteo** maritime weather and port congestion telemetry, and a **React** role-gated operations dashboard.

---

## Key Features

- **Real Hyperledger Fabric 2.5 Ledger**: 2 peer organizations (`Org1MSP`, `Org2MSP`), 1 orderer (`OrdererMSP`), 2 Fabric CAs (`ca-org1`, `ca-org2`), channel `dlnchannel`, and Go chaincode `shipment:1.0`.
- **On-Chain ABAC / RBAC Enforcement**: The Go smart contract enforces certificate attributes directly at endorsement time:
  - Only `role=shipper` can call `CreateShipment`.
  - Only `role=carrier` belonging to the shipment's `currentHolder` org MSP can call `TransferCustody`.
  - The UI matches these rules: only the **Shipper** role sees the **New shipment** buttons and creation form.
- **Hybrid Storage**: Critical shipment state, custody transfers, milestone events, and transaction IDs live on-chain; bulky notes, documents, and contact details live off-chain in MongoDB.
- **XGBoost Delay Prediction + Live Maritime Telemetry**:
  - Real-time port weather (wind speed, temperature, storm severity) from the Open-Meteo API.
  - Nautical sea-lane distance estimates and dynamic port congestion calculation.
  - Automatic delay probability scoring on shipment creation, manual simulation, route optimization, and disruption feeds.
- **Cryptographic Immutability Verifier**: Compares candidate payloads against the raw on-chain ledger state via `VerifyIntegrity` with live browser **SHA-256** hashing (`crypto.subtle`).
- **Role-Gated React Dashboard**: Shipper, Carrier, and Customs views with **Light / Dark mode** featuring a radial veil View Transition expanding from the header toggle button.
- **Terminal Ledger Inspector**: Formatted CLI script (`backend/scripts/demo-ledger.js`) to display live world state and append-only transaction history during demos.

---

## Architecture & Ports

| Layer | Technology | Container / Process | Port |
| --- | --- | --- | --- |
| Orderer | Hyperledger Fabric Orderer 2.5 | `orderer.dln.com` | `7050` |
| Org1 Peer | Hyperledger Fabric Peer 2.5 | `peer0.org1.dln.com` | `7051` |
| Org2 Peer | Hyperledger Fabric Peer 2.5 | `peer0.org2.dln.com` | `9051` |
| Org1 CA | Hyperledger Fabric CA 1.5 | `ca.org1.dln.com` | `7054` |
| Org2 CA | Hyperledger Fabric CA 1.5 | `ca.org2.dln.com` | `8054` |
| Fabric CLI | Hyperledger Fabric Tools 2.5 | `cli` | — |
| Off-Chain DB | MongoDB | `dln-mongo` | `27017` |
| ML Service | Python FastAPI + XGBoost | `ml/app.py` | `5000` |
| Backend API | Node.js + Express + `fabric-network` | `backend/server.js` | `4000` |
| Frontend UI | React 18 (custom CSS theme tokens) | `frontend/` | `3000` |

> **Note:** `ca.org1.dln.com` and `ca.org2.dln.com` are configured in `docker/fabric-docker-compose.yml` to sign with the real `crypto-config` root CA certificates (`--ca.certfile` / `--ca.keyfile`), so every user identity enrolled via `backend/scripts/sync-wallet.js` is trusted by the channel peers.

---

## Project File Structure

```text
blockchain/
├── start-all.bat                    # Automated Windows launcher (Mongo + Fabric + Wallet + ML + API + UI)
├── start-all.ps1                    # Automated PowerShell launcher (same workflow as start-all.bat)
├── README.md
├── render.yaml                      # Cloud deployment config
├── jest.config.json                 # Backend test config
├── pytest.ini                       # ML test config
│
├── blockchain/
│   ├── chaincode/
│   │   └── shipment/
│   │       ├── shipment.go          # Go smart contract (ABAC, InitLedger, CRUD, History, VerifyIntegrity)
│   │       ├── go.mod
│   │       └── go.sum
│   └── network/
│       ├── start-network.sh         # Generates crypto, genesis/channel tx, starts Docker, deploys chaincode
│       ├── stop-network.sh          # Tears down Fabric containers, crypto-config, artifacts, chaincode images
│       ├── install-fabric.sh        # Downloads Hyperledger Fabric binaries
│       ├── configtx.yaml            # Channel & genesis block definitions
│       ├── crypto-config.yaml       # Org/peer/orderer identity topology
│       ├── connection-profile.json  # Node.js Fabric SDK gateway connection profile
│       ├── config/                  # Fabric core, orderer, and configtx configs
│       ├── channel-artifacts/       # Generated genesis.block & dlnchannel.tx
│       └── crypto-config/           # Generated MSP & TLS certificates (created by start-network.sh)
│
├── docker/
│   └── fabric-docker-compose.yml    # Orderer, peer0.org1, peer0.org2, ca.org1, ca.org2, cli
│
├── backend/
│   ├── server.js                    # Express entry point (port 4000)
│   ├── package.json
│   ├── .env                         # Local environment config (not for committing secrets)
│   ├── .env.example                 # Environment template
│   ├── testFabric.js                # Quick Fabric connectivity check
│   ├── models/
│   │   ├── AuthUser.js              # User accounts + encrypted Fabric identity (with memory fallback)
│   │   └── ShipmentMeta.js          # Off-chain shipment metadata (notes, docs, contacts)
│   ├── routes/
│   │   ├── shipmentRoutes.js        # Shipment CRUD, events, custody transfer, deliver, status, verify
│   │   ├── mlRoutes.js              # Single, manual, and batch ML delay predictions
│   │   ├── analyticsRoutes.js       # Summary KPIs, risk distribution, routes, live disruptions & congestion
│   │   ├── healthRoutes.js          # Live health check for API, MongoDB, ML service, and Fabric
│   │   ├── authRoutes.js            # Register / login / session endpoints
│   │   └── chatRoutes.js            # Operations copilot endpoint (Groq or local DB fallback)
│   ├── services/
│   │   ├── fabricService.js         # Fabric Gateway wrapper, role wallet resolution, health & mock fallback
│   │   ├── caService.js             # Fabric CA client & AES-256-GCM MongoWallet adapter
│   │   ├── mlService.js             # Feature enrichment + FastAPI client (with heuristic fallback)
│   │   └── maritimeService.js       # Open-Meteo live weather, sea-lane distances, dynamic port congestion
│   ├── scripts/
│   │   ├── sync-wallet.js           # Syncs admin.id and enrolls shipper, carrier, customs, carrier-org2
│   │   └── demo-ledger.js           # Formatted terminal viewer for live on-chain state & audit trail
│   ├── utils/
│   │   ├── db.js                    # MongoDB connection manager (with in-memory fallback)
│   │   └── logger.js                # Winston logger
│   └── wallet/                      # Enrolled Fabric X.509 identities (generated by sync-wallet.js)
│       ├── admin.id
│       ├── shipper.id
│       ├── carrier.id
│       ├── carrier-org2.id
│       └── customs.id
│
├── ml/
│   ├── app.py                       # FastAPI server (port 5000): /predict, /batch-predict, /health, /model-info
│   ├── predictor.py                 # XGBoost inference & feature importance wrapper
│   ├── train_model.py               # Model training script
│   ├── utils.py                     # Encoders and preprocessing helpers
│   ├── requirements.txt
│   ├── data/
│   │   └── synthetic_shipments.csv
│   └── models/
│       └── xgboost_model.pkl
│
├── frontend/
│   ├── package.json
│   ├── nginx.conf
│   ├── public/
│   │   └── index.html               # Includes pre-paint theme script (no flash on reload)
│   └── src/
│       ├── index.js                 # React root & font imports (Inter, JetBrains Mono)
│       ├── App.js                   # React Router routes
│       ├── components/
│       │   ├── Layout.js            # Sidebar, header, role switcher, Light/Dark radial veil toggle
│       │   └── ui/                  # Shared UI primitives (Card, Badge, Button, RiskBar, Timeline, etc.)
│       ├── pages/
│       │   ├── Dashboard.js         # Role-tailored overview & fleet status
│       │   ├── ShipmentList.js      # Filterable ledger shipment table
│       │   ├── ShipmentDetail.js    # Events, custody transfer, delivery, audit trail
│       │   ├── CreateShipment.js    # Shipper-only registration form with live ML risk preview
│       │   ├── Analytics.js         # Risk & route analytics charts
│       │   ├── RiskPredictor.js     # Interactive XGBoost predictor + live port congestion telemetry
│       │   ├── RouteOptimizer.js    # Route comparison ranked by predicted delay risk
│       │   ├── DisruptionFeed.js    # Live Open-Meteo alerts + high-risk ledger shipments
│       │   └── ImmutabilityDemo.js  # On-chain tamper detection & live SHA-256 hash verifier
│       ├── services/
│       │   └── api.js               # Axios client (auto-attaches x-user-role / x-user-org headers)
│       └── styles/
│           └── minimal.css          # Theme tokens (light/dark), layout, and View Transition styles
│
├── scripts/
│   ├── seedData.js                  # Seeds sample shipments, events, and ML scores via REST API
│   └── enrollAdmin.js               # Legacy admin enrollment helper
├── data/
│   └── synthetic_shipments.csv
├── models/
│   └── xgboost_model.pkl
├── docs/
│   └── SETUP.md
└── tests/
    ├── backend/shipment.test.js
    ├── blockchain/shipment_test.go
    └── ml/test_predictor.py
```

---

## Prerequisites

1. **Docker Desktop** (running, with **WSL2 Integration** enabled for Ubuntu).
2. **WSL2 with Ubuntu** installed (do **not** use the internal `docker-desktop` distro).
3. **Node.js** v18+ and **npm**.
4. **Python** 3.11+ (with packages from `ml/requirements.txt`).
5. **Go** 1.19+ (inside WSL, if modifying/rebuilding chaincode).

---

## How to Start the Project

### Option 1 — One-Command Full Start (Fresh Network, Windows)

Starts MongoDB, rebuilds the Fabric network in WSL Ubuntu, syncs all ABAC wallet identities, and launches the ML service, backend, and frontend in separate windows:

```cmd
start-all.bat
```

Or in PowerShell:

```powershell
.\start-all.ps1
```

> **Tip:** Make sure **Docker Desktop** is open before running the script. Note that `start-all.bat` / `start-all.ps1` run `stop-network.sh && start-network.sh`, which resets the blockchain ledger to the seeded state (`SHP-001`, `SHP-002`).

---

### Option 2 — Fast Restart (Keep Existing Ledger Data)

If your containers already exist from a previous run and you want to keep all created shipments and blocks:

```powershell
# 1. Start MongoDB + all Fabric containers
docker start dln-mongo orderer.dln.com peer0.org1.dln.com peer0.org2.dln.com ca.org1.dln.com ca.org2.dln.com cli

# 2. (Optional) Verify wallet identities match current network
node backend\scripts\sync-wallet.js
```

Then start the 3 app processes in separate terminals:
- **ML Service:** `cd ml && python app.py`
- **Backend:** `cd backend && npm run dev`
- **Frontend:** `cd frontend && npm start`

---

### Option 3 — Manual Step-by-Step Setup (From Scratch)

#### 1. Start MongoDB
```powershell
docker start dln-mongo
# If the container does not exist yet:
docker run -d --name dln-mongo -p 27017:27017 -e MONGO_INITDB_ROOT_USERNAME=admin -e MONGO_INITDB_ROOT_PASSWORD=dlnpassword mongo:latest
```

#### 2. Start Hyperledger Fabric (WSL Ubuntu)
```powershell
wsl -d Ubuntu
```
```bash
cd /mnt/c/Users/sujjw/Desktop/hmm/blockchain/blockchain/network
chmod +x stop-network.sh start-network.sh
./stop-network.sh && ./start-network.sh
```

#### 3. Sync Wallet & Enroll ABAC Role Identities (PowerShell)
```powershell
cd c:\Users\sujjw\Desktop\hmm\blockchain
node backend\scripts\sync-wallet.js
```
This syncs `admin.id` from `crypto-config` and enrolls `shipper.id`, `carrier.id`, `customs.id`, and `carrier-org2.id` with embedded `role` attributes verified against your network's root CAs.

#### 4. Start the ML Service (Terminal 1 — Port `5000`)
```powershell
cd c:\Users\sujjw\Desktop\hmm\blockchain\ml
# First time only:
pip install -r requirements.txt

python app.py
```

#### 5. Start the Node.js Backend (Terminal 2 — Port `4000`)
```powershell
cd c:\Users\sujjw\Desktop\hmm\blockchain\backend
# First time only:
npm install
copy .env.example .env

npm run dev
```

#### 6. Start the React Frontend (Terminal 3 — Port `3000`)
```powershell
cd c:\Users\sujjw\Desktop\hmm\blockchain\frontend
# First time only:
npm install

npm start
```

Open **`http://localhost:3000`**.

---

## Verify Everything Is Running (Real Fabric vs Fallback)

1. **Check all Docker containers are Up:**
   ```powershell
   docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
   ```
   Expect: `orderer.dln.com`, `peer0.org1.dln.com`, `peer0.org2.dln.com`, `ca.org1.dln.com`, `ca.org2.dln.com`, `cli`, and `dln-mongo`.

2. **Check Backend Health Endpoint:**
   Open `http://localhost:4000/api/health` — expect:
   ```json
   "services": {
     "api": "ok",
     "mongodb": "ok",
     "mlService": "ok",
     "blockchain": "ok"
   }
   ```
   *(If any service shows `"fallback"` or `"down"`, check its terminal logs.)*

3. **Check ML Service:**
   Open `http://localhost:5000/health` — expect `"status": "ok"` and `"model_loaded": true`.

---

## Role-Based Identities (ABAC)

The header role switcher sends `x-user-role` on API calls so the backend signs each Fabric transaction with the matching X.509 certificate from `backend/wallet/`:

| Wallet Identity | Org MSP | Cert Attribute | Capabilities |
| --- | --- | --- | --- |
| `shipper.id` | `Org1MSP` | `role=shipper` | Create shipments (`CreateShipment`), record events, view ledger |
| `carrier.id` | `Org1MSP` | `role=carrier` | Transfer custody on `Org1MSP` shipments (e.g. `SHP-001`), record events |
| `carrier-org2.id` | `Org2MSP` | `role=carrier` | Transfer custody on `Org2MSP` shipments (e.g. `SHP-002`) |
| `customs.id` | `Org1MSP` | `role=customs` | Record customs inspection/clearance events, view ledger |
| `admin.id` | `Org1MSP` | `OU=admin` | Queries, ML risk updates, integrity verification |

- Switching to **Carrier** or **Customs** hides the **New shipment** buttons in the UI and restricts `/shipments/new`.
- Calling `POST /api/shipments` without `role=shipper` is rejected directly by the Go smart contract (`403` — `access denied: only users with the 'shipper' role can create shipments`).

---

## Demo: Inspect the Live Ledger in Terminal

#### Formatted DLN-Lite Inspector
```powershell
cd c:\Users\sujjw\Desktop\hmm\blockchain\backend
node scripts/demo-ledger.js           # All shipments + transaction history
node scripts/demo-ledger.js SHP-001   # Single shipment + history
```

#### Native Hyperledger Fabric CLI (Block Height & Hashes)
```powershell
# Show current block height, currentBlockHash, and previousBlockHash
docker exec cli peer channel getinfo -c dlnchannel

# Interactive shell inside the Fabric CLI container
docker exec -it cli bash
peer chaincode query -C dlnchannel -n shipment -c '{"Args":["GetAllShipments"]}'
peer chaincode query -C dlnchannel -n shipment -c '{"Args":["GetShipmentHistory","SHP-001"]}'
```

#### Seed Additional Sample Shipments (Optional)
```powershell
node scripts/seedData.js
```

---

## UI Theme Customization

Click the **Sun / Moon** icon in the top-right header to switch between Light and Dark mode. The choice is saved in `localStorage` (`dln-lite-theme`) and uses a native View Transitions radial veil expanding from the button.

To adjust the veil animation speed, edit `duration` (in milliseconds) in [`frontend/src/components/Layout.js`](frontend/src/components/Layout.js#L138):
```js
duration: 500,
easing: "cubic-bezier(0.22, 1, 0.36, 1)",
```

---

## Troubleshooting

- **`-sh: ./stop-network.sh: not found` in WSL**
  - Plain `wsl` opened the minimal `docker-desktop` distro (which has no `/bin/bash`). Always use `wsl -d Ubuntu` (or run `wsl --set-default Ubuntu`).
- **`creator org unknown, creator is malformed`**
  - Your `backend/wallet/` certificates are from an older network run. Re-run `node backend\scripts\sync-wallet.js`.
- **`access denied: only users with the 'shipper' role can create shipments`**
  - Make sure you switched the role dropdown to **Shipper**, and that `backend/wallet/shipper.id` exists (run `node backend\scripts\sync-wallet.js`).
- **CA containers restarted after updating `docker-compose`**
  - Run:
    ```powershell
    docker compose -f docker/fabric-docker-compose.yml up -d --force-recreate ca.org1.dln.com ca.org2.dln.com
    node backend\scripts\sync-wallet.js
    ```
- **MongoDB showing `"fallback"` in `/api/health`**
  - Start `dln-mongo` (`docker start dln-mongo`) and restart the backend.

---

## Cleanup

To stop and remove all Hyperledger Fabric containers, generated crypto material, channel artifacts, and chaincode images:

```bash
wsl -d Ubuntu -e bash -c "cd /mnt/c/Users/sujjw/Desktop/hmm/blockchain/blockchain/network && ./stop-network.sh"
```

To also stop MongoDB:

```powershell
docker stop dln-mongo
```

---

*Developed for research and demonstration purposes.*
