import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import bcrypt from 'bcryptjs';
import { createOfficialAuthMiddleware } from '../src/middleware/officialAuth.middleware.js';
import { createOfficialAuthService } from '../src/services/officialAuth.service.js';
import { validateOfficialUidLoginInput } from '../src/utils/validators.js';

function createMockOfficialDb(accounts) {
  return {
    from(table) {
      assert.equal(table, 'official_accounts');
      const filters = {};
      const builder = {
        select() {
          return builder;
        },
        eq(column, value) {
          filters[column] = value;
          return builder;
        },
        async maybeSingle() {
          const found = accounts.find((acc) =>
            Object.entries(filters).every(([k, v]) => acc[k] === v)
          );
          return { data: found || null, error: null };
        },
      };
      return builder;
    },
  };
}

describe('Official & HOD UID authentication', async () => {
  const officialHash = await bcrypt.hash('Official@123', 10);
  const hodHash = await bcrypt.hash('HOD@123', 10);

  const mockAccounts = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      uid: 'OFF10001',
      name: 'Suresh Babu (Demo Official)',
      password_hash: officialHash,
      role: 'OFFICIAL',
      department: 'Roads and Infrastructure',
      designation: 'Assistant Engineer (Demo)',
      assigned_area: 'Ward 12',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      uid: 'HOD10001',
      name: 'Dr. Lakshmi Narayana (Demo HOD)',
      password_hash: hodHash,
      role: 'HOD',
      department: 'Roads and Infrastructure',
      designation: 'Head of Department (Demo)',
      assigned_area: 'Zone 1',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      uid: 'OFF99999',
      name: 'Inactive Official',
      password_hash: officialHash,
      role: 'OFFICIAL',
      department: 'Water Supply',
      designation: 'Inspector',
      assigned_area: null,
      is_active: false,
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  const authService = createOfficialAuthService(createMockOfficialDb(mockAccounts));
  const { authenticateOfficial, authorizeOfficial } =
    createOfficialAuthMiddleware(authService);

  test('validates UID and password input', () => {
    const parsed = validateOfficialUidLoginInput({
      uid: 'off10001',
      password: 'Official@123',
    });
    assert.equal(parsed.uid, 'OFF10001');

    // Allows alphanumeric UIDs longer than 64 characters
    const longUid = 'A'.repeat(80);
    assert.equal(
      validateOfficialUidLoginInput({ uid: longUid, password: 'Official@123' }).uid,
      longUid
    );

    // Rejects short (<8 chars) and special chars / spaces
    for (const badUid of ['OFF1001', 'OFF-1001', 'OFF_1001', 'OFF 1001', 'OFF.1001', '']) {
      assert.throws(
        () => validateOfficialUidLoginInput({ uid: badUid, password: 'Official@123' }),
        (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
      );
    }
  });

  test('Official login succeeds and omits password_hash', async () => {
    const result = await authService.loginOfficial({
      uid: 'OFF10001',
      password: 'Official@123',
    });
    assert.equal(result.user.uid, 'OFF10001');
    assert.equal(result.user.role, 'OFFICIAL');
    assert.equal(result.user.password_hash, undefined);
    assert.ok(result.session.access_token);
  });

  test('HOD login succeeds and omits password_hash', async () => {
    const result = await authService.loginHod({
      uid: 'HOD10001',
      password: 'HOD@123',
    });
    assert.equal(result.user.uid, 'HOD10001');
    assert.equal(result.user.role, 'HOD');
    assert.equal(result.user.password_hash, undefined);
    assert.ok(result.session.access_token);
  });

  test('rejects invalid UID and incorrect password', async () => {
    await assert.rejects(
      () => authService.loginOfficial({ uid: 'UNKNOWN1', password: 'Official@123' }),
      (err) => err.statusCode === 401 && err.code === 'INVALID_CREDENTIALS'
    );
    await assert.rejects(
      () => authService.loginOfficial({ uid: 'OFF10001', password: 'WrongPassword' }),
      (err) => err.statusCode === 401 && err.code === 'INVALID_CREDENTIALS'
    );
  });

  test('rejects inactive account', async () => {
    await assert.rejects(
      () => authService.loginOfficial({ uid: 'OFF99999', password: 'Official@123' }),
      (err) => err.statusCode === 403 && err.code === 'ACCOUNT_INACTIVE'
    );
  });

  test('prevents cross-portal login between Official and HOD', async () => {
    await assert.rejects(
      () => authService.loginHod({ uid: 'OFF10001', password: 'Official@123' }),
      (err) => err.statusCode === 403 && err.code === 'PORTAL_ROLE_MISMATCH'
    );
    await assert.rejects(
      () => authService.loginOfficial({ uid: 'HOD10001', password: 'HOD@123' }),
      (err) => err.statusCode === 403 && err.code === 'PORTAL_ROLE_MISMATCH'
    );
  });

  test('protects dashboard middleware and revokes token on logout', async () => {
    const officialSession = await authService.loginOfficial({
      uid: 'OFF10001',
      password: 'Official@123',
    });

    const req = {
      headers: { authorization: `Bearer ${officialSession.session.access_token}` },
    };
    let nextErr;
    await authenticateOfficial(req, {}, (err) => {
      nextErr = err;
    });
    assert.equal(nextErr, undefined);
    assert.equal(req.official.role, 'OFFICIAL');

    // Official must be blocked from HOD-only dashboard
    let hodErr;
    authorizeOfficial('HOD')(req, {}, (err) => {
      hodErr = err;
    });
    assert.equal(hodErr.statusCode, 403);

    // Revoke token on logout and verify it is rejected afterwards
    authService.revokeOfficialToken(officialSession.session.access_token);
    let postLogoutErr;
    await authenticateOfficial(req, {}, (err) => {
      postLogoutErr = err;
    });
    assert.equal(postLogoutErr.statusCode, 401);
  });
});
