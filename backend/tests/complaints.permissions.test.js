import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authorize } from '../src/middleware/auth.middleware.js';
import { createComplaintService } from '../src/services/complaint.service.js';
import {
  validateComplaintListQuery,
  validateCreateComplaintInput,
  validateUpdateStatusInput,
  validateUuid,
} from '../src/utils/complaint.validators.js';

const CITIZEN_1 = { id: '11111111-1111-4111-8111-111111111111', role: 'citizen' };
const CITIZEN_2 = { id: '22222222-2222-4222-8222-222222222222', role: 'citizen' };
const OFFICER_1 = { id: '33333333-3333-4333-8333-333333333333', role: 'officer' };
const OFFICER_2 = { id: '44444444-4444-4444-8444-444444444444', role: 'officer' };
const ADMIN_1 = { id: '55555555-5555-4555-8555-555555555555', role: 'admin' };

const COMPLAINT_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COMPLAINT_2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function createMockDb(seed = {}) {
  const state = {
    complaints: structuredClone(seed.complaints || []),
    assignments: structuredClone(seed.assignments || []),
    status_history: structuredClone(seed.status_history || []),
  };

  function makeQuery(table) {
    const ctx = {
      table,
      op: 'select',
      filters: [],
      inFilters: [],
      payload: null,
      countMode: false,
      orderField: null,
      orderAsc: true,
      rangeSpec: null,
      limitCount: null,
    };

    const builder = {
      select(_cols, opts) {
        if (opts?.count === 'exact') ctx.countMode = true;
        return builder;
      },
      insert(payload) {
        ctx.op = 'insert';
        ctx.payload = payload;
        return builder;
      },
      update(payload) {
        ctx.op = 'update';
        ctx.payload = payload;
        return builder;
      },
      eq(field, value) {
        ctx.filters.push({ field, value });
        return builder;
      },
      in(field, values) {
        ctx.inFilters.push({ field, values });
        return builder;
      },
      order(field, opts) {
        ctx.orderField = field;
        ctx.orderAsc = opts?.ascending !== false;
        return builder;
      },
      range(from, to) {
        ctx.rangeSpec = { from, to };
        return builder;
      },
      limit(n) {
        ctx.limitCount = n;
        return builder;
      },
      single() {
        return execute('single');
      },
      maybeSingle() {
        return execute('maybeSingle');
      },
      then(resolve, reject) {
        return execute('many').then(resolve, reject);
      },
    };

    async function execute(mode) {
      if (ctx.op === 'insert') {
        const row = {
          id: ctx.payload.id || 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...ctx.payload,
        };
        state[ctx.table].push(row);
        return { data: mode === 'many' ? [row] : row, error: null };
      }

      const matches = (row) =>
        ctx.filters.every((f) => row[f.field] === f.value) &&
        ctx.inFilters.every((f) => f.values.includes(row[f.field]));

      if (ctx.op === 'update') {
        const target = state[ctx.table].find(matches);
        if (!target) {
          return { data: null, error: { message: 'Row not found' } };
        }
        Object.assign(target, ctx.payload);
        return { data: target, error: null };
      }

      let rows = state[ctx.table].filter(matches);
      if (ctx.orderField) {
        rows = [...rows].sort((a, b) => {
          const cmp = String(a[ctx.orderField]).localeCompare(String(b[ctx.orderField]));
          return ctx.orderAsc ? cmp : -cmp;
        });
      }

      const total = rows.length;
      if (ctx.rangeSpec) {
        rows = rows.slice(ctx.rangeSpec.from, ctx.rangeSpec.to + 1);
      }
      if (ctx.limitCount !== null) {
        rows = rows.slice(0, ctx.limitCount);
      }

      if (mode === 'single') {
        return rows[0]
          ? { data: structuredClone(rows[0]), error: null }
          : { data: null, error: { message: 'Not found' } };
      }
      if (mode === 'maybeSingle') {
        return { data: rows[0] ? structuredClone(rows[0]) : null, error: null };
      }

      return {
        data: structuredClone(rows),
        error: null,
        count: ctx.countMode ? total : undefined,
      };
    }

    return builder;
  }

  return {
    state,
    from(table) {
      return makeQuery(table);
    },
  };
}

function runAuthorize(allowedRoles, user) {
  return new Promise((resolve) => {
    const middleware = authorize(...allowedRoles);
    middleware({ user }, {}, (err) => resolve(err || null));
  });
}

describe('Role-based authorization middleware', () => {
  it('allows only citizens on citizen-only routes', async () => {
    assert.equal(await runAuthorize(['citizen'], CITIZEN_1), null);

    const officerErr = await runAuthorize(['citizen'], OFFICER_1);
    assert.equal(officerErr.statusCode, 403);

    const adminErr = await runAuthorize(['citizen'], ADMIN_1);
    assert.equal(adminErr.statusCode, 403);

    const unauthErr = await runAuthorize(['citizen'], undefined);
    assert.equal(unauthErr.statusCode, 401);
  });

  it('allows only officers and admins on status update routes', async () => {
    assert.equal(await runAuthorize(['officer', 'admin'], OFFICER_1), null);
    assert.equal(await runAuthorize(['officer', 'admin'], ADMIN_1), null);

    const citizenErr = await runAuthorize(['officer', 'admin'], CITIZEN_1);
    assert.equal(citizenErr.statusCode, 403);
  });
});

describe('Complaint input validators', () => {
  it('rejects citizen_id or status supplied by client', () => {
    assert.throws(
      () =>
        validateCreateComplaintInput({
          title: 'Broken streetlight',
          description: 'Streetlight near Ward 4 has been out for three nights.',
          citizen_id: CITIZEN_2.id,
        }),
      (err) => err.statusCode === 400 && err.code === 'FORBIDDEN_FIELDS'
    );

    assert.throws(
      () =>
        validateCreateComplaintInput({
          title: 'Broken streetlight',
          description: 'Streetlight near Ward 4 has been out for three nights.',
          status: 'resolved',
        }),
      (err) => err.statusCode === 400 && err.code === 'FORBIDDEN_FIELDS'
    );
  });

  it('validates coordinates, UUIDs, query params, and status updates', () => {
    const valid = validateCreateComplaintInput({
      title: 'Water leakage on Main Road',
      description: 'Pipe burst near Sector 9 market causing waterlogging.',
      latitude: 28.6139,
      longitude: 77.209,
      language: 'hi',
    });
    assert.equal(valid.language, 'hi');
    assert.equal(valid.latitude, 28.6139);

    assert.throws(
      () => validateUuid('not-a-uuid', 'complaint id'),
      (err) => err.statusCode === 400 && err.code === 'INVALID_ID'
    );

    const query = validateComplaintListQuery({ page: '2', limit: '5', status: 'submitted' });
    assert.deepEqual(query, { page: 2, limit: 5, status: 'submitted' });

    const statusUpdate = validateUpdateStatusInput({
      status: 'in_progress',
      remarks: 'Crew dispatched',
    });
    assert.deepEqual(statusUpdate, { status: 'in_progress', remarks: 'Crew dispatched' });
  });
});

describe('Complaint service permissions and workflows', () => {
  const baseSeed = {
    complaints: [
      {
        id: COMPLAINT_1_ID,
        citizen_id: CITIZEN_1.id,
        title: 'Garbage pileup in Block A',
        description: 'Waste has not been collected for five days in Block A.',
        status: 'assigned',
        language: 'en',
        latitude: 28.5,
        longitude: 77.2,
        created_at: '2026-12-20T10:00:00.000Z',
        updated_at: '2026-12-20T10:00:00.000Z',
      },
      {
        id: COMPLAINT_2_ID,
        citizen_id: CITIZEN_2.id,
        title: 'Pothole near Central School',
        description: 'Large pothole causing traffic delays near Central School.',
        status: 'submitted',
        language: 'en',
        latitude: 28.6,
        longitude: 77.3,
        created_at: '2026-12-21T10:00:00.000Z',
        updated_at: '2026-12-21T10:00:00.000Z',
      },
    ],
    assignments: [
      {
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        complaint_id: COMPLAINT_1_ID,
        officer_id: OFFICER_1.id,
        assigned_by: ADMIN_1.id,
      },
    ],
    status_history: [
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        complaint_id: COMPLAINT_1_ID,
        changed_by: CITIZEN_1.id,
        old_status: null,
        new_status: 'submitted',
        remarks: 'Complaint submitted',
        created_at: '2026-12-20T10:00:00.000Z',
      },
    ],
  };

  it('creates complaint with authenticated citizen_id, submitted status, and initial history', async () => {
    const db = createMockDb(baseSeed);
    const service = createComplaintService(db);

    const created = await service.submitComplaint(CITIZEN_1.id, {
      title: 'Streetlight outage',
      description: 'Three poles on Lane 2 are completely dark.',
      latitude: 28.7,
      longitude: 77.1,
      language: 'en',
    });

    assert.equal(created.citizen_id, CITIZEN_1.id);
    assert.equal(created.status, 'submitted');
    assert.equal(db.state.status_history.length, 2);
    assert.equal(db.state.status_history[1].new_status, 'submitted');
  });

  it('scopes GET /api/complaints by citizen, officer, and admin roles', async () => {
    const db = createMockDb(baseSeed);
    const service = createComplaintService(db);

    const citizenList = await service.listComplaints(CITIZEN_1, {
      page: 1,
      limit: 10,
      status: null,
    });
    assert.equal(citizenList.complaints.length, 1);
    assert.equal(citizenList.complaints[0].id, COMPLAINT_1_ID);

    const officer1List = await service.listComplaints(OFFICER_1, {
      page: 1,
      limit: 10,
      status: null,
    });
    assert.equal(officer1List.complaints.length, 1);
    assert.equal(officer1List.complaints[0].id, COMPLAINT_1_ID);

    const officer2List = await service.listComplaints(OFFICER_2, {
      page: 1,
      limit: 10,
      status: null,
    });
    assert.equal(officer2List.complaints.length, 0);

    const adminList = await service.listComplaints(ADMIN_1, {
      page: 1,
      limit: 10,
      status: null,
    });
    assert.equal(adminList.complaints.length, 2);
  });

  it('enforces access control on complaint details and history', async () => {
    const db = createMockDb(baseSeed);
    const service = createComplaintService(db);

    const own = await service.getComplaintById(COMPLAINT_1_ID, CITIZEN_1);
    assert.equal(own.id, COMPLAINT_1_ID);

    await assert.rejects(
      () => service.getComplaintById(COMPLAINT_2_ID, CITIZEN_1),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => service.getComplaintHistory(COMPLAINT_1_ID, OFFICER_2),
      (err) => err.statusCode === 403
    );

    const adminHistory = await service.getComplaintHistory(COMPLAINT_1_ID, ADMIN_1);
    assert.equal(adminHistory.length, 1);
  });

  it('allows assigned officer and admin to update status and records status_history', async () => {
    const db = createMockDb(baseSeed);
    const service = createComplaintService(db);

    await assert.rejects(
      () =>
        service.updateComplaintStatus(COMPLAINT_1_ID, OFFICER_2, {
          status: 'in_progress',
          remarks: 'Trying unauthorized update',
        }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        service.updateComplaintStatus(COMPLAINT_1_ID, CITIZEN_1, {
          status: 'in_progress',
          remarks: 'Citizen cannot update',
        }),
      (err) => err.statusCode === 403
    );

    const updated = await service.updateComplaintStatus(COMPLAINT_1_ID, OFFICER_1, {
      status: 'in_progress',
      remarks: 'Sanitation team dispatched',
    });

    assert.equal(updated.complaint.status, 'in_progress');
    assert.equal(updated.history_entry.old_status, 'assigned');
    assert.equal(updated.history_entry.new_status, 'in_progress');
    assert.equal(updated.history_entry.remarks, 'Sanitation team dispatched');

    // Invalid transition from in_progress -> closed directly (must go through resolved)
    await assert.rejects(
      () =>
        service.updateComplaintStatus(COMPLAINT_1_ID, ADMIN_1, {
          status: 'closed',
          remarks: 'Skipping resolved',
        }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_STATUS_TRANSITION'
    );
  });
});
