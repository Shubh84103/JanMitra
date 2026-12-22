import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { authorize } from '../src/middleware/auth.middleware.js';
import { createVerificationService } from '../src/services/verification.service.js';

function createMockVerificationDb({ complaints = [] } = {}) {
  const tables = {
    complaints: [...complaints],
    grievance_ai_assessments: [],
    grievance_links: [],
    grievance_followers: [],
    grievance_verification_decisions: [],
    grievance_audit_logs: [],
  };

  return {
    tables,
    from(table) {
      const filters = [];
      let insertPayload = null;
      let upsertPayload = null;

      const applyFilters = (rows) =>
        rows.filter((r) =>
          filters.every(([op, col, val]) => (op === 'eq' ? r[col] === val : true))
        );

      const builder = {
        select() {
          return builder;
        },
        eq(col, val) {
          filters.push(['eq', col, val]);
          return builder;
        },
        or() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        insert(payload) {
          insertPayload = {
            id: `${table}-${tables[table].length + 1}`,
            created_at: new Date().toISOString(),
            ...payload,
          };
          tables[table].push(insertPayload);
          return builder;
        },
        upsert(payload) {
          upsertPayload = {
            id: `${table}-${tables[table].length + 1}`,
            created_at: new Date().toISOString(),
            ...payload,
          };
          tables[table].push(upsertPayload);
          return builder;
        },
        async maybeSingle() {
          const matched = applyFilters(tables[table]);
          return { data: matched[0] || null, error: null };
        },
        async single() {
          const row = insertPayload || upsertPayload || applyFilters(tables[table])[0] || null;
          return { data: row, error: null };
        },
        then(resolve) {
          return Promise.resolve(
            resolve({ data: applyFilters(tables[table]), error: null })
          );
        },
      };

      return builder;
    },
  };
}

describe('Grievance verification & AI screening integration', () => {
  const sampleComplaint = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Broken water pipe on Main St',
    description: 'Water leaking continuously near Main St crossing',
    category: 'Water Supply',
    status: 'submitted',
    latitude: 16.5,
    longitude: 80.6,
    created_at: '2026-01-01T00:00:00Z',
    citizen_id: '22222222-2222-4222-8222-222222222222',
  };
  const duplicateComplaint = {
    ...sampleComplaint,
    id: '33333333-3333-4333-8333-333333333333',
  };

  test('enforces existing role permissions for citizen, officer, and admin', () => {
    const officerAdminOnly = authorize('officer', 'admin');
    const citizenOnly = authorize('citizen');

    let citizenBlockedErr;
    officerAdminOnly({ user: { id: 'c1', role: 'citizen' } }, {}, (err) => {
      citizenBlockedErr = err;
    });
    assert.equal(citizenBlockedErr.statusCode, 403);

    let officerAllowedErr;
    officerAdminOnly({ user: { id: 'o1', role: 'officer' } }, {}, (err) => {
      officerAllowedErr = err;
    });
    assert.equal(officerAllowedErr, undefined);

    let officerBlockedFollowErr;
    citizenOnly({ user: { id: 'o1', role: 'officer' } }, {}, (err) => {
      officerBlockedFollowErr = err;
    });
    assert.equal(officerBlockedFollowErr.statusCode, 403);
  });

  test('analyzes grievance via AI service with DB comparable grievances', async () => {
    const db = createMockVerificationDb({ complaints: [sampleComplaint] });
    const mockFetch = async (_url, init) => {
      const sent = JSON.parse(init.body);
      assert.equal(sent.existing_complaints.length, 1);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            category: 'Water Supply',
            priority: 'High',
            duplicate: { evaluated: true, possible_duplicate: false, highest_similarity: 0.2 },
            suspicious_screening: { risk_category: 'Low', recommended_action: 'Proceed' },
          };
        },
      };
    };

    const service = createVerificationService(db, mockFetch);
    const result = await service.analyzeGrievanceWithAi({
      title: 'Pipe leak',
      description: 'Water pipe leaking near Main St',
    });

    assert.equal(result.category, 'Water Supply');
    assert.equal(result.comparison_source, 'database');
  });

  test('handles invalid input, AI timeout, and unreachable AI service without fabricating results', async () => {
    const db = createMockVerificationDb();

    const timeoutService = createVerificationService(db, async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    });
    await assert.rejects(
      () => timeoutService.analyzeGrievanceWithAi({ description: '   ' }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_DESCRIPTION'
    );
    await assert.rejects(
      () => timeoutService.analyzeGrievanceWithAi({ description: 'Valid description' }),
      (err) => err.statusCode === 504 && err.code === 'AI_SERVICE_TIMEOUT'
    );

    const unreachableService = createVerificationService(db, async () => {
      throw new Error('ECONNREFUSED');
    });
    await assert.rejects(
      () => unreachableService.analyzeGrievanceWithAi({ description: 'Valid description' }),
      (err) => err.statusCode === 503 && err.code === 'AI_SERVICE_UNREACHABLE'
    );
  });

  test('records official confirmed_duplicate decision without deleting complaints and appends audit log', async () => {
    const db = createMockVerificationDb({
      complaints: [sampleComplaint, duplicateComplaint],
    });
    const service = createVerificationService(db);

    const res = await service.recordOfficialDecision({
      complaintId: duplicateComplaint.id,
      decision: 'confirmed_duplicate',
      reason: 'Same pipe burst reported twice',
      linkedComplaintId: sampleComplaint.id,
      actorId: '44444444-4444-4444-8444-444444444444',
      actorRole: 'officer',
    });

    assert.equal(res.decision.decision, 'confirmed_duplicate');
    assert.equal(res.auditRecorded, true);
    assert.equal(db.tables.complaints.length, 2); // Never deletes or merges original complaints
    assert.equal(db.tables.grievance_links.length, 1);
    assert.equal(db.tables.grievance_links[0].link_type, 'confirmed_duplicate');
    assert.equal(db.tables.grievance_audit_logs.length, 1);
    assert.equal(db.tables.grievance_audit_logs[0].action, 'official_decision_confirmed_duplicate');
  });

  test('allows citizen to follow an existing grievance and records audit entry', async () => {
    const db = createMockVerificationDb({ complaints: [sampleComplaint] });
    const service = createVerificationService(db);

    const follower = await service.addGrievanceFollower({
      complaintId: sampleComplaint.id,
      citizenId: '55555555-5555-4555-8555-555555555555',
      note: 'Same issue in our lane as well',
    });

    assert.equal(follower.complaint_id, sampleComplaint.id);
    assert.equal(db.tables.grievance_audit_logs[0].action, 'citizen_followed_grievance');
  });
});
