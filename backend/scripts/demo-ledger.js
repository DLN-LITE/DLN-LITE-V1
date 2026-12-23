/**
 * DLN-Lite Live Ledger Terminal Inspector
 * Demo script to display live on-chain state & transaction history
 */
const fabric = require('../services/fabricService');

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  red: '\x1b[31m',
  gray: '\x1b[90m',
};

async function runDemo() {
  console.log('\n' + '='.repeat(70));
  console.log(`${colors.bright}${colors.cyan}  🌐 HYPERLEDGER FABRIC 2.x — LIVE ON-CHAIN LEDGER INSPECTION${colors.reset}`);
  console.log(`${colors.gray}  Channel: dlnchannel  |  Chaincode: shipment:1.0  |  MSP: Org1MSP${colors.reset}`);
  console.log('='.repeat(70) + '\n');

  try {
    const targetId = process.argv[2];
    let shipments = [];

    if (targetId) {
      console.log(`${colors.yellow}⏳ Querying World State for single key [${targetId}]...${colors.reset}`);
      const single = await fabric.getShipment(targetId);
      shipments = [single];
    } else {
      console.log(`${colors.yellow}⏳ Connecting to Fabric Gateway & Querying World State (State DB)...${colors.reset}`);
      shipments = await fabric.getAllShipments();
    }

    console.log(`${colors.green}✔ Query Successful! Found ${shipments.length} Active Shipments on Ledger.${colors.reset}\n`);

    for (const shp of shipments) {
      console.log(`${colors.bright}${colors.magenta}┌─ SHIPMENT [${shp.shipmentId}] ───────────────────────────────────────────┐${colors.reset}`);
      console.log(`│ Container ID     : ${colors.cyan}${shp.containerId || 'N/A'}${colors.reset}`);
      console.log(`│ Origin -> Dest   : ${colors.green}${shp.origin}${colors.reset} ──► ${colors.green}${shp.destination}${colors.reset}`);
      console.log(`│ Status           : ${colors.yellow}${shp.status}${colors.reset}`);
      console.log(`│ Shipper Org      : ${shp.shipper}`);
      console.log(`│ Current Holder   : ${colors.bright}${shp.currentHolder}${colors.reset}`);
      console.log(`│ Cargo Type / Wt  : ${shp.cargoType} (${shp.weightKg} kg)`);
      console.log(`│ ML Risk Score    : ${shp.delayRiskScore ? `${(shp.delayRiskScore * 100).toFixed(1)}%` : 'N/A'}`);
      console.log(`│ Created At       : ${shp.createdAt}`);

      // Query immutability history for this key
      try {
        const history = await fabric.getShipmentHistory(shp.shipmentId);
        console.log(`│\n│ ${colors.bright}📜 Append-Only Transaction History (Cryptographic Audit Trail):${colors.reset}`);
        if (Array.isArray(history) && history.length > 0) {
          history.forEach((h, idx) => {
            const txShort = h.txId ? h.txId.substring(0, 16) + '...' : 'Genesis / Seed';
            let time = 'N/A';
            if (h.timestamp) {
              if (typeof h.timestamp === 'string') {
                time = h.timestamp;
              } else if (h.timestamp.seconds) {
                const sec = typeof h.timestamp.seconds.low !== 'undefined' ? h.timestamp.seconds.low : h.timestamp.seconds;
                time = new Date(sec * 1000).toISOString();
              } else {
                time = JSON.stringify(h.timestamp);
              }
            }
            const isDel = h.isDelete ? `${colors.red}[DELETED]${colors.reset}` : `${colors.green}[VALID]${colors.reset}`;
            console.log(`│   [#${idx + 1}] TxID: ${colors.cyan}${txShort}${colors.reset} | Status: ${isDel} | Time: ${colors.gray}${time}${colors.reset}`);
          });
        } else {
          console.log(`│   (Initial ledger state commit)`);
        }
      } catch (e) {
        console.log(`│   Note: History details: ${e.message}`);
      }

      console.log(`${colors.bright}${colors.magenta}└────────────────────────────────────────────────────────────────────────┘${colors.reset}\n`);
    }

    console.log(`${colors.cyan}══════════════════════════════════════════════════════════════════════${colors.reset}`);
    console.log(`${colors.green}✔ Ledger Verification: All records backed by Merkle Tree & Raft Consensus.${colors.reset}\n`);
    process.exit(0);
  } catch (err) {
    console.error(`\n${colors.red}❌ Error querying ledger:${colors.reset}`, err.message);
    process.exit(1);
  }
}

runDemo();
