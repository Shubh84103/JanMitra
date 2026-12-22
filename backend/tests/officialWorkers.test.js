import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { createOfficialWorkersService } from '../src/services/officialWorkers.service.js';

function createMockWorkersDb({ workers, assignments, complaints }) {
  return {
    from(table) {
      let rows =
        table === 'department_workers'
          ? [...workers]
          : table === 'worker_assignments'
            ? [...assignments]
            : [...complaints];

      const filters = [];
      let updatePayload = null;

      const applyFilters = (list) =>
        list.filter((row) =>
          filters.every(([op, col, val]) => {
            if (op === 'eq') return row[col] === val;
            if (op === 'in') return Array.isArray(val) && val.includes(row[col]);
            return true;
          })
        );

      const builder = {
        select() {
          return builder;
        },
        eq(col, val) {
          filters.push(['eq', col, val]);
          return builder;
        },
        in(col, val) {
          filters.push(['in', col, val]);
          return builder;
        },
        order() {
          return builder;
        },
        update(payload) {
          updatePayload = payload;
          return builder;
        },
        async maybeSingle() {
          const filtered = applyFilters(rows);
          return { data: filtered[0] || null, error: null };
        },
        async single() {
          const filtered = applyFilters(rows);
          if (updatePayload && filtered[0]) {
            Object.assign(filtered[0], updatePayload);
          }
          return { data: filtered[0] || null, error: null };
        },
        then(resolve) {
          return Promise.resolve(resolve({ data: applyFilters(rows), error: null }));
        },
      };

      return builder;
    },
  };
}

describe('Official Workers & Staff service', () => {
  const sampleWorkers = [
    {
      id: 'w-1',
      employee_id: 'EMP-RD-101',
      name: 'Ravi Kumar (Demo)',
      designation: 'Road Inspector',
      department: 'Roads and Infrastructure',
      assigned_area: 'Ward 12 - Vijayawada Central',
      contact_number: '+91 98480 11201',
      availability_status: 'Available',
      current_task: 'Ready',
      is_demo: true,
    },
    {
      id: 'w-2',
      employee_id: 'EMP-RD-102',
      name: 'Suresh Rao (Demo)',
      designation: 'Field Engineer',
      department: 'Roads and Infrastructure',
      assigned_area: 'Ward 12 - Vijayawada Central',
      contact_number: '+91 98480 11202',
      availability_status: 'Assigned',
      current_task: 'Footpath survey',
      is_demo: true,
    },
    {
      id: 'w-3',
      employee_id: 'EMP-WS-201',
      name: 'Other Dept Worker',
      designation: 'Line Inspector',
      department: 'Water Supply',
      assigned_area: 'Ward 4',
      contact_number: null,
      availability_status: 'Available',
      current_task: null,
      is_demo: true,
    },
  ];

  const sampleComplaints = [
    {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
      title: '[DEMO] Damaged footpath tiles',
      status: 'assigned',
      priority: 'medium',
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  const sampleAssignments = [
    {
      id: 'asg-1',
      worker_id: 'w-2',
      complaint_id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001',
      assigned_at: '2026-01-02T00:00:00Z',
      completed_at: null,
      task_progress: 'Survey in progress',
      status: 'active',
    },
  ];

  const official = {
    id: 'off-1',
    uid: 'OFFICIAL123',
    role: 'OFFICIAL',
    department: 'Roads and Infrastructure',
    assigned_area: 'Ward 12 - Vijayawada Central',
  };

  test('scopes workers to official department and area and enriches assignments', async () => {
    const service = createOfficialWorkersService(
      createMockWorkersDb({
        workers: sampleWorkers,
        assignments: sampleAssignments,
        complaints: sampleComplaints,
      })
    );

    const res = await service.listDepartmentWorkers(official);
    assert.equal(res.statistics.total_workers, 2);
    assert.equal(res.statistics.available_workers, 1);
    assert.equal(res.statistics.assigned_workers, 1);
    assert.equal(res.workers.length, 2);

    const suresh = res.workers.find((w) => w.employee_id === 'EMP-RD-102');
    assert.equal(suresh.active_grievance_count, 1);
    assert.equal(suresh.current_grievance_id, 'JM-2026-AAAAAAAA');
  });

  test('supports search and filtering by designation and availability', async () => {
    const service = createOfficialWorkersService(
      createMockWorkersDb({
        workers: sampleWorkers,
        assignments: sampleAssignments,
        complaints: sampleComplaints,
      })
    );

    const bySearch = await service.listDepartmentWorkers(official, { search: 'EMP-RD-101' });
    assert.equal(bySearch.workers.length, 1);
    assert.equal(bySearch.workers[0].name, 'Ravi Kumar (Demo)');

    const byAvail = await service.listDepartmentWorkers(official, { availability: 'Assigned' });
    assert.equal(byAvail.workers.length, 1);
    assert.equal(byAvail.workers[0].employee_id, 'EMP-RD-102');
  });

  test('rejects unauthorized cross-department availability updates and invalid statuses', async () => {
    const service = createOfficialWorkersService(
      createMockWorkersDb({
        workers: sampleWorkers,
        assignments: sampleAssignments,
        complaints: sampleComplaints,
      })
    );

    await assert.rejects(
      () => service.updateWorkerAvailability('w-3', official, { availability_status: 'On Leave' }),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
    );

    await assert.rejects(
      () => service.updateWorkerAvailability('w-1', official, { availability_status: 'Busy' }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );

    const updated = await service.updateWorkerAvailability('w-1', official, {
      availability_status: 'On Duty',
      current_task: 'Inspecting Ward 12 culvert',
    });
    assert.equal(updated.worker.availability_status, 'On Duty');
  });
});
