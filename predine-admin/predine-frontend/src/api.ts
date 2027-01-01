const API_BASE_URL = import.meta.env.DEV
  ? `http://${window.location.hostname}:3001`
  : window.location.origin;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  if (response.status === 204) return undefined as T;

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      response.ok
        ? 'The server returned an invalid response. Start PreDine with "npm run start:all" from the repository root.'
        : `Request failed (${response.status})`,
    );
  }

  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null
      ? 'message' in body && typeof body.message === 'string'
        ? body.message
        : 'error' in body && typeof body.error === 'string'
          ? body.error
          : `Request failed (${response.status})`
      : `Request failed (${response.status})`;
    const code = typeof body === 'object' && body !== null && 'code' in body
      && typeof body.code === 'string'
      ? body.code
      : undefined;
    throw new ApiError(message, response.status, code);
  }

  return body as T;
}

async function uploadImage(file: File, path: string): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, or WebP image file.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Choose an image smaller than 5 MB.');
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
    credentials: 'include',
  });
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Image upload failed (${response.status}).`);
  }

  const body: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof body === 'object'
      && body !== null
      && 'error' in body
      && typeof body.error === 'string'
        ? body.error
        : `Image upload failed (${response.status}).`;
    throw new Error(message);
  }

  if (
    typeof body !== 'object'
    || body === null
    || !('imageUrl' in body)
    || typeof body.imageUrl !== 'string'
  ) {
    throw new Error('The server returned an invalid image URL.');
  }
  try {
    const imageUrl = new URL(body.imageUrl);
    if (!['http:', 'https:'].includes(imageUrl.protocol) || !imageUrl.hostname) {
      throw new Error('The server returned an invalid image URL.');
    }
  } catch {
    throw new Error('The server returned an invalid image URL.');
  }
  return body.imageUrl;
}

export function uploadMenuImage(file: File): Promise<string> {
  return uploadImage(file, '/api/menu-items/image');
}

export function uploadProfileImage(file: File): Promise<string> {
  return uploadImage(file, '/api/auth/profile/avatar');
}
