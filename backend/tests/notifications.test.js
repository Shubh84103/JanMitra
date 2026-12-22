import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authenticate } from '../src/middleware/auth.middleware.js';
import { createAssignmentService } from '../src/services/assignment.service.js';
import { createComplaintService } from '../src/services/complaint.service.js';
import { createNotificationService } from '../src/services/notification.service.js';
import { validateNotificationListQuery } from '../src/utils/notification.validators.js';

const CITIZEN_1 = { id: '11111111-1111-4111-8111-111111111111', role: 'citizen', full_name: 'Citizen One' };
const CITIZEN_2 = { id: '22222222-2222-4222-8222-222222222222', role: 'citizen', full_name: 'Citizen Two' };
const OFFICER_1 = { id: '33333333-3333-4333-8333-333333333333', role: 'officer', full_name: 'Officer One' };
const OFFICER_2 = { id: '44444444-4444-4444-8444-444444444444', role: 'officer', full_name: 'Officer Two' };
const ADMIN_1 = { id: '55555555-5555-4555-8555-555555555555', role: 'admin', full_name: 'Admin One' };

function createMockDb(seed = {}) {
  let seq = 1;
  const state = {
    profiles: structuredClone(seed.profiles || [CITIZEN_1, CITIZEN_2, OFFICER_1, OFFICER_2, ADMIN_1]),
    complaints: structuredClone(seed.complaints || []),
    assignments: structuredClone(seed.assignments || []),
    status_history: structuredClone(seed.status_history || []),
    notifications: structuredClone(seed.notifications || []),
  };

  function makeQuery(table) {
    const ctx = {
      table,
      op: 'select',
      filters: [],
      inFilters: [],
      payload: null,
      countMode: false,
      headMode: false,
      orderField: null,
      orderAsc: true,
      rangeSpec: null,
      limitCount: null,
    };

    const builder = {
      select(_cols, opts) {
        if (opts?.count === 'exact') ctx.countMode = true;
        if (opts?.head === true) ctx.headMode = true;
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
        const idNum = String(seq++).padStart(12, '0');
        const row = {
          id: ctx.payload.id || `aaaaaaaa-aaaa-4aaa-8aaa-${idNum}`,
          created_at: new Date(Date.now() + seq * 1000).toISOString(),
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
        const targets = state[ctx.table].filter(matches);
        if (targets.length === 0) {
          return mode === 'many'
            ? { data: [], error: null }
            : { data: null, error: { message: 'Row not found' } };
        }
        for (const t of targets) {
          Object.assign(t, ctx.payload);
        }
        return mode === 'many'
          ? { data: structuredClone(targets), error: null }
          : { data: structuredClone(targets[0]), error: null };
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

      if (ctx.headMode) {
        return { data: null, error: null, count: total };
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

describe('Notification integration across complaint lifecycle', () => {
  it('creates notifications for submission, assignment, reassignment, status update, and resolution', async () => {
    const db = createMockDb();
    const notificationService = createNotificationService(db);
    const complaintService = createComplaintService(db, notificationService);
    const assignmentService = createAssignmentService(db, notificationService);

    // 1. Citizen submits complaint -> notified
    const complaint = await complaintService.submitComplaint(CITIZEN_1.id, {
      title: 'Streetlight outage',
      description: 'Dark street in Ward 4',
      latitude: null,
      longitude: null,
      language: 'en',
    });
    assert.equal(db.state.notifications.length, 1);
    assert.equal(db.state.notifications[0].user_id, CITIZEN_1.id);
    assert.match(db.state.notifications[0].message, /submitted/i);

    // 2. Admin assigns to Officer 1 -> Officer 1 notified
    const { assignment } = await assignmentService.assignComplaint(complaint.id, ADMIN_1, {
      officer_id: OFFICER_1.id,
      remarks: 'Assigned',
    });
    const off1Notifs = db.state.notifications.filter((n) => n.user_id === OFFICER_1.id);
    assert.equal(off1Notifs.length, 1);
    assert.match(off1Notifs[0].message, /assigned to you/i);

    // 3. Admin reassigns to Officer 2 -> Officer 2 notified & Officer 1 notified
    await assignmentService.reassignComplaint(assignment.id, ADMIN_1, {
      officer_id: OFFICER_2.id,
      remarks: 'Reassigned',
    });
    const off2Notifs = db.state.notifications.filter((n) => n.user_id === OFFICER_2.id);
    assert.equal(off2Notifs.length, 1);
    assert.match(off2Notifs[0].message, /assigned to you/i);
    assert.equal(db.state.notifications.filter((n) => n.user_id === OFFICER_1.id).length, 2);

    // 4. Officer 2 updates status to in_progress -> Citizen notified
    await complaintService.updateComplaintStatus(complaint.id, OFFICER_2, {
      status: 'in_progress',
      remarks: 'Crew dispatched',
    });
    // 5. Admin resolves complaint -> Citizen notified of resolution
    await complaintService.updateComplaintStatus(complaint.id, ADMIN_1, {
      status: 'resolved',
      remarks: 'Fixed',
    });

    const citizenNotifs = db.state.notifications.filter((n) => n.user_id === CITIZEN_1.id);
    assert.equal(citizenNotifs.length, 3);
    assert.match(citizenNotifs[1].message, /in_progress/);
    assert.match(citizenNotifs[2].message, /resolved/i);
  });

  it('prevents duplicate unread notifications on repeated retries', async () => {
    const db = createMockDb();
    const notificationService = createNotificationService(db);

    await notificationService.notifyComplaintSubmitted({
      citizen_id: CITIZEN_1.id,
      complaint_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      title: 'Retry Test',
    });
    await notificationService.notifyComplaintSubmitted({
      citizen_id: CITIZEN_1.id,
      complaint_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      title: 'Retry Test',
    });

    assert.equal(db.state.notifications.length, 1);
  });
});

describe('Notification retrieval, pagination, unread count, and read ownership', () => {
  it('enforces ownership, pagination, filtering, unread count, mark-read, and mark-all-read', async () => {
    const db = createMockDb();
    const service = createNotificationService(db);

    const n1 = await service.createNotification({ user_id: CITIZEN_1.id, complaint_id: null, message: 'Msg 1' });
    const n2 = await service.createNotification({ user_id: CITIZEN_1.id, complaint_id: null, message: 'Msg 2' });
    const n3 = await service.createNotification({ user_id: CITIZEN_1.id, complaint_id: null, message: 'Msg 3' });
    const other = await service.createNotification({ user_id: CITIZEN_2.id, complaint_id: null, message: 'Other user msg' });

    // User retrieves only own notifications with pagination (newest first)
    const page1 = await service.listNotifications(CITIZEN_1.id, { page: 1, limit: 2, is_read: null });
    assert.equal(page1.notifications.length, 2);
    assert.equal(page1.pagination.total, 3);
    assert.equal(page1.pagination.totalPages, 2);
    assert.equal(page1.notifications[0].id, n3.id);

    // Unread count
    assert.equal((await service.getUnreadCount(CITIZEN_1.id)).unread_count, 3);
    assert.equal((await service.getUnreadCount(CITIZEN_2.id)).unread_count, 1);

    // Mark one as read
    const marked = await service.markNotificationAsRead(n1.id, CITIZEN_1.id);
    assert.equal(marked.is_read, true);
    assert.equal((await service.getUnreadCount(CITIZEN_1.id)).unread_count, 2);

    // Cannot mark another user's notification as read -> 404
    await assert.rejects(
      () => service.markNotificationAsRead(other.id, CITIZEN_1.id),
      (err) => err.statusCode === 404 && err.code === 'NOTIFICATION_NOT_FOUND'
    );

    // Mark all read affects only authenticated user
    const markAll = await service.markAllNotificationsAsRead(CITIZEN_1.id);
    assert.equal(markAll.updated_count, 2);
    assert.equal((await service.getUnreadCount(CITIZEN_1.id)).unread_count, 0);
    assert.equal((await service.getUnreadCount(CITIZEN_2.id)).unread_count, 1);

    // Filter by is_read=true
    const readOnly = await service.listNotifications(CITIZEN_1.id, { page: 1, limit: 10, is_read: true });
    assert.equal(readOnly.notifications.length, 3);
    assert.equal(n2.user_id, CITIZEN_1.id);
  });

  it('rejects invalid query params and missing authentication returns 401', async () => {
    assert.throws(
      () => validateNotificationListQuery({ is_read: 'invalid' }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );

    const authErr = await new Promise((resolve) => {
      authenticate({ headers: {} }, {}, (err) => resolve(err || null));
    });
    assert.equal(authErr.statusCode, 401);
  });
});
