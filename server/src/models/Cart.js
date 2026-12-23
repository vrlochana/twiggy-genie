import mongoose from "mongoose";

const schema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", unique: true },
    restaurantId: String,
    items: [{ dishId: String, qty: Number }],
    version: { type: Number, default: 0 }, // bumps on every change
}, { timestamps: true });

export default mongoose.model("Cart", schema);