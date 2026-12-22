import fs from 'node:fs';
import path from 'node:path';
import { supabase } from '../src/config/supabase.js';

/**
 * Usage:
 *   node scripts/import-sachivalayams.mjs path/to/verified-sachivalayams.json
 *
 * Expected JSON format:
 * [
 *   {
 *     "sachivalayam_code": "AP-GNT-001",
 *     "name": "...",
 *     "type": "Grama" | "Ward",
 *     "state": "Andhra Pradesh",
 *     "district": "...",
 *     "mandal": "...",
 *     "village_or_ward": "...",
 *     "address": "...",
 *     "latitude": 16.2991,
 *     "longitude": 80.4022,
 *     "contact_number": null,
 *     "officers": [
 *       {
 *         "full_name": "...",
 *         "designation": "...",
 *         "department": "...",
 *         "contact_number": null,
 *         "office_contact": null
 *       }
 *     ]
 *   }
 * ]
 */
async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Provide path to verified Sachivalayam JSON file.');
    process.exit(1);
  }

  const resolved = path.resolve(process.cwd(), filePath);
  const records = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  if (!Array.isArray(records)) {
    throw new Error('JSON root must be an array of Sachivalayam records.');
  }

  for (const item of records) {
    const { officers = [], ...office } = item;
    const { data: savedOffice, error: officeErr } = await supabase
      .from('sachivalayams')
      .upsert({ ...office, is_verified: true }, { onConflict: 'sachivalayam_code' })
      .select('id, sachivalayam_code')
      .single();

    if (officeErr || !savedOffice) {
      throw new Error(`Failed to import ${item.sachivalayam_code}: ${officeErr?.message}`);
    }

    if (Array.isArray(officers) && officers.length > 0) {
      const officerRows = officers.map((o) => ({
        sachivalayam_id: savedOffice.id,
        full_name: o.full_name,
        designation: o.designation,
        department: o.department,
        contact_number: o.contact_number || null,
        office_contact: o.office_contact || null,
        is_verified: true,
      }));
      const { error: officerErr } = await supabase
        .from('sachivalayam_officers')
        .insert(officerRows);
      if (officerErr) {
        throw new Error(`Failed to import officers for ${savedOffice.sachivalayam_code}: ${officerErr.message}`);
      }
    }
  }

  console.log(`Imported ${records.length} verified Sachivalayam record(s).`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
