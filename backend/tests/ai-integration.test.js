import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createAiService, validateAiClassificationResponse } from '../src/services/ai.service.js';
import { createComplaintService } from '../src/services/complaint.service.js';
import { createNotificationService } from '../src/services/notification.service.js';
import { createRoutingService } from '../src/services/routing.service.js';

const CITIZEN_1 = { id: '11111111-1111-4111-8111-111111111111', role: 'citizen' };
const ADMIN_1 = { id: '55555555-5555-4555-8555-555555555555', role: 'admin' };
const DEPT_ELECTRICITY = {
  id: '1421e75a-f92c-41c4-a486-b1dc574353b2',
  name: 'Electricity',
};

function createMockDb({ failComplaintUpdate = false } = {}) {
  let seq = 1;
  const state = {
    departments: [DEPT_ELECTRICITY],
    complaints: [],
    assignments: [],
    status_history: [],
    notifications: [],
  };

  function makeQuery(table) {
    const ctx = {
      table,
      op: 'select',
      filters: [],
      ilikeFilters: [],
      payload: null,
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
      eq(field, value) {
        ctx.filters.push({ field, value });
        return builder;
      },
      ilike(field, value) {
        ctx.ilikeFilters.push({ field, value });
        return builder;
      },
      limit() {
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
        const idNum = String(seq++).padStart(12, '0');
        const row = {
          id: ctx.payload.id || `aaaaaaaa-aaaa-4aaa-8aaa-${idNum}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...ctx.payload,
        };
        state[ctx.table].push(row);
        return { data: mode === 'many' ? [structuredClone(row)] : structuredClone(row), error: null };
      }

      const matches = (row) =>
        ctx.filters.every((f) => row[f.field] === f.value) &&
        ctx.ilikeFilters.every(
          (f) => String(row[f.field] || '').toLowerCase() === String(f.value || '').toLowerCase()
        );

      if (ctx.op === 'update') {
        if (ctx.table === 'complaints' && failComplaintUpdate) {
          return { data: null, error: { message: 'Simulated DB update failure', code: '50000' } };
        }
        const target = state[ctx.table].find(matches);
        if (!target) return { data: null, error: { message: 'Not found' } };
        Object.assign(target, ctx.payload);
        return { data: structuredClone(target), error: null };
      }

      const rows = state[ctx.table].filter(matches);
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

describe('AI response validation and client error handling', () => {
  it('validates valid AI response and rejects invalid payloads', () => {
    const ok = validateAiClassificationResponse({
      category: 'Electricity',
      priority: 'HIGH',
      recommended_department: 'Electricity',
      confidence: 0.91425,
      explanation: 'Streetlight outage reported.',
    });
    assert.equal(ok.valid, true);
    assert.equal(ok.data.priority, 'high');
    assert.equal(ok.data.ai_confidence, 0.9143);

    const okObjExplanation = validateAiClassificationResponse({
      category: 'Roads and Infrastructure',
      priority: 'Medium',
      recommended_department: 'Roads and Infrastructure Department',
      confidence: 0.82,
      explanation: {
        overall_summary: 'Classified as Roads and Infrastructure with Medium priority.',
      },
    });
    assert.equal(okObjExplanation.valid, true);
    assert.equal(
      okObjExplanation.data.ai_explanation,
      'Classified as Roads and Infrastructure with Medium priority.'
    );

    assert.equal(
      validateAiClassificationResponse({ category: 'Electricity', priority: 'urgent', confidence: 0.5 }).valid,
      false
    );
    assert.equal(
      validateAiClassificationResponse({ category: 'Electricity', priority: 'high', confidence: 1.5 }).valid,
      false
    );
  });

  it('handles AI timeout, connection error, HTTP 500, and non-JSON safely', async () => {
    const timeoutAi = createAiService({
      configOverride: { endpoint: 'http://localhost:8000/api/v1/classify', timeoutMs: 20 },
      fetchImpl: (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });
    const tRes = await timeoutAi.classifyComplaint({ complaint_id: '1', title: 'T', description: 'D' });
    assert.equal(tRes.ok, false);
    assert.equal(tRes.reason, 'AI_TIMEOUT');

    const downAi = createAiService({
      configOverride: { endpoint: 'http://localhost:8000/api/v1/classify', timeoutMs: 1000 },
      fetchImpl: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });
    const dRes = await downAi.classifyComplaint({ complaint_id: '1', title: 'T', description: 'D' });
    assert.equal(dRes.ok, false);
    assert.equal(dRes.reason, 'AI_UNAVAILABLE');

    const badHttpAi = createAiService({
      configOverride: { endpoint: 'http://localhost:8000/api/v1/classify', timeoutMs: 1000 },
      fetchImpl: async () => ({ ok: false, status: 503 }),
    });
    assert.equal((await badHttpAi.classifyComplaint({ complaint_id: '1', title: 'T', description: 'D' })).reason, 'AI_HTTP_ERROR');

    const badJsonAi = createAiService({
      configOverride: { endpoint: 'http://localhost:8000/api/v1/classify', timeoutMs: 1000 },
      fetchImpl: async () => ({
        ok: true,
        json: async () => {
          throw new Error('Invalid JSON');
        },
      }),
    });
    assert.equal((await badJsonAi.classifyComplaint({ complaint_id: '1', title: 'T', description: 'D' })).reason, 'INVALID_AI_JSON');
  });
});

describe('Complaint submission and reanalyze integration with AI service', () => {
  it('enriches complaint on valid AI response without auto-assigning officer', async () => {
    const db = createMockDb();
    const aiService = createAiService({
      configOverride: { endpoint: 'http://localhost:8000/api/v1/classify', timeoutMs: 1000 },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          category: 'Electricity',
          priority: 'high',
          recommended_department: 'Electricity',
          confidence: 0.92,
          explanation: 'Broken streetlights.',
        }),
      }),
    });

    const service = createComplaintService(
      db,
      createNotificationService(db),
      aiService,
      createRoutingService(db)
    );

    const created = await service.submitComplaint(CITIZEN_1.id, {
      title: 'Broken streetlight',
      description: 'Three lights out on Ward 4 road.',
      latitude: null,
      longitude: null,
      language: 'en',
    });

    assert.equal(created.category, 'Electricity');
    assert.equal(created.priority, 'high');
    assert.equal(created.department_id, DEPT_ELECTRICITY.id);
    assert.equal(created.ai_confidence, 0.92);
    assert.equal(created.ai_explanation, 'Broken streetlights.');
    assert.equal(created.status, 'classified');
    assert.equal(db.state.assignments.length, 0);
    assert.deepEqual(
      db.state.status_history.map((h) => h.new_status),
      ['submitted', 'classified']
    );
  });

  it('handles unknown department recommendation safely with department_id=null', async () => {
    const db = createMockDb();
    const aiService = createAiService({
      configOverride: { endpoint: 'http://localhost:8000/api/v1/classify', timeoutMs: 1000 },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          category: 'Space Debris',
          priority: 'low',
          recommended_department: 'Nonexistent Department',
          confidence: 0.65,
          explanation: 'Unknown category.',
        }),
      }),
    });

    const service = createComplaintService(
      db,
      createNotificationService(db),
      aiService,
      createRoutingService(db)
    );

    const created = await service.submitComplaint(CITIZEN_1.id, {
      title: 'Unusual issue',
      description: 'Something outside standard categories.',
      latitude: null,
      longitude: null,
      language: 'en',
    });

    assert.equal(created.department_id, null);
    assert.equal(created.category, 'Space Debris');
    assert.equal(created.status, 'classified');
  });

  it('keeps complaint in submitted state when AI is unavailable or DB update fails, and supports admin reanalyze', async () => {
    let aiAvailable = false;
    const db = createMockDb();
    const aiService = createAiService({
      configOverride: { endpoint: 'http://localhost:8000/api/v1/classify', timeoutMs: 1000 },
      fetchImpl: async () => {
        if (!aiAvailable) {
          throw new Error('ECONNREFUSED');
        }
        return {
          ok: true,
          json: async () => ({
            category: 'Electricity',
            priority: 'critical',
            recommended_department: 'Electricity',
            confidence: 0.95,
            explanation: 'Live wire hazard.',
          }),
        };
      },
    });

    const service = createComplaintService(
      db,
      createNotificationService(db),
      aiService,
      createRoutingService(db)
    );

    const submitted = await service.submitComplaint(CITIZEN_1.id, {
      title: 'Fallen electric wire',
      description: 'Sparking wire on Main Street.',
      latitude: null,
      longitude: null,
      language: 'en',
    });

    assert.equal(submitted.status, 'submitted');
    assert.equal(submitted.ai_confidence, undefined);

    // Citizen cannot retry -> 403
    await assert.rejects(
      () => service.reanalyzeComplaint(submitted.id, CITIZEN_1),
      (err) => err.statusCode === 403
    );

    // Retry while AI still down -> 503
    await assert.rejects(
      () => service.reanalyzeComplaint(submitted.id, ADMIN_1),
      (err) => err.statusCode === 503 && err.code === 'AI_SERVICE_UNAVAILABLE'
    );

    // Retry when AI recovers -> updates existing complaint without duplicate
    aiAvailable = true;
    const reanalyzed = await service.reanalyzeComplaint(submitted.id, ADMIN_1);
    assert.equal(db.state.complaints.length, 1);
    assert.equal(reanalyzed.id, submitted.id);
    assert.equal(reanalyzed.status, 'classified');
    assert.equal(reanalyzed.priority, 'critical');
    assert.equal(reanalyzed.department_id, DEPT_ELECTRICITY.id);

    // DB update failure during submitComplaint preserves original saved complaint
    const failDb = createMockDb({ failComplaintUpdate: true });
    const failService = createComplaintService(
      failDb,
      createNotificationService(failDb),
      aiService,
      createRoutingService(failDb)
    );
    const preserved = await failService.submitComplaint(CITIZEN_1.id, {
      title: 'DB update fail test',
      description: 'Should still return saved complaint.',
      latitude: null,
      longitude: null,
      language: 'en',
    });
    assert.equal(preserved.status, 'submitted');
    assert.equal(failDb.state.complaints.length, 1);
  });
});
