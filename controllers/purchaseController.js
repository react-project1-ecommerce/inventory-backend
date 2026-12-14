import mongoose from "mongoose";

import Purchase from "../models/purchaseModel.js";
import Supplier from "../models/supplierModel.js";
import Product from "../models/productModel.js";
import StockHistory from "../models/stockHistoryModel.js";

import InventoryBatch from "../models/inventoryBatchModel.js";
import BatchCounter from "../models/batchCounterModel.js";

// Automatic batch-number generation

const generateBatchNumber = async (session) => {
  const counter = await BatchCounter.findOneAndUpdate(
    { _id: "inventoryBatch" },
    { $inc: { sequence: 1 } },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      session,
    }
  );

  return `BATCH-${String(counter.sequence).padStart(3, "0")}`;
};


// Create Purchase – save a new purchase with Pending status, without increasing stock.

export const createPurchase = async (req, res) => {
  try {
    const { supplier, products } = req.body;

    if (!supplier) {
      return res.status(400).json({
        message: "Supplier is required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(supplier)) {
      return res.status(400).json({
        message: "Invalid supplier ID",
      });
    }

    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        message: "At least one product is required",
      });
    }

    const supplierExists = await Supplier.findById(supplier);

    if (!supplierExists) {
      return res.status(404).json({
        message: "Supplier not found",
      });
    }

    let totalAmount = 0;
    const purchaseProducts = [];

    for (const item of products) {
      const { product, quantity, purchasePrice } = item;

      const stockQuantity = Number(quantity);
      const price = Number(purchasePrice);

      if (!mongoose.Types.ObjectId.isValid(product)) {
        return res.status(400).json({
          message: "Invalid product ID",
        });
      }

      if (!Number.isInteger(stockQuantity) || stockQuantity <= 0) {
        return res.status(400).json({
          message: "Quantity must be a positive whole number",
        });
      }

      if (!Number.isFinite(price) || price < 0) {
        return res.status(400).json({
          message: "Purchase price must be a valid non-negative number",
        });
      }

      const productExists = await Product.findById(product);

      if (!productExists) {
        return res.status(404).json({
          message: "Product not found",
        });
      }

      const subtotal = stockQuantity * price;
      totalAmount += subtotal;

      purchaseProducts.push({
        product,
        quantity: stockQuantity,
        purchasePrice: price,
        subtotal,
      });
    }

    const purchase = await Purchase.create({
      supplier,
      products: purchaseProducts,
      totalAmount,
    });

    await purchase.populate("supplier");
    await purchase.populate("products.product");

    res.status(201).json({
      message: "Purchase created successfully",
      purchase,
    });

  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};


// Get All Purchases – retrieve purchase history

export const getPurchases = async (req, res) => {
  try {
    const purchases = await Purchase.find()
      .populate("supplier")
      .populate("products.product")
      .sort({ createdAt: -1 });

    res.status(200).json(purchases);

  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};


// Mark Purchase as Received or Cancelled – handle both (Mark as Received) and (Cancel Purchase)

export const updatePurchaseStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const purchaseId = req.params.id;

    if (!["Received", "Cancelled"].includes(status)) {
      return res.status(400).json({
        message: "Invalid purchase status",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(purchaseId)) {
      return res.status(400).json({
        message: "Invalid purchase ID",
      });
    }

 
 // Cancel Purchase
if (status === "Cancelled") {
  const updatedPurchase = await Purchase.findOneAndUpdate(
    {
      _id: purchaseId,
      status: "Pending",
    },
    {
      $set: { status: "Cancelled" },
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!updatedPurchase) {
    const existingPurchase = await Purchase.findById(purchaseId);

    if (!existingPurchase) {
      return res.status(404).json({
        message: "Purchase not found",
      });
    }

    return res.status(400).json({
      message: "Only pending purchases can be cancelled",
    });
  }

  await updatedPurchase.populate("supplier");
  await updatedPurchase.populate("products.product");

  return res.status(200).json({
    message: "Purchase cancelled successfully",
    purchase: updatedPurchase,
  });
}

    // Mark Purchase as Received
    const session = await mongoose.startSession();

    try {
      await session.withTransaction(async () => {
        const purchase = await Purchase.findOne({
          _id: purchaseId,
          status: "Pending",
        }).session(session);

        if (!purchase) {
          const error = new Error(
            "Purchase not found or is no longer pending"
          );
          error.statusCode = 400;
          throw error;
        }

        for (const item of purchase.products) {
          const product = await Product.findById(item.product).session(
            session
          );

          if (!product) {
            const error = new Error(
              "A product in this purchase could not be found"
            );
            error.statusCode = 404;
            throw error;
          }

          const previousQuantity = product.quantity;
          const newQuantity = previousQuantity + item.quantity;

          product.quantity = newQuantity;

          await product.save({ session });

          // Create an Inventory batch i.e each product is allocated a unique batch number whenever a purchase is marked as recieved
          

const batchNumber = await generateBatchNumber(session);

//InventoryBatch created through Purchase Management records their supplier id

await InventoryBatch.create(
  [
    {
      batchNumber,
      product: product._id,
      purchase: purchase._id,
      supplier: purchase.supplier,
      quantityReceived: item.quantity,
      remainingQuantity: item.quantity,
      purchasePrice: item.purchasePrice,
    },
  ],
  { session }
);


          await StockHistory.create(
            [
              {
                product: product._id,
                movementType: "in",
                quantity: item.quantity,
                previousQuantity,
                newQuantity,
                reason: "Supplier delivery",
              },
            ],
            { session }
          );
        }

        purchase.status = "Received";

        await purchase.save({ session });
      });

      const updatedPurchase = await Purchase.findById(purchaseId)
        .populate("supplier")
        .populate("products.product");

      res.status(200).json({
        message: "Purchase received and stock updated successfully",
        purchase: updatedPurchase,
      });

    } finally {
      await session.endSession();
    }

  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.message,
    });
  }
};



export const getPurchaseReport = async (req, res) => {
  try {
    const { period, month, quarter, year, startDate, endDate } = req.query;

    let start;
    let end;

    // Monthly Report
    if (period === "monthly") {
      const selectedMonth = Number(month);
      const selectedYear = Number(year);

      if (
        !Number.isInteger(selectedMonth) ||
        selectedMonth < 1 ||
        selectedMonth > 12 ||
        !Number.isInteger(selectedYear) ||
        selectedYear < 1
      ) {
        return res.status(400).json({
          message: "Invalid month or year",
        });
      }

      start = new Date(Date.UTC(selectedYear, selectedMonth - 1, 1));
      end = new Date(Date.UTC(selectedYear, selectedMonth, 1));
    }

    // Quarterly Report
    else if (period === "quarterly") {
      const selectedQuarter = Number(quarter);
      const selectedYear = Number(year);

      if (
        !Number.isInteger(selectedQuarter) ||
        selectedQuarter < 1 ||
        selectedQuarter > 4 ||
        !Number.isInteger(selectedYear) ||
        selectedYear < 1
      ) {
        return res.status(400).json({
          message: "Invalid quarter or year",
        });
      }

      const startMonth = (selectedQuarter - 1) * 3;

      start = new Date(Date.UTC(selectedYear, startMonth, 1));
      end = new Date(Date.UTC(selectedYear, startMonth + 3, 1));
    }

    // Yearly Report
    else if (period === "yearly") {
      const selectedYear = Number(year);

      if (
        !Number.isInteger(selectedYear) ||
        selectedYear < 1
      ) {
        return res.status(400).json({
          message: "Invalid year",
        });
      }

      start = new Date(Date.UTC(selectedYear, 0, 1));
      end = new Date(Date.UTC(selectedYear + 1, 0, 1));
    }

    // Custom Date Range Report
    else if (period === "custom") {
      const datePattern = /^\d{4}-\d{2}-\d{2}$/;

      if (
        !datePattern.test(startDate || "") ||
        !datePattern.test(endDate || "")
      ) {
        return res.status(400).json({
          message: "Valid start date and end date are required",
        });
      }

      start = new Date(`${startDate}T00:00:00.000Z`);
      end = new Date(`${endDate}T00:00:00.000Z`);

      if (
        !Number.isFinite(start.getTime()) ||
        !Number.isFinite(end.getTime()) ||
        start.toISOString().slice(0, 10) !== startDate ||
        end.toISOString().slice(0, 10) !== endDate ||
        start > end
      ) {
        return res.status(400).json({
          message: "Invalid date range",
        });
      }

      // Include the entire selected end date
      end.setUTCDate(end.getUTCDate() + 1);
    }

    else {
      return res.status(400).json({
        message: "Invalid reporting period",
      });
    }

    // Retrieve purchases within the selected date range
    const purchases = await Purchase.find({
      purchaseDate: {
        $gte: start,
        $lt: end,
      },
    }).select("status totalAmount");

    // Initialize report figures
    const report = {
      totalPurchases: 0,
      totalPurchaseValue: 0,

      receivedPurchases: 0,
      receivedPurchaseValue: 0,

      pendingPurchases: 0,
      pendingPurchaseValue: 0,

      cancelledPurchases: 0,
      cancelledPurchaseValue: 0,
    };

    // Calculate totals
    purchases.forEach((purchase) => {
      const amount = Number(purchase.totalAmount) || 0;

      report.totalPurchases++;
      report.totalPurchaseValue += amount;

      if (purchase.status === "Received") {
        report.receivedPurchases++;
        report.receivedPurchaseValue += amount;
      }

      else if (purchase.status === "Pending") {
        report.pendingPurchases++;
        report.pendingPurchaseValue += amount;
      }

      else if (purchase.status === "Cancelled") {
        report.cancelledPurchases++;
        report.cancelledPurchaseValue += amount;
      }
    });

    res.status(200).json(report);

  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};
