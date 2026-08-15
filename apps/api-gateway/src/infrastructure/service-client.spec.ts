import { Logger } from '@platform/common';
import { ServiceClient } from './service-client';

const silentLogger = new Logger('test', 'error');
const client = new ServiceClient('http://user-service:4001', 'secret-key', 'user-service', silentLogger);

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('ServiceClient', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('sends the internal key and propagates the request id', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true, data: { id: '1' } }));

    await client.call({ path: '/users/1', requestId: 'req-abc' });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['x-internal-key']).toBe('secret-key');
    expect(init.headers['x-request-id']).toBe('req-abc');
  });

  it('appends defined query parameters and drops undefined ones', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { success: true, data: [] }));

    await client.call({ path: '/users', query: { page: 2, limit: 20, status: undefined } });

    const url = fetchMock.mock.calls[0][0] as URL;
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.has('status')).toBe(false);
  });

  it('preserves the upstream error code and status instead of flattening to 500', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, {
        success: false,
        error: { code: 'USER_ALREADY_EXISTS', message: 'A user with this email already exists.' },
        requestId: 'req-abc',
      }),
    );

    await expect(client.call({ method: 'POST', path: '/users', body: {} })).rejects.toMatchObject({
      code: 'USER_ALREADY_EXISTS',
      status: 409,
    });
  });

  it('reports an unreachable service as 503, not 500', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(client.call({ path: '/users' })).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      status: 503,
    });
  });

  it('unwraps pagination metadata from a list response', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { success: true, data: [{ id: '1' }], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } }),
    );

    const result = await client.call<{ id: string }[]>({ path: '/users' });
    expect(result.data).toHaveLength(1);
    expect(result.pagination).toMatchObject({ total: 1 });
  });

  it('never throws from health(); an unreachable service is reported as not ok', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(client.health()).resolves.toMatchObject({ ok: false, latencyMs: null });
  });
});
