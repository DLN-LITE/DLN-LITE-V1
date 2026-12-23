/**
 * sync-wallet.js
 * Syncs backend/wallet/ with the currently running Hyperledger Fabric network:
 *   1. Imports Org1 cryptogen Admin@org1.dln.com into wallet/admin.id
 *   2. Registers & enrolls real X.509 role identities with ABAC attributes (ecert: true):
 *        - shipper       (Org1MSP, role=shipper)
 *        - carrier       (Org1MSP, role=carrier)
 *        - customs       (Org1MSP, role=customs)
 *        - carrier-org2  (Org2MSP, role=carrier)
 *
 * Usage (from repo root or backend/):
 *   node backend/scripts/sync-wallet.js
 *   node scripts/sync-wallet.js
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const FabricCAServices = require("fabric-ca-client");
const { Wallets } = require("fabric-network");

const NETWORK_DIR = path.resolve(__dirname, "../../blockchain/network");
const CCP_PATH = path.join(NETWORK_DIR, "connection-profile.json");
const WALLET_PATH = path.resolve(__dirname, "../wallet");

const ORG_ADMIN_CERT = path.join(
  NETWORK_DIR,
  "crypto-config/peerOrganizations/org1.dln.com/users/Admin@org1.dln.com/msp/signcerts/Admin@org1.dln.com-cert.pem"
);
const ORG_ADMIN_KEY = path.join(
  NETWORK_DIR,
  "crypto-config/peerOrganizations/org1.dln.com/users/Admin@org1.dln.com/msp/keystore/priv_sk"
);

const ORG_CA_CERTS = {
  Org1MSP: path.join(
    NETWORK_DIR,
    "crypto-config/peerOrganizations/org1.dln.com/ca/ca.org1.dln.com-cert.pem"
  ),
  Org2MSP: path.join(
    NETWORK_DIR,
    "crypto-config/peerOrganizations/org2.dln.com/ca/ca.org2.dln.com-cert.pem"
  ),
};

const ROLE_IDENTITIES = [
  {
    walletLabel: "shipper",
    enrollmentId: "dln-shipper",
    role: "shipper",
    mspId: "Org1MSP",
    caKey: "ca.org1.dln.com",
    affiliation: "org1.department1",
  },
  {
    walletLabel: "carrier",
    enrollmentId: "dln-carrier",
    role: "carrier",
    mspId: "Org1MSP",
    caKey: "ca.org1.dln.com",
    affiliation: "org1.department1",
  },
  {
    walletLabel: "customs",
    enrollmentId: "dln-customs",
    role: "customs",
    mspId: "Org1MSP",
    caKey: "ca.org1.dln.com",
    affiliation: "org1.department1",
  },
  {
    walletLabel: "carrier-org2",
    enrollmentId: "dln-carrier-org2",
    role: "carrier",
    mspId: "Org2MSP",
    caKey: "ca.org2.dln.com",
    affiliation: "org2.department1",
  },
];

function isSignedByCurrentCA(certPem, caCertPath) {
  if (!fs.existsSync(caCertPath)) return false;
  try {
    const cert = new crypto.X509Certificate(certPem);
    const caCert = new crypto.X509Certificate(fs.readFileSync(caCertPath, "utf8"));
    return cert.verify(caCert.publicKey);
  } catch {
    return false;
  }
}

async function syncAdminIdentity(wallet) {
  if (!fs.existsSync(ORG_ADMIN_CERT) || !fs.existsSync(ORG_ADMIN_KEY)) {
    throw new Error(
      `Missing crypto-config Admin cert/key at ${ORG_ADMIN_CERT}. Start the Fabric network first.`
    );
  }

  const identity = {
    credentials: {
      certificate: fs.readFileSync(ORG_ADMIN_CERT, "utf8"),
      privateKey: fs.readFileSync(ORG_ADMIN_KEY, "utf8"),
    },
    mspId: "Org1MSP",
    type: "X.509",
  };

  await wallet.put("admin", identity);
  console.log("✅ Synced wallet/admin.id from crypto-config (Admin@org1.dln.com)");
}

async function getCaAdminContext(ca, mspId, memWallet, caKey) {
  const adminLabel = `ca-admin-${caKey}`;
  const enrollment = await ca.enroll({
    enrollmentID: "admin",
    enrollmentSecret: "adminpw",
  });

  if (!isSignedByCurrentCA(enrollment.certificate, ORG_CA_CERTS[mspId])) {
    throw new Error(
      `${caKey} is NOT signing with crypto-config root CA (${ORG_CA_CERTS[mspId]}). ` +
        `Restart the Fabric CA containers using the updated docker/fabric-docker-compose.yml.`
    );
  }

  const adminIdentity = {
    credentials: {
      certificate: enrollment.certificate,
      privateKey: enrollment.key.toBytes(),
    },
    mspId,
    type: "X.509",
  };

  await memWallet.put(adminLabel, adminIdentity);
  const provider = memWallet.getProviderRegistry().getProvider(adminIdentity.type);
  return provider.getUserContext(adminIdentity, adminLabel);
}

async function ensureRoleIdentity(wallet, ccp, memWallet, adminCtxCache, cfg) {
  const existing = await wallet.get(cfg.walletLabel);
  if (existing && isSignedByCurrentCA(existing.credentials.certificate, ORG_CA_CERTS[cfg.mspId])) {
    console.log(`⏭️  wallet/${cfg.walletLabel}.id already valid (${cfg.mspId}, role=${cfg.role})`);
    return;
  }

  const caInfo = ccp.certificateAuthorities[cfg.caKey];
  if (!caInfo) {
    throw new Error(`CA ${cfg.caKey} missing from ${CCP_PATH}`);
  }

  const ca = new FabricCAServices(caInfo.url, { verify: false }, caInfo.caName);

  if (!adminCtxCache.has(cfg.caKey)) {
    const adminCtx = await getCaAdminContext(ca, cfg.mspId, memWallet, cfg.caKey);
    adminCtxCache.set(cfg.caKey, adminCtx);
  }
  const adminUser = adminCtxCache.get(cfg.caKey);

  const secret = `${cfg.role}pw-dln`;
  try {
    await ca.register(
      {
        affiliation: cfg.affiliation,
        enrollmentID: cfg.enrollmentId,
        enrollmentSecret: secret,
        role: "client",
        maxEnrollments: -1,
        attrs: [{ name: "role", value: cfg.role, ecert: true }],
      },
      adminUser
    );
  } catch (err) {
    const msg = String(err.message || err);
    if (!/already registered/i.test(msg)) {
      throw err;
    }
    // Identity already exists in CA; update its secret & role attribute via identityService
    const identityService = ca.newIdentityService();
    await identityService.update(
      cfg.enrollmentId,
      {
        secret,
        maxEnrollments: -1,
        attrs: [{ name: "role", value: cfg.role, ecert: true }],
      },
      adminUser
    );
  }

  const enrollment = await ca.enroll({
    enrollmentID: cfg.enrollmentId,
    enrollmentSecret: secret,
    attr_reqs: [{ name: "role", optional: false }],
  });

  if (!isSignedByCurrentCA(enrollment.certificate, ORG_CA_CERTS[cfg.mspId])) {
    throw new Error(
      `Enrolled certificate for ${cfg.walletLabel} did not verify against ${cfg.mspId} root CA.`
    );
  }

  await wallet.put(cfg.walletLabel, {
    credentials: {
      certificate: enrollment.certificate,
      privateKey: enrollment.key.toBytes(),
    },
    mspId: cfg.mspId,
    type: "X.509",
  });

  console.log(`✅ Enrolled wallet/${cfg.walletLabel}.id (${cfg.mspId}, role=${cfg.role})`);
}

async function main() {
  fs.mkdirSync(WALLET_PATH, { recursive: true });
  const wallet = await Wallets.newFileSystemWallet(WALLET_PATH);

  // 1. Always sync Org1 cryptogen admin cert
  await syncAdminIdentity(wallet);

  // 2. Enroll role-based ABAC identities from Fabric CAs
  if (!fs.existsSync(CCP_PATH)) {
    throw new Error(`Connection profile not found: ${CCP_PATH}`);
  }
  const ccp = JSON.parse(fs.readFileSync(CCP_PATH, "utf8"));
  const memWallet = await Wallets.newInMemoryWallet();
  const adminCtxCache = new Map();

  let caErrors = 0;
  for (const cfg of ROLE_IDENTITIES) {
    try {
      await ensureRoleIdentity(wallet, ccp, memWallet, adminCtxCache, cfg);
    } catch (err) {
      caErrors += 1;
      console.error(`❌ Failed to enroll ${cfg.walletLabel}: ${err.message}`);
    }
  }

  if (caErrors > 0) {
    console.error(
      `\n⚠️  ${caErrors} role identity error(s). Make sure ca.org1.dln.com (7054) and ca.org2.dln.com (8054) are running with the updated docker/fabric-docker-compose.yml.`
    );
    process.exit(1);
  }

  console.log("\n🎉 All Fabric identities synced & verified against crypto-config root CAs.");
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`❌ sync-wallet failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { main };
