
import mongoose from "mongoose";

const inventoryBatchSchema = new mongoose.Schema(
  {
    batchNumber: {
      type: String,
      unique: true,
      required: true,
    },

    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },

    supplier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Supplier",
      default: null,
},

    purchase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Purchase",
      default: null,
    },

    quantityReceived: {
      type: Number,
      required: true,
      min: 1,
    },

    remainingQuantity: {
      type: Number,
      required: true,
      min: 0,
    },

    purchasePrice: {
      type: Number,
      required: true,
      min: 0,
    },

    receivedDate: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

const InventoryBatch = mongoose.model(
  "InventoryBatch",
  inventoryBatchSchema
);

export default InventoryBatch;
