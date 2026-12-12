const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const { resolveConflict, pickFields } = require('../src/services/syncService');
const { authenticate, requireReadWrite } = require('../src/middleware/auth');

test('resolveConflict inserts when no existing record', () => {
  assert.equal(resolveConflict(null, '2026-12-12T00:00:00Z'), 'insert');
});

test('resolveConflict updates when incoming timestamp is newer or equal', () => {
  const existing = { updated_at: new Date('2026-12-10T10:00:00Z') };
  assert.equal(resolveConflict(existing, '2026-12-10T10:00:01Z'), 'update');
  assert.equal(resolveConflict(existing, '2026-12-10T10:00:00Z'), 'update');
});

test('resolveConflict skips when cloud record is newer', () => {
  const existing = { updated_at: new Date('2026-12-12T10:00:00Z') };
  assert.equal(resolveConflict(existing, '2026-12-11T10:00:00Z'), 'skip');
});

test('pickFields strips unknown attributes and normalizes sync fields', () => {
  const result = pickFields(
    {
      uuid: 'c-1',
      name: 'Acme',
      extraMaliciousField: 'ignored',
      is_deleted: 0,
      updated_at: '2026-12-12T05:00:00.000Z'
    },
    'clients'
  );
  assert.equal(result.uuid, 'c-1');
  assert.equal(result.name, 'Acme');
  assert.equal(result.is_deleted, false);
  assert.equal('extraMaliciousField' in result, false);
});

test('requireReadWrite blocks readonly mobile tokens and allows desktop readwrite tokens', () => {
  process.env.JWT_SECRET = 'test-secret';
  const mobileToken = jwt.sign({ sub: '1', email: 'a@b.com', scope: 'readonly' }, process.env.JWT_SECRET);
  const desktopToken = jwt.sign({ sub: '1', email: 'a@b.com', scope: 'readwrite' }, process.env.JWT_SECRET);

  const mockRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (payload) => {
      res.body = payload;
      return res;
    };
    return res;
  };

  // Mobile token passes authenticate but fails requireReadWrite
  const mobileReq = { headers: { authorization: `Bearer ${mobileToken}` } };
  const mobileRes = mockRes();
  let nextCalled = false;
  authenticate(mobileReq, mobileRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);

  let writeNextCalled = false;
  requireReadWrite(mobileReq, mobileRes, () => {
    writeNextCalled = true;
  });
  assert.equal(writeNextCalled, false);
  assert.equal(mobileRes.statusCode, 403);

  // Desktop token passes both
  const desktopReq = { headers: { authorization: `Bearer ${desktopToken}` } };
  const desktopRes = mockRes();
  authenticate(desktopReq, desktopRes, () => {});
  let desktopWriteAllowed = false;
  requireReadWrite(desktopReq, desktopRes, () => {
    desktopWriteAllowed = true;
  });
  assert.equal(desktopWriteAllowed, true);
});
