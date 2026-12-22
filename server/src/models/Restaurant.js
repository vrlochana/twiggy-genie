import mongoose from "mongoose";

const schema = new mongoose.Schema({
    _id: String,                 // keeps ids like "R001"
    name: String,
    city: String,
    cuisine: String,
    description: String,         // untrusted text, may contain injections
    lat: Number,
    lng: Number,
    rating: Number,
    openHours: mongoose.Schema.Types.Mixed,
    isOpen: Boolean,
    priceBand: Number,
});

schema.index({ city: 1, cuisine: 1 });

export default mongoose.model("Restaurant", schema);