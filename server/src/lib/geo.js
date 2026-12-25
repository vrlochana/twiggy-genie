const CITY_CENTERS = {
    bengaluru: { lat: 12.9716, lng: 77.5946 },
    mumbai: { lat: 19.076, lng: 72.8777 },
    delhi: { lat: 28.6139, lng: 77.209 },
    hyderabad: { lat: 17.385, lng: 78.4867 },
    chennai: { lat: 13.0827, lng: 80.2707 },
    pune: { lat: 18.5204, lng: 73.8567 },
};
const SPEED_KMH = 25; // assumed average delivery speed

export function distanceKm(a, b) {
    const rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function travelMinutes(km) {
    return Math.max(5, Math.ceil((km / SPEED_KMH) * 60));
}

// Saved address if present, otherwise the centre of the user's city.
export function userLocation(user) {
    const a = user.address;
    if (a?.lat != null && a?.lng != null) return { lat: a.lat, lng: a.lng };
    return CITY_CENTERS[(user.city || "").trim().toLowerCase()] || null;
}