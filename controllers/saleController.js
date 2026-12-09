
import mongoose from "mongoose";

import Sale from "../models/saleModel.js";
import Customer from "../models/customerModel.js";
import Product from "../models/productModel.js";
import StockHistory from "../models/stockHistoryModel.js";
import InventoryBatch from "../models/inventoryBatchModel.js";

// Create Sale – save sale, reduce stock and create stock history.

export const createSale = async (req, res) => {
  try {
    const { customer, products } = req.body;

    if (!customer) {
      return res.status(400).json({
        message: "Customer is required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(customer)) {
      return res.status(400).json({
        message: "Invalid customer ID",
      });
    }

    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        message: "At least one product is required",
      });
    }

    const customerExists = await Customer.findById(customer);

    if (!customerExists) {
      return res.status(404).json({
        message: "Customer not found",
      });
    }

    let totalAmount = 0;
    const saleProducts = [];

    // Validate all products before changing stock.
    for (const item of products) {
      const { product, quantity, sellingPrice } = item;

      const saleQuantity = Number(quantity);
      const price = Number(sellingPrice);

      if (!mongoose.Types.ObjectId.isValid(product)) {
        return res.status(400).json({
          message: "Invalid product ID",
        });
      }

      if (!Number.isInteger(saleQuantity) || saleQuantity <= 0) {
        return res.status(400).json({
          message: "Quantity must be a positive whole number",
        });
      }

      if (!Number.isFinite(price) || price < 0) {
        return res.status(400).json({
          message: "Selling price must be a valid non-negative number",
        });
      }

      const productExists = await Product.findById(product);

      if (!productExists) {
        return res.status(404).json({
          message: "Product not found",
        });
      }

      const subtotal = saleQuantity * price;
      totalAmount += subtotal;

      saleProducts.push({
        product,
        quantity: saleQuantity,
        sellingPrice: price,
        subtotal,
      });
    }

    // Start MongoDB transaction.
    const session = await mongoose.startSession();

    try {
      await session.withTransaction(async () => {

        // Reduce product stock.
     // Reduce product stock using FIFO.
for (const item of saleProducts) {
  const product = await Product.findById(item.product).session(session);

  if (!product) {
    const error = new Error("Product not found");
    error.statusCode = 404;
    throw error;
  }

  if (product.quantity < item.quantity) {
    const error = new Error(
      `Insufficient stock for ${product.name}. Available stock: ${product.quantity}`
    );
    error.statusCode = 400;
    throw error;
  }

  // Find available batches, oldest first.
  const batches = await InventoryBatch.find({
    product: product._id,
    remainingQuantity: { $gt: 0 },
  })
    .sort({ receivedDate: 1, createdAt: 1, _id: 1 })
    .session(session);

  // Verify that batches contain enough stock.
  const totalBatchStock = batches.reduce(
    (total, batch) => total + batch.remainingQuantity,0
  );

  if (totalBatchStock < item.quantity) {
    const error = new Error(
      `Insufficient batch stock for ${product.name}. Available batch stock: ${totalBatchStock}`
    );
    error.statusCode = 400;
    throw error;
  }

  // FIFO cost allocation.
  let remainingToSell = item.quantity;
  let costOfGoodsSold = 0;
  const costAllocations = [];

  for (const batch of batches) {
    if (remainingToSell === 0) break;

    const quantityToConsume = Math.min(
      remainingToSell,
      batch.remainingQuantity
    );

    batch.remainingQuantity -= quantityToConsume;

    await batch.save({ session });

    costAllocations.push({
      batch: batch._id,
      quantity: quantityToConsume,
      purchasePrice: batch.purchasePrice,
    });

    costOfGoodsSold += quantityToConsume * batch.purchasePrice;
    remainingToSell -= quantityToConsume;
  }

  // Store FIFO cost details in the sale line.
  item.costAllocations = costAllocations;
  item.costOfGoodsSold = costOfGoodsSold;

  // Update product stock.
  const previousQuantity = product.quantity;
  const newQuantity = previousQuantity - item.quantity;

  product.quantity = newQuantity;

  await product.save({ session });

  // Create Stock History.
  await StockHistory.create(
    [
      {
        product: product._id,
        movementType: "out",
        quantity: item.quantity,
        previousQuantity,
        newQuantity,
        reason: "Customer sale",
      },
    ],
    { session }
  );
}

        // Save sale.
        const createdSales = await Sale.create(
          [
            {
              customer,
              products: saleProducts,
              totalAmount,
            },
          ],
          { session }
        );

        // Store sale ID for response.
        saleProducts.createdSaleId = createdSales[0]._id;
      });

      const sale = await Sale.findById(saleProducts.createdSaleId)
        .populate("customer")
        .populate("products.product");

      res.status(201).json({
        message: "Sale created successfully",
        sale,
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


// Get All Sales – retrieve sales history.

export const getSales = async (req, res) => {
  try {
    const sales = await Sale.find()
      .populate("customer")
      .populate("products.product")
      .sort({ createdAt: -1 });

    res.status(200).json(sales);

  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};

//Sales Report

export const getSalesReport = async (req, res) => {
  try {

//The controller extracts:
//- period = "quarterly"
//- quarter = "1"
//- year = "2026"
//For a custom report, it will receive startDate and endDate instead.


    const { period, month, quarter, year, startDate, endDate } = req.query;

    if (!["monthly", "quarterly", "yearly", "custom"].includes(period)) {
  return res.status(400).json({
    message: "Invalid reporting period",
  });
}

    let reportStartDate;
    let reportEndDate;

    if (period === "monthly") {
        reportStartDate = new Date(Number(year), Number(month) - 1, 1);
        reportEndDate = new Date(Number(year), Number(month), 1);
      }
      else if (period === "quarterly") {

          const quarterStartMonth = (Number(quarter) - 1) * 3;

          reportStartDate = new Date(Number(year),quarterStartMonth,1);

          reportEndDate = new Date(Number(year),quarterStartMonth + 3,1);
}
      else if (period === "yearly") {

        reportStartDate = new Date(Number(year), 0, 1);

        reportEndDate = new Date(Number(year) + 1, 0, 1);
      }
      else if (period === "custom") {

        reportStartDate = new Date(startDate);
        reportEndDate = new Date(endDate);

        reportEndDate.setDate(reportEndDate.getDate() + 1);
      }

    
      if (
  !reportStartDate ||
  !reportEndDate ||
  isNaN(reportStartDate.getTime()) ||
  isNaN(reportEndDate.getTime()) ||
  reportStartDate >= reportEndDate
) {
  return res.status(400).json({
    message: "Invalid reporting date range",
  });
}

    const sales = await Sale.find({
      createdAt: {
        $gte: reportStartDate,
        $lt: reportEndDate,
      },
    });

    let totalRevenue = 0;
  let totalCOGS = 0;

  for (const sale of sales) {
    totalRevenue += sale.totalAmount;

    for (const item of sale.products) {
      totalCOGS += item.costOfGoodsSold ?? 0;
    }
  }

  const grossProfit = totalRevenue - totalCOGS;

  const grossProfitMargin =
  totalRevenue > 0
    ? Number(((grossProfit / totalRevenue) * 100).toFixed(2))
    : 0;


    res.status(200).json({
        period,
        totalSales: sales.length,
        totalRevenue,
        totalCOGS,
        grossProfit,
        grossProfitMargin,
});
}

 catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
  };
