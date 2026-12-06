import { describe, expect, it } from 'vitest';
import {
  expectedActorEmail,
  postLogoutReplayExpectation,
  unauthenticatedExpectation,
} from '../../scripts/verify-expectations.mjs';

describe('postLogoutReplayExpectation', () => {
  it('expects a rejected replay when demo mode is off', () => {
    expect(postLogoutReplayExpectation(false)).toEqual({
      status: 401,
      message: 'AUTH 401 OK   replayed token rejected after logout (expected)',
    });
  });

  it('expects the demo actor to remain available when demo mode is on', () => {
    expect(postLogoutReplayExpectation(true)).toEqual({
      status: 200,
      message: 'AUTH 200 OK   demo actor still available after logout (expected)',
    });
  });
});

describe('unauthenticatedExpectation', () => {
  it('expects 401 when demo mode is off', () => {
    expect(unauthenticatedExpectation(false)).toEqual({
      status: 401,
      message: 'AUTH 401 OK   /api/leads without session (expected)',
    });
  });

  it('expects 200 when demo mode is on', () => {
    expect(unauthenticatedExpectation(true)).toEqual({
      status: 200,
      message: 'AUTH 200 OK   /api/leads without session (demo actor available)',
    });
  });
});

describe('expectedActorEmail', () => {
  it('uses the login email when demo mode is off', () => {
    expect(expectedActorEmail(false, 'teamlead1@salespoint.in')).toBe('teamlead1@salespoint.in');
  });

  it('uses the synthetic demo actor when demo mode is on', () => {
    expect(expectedActorEmail(true, 'teamlead1@salespoint.in')).toBe('demo@salespoint.in');
  });
});
