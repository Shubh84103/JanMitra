import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authorize } from '../src/middleware/auth.middleware.js';
import { createAssignmentService } from '../src/services/assignment.service.js';
import { createComplaintService } from '../src/services/complaint.service.js';
import {
  validateAssignInput,
  validateAssignmentListQuery,
} from '../src/utils/assignment.validators.js';

const CITIZEN_1 = { id: '11111111-1111-4111-8111-111111111111', role: 'citizen', full_name: 'Citizen One' };
const OFFICER_1 = { id: '33333333-3333-4333-8333-333333333333', role: 'officer', full_name: 'Officer One' };
const OFFICER_2 = { id: '44444444-4444-4444-8444-444444444444', role: 'officer', full_name: 'Officer Two' };
const ADMIN_1 = { id: '55555555-5555-4555-8555-555555555555', role: 'admin', full_name: 'Admin One' };
const MISSING_ID = '99999999-9999-4999-8999-999999999999';
const COMPLAINT_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createMockDb(seed = {}) {
  const state = {
    profiles: structuredClone(seed.profiles || [CITIZEN_1, OFFICER_1, OFFICER_2, ADMIN_1]),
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
          id: ctx.payload.id || 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          assigned_at: new Date().toISOString(),
          ...ctx.payload,
        };
        state[ctx.table].push(row);
        return { data: mode === 'many' ? [structuredClone(row)] : structuredClone(row), error: null };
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
        return { data: structuredClone(target), error: null };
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

describe('Assignment validators and RBAC middleware', () => {
  it('rejects client-supplied assigned_by or complaint_id', () => {
    assert.throws(
      () => validateAssignInput({ officer_id: OFFICER_1.id, assigned_by: ADMIN_1.id }),
      (err) => err.statusCode === 400 && err.code === 'FORBIDDEN_FIELDS'
    );

    const valid = validateAssignInput({ officer_id: OFFICER_1.id, remarks: 'Assigning to Ward 4' });
    assert.equal(valid.officer_id, OFFICER_1.id);

    const q = validateAssignmentListQuery({ page: '1', limit: '5' });
    assert.deepEqual(q, { page: 1, limit: 5, officer_id: null, complaint_id: null });
  });

  it('blocks citizens and officers from admin-only assignment middleware', async () => {
    assert.equal(await runAuthorize(['admin'], ADMIN_1), null);
    assert.equal((await runAuthorize(['admin'], CITIZEN_1)).statusCode, 403);
    assert.equal((await runAuthorize(['admin'], OFFICER_1)).statusCode, 403);
  });
});

describe('Complaint assignment and reassignment workflows', () => {
  const seed = {
    complaints: [
      {
        id: COMPLAINT_1_ID,
        citizen_id: CITIZEN_1.id,
        title: 'Broken streetlight Ward 4',
        description: 'Streetlight out for 4 days.',
        status: 'submitted',
        created_at: '2026-12-22T07:00:00.000Z',
        updated_at: '2026-12-22T07:00:00.000Z',
      },
    ],
  };

  it('allows admin to assign complaint, updates status to assigned, and records history', async () => {
    const db = createMockDb(seed);
    const assignmentService = createAssignmentService(db);

    const result = await assignmentService.assignComplaint(COMPLAINT_1_ID, ADMIN_1, {
      officer_id: OFFICER_1.id,
      remarks: 'Assigned to Ward 4 electrical officer',
    });

    assert.equal(result.assignment.complaint_id, COMPLAINT_1_ID);
    assert.equal(result.assignment.officer_id, OFFICER_1.id);
    assert.equal(result.assignment.assigned_by, ADMIN_1.id);
    assert.equal(result.complaint.status, 'assigned');
    assert.equal(db.state.status_history.length, 1);
    assert.equal(db.state.status_history[0].new_status, 'assigned');

    // Duplicate assignment rejected with 409
    await assert.rejects(
      () =>
        assignmentService.assignComplaint(COMPLAINT_1_ID, ADMIN_1, {
          officer_id: OFFICER_2.id,
          remarks: null,
        }),
      (err) => err.statusCode === 409 && err.code === 'ASSIGNMENT_ALREADY_EXISTS'
    );
  });

  it('rejects invalid officer, nonexistent complaint, and non-admin callers', async () => {
    const db = createMockDb(seed);
    const assignmentService = createAssignmentService(db);

    await assert.rejects(
      () =>
        assignmentService.assignComplaint(COMPLAINT_1_ID, CITIZEN_1, {
          officer_id: OFFICER_1.id,
          remarks: null,
        }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        assignmentService.assignComplaint(COMPLAINT_1_ID, OFFICER_1, {
          officer_id: OFFICER_1.id,
          remarks: null,
        }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () =>
        assignmentService.assignComplaint(COMPLAINT_1_ID, ADMIN_1, {
          officer_id: CITIZEN_1.id,
          remarks: null,
        }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_OFFICER_ROLE'
    );

    await assert.rejects(
      () =>
        assignmentService.assignComplaint(COMPLAINT_1_ID, ADMIN_1, {
          officer_id: MISSING_ID,
          remarks: null,
        }),
      (err) => err.statusCode === 404 && err.code === 'OFFICER_NOT_FOUND'
    );

    await assert.rejects(
      () =>
        assignmentService.assignComplaint(MISSING_ID, ADMIN_1, {
          officer_id: OFFICER_1.id,
          remarks: null,
        }),
      (err) => err.statusCode === 404 && err.code === 'COMPLAINT_NOT_FOUND'
    );
  });

  it('reassigns complaint to another officer and updates officer access cleanly', async () => {
    const db = createMockDb(seed);
    const assignmentService = createAssignmentService(db);
    const complaintService = createComplaintService(db);

    const { assignment } = await assignmentService.assignComplaint(COMPLAINT_1_ID, ADMIN_1, {
      officer_id: OFFICER_1.id,
      remarks: null,
    });

    // Officer 1 sees assigned complaint & assignment; Officer 2 does not
    assert.equal(
      (await complaintService.listComplaints(OFFICER_1, { page: 1, limit: 10, status: null })).complaints.length,
      1
    );
    assert.equal(
      (await assignmentService.listAssignments(OFFICER_1, { page: 1, limit: 10, officer_id: null, complaint_id: null })).assignments.length,
      1
    );
    await assert.rejects(
      () => assignmentService.getAssignmentById(assignment.id, OFFICER_2),
      (err) => err.statusCode === 403
    );

    // Reassign to Officer 2
    const reassigned = await assignmentService.reassignComplaint(assignment.id, ADMIN_1, {
      officer_id: OFFICER_2.id,
      remarks: 'Reassigned due to shift change',
    });
    assert.equal(reassigned.assignment.officer_id, OFFICER_2.id);

    // Officer 1 loses access; Officer 2 gains access
    assert.equal(
      (await complaintService.listComplaints(OFFICER_1, { page: 1, limit: 10, status: null })).complaints.length,
      0
    );
    assert.equal(
      (await complaintService.listComplaints(OFFICER_2, { page: 1, limit: 10, status: null })).complaints.length,
      1
    );
    await assert.rejects(
      () => assignmentService.getAssignmentById(assignment.id, OFFICER_1),
      (err) => err.statusCode === 403
    );
    const off2Assignment = await assignmentService.getAssignmentById(assignment.id, OFFICER_2);
    assert.equal(off2Assignment.officer_id, OFFICER_2.id);
  });
});
