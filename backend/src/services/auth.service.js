import { createAuthClient, supabase } from '../config/supabase.js';
import { AppError } from '../utils/errors.js';

function isDuplicateUserError(error) {
  const msg = (error?.message || '').toLowerCase();
  return (
    error?.status === 422 ||
    msg.includes('already been registered') ||
    msg.includes('already registered') ||
    msg.includes('already exists')
  );
}

/**
 * Creates a Supabase Auth user and ensures a corresponding `profiles` row exists.
 * Rolls back the auth user if profile persistence fails.
 */
async function provisionUserWithProfile({ email, password, full_name, phone, role }) {
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name,
      phone: phone || null,
    },
  });

  if (authError || !authData?.user) {
    if (isDuplicateUserError(authError)) {
      throw new AppError(
        'An account with this email already exists',
        409,
        'EMAIL_ALREADY_EXISTS'
      );
    }
    throw new AppError(
      authError?.message || 'Failed to create user account',
      400,
      'USER_CREATION_FAILED'
    );
  }

  const user = authData.user;

  const { data: existingProfile, error: lookupError } = await supabase
    .from('profiles')
    .select('id, full_name, phone, role, created_at')
    .eq('id', user.id)
    .maybeSingle();

  if (lookupError) {
    console.error('Supabase profile lookup failed:', {
      message: lookupError.message,
      code: lookupError.code,
      details: lookupError.details,
      hint: lookupError.hint,
    });
  }

  let profile = existingProfile;
  let profileError = lookupError;

  if (!existingProfile && !lookupError) {
    const insertResult = await supabase
      .from('profiles')
      .insert({
        id: user.id,
        full_name,
        phone: phone || null,
        role,
      })
      .select('id, full_name, phone, role, created_at')
      .single();

    profile = insertResult.data;
    profileError = insertResult.error;
  } else if (existingProfile && existingProfile.role !== role) {
    const updateResult = await supabase
      .from('profiles')
      .update({
        full_name,
        phone: phone || null,
        role,
      })
      .eq('id', user.id)
      .select('id, full_name, phone, role, created_at')
      .single();

    profile = updateResult.data;
    profileError = updateResult.error;
  }

  if (profileError || !profile) {
    if (profileError) {
      console.error('Supabase profile creation failed:', {
        message: profileError.message,
        code: profileError.code,
        details: profileError.details,
        hint: profileError.hint,
      });
    }
    // Roll back auth user to avoid orphaned records
    await supabase.auth.admin.deleteUser(user.id).catch((cleanupErr) => {
      console.error('Failed to roll back auth user:', cleanupErr.message);
    });
    throw new AppError(
      'Failed to create user profile',
      500,
      'PROFILE_CREATION_FAILED'
    );
  }

  return {
    id: profile.id,
    email: user.email,
    full_name: profile.full_name,
    phone: profile.phone,
    role: profile.role,
    created_at: profile.created_at,
  };
}

/**
 * Public citizen registration. Role is always forced to 'citizen'.
 */
export async function registerCitizen({ email, password, full_name, phone }) {
  return provisionUserWithProfile({
    email,
    password,
    full_name,
    phone,
    role: 'citizen',
  });
}

/**
 * Admin-only officer creation. Role is always forced to 'officer'.
 */
export async function createOfficer({ email, password, full_name, phone }) {
  return provisionUserWithProfile({
    email,
    password,
    full_name,
    phone,
    role: 'officer',
  });
}

/**
 * Authenticates a user via Supabase Auth and returns session tokens + profile.
 */
export async function loginUser({ email, password }) {
  const authClient = createAuthClient();
  const { data, error } = await authClient.auth.signInWithPassword({
    email,
    password,
  });

  if (error || !data?.session || !data?.user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, full_name, phone, role, created_at')
    .eq('id', data.user.id)
    .single();

  if (profileError || !profile) {
    throw new AppError('User profile not found', 404, 'PROFILE_NOT_FOUND');
  }

  return {
    user: {
      id: profile.id,
      email: data.user.email,
      full_name: profile.full_name,
      phone: profile.phone,
      role: profile.role,
      created_at: profile.created_at,
    },
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      token_type: data.session.token_type,
      expires_in: data.session.expires_in,
      expires_at: data.session.expires_at,
    },
  };
}

/**
 * Revokes the current user's Supabase Auth session.
 */
export async function logoutUser(accessToken) {
  const { error } = await supabase.auth.admin.signOut(accessToken, 'local');
  if (error) {
    throw new AppError('Failed to log out', 400, 'LOGOUT_FAILED');
  }
}

/**
 * Fetches a user's profile by ID.
 */
export async function getUserProfile(userId, email) {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('id, full_name, phone, role, created_at')
    .eq('id', userId)
    .single();

  if (error || !profile) {
    throw new AppError('User profile not found', 404, 'PROFILE_NOT_FOUND');
  }

  return {
    id: profile.id,
    email,
    full_name: profile.full_name,
    phone: profile.phone,
    role: profile.role,
    created_at: profile.created_at,
  };
}
