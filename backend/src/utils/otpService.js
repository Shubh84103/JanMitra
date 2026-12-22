import crypto from 'node:crypto';

const PHONE_ALLOWED_CHARS_REGEX = /^[+\d\s()-]+$/;
const OTP_REGEX = /^\d{6}$/;

const DEFAULT_EXPIRY_SECONDS = 300; // 5 minutes
const DEFAULT_COOLDOWN_SECONDS = 60; // 60 seconds between resends
const DEFAULT_MAX_ATTEMPTS = 5;

// Prototype in-memory OTP store keyed by `${purpose}:${normalizedPhone}`.
// Replace with Redis or PostgreSQL before deploying multiple backend instances.
const otpStore = new Map();

// Ephemeral fallback secret used only if OTP_HASH_SECRET is not set in .env.
const fallbackHmacSecret = crypto.randomBytes(32).toString('hex');

function getPositiveIntEnv(name, fallback) {
  const raw = process.env[name];
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getOtpConfig() {
  const accountSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const authToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const fromNumber = (process.env.TWILIO_FROM_NUMBER || '').trim();
  const provider = (process.env.SMS_PROVIDER || 'twilio').trim().toLowerCase();

  const twilioConfigured = Boolean(
    provider === 'twilio' && accountSid && authToken && fromNumber
  );

  return {
    provider: twilioConfigured ? 'twilio' : null,
    configured: twilioConfigured,
    accountSid,
    authToken,
    fromNumber,
    defaultCountryCode: (process.env.DEFAULT_COUNTRY_CODE || '+91').trim() || '+91',
    expirySeconds: getPositiveIntEnv('OTP_EXPIRY_SECONDS', DEFAULT_EXPIRY_SECONDS),
    cooldownSeconds: getPositiveIntEnv('OTP_RESEND_COOLDOWN_SECONDS', DEFAULT_COOLDOWN_SECONDS),
    maxAttempts: getPositiveIntEnv('OTP_MAX_ATTEMPTS', DEFAULT_MAX_ATTEMPTS),
    hmacSecret: (process.env.OTP_HASH_SECRET || '').trim() || fallbackHmacSecret,
  };
}

export function getPublicOtpStatus() {
  const config = getOtpConfig();
  return {
    configured: config.configured,
    provider: config.provider,
    expirySeconds: config.expirySeconds,
    cooldownSeconds: config.cooldownSeconds,
    maxAttempts: config.maxAttempts,
  };
}

export function normalizePhoneNumber(rawPhone, defaultCountryCode = '+91') {
  if (typeof rawPhone !== 'string') {
    return { valid: false, error: 'Mobile number must be a string.' };
  }

  const trimmed = rawPhone.trim();
  if (!trimmed) {
    return { valid: false, error: 'Mobile number is required.' };
  }
  if (!PHONE_ALLOWED_CHARS_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Mobile number may contain only digits, spaces, +, -, and parentheses.',
    };
  }

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return {
      valid: false,
      error: 'Please enter a valid mobile number (10 to 15 digits).',
    };
  }

  if (hasPlus) {
    return { valid: true, normalized: `+${digits}` };
  }

  const prefix = defaultCountryCode.startsWith('+')
    ? defaultCountryCode.replace(/[^\d+]/g, '')
    : `+${defaultCountryCode.replace(/\D/g, '')}`;

  if (digits.length === 10) {
    return { valid: true, normalized: `${prefix}${digits}` };
  }
  return { valid: true, normalized: `+${digits}` };
}

export function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashOtp(phone, purpose, otp, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${purpose}:${phone}:${otp}`)
    .digest('hex');
}

function timingSafeHexEqual(hexA, hexB) {
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function storeKey(purpose, normalizedPhone) {
  return `${purpose}:${normalizedPhone}`;
}

async function sendViaTwilio({ to, body, accountSid, authToken, fromNumber }) {
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
  const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const form = new URLSearchParams({ To: to, From: fromNumber, Body: body });

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  if (!response.ok) {
    let providerMessage = `SMS provider rejected the request (status ${response.status}).`;
    try {
      const errorData = await response.json();
      if (typeof errorData?.message === 'string' && errorData.message.trim()) {
        providerMessage = errorData.message.trim();
      }
    } catch {
      // Ignore JSON parsing failure on non-JSON error responses.
    }
    const err = new Error(providerMessage);
    err.status = response.status === 400 ? 400 : 502;
    err.code = 'SMS_DELIVERY_FAILED';
    throw err;
  }

  return response.json();
}

export async function requestOtp({ rawPhone, purpose = 'register', smsSender = sendViaTwilio }) {
  const config = getOtpConfig();
  const normalizedResult = normalizePhoneNumber(rawPhone, config.defaultCountryCode);
  if (!normalizedResult.valid) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_PHONE',
      message: normalizedResult.error,
    };
  }

  const normalizedPurpose = purpose === 'login' ? 'login' : 'register';
  const phone = normalizedResult.normalized;
  const key = storeKey(normalizedPurpose, phone);
  const now = Date.now();
  const existing = otpStore.get(key);

  if (existing && now < existing.resendAvailableAt) {
    const retryAfterSeconds = Math.ceil((existing.resendAvailableAt - now) / 1000);
    return {
      ok: false,
      httpStatus: 429,
      code: 'OTP_COOLDOWN',
      retryAfterSeconds,
      message: `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`,
    };
  }

  if (!config.configured) {
    return {
      ok: false,
      httpStatus: 503,
      code: 'SMS_PROVIDER_NOT_CONFIGURED',
      message:
        'SMS provider is not configured on the backend. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in backend/.env to enable real OTP delivery.',
    };
  }

  const otp = generateSixDigitOtp();
  const expiryMinutes = Math.max(1, Math.round(config.expirySeconds / 60));
  const smsBody = `Your JanMitra verification OTP is ${otp}. It expires in ${expiryMinutes} minute(s). Do not share this code with anyone.`;

  try {
    await smsSender({
      to: phone,
      body: smsBody,
      accountSid: config.accountSid,
      authToken: config.authToken,
      fromNumber: config.fromNumber,
    });
  } catch (err) {
    return {
      ok: false,
      httpStatus: err.status || 502,
      code: 'SMS_DELIVERY_FAILED',
      message: err.message || 'Failed to deliver OTP SMS.',
    };
  }

  otpStore.set(key, {
    hash: hashOtp(phone, normalizedPurpose, otp, config.hmacSecret),
    expiresAt: now + config.expirySeconds * 1000,
    resendAvailableAt: now + config.cooldownSeconds * 1000,
    attempts: 0,
    maxAttempts: config.maxAttempts,
  });

  return {
    ok: true,
    httpStatus: 200,
    data: {
      status: 'sent',
      phone,
      expiresInSeconds: config.expirySeconds,
      cooldownSeconds: config.cooldownSeconds,
      message: 'OTP sent via SMS provider.',
    },
  };
}

export function verifyOtp({ rawPhone, otp, purpose = 'register' }) {
  const config = getOtpConfig();
  const normalizedResult = normalizePhoneNumber(rawPhone, config.defaultCountryCode);
  if (!normalizedResult.valid) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_PHONE',
      message: normalizedResult.error,
    };
  }

  if (typeof otp !== 'string' || !OTP_REGEX.test(otp.trim())) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'INVALID_OTP_FORMAT',
      message: 'Please enter a valid 6-digit numeric OTP.',
    };
  }

  const normalizedPurpose = purpose === 'login' ? 'login' : 'register';
  const phone = normalizedResult.normalized;
  const key = storeKey(normalizedPurpose, phone);
  const record = otpStore.get(key);

  if (!record) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'OTP_NOT_FOUND',
      message: 'No active OTP request found for this mobile number. Please request a new OTP.',
    };
  }

  if (Date.now() > record.expiresAt) {
    otpStore.delete(key);
    return {
      ok: false,
      httpStatus: 400,
      code: 'OTP_EXPIRED',
      message: 'This OTP has expired. Please request a new OTP.',
    };
  }

  const submittedHash = hashOtp(phone, normalizedPurpose, otp.trim(), config.hmacSecret);
  if (!timingSafeHexEqual(record.hash, submittedHash)) {
    record.attempts += 1;
    const attemptsRemaining = Math.max(0, record.maxAttempts - record.attempts);
    if (attemptsRemaining === 0) {
      otpStore.delete(key);
      return {
        ok: false,
        httpStatus: 429,
        code: 'OTP_MAX_ATTEMPTS',
        attemptsRemaining: 0,
        message: 'Maximum OTP verification attempts reached. Please request a new OTP.',
      };
    }

    return {
      ok: false,
      httpStatus: 400,
      code: 'OTP_INVALID',
      attemptsRemaining,
      message: `Incorrect OTP. ${attemptsRemaining} attempt(s) remaining.`,
    };
  }

  // Single-use OTP: delete immediately after successful verification.
  otpStore.delete(key);
  return {
    ok: true,
    httpStatus: 200,
    phone,
  };
}

export function clearOtpStoreForTests() {
  otpStore.clear();
}
