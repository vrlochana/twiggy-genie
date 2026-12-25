import mongoose from "mongoose";

const schema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    cartVersion: Number,
    restaurantId: String,
    items: [{ dishId: String, name: String, price: Number, qty: Number }],
    total: Number,
    etaMinutes: Number,
    highValueAcknowledged: Boolean,
    expiresAt: Date,
    usedAt: Date, // set once, so an id can't be reused
}, { timestamps: true });

export default mongoose.model("Confirmation", schema);