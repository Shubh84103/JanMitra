import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { supabase } from '../config/supabase.js';

/**
 * Development-only seed script for prototype Official and HOD demo accounts.
 * Real government UID accounts must be provisioned through an authorized administrative process.
 */
const DEMO_OFFICIAL_ACCOUNTS = [
  {
    uid: 'OFFICIAL123',
    name: 'Suresh Babu (Demo Official)',
    password: process.env.DEMO_OFFICIAL_PASSWORD || 'Official@123',
    role: 'OFFICIAL',
    department: 'Roads and Infrastructure',
    designation: 'Assistant Engineer (Demo)',
    assigned_area: 'Ward 12 - Vijayawada Central',
    is_active: true,
  },
  {
    uid: 'HODUSER123',
    name: 'Dr. Vance (Demo HOD)',
    password: process.env.DEMO_HOD_PASSWORD || 'HOD@123',
    role: 'HOD',
    department: 'Roads and Infrastructure',
    designation: 'Head of Department',
    assigned_area: 'Municipal Corporation Zone 1',
    is_active: true,
  },
];

async function seedOfficialAccounts() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo official accounts when NODE_ENV=production.');
    process.exit(1);
  }

  for (const account of DEMO_OFFICIAL_ACCOUNTS) {
    const password_hash = await bcrypt.hash(account.password, 10);

    const { data, error } = await supabase
      .from('official_accounts')
      .upsert(
        {
          uid: account.uid,
          name: account.name,
          password_hash,
          role: account.role,
          department: account.department,
          designation: account.designation,
          assigned_area: account.assigned_area,
          is_active: account.is_active,
        },
        { onConflict: 'uid' }
      )
      .select('id, uid, name, role, department, designation, assigned_area, is_active, created_at')
      .single();

    if (error) {
      console.error(`Failed to seed ${account.uid}:`, error.message);
      process.exitCode = 1;
      return;
    }

    console.log(`Seeded demo ${data.role} account:`, {
      uid: data.uid,
      name: data.name,
      department: data.department,
      designation: data.designation,
      is_active: data.is_active,
    });
  }
}

seedOfficialAccounts();
