// ─────────────────────────────────────────────────────────────────────────────
// Health Routes
// System health check — checks DB, blockchain, and ML service
// ─────────────────────────────────────────────────────────────────────────────

const express = require("express");
const router = express.Router();
const mlService = require("../services/mlService");
const fabricService = require("../services/fabricService");
const { getDatabaseMode } = require("../utils/db");

router.get("/", async (req, res) => {
  const dbMode = getDatabaseMode();
  const dbStatus = dbMode === "mongodb" ? "ok" : dbMode === "memory" ? "fallback" : "down";
  const [mlStatus, fabricStatus] = await Promise.all([
    mlService.healthCheck(),
    fabricService.checkHealth(),
  ]);

  const apiStatus = "ok";
  const overallStatus =
    dbStatus === "ok" && mlStatus.status === "ok" && fabricStatus.status === "ok"
      ? "healthy"
      : "degraded";

  res.status(200).json({
    status: overallStatus,
    timestamp: new Date().toISOString(),
    services: {
      api: apiStatus,
      mongodb: dbStatus,
      mlService: mlStatus.status,
      blockchain: fabricStatus.status,
    },
    blockchain: {
      mode: fabricStatus.mode,
      channel: fabricStatus.channel,
      chaincode: fabricStatus.chaincode,
      identity: fabricStatus.identity,
      error: fabricStatus.error,
    },
    storageMode: dbMode,
  });
});

module.exports = router;
