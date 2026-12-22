import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authorize } from '../src/middleware/auth.middleware.js';
import { createAnalyticsService } from '../src/services/analytics.service.js';
import { validateTrendsQuery } from '../src/utils/analytics.validators.js';

const CITIZEN_1 = { id: '11111111-1111-4111-8111-111111111111', role: 'citizen' };
const OFFICER_1 = { id: '33333333-3333-4333-8333-333333333333', role: 'officer' };
const ADMIN_1 = { id: '55555555-5555-4555-8555-555555555555', role: 'admin' };

const DEPT_1 = { id: 'd1111111-1111-4111-8111-111111111111', name: 'Sanitation' };
const DEPT_2 = { id: 'd2222222-2222-4222-8222-222222222222', name: 'Electricity' };

function createMockDb(seed = {}) {
  const state = {
    complaints: structuredClone(seed.complaints || []),
    departments: structuredClone(seed.departments || []),
    status_history: structuredClone(seed.status_history || []),
  };

  function makeQuery(table) {
    const ctx = {
      table,
      filters: [],
      inFilters: [],
      gteFilters: [],
      lteFilters: [],
      countMode: false,
      headMode: false,
      orderField: null,
      orderAsc: true,
    };

    const builder = {
      select(_cols, opts) {
        if (opts?.count === 'exact') ctx.countMode = true;
        if (opts?.head === true) ctx.headMode = true;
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
      gte(field, value) {
        ctx.gteFilters.push({ field, value });
        return builder;
      },
      lte(field, value) {
        ctx.lteFilters.push({ field, value });
        return builder;
      },
      order(field, opts) {
        ctx.orderField = field;
        ctx.orderAsc = opts?.ascending !== false;
        return builder;
      },
      then(resolve, reject) {
        return execute().then(resolve, reject);
      },
    };

    async function execute() {
      let rows = state[ctx.table].filter(
        (row) =>
          ctx.filters.every((f) => row[f.field] === f.value) &&
          ctx.inFilters.every((f) => f.values.includes(row[f.field])) &&
          ctx.gteFilters.every((f) => String(row[f.field]) >= String(f.value)) &&
          ctx.lteFilters.every((f) => String(row[f.field]) <= String(f.value))
      );

      if (ctx.orderField) {
        rows = [...rows].sort((a, b) => {
          const cmp = String(a[ctx.orderField]).localeCompare(String(b[ctx.orderField]));
          return ctx.orderAsc ? cmp : -cmp;
        });
      }

      if (ctx.headMode) {
        return { data: null, error: null, count: rows.length };
      }

      return {
        data: structuredClone(rows),
        error: null,
        count: ctx.countMode ? rows.length : undefined,
      };
    }

    return builder;
  }

  return {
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

describe('Analytics RBAC and query validation', () => {
  it('allows only admin and rejects citizen/officer with 403', async () => {
    assert.equal(await runAuthorize(['admin'], ADMIN_1), null);
    assert.equal((await runAuthorize(['admin'], CITIZEN_1)).statusCode, 403);
    assert.equal((await runAuthorize(['admin'], OFFICER_1)).statusCode, 403);
  });

  it('validates period, date formats, order, and max range', () => {
    assert.throws(
      () => validateTrendsQuery({ period: 'hourly' }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
    assert.throws(
      () => validateTrendsQuery({ from: 'not-a-date' }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
    assert.throws(
      () => validateTrendsQuery({ from: '2026-12-10', to: '2026-12-01' }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
    assert.throws(
      () => validateTrendsQuery({ period: 'daily', from: '2024-01-01', to: '2026-01-01' }),
      (err) => err.statusCode === 400 && err.code === 'DATE_RANGE_TOO_LARGE'
    );

    const ok = validateTrendsQuery({ period: 'weekly', from: '2026-11-01', to: '2026-12-22' });
    assert.equal(ok.period, 'weekly');
  });
});

describe('Analytics calculations', () => {
  const seed = {
    departments: [DEPT_1, DEPT_2],
    complaints: [
      {
        id: 'c1',
        department_id: DEPT_1.id,
        category: 'Sanitation',
        priority: 'high',
        status: 'resolved',
        created_at: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'c2',
        department_id: DEPT_1.id,
        category: 'Sanitation',
        priority: 'medium',
        status: 'in_progress',
        created_at: '2026-12-01T12:00:00.000Z',
      },
      {
        id: 'c3',
        department_id: DEPT_2.id,
        category: null,
        priority: 'critical',
        status: 'closed',
        created_at: '2026-12-08T10:00:00.000Z',
      },
      {
        id: 'c4',
        department_id: null,
        category: 'Electricity',
        priority: 'low',
        status: 'submitted',
        created_at: '2026-12-15T10:00:00.000Z',
      },
    ],
    status_history: [
      // c1 resolved in 2 hours
      { complaint_id: 'c1', new_status: 'resolved', created_at: '2026-12-01T12:00:00.000Z' },
      // c1 reopened and resolved again later (should use FIRST resolved transition = 2 hours)
      { complaint_id: 'c1', new_status: 'resolved', created_at: '2026-12-02T12:00:00.000Z' },
      // c3 resolved in 4 hours
      { complaint_id: 'c3', new_status: 'resolved', created_at: '2026-12-08T14:00:00.000Z' },
    ],
  };

  it('computes overview, status, category, priority, and department analytics accurately', async () => {
    const service = createAnalyticsService(createMockDb(seed));

    const overview = await service.getOverview();
    assert.equal(overview.total_complaints, 4);
    assert.equal(overview.submitted, 1);
    assert.equal(overview.in_progress, 1);
    assert.equal(overview.resolved, 1);
    assert.equal(overview.closed, 1);
    assert.equal(overview.unresolved, 2);

    const statusDist = await service.getStatusDistribution();
    assert.equal(statusDist.total_complaints, 4);
    assert.equal(statusDist.distribution.find((s) => s.status === 'resolved').percentage, 25);

    const catDist = await service.getCategoryDistribution();
    assert.equal(catDist.categories[0].category, 'Sanitation');
    assert.equal(catDist.categories[0].count, 2);
    assert.equal(catDist.categories[0].percentage, 50);
    assert.ok(catDist.categories.some((c) => c.category === 'unclassified' && c.count === 1));

    const prioDist = await service.getPriorityDistribution();
    assert.equal(prioDist.low, 1);
    assert.equal(prioDist.medium, 1);
    assert.equal(prioDist.high, 1);
    assert.equal(prioDist.critical, 1);

    const deptStats = await service.getDepartmentAnalytics();
    const san = deptStats.departments.find((d) => d.department_id === DEPT_1.id);
    assert.equal(san.total_complaints, 2);
    assert.equal(san.resolved_complaints, 1);
    assert.equal(san.pending_complaints, 1);
    assert.equal(san.resolution_rate, 50);
  });

  it('computes daily, weekly, and monthly trends and resolution time', async () => {
    const service = createAnalyticsService(createMockDb(seed));

    const daily = await service.getComplaintTrends({
      period: 'daily',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T23:59:59.999Z',
    });
    assert.equal(daily.total, 4);
    assert.equal(daily.series.find((b) => b.bucket === '2026-12-01').count, 2);

    const weekly = await service.getComplaintTrends({
      period: 'weekly',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T23:59:59.999Z',
    });
    assert.equal(weekly.series.length, 3);

    const monthly = await service.getComplaintTrends({
      period: 'monthly',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T23:59:59.999Z',
    });
    assert.deepEqual(monthly.series, [{ bucket: '2026-12', count: 4 }]);

    const resTime = await service.getResolutionTime();
    assert.equal(resTime.total_resolved_complaints, 2);
    assert.equal(resTime.average_resolution_hours, 3);
    assert.equal(resTime.unit, 'hours');
  });

  it('returns valid zero-value statistics on an empty database', async () => {
    const service = createAnalyticsService(createMockDb({}));

    const overview = await service.getOverview();
    assert.equal(overview.total_complaints, 0);
    assert.equal(overview.unresolved, 0);

    const statusDist = await service.getStatusDistribution();
    assert.equal(statusDist.distribution.every((s) => s.count === 0 && s.percentage === 0), true);

    const catDist = await service.getCategoryDistribution();
    assert.deepEqual(catDist, { total_complaints: 0, categories: [] });

    const resTime = await service.getResolutionTime();
    assert.equal(resTime.average_resolution_hours, 0);
    assert.equal(resTime.total_resolved_complaints, 0);
  });
});
