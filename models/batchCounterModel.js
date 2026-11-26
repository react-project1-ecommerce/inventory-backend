import mongoose from "mongoose";

const batchCounterSchema = new mongoose.Schema({
  _id: {
    type: String,
    required: true,
  },

  sequence: {
    type: Number,
    default: 0,
  },
});

const BatchCounter = mongoose.model(
  "BatchCounter",
  batchCounterSchema
);

export default BatchCounter;
