import mongoose from "mongoose";
import Product from "../models/productModel.js";
import StockHistory from "../models/stockHistoryModel.js";

import InventoryBatch from "../models/inventoryBatchModel.js";
import BatchCounter from "../models/batchCounterModel.js";
import Supplier from "../models/supplierModel.js";

// Create Product
// Create Product
export const createProduct = async (req, res) => {
  const session = await mongoose.startSession();

  try {
    const {
      name,
      sku,
      category,
      quantity,
      price,
      purchasePrice,
      supplier,
      department,
      description,
    } = req.body;

    const initialQuantity = Number(quantity || 0);

    // Validate purchase price when initial stock is added
    if (
      initialQuantity > 0 &&
      (purchasePrice === "" ||
        purchasePrice === undefined ||
        purchasePrice === null ||
        Number(purchasePrice) <= 0 ||
        !Number.isFinite(Number(purchasePrice)))
    ) {
      return res.status(400).json({
        message: "A valid purchase price is required for initial stock",
      });
    }

    const productExists = await Product.findOne({ sku });

    if (productExists) {
      return res.status(400).json({
        message: "Product with this SKU already exists",
      });
    }

    let createdProduct;

    //MongoDB transaction is used, so either both the product and opening batch are saved or neither will be saved

    await session.withTransaction(async () => {

      // Create Product
      const [product] = await Product.create(
        [
          {
            name,
            sku,
            category,
            quantity: initialQuantity,
            price,
            supplier,
            department,
            description,
          },
        ],
        { session }
      );

      createdProduct = product;

      // Create Opening Batch if initial stock is greater than zero
      if (initialQuantity > 0) {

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

        const batchNumber = `BATCH-${String(counter.sequence).padStart(3, "0")}`;

        await InventoryBatch.create(
          [
            {
              batchNumber,
              product: product._id,
              quantityReceived: initialQuantity,
              remainingQuantity: initialQuantity,
              purchasePrice: Number(purchasePrice),
            },
          ],
          { session }
        );
      }
    });

    res.status(201).json(createdProduct);

  } catch (error) {

    res.status(500).json({
      message: error.message,
    });

  } finally {
    await session.endSession();
  }
};

// Get All Products
export const getProducts = async (req, res) => {
  try {
    const products = await Product.find()
                           .populate("category")  // converting the reference in the productModel into a category document
                           .sort({createdAt:-1});

    res.status(200).json(products);
  } catch (error) {

    res.status(500).json({
      message: error.message,
    });

  }
};

// Get Single Product
export const getProductById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
                          .populate("category");

    if (!product) {
      return res.status(404).json({
        message: "Product not found",
      });
    }

    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

// Update Product
export const updateProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        message: "Product not found",
      });
    }

    const updatedProduct = await Product.findByIdAndUpdate(
      req.params.id,
      req.body,
      {
        new: true,
        runValidators: true,
      }
    );

    res.status(200).json(updatedProduct);
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

// Delete Product
export const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      return res.status(404).json({
        message: "Product not found",
      });
    }

    await Product.findByIdAndDelete(req.params.id);

    res.status(200).json({
      message: "Product deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};


 // Record Stock In / Stock Out

export const updateStock = async (req, res) => {
  const session = await mongoose.startSession();

  try {

  const {
      productId,
      movementType,
      quantity,
      purchasePrice,
      supplier,
      reason,
} = req.body;

    const stockQuantity = Number(quantity);

    if (!productId) {
      return res.status(400).json({
        message: "Product ID is required",
      });
    }

    if (!Number.isInteger(stockQuantity) || stockQuantity <= 0) {
      return res.status(400).json({
        message: "Quantity must be a positive whole number",
      });
    }

    if (!["in", "out"].includes(movementType)) {
      return res.status(400).json({
        message: "Invalid stock movement type",
      });
    }

    if (!reason || !reason.trim()) {
      return res.status(400).json({
        message: "Reason is required",
      });
    }

    // Validate Purchase Price for Stock In
// Validate Cost per Unit for Stock In
if (
  movementType === "in" &&
  (
    purchasePrice === "" ||
    purchasePrice === undefined ||
    purchasePrice === null ||
    !Number.isFinite(Number(purchasePrice)) ||
    Number(purchasePrice) < 0 ||
    (
      Number(purchasePrice) === 0 &&
      reason !== "Donation / Free stock"
    )
  )
) {
  return res.status(400).json({
    message: "Zero cost is allowed only for Donation / Free stock. Please enter a valid cost.",
  });
}

    // Validate Supplier for Supplier Delivery
// Validate Supplier for Supplier Delivery
if (
  movementType === "in" &&
  reason === "Supplier delivery" &&
  !supplier
) {
  return res.status(400).json({
    message: "Please select a supplier for supplier delivery",
  });
}

    let updatedProduct;

    await session.withTransaction(async () => {

      const product = await Product.findById(productId).session(session);

      if (!product) {
        const error = new Error("Product not found");
        error.statusCode = 404;
        throw error;
      }

      const previousQuantity = product.quantity;
      let newQuantity;

      // STOCK IN
      if (movementType === "in") {

        if (reason === "Supplier delivery") {
            const existingSupplier = await Supplier.findById(supplier).session(session);

            if (!existingSupplier) {
              const error = new Error("Selected supplier not found");
              error.statusCode = 400;
              throw error;
            }
}

        newQuantity = previousQuantity + stockQuantity;

        // Generate Batch Number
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

        const batchNumber = `BATCH-${String(counter.sequence).padStart(3, "0")}`;

        // Create new Inventory Batch

        //The backend will now save the supplier reference in each new batch.
        await InventoryBatch.create(
          [
            {
              batchNumber,
              product: product._id,
              supplier: reason === "Supplier delivery" ? supplier : null,
              quantityReceived: stockQuantity,
              remainingQuantity: stockQuantity,
              purchasePrice: Number(purchasePrice),
            },
          ],
          { session }
        );

      }

      // STOCK OUT
      else {

        if (previousQuantity < stockQuantity) {
          const error = new Error("Insufficient stock available");
          error.statusCode = 400;
          throw error;
        }

        // Find available batches in FIFO order
        const batches = await InventoryBatch.find({
          product: product._id,
          remainingQuantity: { $gt: 0 },
        })
          .sort({
            receivedDate: 1,
            createdAt: 1,
            _id: 1,
          })
          .session(session);

        const availableBatchQuantity = batches.reduce(
          (total, batch) => total + batch.remainingQuantity,
          0
        );

        if (availableBatchQuantity < stockQuantity) {
          const error = new Error(
            "Insufficient batch stock. Existing stock must be migrated into inventory batches first."
          );
          error.statusCode = 400;
          throw error;
        }

        let remainingToIssue = stockQuantity;

        // Consume oldest batches first
        for (const batch of batches) {

          if (remainingToIssue === 0) {
            break;
          }

          const quantityToConsume = Math.min(
            batch.remainingQuantity,
            remainingToIssue
          );

          batch.remainingQuantity -= quantityToConsume;
          remainingToIssue -= quantityToConsume;

          await batch.save({ session });
        }

        newQuantity = previousQuantity - stockQuantity;
      }

      // Update Product quantity
      product.quantity = newQuantity;
      await product.save({ session });

      updatedProduct = product;

      // Create Stock History
      await StockHistory.create(
        [
          {
            product: product._id,
            movementType,
            quantity: stockQuantity,
            previousQuantity,
            newQuantity,
            reason: reason.trim(),
          },
        ],
        { session }
      );

    });

    res.status(200).json({
      message: "Stock updated and history recorded successfully",
      product: updatedProduct,
    });

  } catch (error) {

    res.status(error.statusCode || 500).json({
      message: error.message,
    });

  } finally {
    await session.endSession();
  }
};


export const getStockHistory = async (req, res) => {

  try {
    const history = await StockHistory.find()
      .populate("product", "name sku")
      .sort({ createdAt: -1 });

    res.status(200).json(history);

  } catch (error) {

    res.status(500).json({
      message: error.message,
    });
    
  }
};


// Generate Stock Report
export const getStockReport = async (req, res) => {

  try {
    const { period, month, quarter, year, startDate, endDate } = req.query;

    let dateFilter = {};

    if (period === "monthly") {
        const start = new Date(Date.UTC(year, month - 1, 1));
        const end = new Date(Date.UTC(year, month, 1));

        dateFilter = {
          createdAt: {
            $gte: start,
            $lt: end,
          },
        };
}
else if (period === "quarterly") {
  const startMonth = (quarter - 1) * 3;

  const start = new Date(Date.UTC(year, startMonth, 1));
  const end = new Date(Date.UTC(year, startMonth + 3, 1));

  dateFilter = {
    createdAt: {
      $gte: start,
      $lt: end,
    },
  };
}
else if (period === "yearly") {
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(Number(year) + 1, 0, 1));

  dateFilter = {
    createdAt: {
      $gte: start,
      $lt: end,
    },
  };
}
else if (period === "custom") {
  const start = new Date(startDate);
  const end = new Date(endDate);

  end.setUTCDate(end.getUTCDate() + 1);

  dateFilter = {
    createdAt: {
      $gte: start,
      $lt: end,
    },
  };
}


const history = await StockHistory.find(dateFilter)
  .populate("product", "name sku")
  .sort({ createdAt: -1 });

const totalStockIn = history
  .filter((item) => item.movementType === "in")
  .reduce((total, item) => total + item.quantity, 0);

const totalStockOut = history
  .filter((item) => item.movementType === "out")
  .reduce((total, item) => total + item.quantity, 0);

  const netStockMovement = totalStockIn - totalStockOut;

  res.status(200).json({
  totalStockIn,
  totalStockOut,
  netStockMovement,
  totalMovements: history.length,
  history,
});

  } catch (error)

  {
    res.status(500).json({
      message: error.message,
    });
  }
};
