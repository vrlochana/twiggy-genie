import mongoose from "mongoose";

const schema = new mongoose.Schema({
    _id: String,                 // keeps ids like "D0001"
    restaurantId: { type: String, index: true },
    name: String,
    vegType: { type: String, enum: ["veg", "egg", "nonveg"] },
    jainFriendly: Boolean,
    spiceLevel: Number,
    allergens: [String],
    price: Number,
    prepMinutes: Number,
    rating: Number,
});

export default mongoose.model("Dish", schema);