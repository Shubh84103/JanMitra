import { supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';
import { haversineDistanceKm } from '../utils/sachivalayam.validators.js';

function isMissingTableError(error) {
  const msg = String(error?.message || '').toLowerCase();
  return (
    error?.code === '42P01' ||
    error?.code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

/**
 * Factory for Know Your Sachivalayam service operations.
 */
export function createSachivalayamService(db = supabase) {
  async function findNearestSachivalayams({ lat, lng, limit = 5, radiusKm = null }) {
    const { data, error } = await db
      .from('sachivalayams')
      .select(
        'id, sachivalayam_code, name, type, state, district, mandal, village_or_ward, address, latitude, longitude, contact_number'
      )
      .eq('is_verified', true);

    if (error) {
      if (isMissingTableError(error)) {
        return { nearest: null, nearby: [], total_verified: 0 };
      }
      throw new AppError('Failed to fetch Sachivalayam records', 500, 'DATABASE_ERROR');
    }

    const withDistance = (data || [])
      .map((office) => ({
        ...office,
        distance_km: haversineDistanceKm(lat, lng, office.latitude, office.longitude),
      }))
      .filter((office) => (radiusKm === null ? true : office.distance_km <= radiusKm))
      .sort((a, b) => a.distance_km - b.distance_km);

    const sliced = withDistance.slice(0, limit);
    return {
      nearest: sliced[0] || null,
      nearby: sliced,
      total_verified: withDistance.length,
    };
  }

  async function listSachivalayams({
    state,
    district,
    mandal,
    villageOrWard = '',
    search = '',
  }) {
    let query = db
      .from('sachivalayams')
      .select(
        'id, sachivalayam_code, name, type, state, district, mandal, village_or_ward, address, latitude, longitude, contact_number'
      )
      .eq('is_verified', true);

    if (state) query = query.ilike('state', state);
    if (district) query = query.ilike('district', district);
    if (mandal) query = query.ilike('mandal', mandal);
    if (villageOrWard) query = query.ilike('village_or_ward', `%${villageOrWard}%`);

    const { data, error } = await query.order('name', { ascending: true });

    if (error) {
      if (isMissingTableError(error)) {
        return {
          sachivalayams: [],
          filters: { states: [], districts: [], mandals: [], villages: [] },
        };
      }
      throw new AppError('Failed to fetch Sachivalayams', 500, 'DATABASE_ERROR');
    }

    let rows = data || [];
    if (search) {
      const needle = search.toLowerCase();
      rows = rows.filter(
        (r) =>
          String(r.name || '').toLowerCase().includes(needle) ||
          String(r.sachivalayam_code || '').toLowerCase().includes(needle) ||
          String(r.village_or_ward || '').toLowerCase().includes(needle) ||
          String(r.mandal || '').toLowerCase().includes(needle) ||
          String(r.district || '').toLowerCase().includes(needle)
      );
    }

    const states = [...new Set((data || []).map((r) => r.state).filter(Boolean))].sort();
    const districts = [...new Set((data || []).map((r) => r.district).filter(Boolean))].sort();
    const mandals = [...new Set((data || []).map((r) => r.mandal).filter(Boolean))].sort();
    const villages = [...new Set((data || []).map((r) => r.village_or_ward).filter(Boolean))].sort();

    return {
      sachivalayams: rows,
      filters: { states, districts, mandals, villages },
    };
  }

  async function getSachivalayamDetails(id) {
    const { data: office, error } = await db
      .from('sachivalayams')
      .select(
        'id, sachivalayam_code, name, type, state, district, mandal, village_or_ward, address, latitude, longitude, contact_number'
      )
      .eq('id', id)
      .eq('is_verified', true)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        throw new AppError('Sachivalayam not found', 404, 'SACHIVALAYAM_NOT_FOUND');
      }
      throw new AppError('Failed to fetch Sachivalayam details', 500, 'DATABASE_ERROR');
    }
    if (!office) {
      throw new AppError('Sachivalayam not found', 404, 'SACHIVALAYAM_NOT_FOUND');
    }

    const officers = await getSachivalayamOfficers(id, { skipOfficeCheck: true });
    return { sachivalayam: office, officers };
  }

  async function getSachivalayamOfficers(id, { skipOfficeCheck = false } = {}) {
    if (!skipOfficeCheck) {
      const { data: office, error: officeErr } = await db
        .from('sachivalayams')
        .select('id')
        .eq('id', id)
        .eq('is_verified', true)
        .maybeSingle();

      if (officeErr) {
        if (isMissingTableError(officeErr)) {
          throw new AppError('Sachivalayam not found', 404, 'SACHIVALAYAM_NOT_FOUND');
        }
        throw new AppError('Failed to verify Sachivalayam', 500, 'DATABASE_ERROR');
      }
      if (!office) {
        throw new AppError('Sachivalayam not found', 404, 'SACHIVALAYAM_NOT_FOUND');
      }
    }

    const { data: officers, error } = await db
      .from('sachivalayam_officers')
      .select(
        'id, sachivalayam_id, full_name, designation, department, contact_number, office_contact'
      )
      .eq('sachivalayam_id', id)
      .eq('is_verified', true)
      .order('designation', { ascending: true });

    if (error) {
      if (isMissingTableError(error)) {
        return [];
      }
      throw new AppError('Failed to fetch Sachivalayam officers', 500, 'DATABASE_ERROR');
    }

    return officers || [];
  }

  return {
    findNearestSachivalayams,
    listSachivalayams,
    getSachivalayamDetails,
    getSachivalayamOfficers,
  };
}

const defaultService = createSachivalayamService();

export const findNearestSachivalayams = defaultService.findNearestSachivalayams;
export const listSachivalayams = defaultService.listSachivalayams;
export const getSachivalayamDetails = defaultService.getSachivalayamDetails;
export const getSachivalayamOfficers = defaultService.getSachivalayamOfficers;
