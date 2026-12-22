import { AppError } from './errors.js';

const EARTH_RADIUS_KM = 6371;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Calculates great-circle distance in kilometers using the Haversine formula.
 */
export function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

export function validateNearestQuery(query = {}) {
  const errors = [];

  const lat = Number(query.lat);
  if (query.lat === undefined || query.lat === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.push({ field: 'lat', message: 'lat must be a valid latitude between -90 and 90' });
  }

  const lng = Number(query.lng);
  if (query.lng === undefined || query.lng === '' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.push({ field: 'lng', message: 'lng must be a valid longitude between -180 and 180' });
  }

  let limit = 5;
  if (query.limit !== undefined && query.limit !== '') {
    const parsedLimit = Number(query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 20) {
      errors.push({ field: 'limit', message: 'limit must be an integer between 1 and 20' });
    } else {
      limit = parsedLimit;
    }
  }

  let radiusKm = null;
  if (query.radius_km !== undefined && query.radius_km !== '') {
    const parsedRadius = Number(query.radius_km);
    if (!Number.isFinite(parsedRadius) || parsedRadius <= 0 || parsedRadius > 500) {
      errors.push({ field: 'radius_km', message: 'radius_km must be between 0 and 500' });
    } else {
      radiusKm = parsedRadius;
    }
  }

  if (errors.length > 0) {
    throw new AppError('Invalid location query parameters', 400, 'VALIDATION_ERROR', errors);
  }

  return { lat, lng, limit, radiusKm };
}

export function validateSachivalayamSearchQuery(query = {}) {
  const state = typeof query.state === 'string' ? query.state.trim() : '';
  const district = typeof query.district === 'string' ? query.district.trim() : '';
  const mandal = typeof query.mandal === 'string' ? query.mandal.trim() : '';
  const villageOrWard =
    typeof query.village_or_ward === 'string' ? query.village_or_ward.trim() : '';
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  return { state, district, mandal, villageOrWard, search };
}
