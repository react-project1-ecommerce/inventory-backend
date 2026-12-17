import express from "express";

import {
  getCustomers,
  getCustomerById,
  addCustomer,
  updateCustomer,
  deleteCustomer,
} from "../controllers/customerController.js";

import { getCustomerReport } from "../controllers/customerReportController.js";

import { authMiddleware } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(authMiddleware);

//Express checks routes in the order they are registered.
//If we place dynamic routes like /:id before static routes /reports then Express may match "reports" as the :id parameter.
//getCustomerById will be called
// So req.params.id = "reports". If your controller tries to find a customer using findById("reports"). 
//MongoDB will throw a CastError because "reports" is not a valid ObjectId.
//So static routes should come before dynamic ones
//This prevents static route names from being interpreted as IDs.


router.get("/reports", getCustomerReport);  //GET /api/customers/reports  New API Endpoint

// Get all customers
router.get("/", getCustomers);

// Get a single customer
router.get("/:id", getCustomerById);

// Add a customer
router.post("/", addCustomer);

// Update a customer
router.put("/:id", updateCustomer);

// Delete a customer
router.delete("/:id", deleteCustomer);

export default router;
