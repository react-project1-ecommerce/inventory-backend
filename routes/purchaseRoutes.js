
import express from "express";

import {
  createPurchase,
  getPurchases,
  updatePurchaseStatus,
  getPurchaseReport,
} from "../controllers/purchaseController.js";

import { authMiddleware } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/", getPurchases);                  //endpoint /api/purchases
router.post("/", createPurchase);               //endpoint /api/purchases
router.put("/:id/status", updatePurchaseStatus);  //endpoint /api/purchases/:id/status

router.get("/reports",getPurchaseReport);  // endpoint /api/purchases/reports

export default router;
