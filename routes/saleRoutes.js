import express from "express";
import {
  getSales,
  createSale,
  getSalesReport,
} from "../controllers/saleController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/", getSales);

//report endpoint will also require authentication
router.get("/reports", getSalesReport);
router.post("/", createSale);

export default router;