import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSachivalayamService } from '../src/services/sachivalayam.service.js';
import {
  haversineDistanceKm,
  validateNearestQuery,
} from '../src/utils/sachivalayam.validators.js';

const OFFICE_A = {
  id: 'a1111111-1111-4111-8111-111111111111',
  sachivalayam_code: 'AP-GNT-001',
  name: 'Nallapadu Ward Sachivalayam-1',
  type: 'Ward',
  state: 'Andhra Pradesh',
  district: 'Guntur',
  mandal: 'Guntur West',
  village_or_ward: 'Ward 14',
  address: 'Main Road, Nallapadu, Guntur, AP 522005',
  latitude: 16.2991,
  longitude: 80.4022,
  contact_number: null,
  is_verified: true,
};

const OFFICE_B = {
  id: 'b2222222-2222-4222-8222-222222222222',
  sachivalayam_code: 'AP-GNT-002',
  name: 'Mangalagiri Grama Sachivalayam-2',
  type: 'Grama',
  state: 'Andhra Pradesh',
  district: 'Guntur',
  mandal: 'Mangalagiri',
  village_or_ward: 'Chinakakani',
  address: 'Panchayat Bhavan, Chinakakani, Guntur, AP 522503',
  latitude: 16.4307,
  longitude: 80.5683,
  contact_number: null,
  is_verified: true,
};

const OFFICER_1 = {
  id: 'c3333333-3333-4333-8333-333333333333',
  sachivalayam_id: OFFICE_A.id,
  full_name: 'Verified Test Officer',
  designation: 'Ward Administrative Secretary',
  department: 'Municipal Administration',
  contact_number: null,
  office_contact: null,
  is_verified: true,
};

function createMockDb(seed = {}) {
  const state = {
    sachivalayams: structuredClone(seed.sachivalayams || []),
    sachivalayam_officers: structuredClone(seed.sachivalayam_officers || []),
  };

  function makeQuery(table) {
    const ctx = {
      table,
      filters: [],
      ilikeFilters: [],
      orderField: null,
      orderAsc: true,
    };

    const builder = {
      select() {
        return builder;
      },
      eq(field, value) {
        ctx.filters.push({ field, value });
        return builder;
      },
      ilike(field, value) {
        ctx.ilikeFilters.push({ field, value });
        return builder;
      },
      order(field, opts) {
        ctx.orderField = field;
        ctx.orderAsc = opts?.ascending !== false;
        return builder;
      },
      maybeSingle() {
        return execute('maybeSingle');
      },
      then(resolve, reject) {
        return execute('many').then(resolve, reject);
      },
    };

    async function execute(mode) {
      let rows = state[ctx.table].filter(
        (row) =>
          ctx.filters.every((f) => row[f.field] === f.value) &&
          ctx.ilikeFilters.every(
            (f) => String(row[f.field] || '').toLowerCase() === String(f.value || '').toLowerCase()
          )
      );

      if (ctx.orderField) {
        rows = [...rows].sort((a, b) => {
          const cmp = String(a[ctx.orderField]).localeCompare(String(b[ctx.orderField]));
          return ctx.orderAsc ? cmp : -cmp;
        });
      }

      if (mode === 'maybeSingle') {
        return { data: rows[0] ? structuredClone(rows[0]) : null, error: null };
      }
      return { data: structuredClone(rows), error: null };
    }

    return builder;
  }

  return {
    from(table) {
      return makeQuery(table);
    },
  };
}

describe('Sachivalayam validators and distance', () => {
  it('validates nearest query and computes Haversine distance', () => {
    assert.throws(
      () => validateNearestQuery({ lat: '95', lng: '80' }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );

    const valid = validateNearestQuery({ lat: '16.30', lng: '80.40', limit: '3' });
    assert.deepEqual(valid, { lat: 16.3, lng: 80.4, limit: 3, radiusKm: null });

    const dist = haversineDistanceKm(16.3, 80.4, 16.4307, 80.5683);
    assert.ok(dist > 20 && dist < 26);
  });
});

describe('Sachivalayam service', () => {
  it('finds nearest Sachivalayam first, handles manual search, and returns officers or empty state', async () => {
    const service = createSachivalayamService(
      createMockDb({
        sachivalayams: [OFFICE_B, OFFICE_A],
        sachivalayam_officers: [OFFICER_1],
      })
    );

    const nearestRes = await service.findNearestSachivalayams({
      lat: 16.3,
      lng: 80.4,
      limit: 5,
    });
    assert.equal(nearestRes.nearest.id, OFFICE_A.id);
    assert.equal(nearestRes.nearby.length, 2);
    assert.ok(nearestRes.nearby[0].distance_km < nearestRes.nearby[1].distance_km);

    const searchRes = await service.listSachivalayams({
      state: '',
      district: 'Guntur',
      mandal: 'Mangalagiri',
      search: '',
    });
    assert.equal(searchRes.sachivalayams.length, 1);
    assert.equal(searchRes.sachivalayams[0].id, OFFICE_B.id);

    const detailsA = await service.getSachivalayamDetails(OFFICE_A.id);
    assert.equal(detailsA.officers.length, 1);
    assert.equal(detailsA.officers[0].full_name, OFFICER_1.full_name);

    // Office with no assigned officers returns empty array cleanly
    const detailsB = await service.getSachivalayamDetails(OFFICE_B.id);
    assert.equal(detailsB.officers.length, 0);

    await assert.rejects(
      () => service.getSachivalayamDetails('99999999-9999-4999-8999-999999999999'),
      (err) => err.statusCode === 404 && err.code === 'SACHIVALAYAM_NOT_FOUND'
    );
  });

  it('returns clean empty result when database has no verified Sachivalayams', async () => {
    const emptyService = createSachivalayamService(createMockDb({}));
    const nearest = await emptyService.findNearestSachivalayams({ lat: 16.3, lng: 80.4 });
    assert.equal(nearest.nearest, null);
    assert.deepEqual(nearest.nearby, []);
  });
});
