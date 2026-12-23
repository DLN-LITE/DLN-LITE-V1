// ─────────────────────────────────────────────────────────────────────────────
// Shipment Routes
// All REST endpoints for shipment operations.
// Each route talks to the blockchain (via fabricService) and MongoDB.
// ─────────────────────────────────────────────────────────────────────────────

const express = require("express");
const { body, param, validationResult } = require("express-validator");
const { v4: uuidv4 } = require("uuid");
const router = express.Router();

const fabricService = require("../services/fabricService");
const mlService = require("../services/mlService");
const ShipmentMeta = require("../models/ShipmentMeta");
const logger = require("../utils/logger");

// Middleware to handle validation errors
const validate = (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
};

const VALID_ROLES = new Set(["shipper", "carrier", "customs", "admin"]);

function resolveActorIdentity(req, fallback = "admin") {
  const rawRole = String(req.headers["x-user-role"] || "").trim().toLowerCase();
  if (!rawRole) return fallback;
  if (rawRole === "carrier" && req.headers["x-user-org"] === "Org2MSP") {
    return "carrier-org2";
  }
  return VALID_ROLES.has(rawRole) ? rawRole : fallback;
}

function getErrorStatus(error) {
  const msg = String(error?.message || "").toLowerCase();
  if (msg.includes("access denied")) return 403;
  if (msg.includes("does not exist") || msg.includes("not found")) return 404;
  return 500;
}

function stripOffChainFields(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const { meta, ...onChain } = data;
  return onChain;
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/shipments
// Returns all shipments (from blockchain) with ML risk scores
// ─────────────────────────────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  try {
    const shipments = await fabricService.getAllShipments();

    // Attach MongoDB metadata (notes, documents, etc.) to each shipment
    const metas = await ShipmentMeta.find({
      shipmentId: { $in: shipments.map((s) => s.shipmentId) },
    }).lean();

    const metaMap = {};
    metas.forEach((m) => (metaMap[m.shipmentId] = m));

    const enriched = shipments.map((s) => ({
      ...s,
      meta: metaMap[s.shipmentId] || {},
    }));

    res.json({ success: true, count: enriched.length, data: enriched });
  } catch (error) {
    logger.error(`GET /shipments error: ${error.message}`);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/shipments/:id
// Returns a single shipment with full event history
// ─────────────────────────────────────────────────────────────────────────────
router.get("/:id", param("id").notEmpty(), validate, async (req, res) => {
  try {
    const shipment = await fabricService.getShipment(req.params.id);
    const meta = await ShipmentMeta.findOne({ shipmentId: req.params.id }).lean();

    res.json({ success: true, data: { ...shipment, meta: meta || {} } });
  } catch (error) {
    res.status(getErrorStatus(error)).json({ success: false, error: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/shipments
// Creates a new shipment on the blockchain (requires role=shipper cert)
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  "/",
  [
    body("containerId").notEmpty().withMessage("Container ID is required"),
    body("origin").notEmpty().withMessage("Origin is required"),
    body("destination").notEmpty().withMessage("Destination is required"),
    body("carrier").notEmpty().withMessage("Carrier is required"),
    body("cargoType").notEmpty().withMessage("Cargo type is required"),
    body("weightKg").isFloat({ min: 1 }).withMessage("Weight must be a positive number"),
    body("estimatedArrival").isISO8601().withMessage("Estimated arrival must be a valid date"),
  ],
  validate,
  async (req, res) => {
    try {
      const shipmentId = `SHP-${uuidv4().slice(0, 8).toUpperCase()}`;
      const shipmentData = { shipmentId, ...req.body };
      const actor = resolveActorIdentity(req, "admin");

      // Write critical record to blockchain using caller's Fabric role identity
      const blockchainRecord = await fabricService.createShipment(actor, shipmentData);

      // Write metadata to MongoDB (bulk / non-critical data)
      const meta = await ShipmentMeta.create({
        shipmentId,
        notes: req.body.notes || "",
        documents: req.body.documents || [],
        contactEmail: req.body.contactEmail || "",
        createdBy: req.headers["x-user-org"] || actor,
      });

      // Kick off initial ML prediction asynchronously
      mlService.predictDelay(blockchainRecord).then(async (prediction) => {
        await fabricService.updateDelayRisk("admin", shipmentId, prediction.delay_probability);
        logger.info("Assigned initial ML risk to " + shipmentId);
      }).catch((err) => logger.warn("Async initial ML prediction failed: " + err.message));

      res.status(201).json({
        success: true,
        message: "Shipment created on blockchain",
        data: { ...blockchainRecord, meta },
      });
    } catch (error) {
      logger.error(`POST /shipments error: ${error.message}`);
      res.status(getErrorStatus(error)).json({ success: false, error: error.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/shipments/:id/events
// Record a new milestone event on an existing shipment
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  "/:id/events",
  [
    param("id").notEmpty(),
    body("eventType").notEmpty().withMessage("Event type is required"),
    body("location").notEmpty().withMessage("Location is required"),
    body("description").notEmpty().withMessage("Description is required"),
  ],
  validate,
  async (req, res) => {
    try {
      const { eventType, location, description } = req.body;
      const actor = resolveActorIdentity(req, "admin");
      const updated = await fabricService.recordEvent(actor, req.params.id, eventType, location, description);

      res.json({
        success: true,
        message: `Event ${eventType} recorded on blockchain`,
        data: updated,
      });
    } catch (error) {
      logger.error(`POST /shipments/${req.params.id}/events error: ${error.message}`);
      res.status(getErrorStatus(error)).json({ success: false, error: error.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/shipments/:id/transfer
// Transfer custody from one org to another (requires role=carrier cert)
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  "/:id/transfer",
  [
    param("id").notEmpty(),
    body("newHolder").notEmpty().withMessage("New holder org is required"),
    body("location").notEmpty().withMessage("Location is required"),
  ],
  validate,
  async (req, res) => {
    try {
      const { newHolder, location } = req.body;
      let actor = resolveActorIdentity(req, "admin");

      // Match the carrier identity's org MSP to the shipment's current holder
      // so a Carrier can transfer Org2MSP shipments (e.g. SHP-002) as well as Org1MSP ones.
      if (actor === "carrier" && !req.headers["x-user-org"]) {
        try {
          const current = await fabricService.getShipment(req.params.id);
          if (current?.currentHolder === "Org2MSP") {
            actor = "carrier-org2";
          }
        } catch {
          // Proceed with default carrier identity
        }
      }

      const updated = await fabricService.transferCustody(actor, req.params.id, newHolder, location);

      res.json({
        success: true,
        message: `Custody transferred to ${newHolder}`,
        data: updated,
      });
    } catch (error) {
      logger.error(`POST /shipments/${req.params.id}/transfer error: ${error.message}`);
      res.status(getErrorStatus(error)).json({ success: false, error: error.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/shipments/:id/deliver
// Mark a shipment as delivered
// ─────────────────────────────────────────────────────────────────────────────
router.post("/:id/deliver", param("id").notEmpty(), validate, async (req, res) => {
  try {
    const actor = resolveActorIdentity(req, "admin");
    const updated = await fabricService.markDelivered(actor, req.params.id);
    res.json({ success: true, message: "Shipment marked as delivered", data: updated });
  } catch (error) {
    res.status(getErrorStatus(error)).json({ success: false, error: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/shipments/:id/history
// Returns immutable blockchain transaction history (full audit trail)
// ─────────────────────────────────────────────────────────────────────────────
router.get("/:id/history", param("id").notEmpty(), validate, async (req, res) => {
  try {
    const history = await fabricService.getShipmentHistory(req.params.id);
    res.json({ success: true, count: history.length, data: history });
  } catch (error) {
    res.status(getErrorStatus(error)).json({ success: false, error: error.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /api/shipments/:id/status
// Directly update shipment status — requires MAJORITY endorsement on real Fabric
// ─────────────────────────────────────────────────────────────────────────────
router.put(
  "/:id/status",
  [
    param("id").notEmpty(),
    body("status").isIn(["CREATED", "IN_TRANSIT", "AT_PORT", "IN_CUSTOMS", "DELIVERED", "DELAYED"])
      .withMessage("Invalid status value"),
    body("reason").notEmpty().withMessage("Reason is required"),
  ],
  validate,
  async (req, res) => {
    try {
      const { status, reason } = req.body;
      const actor = resolveActorIdentity(req, "admin");
      const updated = await fabricService.updateStatus(actor, req.params.id, status, reason);
      res.json({ success: true, message: `Status updated to ${status}`, data: updated });
    } catch (error) {
      logger.error(`PUT /shipments/${req.params.id}/status error: ${error.message}`);
      res.status(getErrorStatus(error)).json({ success: false, error: error.message });
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/shipments/:id/verify
// Immutability demo — checks if supplied data matches the on-chain record
// ─────────────────────────────────────────────────────────────────────────────
router.post(
  "/:id/verify",
  [param("id").notEmpty(), body("claimedData").notEmpty()],
  validate,
  async (req, res) => {
    try {
      let claimed = req.body.claimedData;
      if (typeof claimed === "string") {
        try {
          claimed = JSON.parse(claimed);
        } catch {
          // leave as raw string so chaincode reports mismatch
        }
      }
      const cleaned = stripOffChainFields(claimed);
      const serialized = typeof cleaned === "string" ? cleaned : JSON.stringify(cleaned);
      const result = await fabricService.verifyIntegrity("admin", req.params.id, serialized);
      res.json({ success: true, data: result });
    } catch (error) {
      res.status(getErrorStatus(error)).json({ success: false, error: error.message });
    }
  }
);

module.exports = router;
