// routes/version.js
const express = require("express");
const router = express.Router();

// Puedes también leer un archivo JSON si prefieres (latest_version.json) o exponer variables env
router.get("/", (req, res) => {
  const payload = {
    version: process.env.APP_VERSION || process.env.TENANT_VERSION || "0.0.0",
    forceUpdate: process.env.FORCE_UPDATE === "true" || false,
    url: process.env.UPDATE_URL || "",
    notes: process.env.UPDATE_NOTES || "",
  };
  res.json(payload);
});

module.exports = router;
