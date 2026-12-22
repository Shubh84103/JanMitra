import 'dotenv/config';
import { supabase } from '../config/supabase.js';

/**
 * Development-only seed script for demonstration Workers & Staff records.
 * Clearly labelled with is_demo=true and "(Demo)" markers.
 */
async function seedDemoWorkers() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo workers when NODE_ENV=production.');
    process.exit(1);
  }

  const demoWorkers = [
    {
      employee_id: 'EMP-RD-101',
      name: 'Ravi Kumar (Demo)',
      designation: 'Road Inspector',
      department: 'Roads and Infrastructure',
      assigned_area: 'Ward 12 - Vijayawada Central',
      contact_number: '+91 98480 11201',
      availability_status: 'Available',
      current_task: 'Ready for next ward road inspection',
      is_demo: true,
    },
    {
      employee_id: 'EMP-RD-102',
      name: 'Suresh Rao (Demo)',
      designation: 'Field Engineer',
      department: 'Roads and Infrastructure',
      assigned_area: 'Ward 12 - Vijayawada Central',
      contact_number: '+91 98480 11202',
      availability_status: 'Assigned',
      current_task: 'Site survey for damaged footpath tiles outside Government Hospital',
      is_demo: true,
    },
    {
      employee_id: 'EMP-RD-103',
      name: 'Mahesh (Demo)',
      designation: 'Maintenance Supervisor',
      department: 'Roads and Infrastructure',
      assigned_area: 'Ward 12 - Vijayawada Central',
      contact_number: '+91 98480 11203',
      availability_status: 'On Duty',
      current_task: 'Supervising culvert cave-in repair crew in Ward 12',
      is_demo: true,
    },
    {
      employee_id: 'EMP-RD-104',
      name: 'Kiran Babu (Demo)',
      designation: 'Junior Technician',
      department: 'Roads and Infrastructure',
      assigned_area: 'Ward 12 - Vijayawada Central',
      contact_number: '+91 98480 11204',
      availability_status: 'On Leave',
      current_task: 'Approved medical leave',
      is_demo: true,
    },
    {
      employee_id: 'EMP-RD-105',
      name: 'Prakash Rao (Demo)',
      designation: 'Road Inspector',
      department: 'Roads and Infrastructure',
      assigned_area: 'Ward 12 - Vijayawada Central',
      contact_number: '+91 98480 11205',
      availability_status: 'Available',
      current_task: 'Completed School Road safety marking verification',
      is_demo: true,
    },
  ];

  const workerMap = new Map();

  for (const w of demoWorkers) {
    const { data, error } = await supabase
      .from('department_workers')
      .upsert(w, { onConflict: 'employee_id' })
      .select('id, employee_id, name, availability_status')
      .single();

    if (error) {
      console.error(`Failed to seed worker ${w.employee_id}:`, error.message);
      process.exitCode = 1;
      return;
    }

    workerMap.set(data.employee_id, data);
    console.log(`Seeded demo worker: ${data.employee_id} (${data.name} - ${data.availability_status})`);
  }

  // Link workers to actual demo complaints in the database when present
  const { data: complaints } = await supabase
    .from('complaints')
    .select('id, title, status')
    .ilike('title', '[DEMO]%');

  const byStatus = new Map();
  for (const c of complaints || []) {
    if (!byStatus.has(c.status)) {
      byStatus.set(c.status, c);
    }
  }

  const links = [];
  if (byStatus.has('assigned') && workerMap.has('EMP-RD-102')) {
    links.push({
      worker_id: workerMap.get('EMP-RD-102').id,
      complaint_id: byStatus.get('assigned').id,
      task_progress: 'Site inspection scheduled; material estimate prepared',
      status: 'active',
    });
  }
  if (byStatus.has('in_progress') && workerMap.has('EMP-RD-103')) {
    links.push({
      worker_id: workerMap.get('EMP-RD-103').id,
      complaint_id: byStatus.get('in_progress').id,
      task_progress: 'Barricading completed; excavation & culvert reinforcement underway',
      status: 'active',
    });
  }
  if (byStatus.has('resolved') && workerMap.has('EMP-RD-105')) {
    links.push({
      worker_id: workerMap.get('EMP-RD-105').id,
      complaint_id: byStatus.get('resolved').id,
      completed_at: new Date().toISOString(),
      task_progress: 'Final inspection passed and verified',
      status: 'completed',
    });
  }

  for (const link of links) {
    const { error: linkErr } = await supabase
      .from('worker_assignments')
      .upsert(link, { onConflict: 'worker_id,complaint_id' });

    if (linkErr) {
      console.warn('Worker assignment link skipped:', linkErr.message);
    } else {
      console.log(`Linked worker ${link.worker_id} -> complaint ${link.complaint_id} (${link.status})`);
    }
  }
}

seedDemoWorkers();
