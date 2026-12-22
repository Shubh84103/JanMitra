import 'dotenv/config';
import { supabase } from '../config/supabase.js';

/**
 * Development-only sample grievance seed script for demonstrating the
 * Official and HOD dashboards. Clearly labelled with [DEMO] prefixes.
 */
async function ensureDemoCitizenProfile() {
  const { data: existing } = await supabase
    .from('profiles')
    .select('id, full_name')
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return existing.id;
  }

  const email = 'demo.citizen@janmitra.local';
  const { data: createdAuth, error: authErr } = await supabase.auth.admin.createUser({
    email,
    password: 'DemoCitizen@2026',
    email_confirm: true,
    user_metadata: { full_name: 'Ravi Kumar (Demo Citizen)' },
  });

  if (authErr || !createdAuth?.user?.id) {
    throw new Error(authErr?.message || 'Unable to create demo citizen user');
  }

  const userId = createdAuth.user.id;
  const { error: profileErr } = await supabase.from('profiles').upsert({
    id: userId,
    full_name: 'Ravi Kumar (Demo Citizen)',
    phone: '+919876543210',
    role: 'citizen',
  });

  if (profileErr) {
    throw new Error(profileErr.message);
  }

  return userId;
}

async function seedDemoComplaints() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo complaints when NODE_ENV=production.');
    process.exit(1);
  }

  const citizenId = await ensureDemoCitizenProfile();

  const { data: dept } = await supabase
    .from('departments')
    .select('id, name')
    .ilike('name', '%Roads and Infrastructure%')
    .limit(1)
    .maybeSingle();

  const departmentId = dept?.id || null;

  const sampleComplaints = [
    {
      citizen_id: citizenId,
      department_id: departmentId,
      title: '[DEMO] Multiple potholes near Benz Circle main junction',
      description:
        '[DEMO DATA] Deep potholes have formed along the left lane near Benz Circle, causing traffic slowdowns and two-wheeler skids.',
      category: 'Roads and Infrastructure',
      priority: 'high',
      status: 'submitted',
      language: 'en',
      latitude: 16.5062,
      longitude: 80.648,
      ai_confidence: 0.94,
      ai_explanation: 'Matched road surface damage and pothole keywords.',
    },
    {
      citizen_id: citizenId,
      department_id: departmentId,
      title: '[DEMO] Damaged footpath tiles outside Government Hospital',
      description:
        '[DEMO DATA] Pedestrian pavement slabs are broken and uneven near the hospital gate, making access difficult for elderly visitors.',
      category: 'Roads and Infrastructure',
      priority: 'medium',
      status: 'assigned',
      language: 'en',
      latitude: 16.512,
      longitude: 80.631,
      ai_confidence: 0.89,
      ai_explanation: 'Matched pedestrian footpath and civic infrastructure keywords.',
    },
    {
      citizen_id: citizenId,
      department_id: departmentId,
      title: '[DEMO] Road cave-in near Ward 12 stormwater culvert',
      description:
        '[DEMO DATA] A section of asphalt above the stormwater culvert has subsided following recent rain.',
      category: 'Roads and Infrastructure',
      priority: 'critical',
      status: 'in_progress',
      language: 'en',
      latitude: 16.519,
      longitude: 80.642,
      ai_confidence: 0.96,
      ai_explanation: 'Matched urgent road subsidence and culvert safety keywords.',
    },
    {
      citizen_id: citizenId,
      department_id: departmentId,
      title: '[DEMO] Faded zebra crossing and speed breaker near School Road',
      description:
        '[DEMO DATA] Speed breaker markings near the primary school zone are worn out and need repainting.',
      category: 'Roads and Infrastructure',
      priority: 'medium',
      status: 'resolved',
      language: 'en',
      latitude: 16.5015,
      longitude: 80.6542,
      ai_confidence: 0.91,
      ai_explanation: 'Matched road safety markings and speed breaker keywords.',
    },
  ];

  for (const item of sampleComplaints) {
    const { data: existing } = await supabase
      .from('complaints')
      .select('id, status')
      .eq('title', item.title)
      .limit(1)
      .maybeSingle();

    let saved = existing;
    if (!saved) {
      const { data: inserted, error } = await supabase
        .from('complaints')
        .insert(item)
        .select('id, status')
        .single();

      if (error) {
        console.error(`Failed to seed "${item.title}":`, error.message);
        process.exitCode = 1;
        return;
      }
      saved = inserted;
    }

    if (saved.status === 'resolved') {
      const { error: resErr } = await supabase.from('complaint_resolutions').upsert(
        {
          complaint_id: saved.id,
          department_id: departmentId,
          department_name: 'Roads and Infrastructure',
          action_taken: '[DEMO] Repainted speed breaker and zebra crossing',
          resolution_description:
            '[DEMO DATA] Thermoplastic road markings and reflective warning strips were applied.',
          verification_status: 'verified',
        },
        { onConflict: 'complaint_id' }
      );
      if (resErr && resErr.code !== 'PGRST205') {
        console.warn('Note: resolution record skipped:', resErr.message);
      }
    }

    console.log(`Demo complaint ready: ${saved.id} (${saved.status}) — ${item.title}`);
  }
}

seedDemoComplaints();
