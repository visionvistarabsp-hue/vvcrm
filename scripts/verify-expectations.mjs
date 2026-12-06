const DEMO_ACTOR_EMAIL = 'demo@salespoint.in';

export function postLogoutReplayExpectation(demoMode) {
  if (demoMode) {
    return {
      status: 200,
      message: 'AUTH 200 OK   demo actor still available after logout (expected)',
    };
  }

  return {
    status: 401,
    message: 'AUTH 401 OK   replayed token rejected after logout (expected)',
  };
}

export function unauthenticatedExpectation(demoMode) {
  if (demoMode) {
    return {
      status: 200,
      message: 'AUTH 200 OK   /api/leads without session (demo actor available)',
    };
  }

  return {
    status: 401,
    message: 'AUTH 401 OK   /api/leads without session (expected)',
  };
}

export function expectedActorEmail(demoMode, loginEmail) {
  return demoMode ? DEMO_ACTOR_EMAIL : loginEmail;
}
