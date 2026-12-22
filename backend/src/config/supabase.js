import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

/**
 * Validates required Supabase environment variables and returns sanitized values.
 * @returns {{ supabaseUrl: string, supabaseServiceRoleKey: string }}
 */
export function getSupabaseConfig() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  const missing = [];
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!supabaseServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');

  if (missing.length > 0) {
    throw new Error(
      `Missing required Supabase environment variables: ${missing.join(', ')}. Check backend/.env.`
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(supabaseUrl);
  } catch {
    throw new Error('Invalid SUPABASE_URL: must be a valid URL.');
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('Invalid SUPABASE_URL: protocol must be http or https.');
  }

  return { supabaseUrl, supabaseServiceRoleKey };
}

const { supabaseUrl, supabaseServiceRoleKey } = getSupabaseConfig();

export const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

/**
 * Creates a stateless Supabase client for user-scoped auth operations (e.g. login).
 * Uses SUPABASE_ANON_KEY when configured, falling back to the server key.
 */
export function createAuthClient() {
  const key = process.env.SUPABASE_ANON_KEY?.trim() || supabaseServiceRoleKey;
  return createClient(supabaseUrl, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Safely tests Supabase connectivity without requiring application tables.
 */
export async function checkDatabaseHealth() {
  const { error } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1,
  });

  if (error) {
    throw new Error(error.message || 'Supabase connectivity check failed');
  }
}
