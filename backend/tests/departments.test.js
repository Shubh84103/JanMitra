import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDepartmentService } from '../src/services/department.service.js';
import { createRoutingService } from '../src/services/routing.service.js';
import {
  validateCreateDepartmentInput,
  validateRouteDepartmentInput,
  validateUpdateDepartmentInput,
} from '../src/utils/department.validators.js';

const CITIZEN_1 = { id: '11111111-1111-4111-8111-111111111111', role: 'citizen' };
const ADMIN_1 = { id: '55555555-5555-4555-8555-555555555555', role: 'admin' };
const DEPT_SANITATION = {
  id: '0e9752b6-8053-424f-8f04-09b8331d117e',
  name: 'Sanitation',
  description: 'Garbage collection and waste management',
  created_at: '2026-12-22T06:00:00.000Z',
};
const DEPT_ELECTRICITY = {
  id: '1421e75a-f92c-41c4-a486-b1dc574353b2',
  name: 'Electricity',
  description: 'Streetlights and electricity complaints',
  created_at: '2026-12-22T06:00:00.000Z',
};
const COMPLAINT_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createMockDb(seed = {}) {
  const state = {
    departments: structuredClone(seed.departments || [DEPT_SANITATION, DEPT_ELECTRICITY]),
    complaints: structuredClone(seed.complaints || []),
    status_history: structuredClone(seed.status_history || []),
    assignments: structuredClone(seed.assignments || []),
  };

  function makeQuery(table) {
    const ctx = {
      table,
      op: 'select',
      filters: [],
      neqFilters: [],
      ilikeFilters: [],
      payload: null,
      orderField: null,
      orderAsc: true,
      limitCount: null,
    };

    const builder = {
      select() {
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
      delete() {
        ctx.op = 'delete';
        return builder;
      },
      eq(field, value) {
        ctx.filters.push({ field, value });
        return builder;
      },
      neq(field, value) {
        ctx.neqFilters.push({ field, value });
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
          id: ctx.payload.id || '77777777-7777-4777-8777-777777777777',
          created_at: new Date().toISOString(),
          ...ctx.payload,
        };
        state[ctx.table].push(row);
        return { data: mode === 'many' ? [structuredClone(row)] : structuredClone(row), error: null };
      }

      const matches = (row) =>
        ctx.filters.every((f) => row[f.field] === f.value) &&
        ctx.neqFilters.every((f) => row[f.field] !== f.value) &&
        ctx.ilikeFilters.every(
          (f) => String(row[f.field] || '').toLowerCase() === String(f.value || '').toLowerCase()
        );

      if (ctx.op === 'update') {
        const target = state[ctx.table].find(matches);
        if (!target) return { data: null, error: { message: 'Not found' } };
        Object.assign(target, ctx.payload);
        return { data: structuredClone(target), error: null };
      }

      if (ctx.op === 'delete') {
        state[ctx.table] = state[ctx.table].filter((r) => !matches(r));
        return { data: null, error: null };
      }

      let rows = state[ctx.table].filter(matches);
      if (ctx.orderField) {
        rows = [...rows].sort((a, b) => {
          const cmp = String(a[ctx.orderField]).localeCompare(String(b[ctx.orderField]));
          return ctx.orderAsc ? cmp : -cmp;
        });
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
      return { data: structuredClone(rows), error: null };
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

describe('Department validators', () => {
  it('validates create, update, and route inputs', () => {
    assert.deepEqual(
      validateCreateDepartmentInput({ name: 'Parks', description: 'Public parks' }),
      { name: 'Parks', description: 'Public parks' }
    );
    assert.deepEqual(
      validateUpdateDepartmentInput({ description: 'Updated desc' }),
      { description: 'Updated desc' }
    );
    assert.deepEqual(
      validateRouteDepartmentInput({ department_id: DEPT_SANITATION.id, remarks: 'Routed' }),
      { department_id: DEPT_SANITATION.id, remarks: 'Routed' }
    );
  });
});

describe('Department CRUD service', () => {
  it('prevents duplicates and blocks deletion when referenced by complaints', async () => {
    const db = createMockDb({
      complaints: [
        {
          id: COMPLAINT_1_ID,
          citizen_id: CITIZEN_1.id,
          department_id: DEPT_SANITATION.id,
          status: 'submitted',
          category: 'Sanitation',
          priority: 'high',
        },
      ],
    });
    const service = createDepartmentService(db);

    const list = await service.listDepartments();
    assert.equal(list.length, 2);

    await assert.rejects(
      () => service.createDepartment(CITIZEN_1, { name: 'Parks', description: null }),
      (err) => err.statusCode === 403
    );

    await assert.rejects(
      () => service.createDepartment(ADMIN_1, { name: 'sanitation', description: 'Dup' }),
      (err) => err.statusCode === 409 && err.code === 'DEPARTMENT_ALREADY_EXISTS'
    );

    await assert.rejects(
      () => service.deleteDepartment(DEPT_SANITATION.id, ADMIN_1),
      (err) => err.statusCode === 409 && err.code === 'DEPARTMENT_IN_USE'
    );

    await service.deleteDepartment(DEPT_ELECTRICITY.id, ADMIN_1);
    assert.equal(db.state.departments.length, 1);
  });
});

describe('Department routing and recommendation service', () => {
  it('routes complaint without overwriting category or priority and records history', async () => {
    const db = createMockDb({
      complaints: [
        {
          id: COMPLAINT_1_ID,
          citizen_id: CITIZEN_1.id,
          department_id: null,
          status: 'classified',
          category: 'Electricity',
          priority: 'high',
        },
      ],
    });
    const routingService = createRoutingService(db);

    const rec = await routingService.recommendDepartmentForCategory('electricity');
    assert.equal(rec.matched, true);
    assert.equal(rec.recommended_department.id, DEPT_ELECTRICITY.id);

    const unknownRec = await routingService.recommendDepartmentForCategory('Alien Invasion');
    assert.equal(unknownRec.matched, false);
    assert.equal(unknownRec.recommended_department, null);

    const routed = await routingService.routeComplaintToDepartment(COMPLAINT_1_ID, ADMIN_1, {
      department_id: DEPT_ELECTRICITY.id,
      remarks: 'Routed to Electricity',
    });

    assert.equal(routed.complaint.department_id, DEPT_ELECTRICITY.id);
    assert.equal(routed.complaint.category, 'Electricity');
    assert.equal(routed.complaint.priority, 'high');
    assert.equal(db.state.assignments.length, 0);
    assert.equal(db.state.status_history.length, 1);
  });
});
