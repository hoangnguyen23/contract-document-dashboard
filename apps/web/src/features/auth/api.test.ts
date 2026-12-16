import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
const post = vi.fn();
vi.mock('@/lib/api', () => ({ apiClient: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }));

const { authApi } = await import('./api');

describe('authApi', () => {
  beforeEach(() => { get.mockReset(); post.mockReset(); });

  it('asks the server for the session once when two callers ask at the same time', async () => {
    let answer: (v: unknown) => void = () => {};
    get.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const first = authApi.getSession();
    const second = authApi.getSession();
    answer({ data: { authenticated: false, csrfToken: 'a' } });
    expect(await first).toEqual(await second);
    expect(get).toHaveBeenCalledTimes(1);
    // A later call asks again.
    get.mockResolvedValue({ data: { authenticated: false, csrfToken: 'b' } });
    expect(await authApi.getSession()).toEqual({ authenticated: false, csrfToken: 'b' });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('signs in again with a fresh token when the pre-login cookie was replaced, but only once', async () => {
    get.mockResolvedValue({ data: { authenticated: false, csrfToken: 'fresh' } });
    post.mockRejectedValueOnce({ code: 'CSRF_INVALID', status: 403 }).mockResolvedValueOnce({ data: { authenticated: true } });
    expect(await authApi.login('demo.staff', 'secret')).toEqual({ authenticated: true });
    expect(get).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(2);

    post.mockReset();
    post.mockRejectedValue({ code: 'CSRF_INVALID', status: 403 });
    await expect(authApi.login('demo.staff', 'secret')).rejects.toMatchObject({ code: 'CSRF_INVALID' });
    expect(post).toHaveBeenCalledTimes(2);

    post.mockReset();
    post.mockRejectedValue({ code: 'INVALID_CREDENTIALS', status: 401 });
    await expect(authApi.login('demo.staff', 'wrong')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
