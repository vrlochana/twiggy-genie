import mongoose from "mongoose";

const schema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    restaurantId: String,
    items: [{ dishId: String, name: String, price: Number, qty: Number }],
    total: Number,
    confirmationId: { type: mongoose.Schema.Types.ObjectId, unique: true },
    placedAt: Date,
    etaMinutes: Number,
    cancelledAt: Date,
}, { timestamps: true });

export default mongoose.model("Order", schema);