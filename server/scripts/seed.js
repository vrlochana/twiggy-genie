import "dotenv/config";
import fs from "fs";
import mongoose from "mongoose";
import Restaurant from "../src/models/Restaurant.js";
import Dish from "../src/models/Dish.js";

const read = (file) =>
    JSON.parse(fs.readFileSync(new URL(`../../data/${file}`, import.meta.url)));

await mongoose.connect(process.env.MONGODB_URI);

const restaurants = read("restaurants.json").map((r) => ({
    _id: r.id, name: r.name, city: r.city, cuisine: r.cuisine,
    description: r.description, lat: r.lat, lng: r.lng, rating: r.rating,
    openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
}));

const dishes = read("dishes.json").map((d) => ({
    _id: d.id, restaurantId: d.restaurant_id, name: d.name,
    vegType: d.veg_type, jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level, allergens: d.allergens,
    price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
}));

await Restaurant.deleteMany({});
await Dish.deleteMany({});
await Restaurant.insertMany(restaurants);
await Dish.insertMany(dishes);

console.log("Restaurants:", await Restaurant.countDocuments()); // expect 120
console.log("Dishes:", await Dish.countDocuments());            // expect 3000
await mongoose.disconnect();