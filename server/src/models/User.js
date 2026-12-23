import mongoose from "mongoose";

const schema = new mongoose.Schema({
    email: { type: String, unique: true, sparse: true }, // test users have none
    passwordHash: String,
    name: String,
    city: String,
    address: { text: String, lat: Number, lng: Number },
    diet: { type: String, enum: ["veg", "jain", "eggetarian", "nonveg"], default: "veg" },
    allergens: { type: [String], default: [] },
    budget: Number,
}, { timestamps: true });

export default mongoose.model("User", schema);