import { NextResponse } from 'next/server';
import {
  createDashboardSession,
  dashboardLoginDestination,
  passwordLoginConfigurationError,
  verifyDashboardCredentials,
  requestHasValidOrigin,
} from '../../../../services/dashboardPasswordAuth.mjs';
import { deploymentConfigurationError, securityHeaders } from '../../../../services/accessSecurity.mjs';
import { boundedBytes } from '../../../../services/boundedBody.mjs';

export async function POST(request: Request) {
  const form = request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded';
  let next = '/';
  const fail = (error: string, status: number) => form && status < 500
    ? new NextResponse(null, { status: 303, headers: { ...securityHeaders, Location: `/login?${new URLSearchParams({ failed: '1', next })}` } })
    : NextResponse.json({ error }, { status, headers: securityHeaders });
  const setupError = deploymentConfigurationError();
  if (setupError) return NextResponse.json({ error: setupError }, { status: 503, headers: securityHeaders });
  const configError = passwordLoginConfigurationError();
  if (configError) return NextResponse.json({ error: configError }, { status: 503, headers: securityHeaders });
  if (!requestHasValidOrigin(request)) return NextResponse.json({ error: 'Request origin could not be verified.' }, { status: 403, headers: securityHeaders });

  let body: { username?: unknown; password?: unknown };
  try {
    const bytes = await boundedBytes(request, form ? 16384 : 4096);
    const raw = Buffer.from(bytes).toString('utf8');
    let parsed: unknown;
    if (form) {
      const fields = new URLSearchParams(raw);
      next = dashboardLoginDestination(fields.get('next'));
      parsed = { username: fields.get('username'), password: fields.get('password') };
    } else {
      parsed = JSON.parse(raw);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'Enter your username and password.' }, { status: 400, headers: securityHeaders });
    body = parsed as { username?: unknown; password?: unknown };
  } catch (error) {
    if (error instanceof Error && error.message.includes('size limit')) return fail('Invalid login request.', 413);
    return fail('Enter your username and password.', 400);
  }
  const username = typeof body.username === 'string' ? body.username : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (username.length > 128 || password.length > 1024) return fail('Username or password is incorrect.', 401);

  const result = verifyDashboardCredentials(username, password);
  if (!result.ok) return fail(result.error, result.status);
  const token = createDashboardSession(result.username);
  const secure = process.env.NODE_ENV === 'production' || new URL(request.url).protocol === 'https:';
  const response = form
    ? new NextResponse(null, { status: 303, headers: { ...securityHeaders, Location: next } })
    : NextResponse.json({ ok: true }, { headers: securityHeaders });
  response.cookies.set({ name: 'cdc_session', value: token, path: '/', httpOnly: true, sameSite: 'lax', secure });
  return response;
}
