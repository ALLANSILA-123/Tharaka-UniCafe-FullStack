export function normalizeCafeUploadUrl(value: unknown): unknown {
  if (typeof value !== 'string' || value.trim() === '') return value;
  const raw = value.trim();
  if (raw.startsWith('/uploads/')) return raw;
  try {
    const url = new URL(raw, 'http://localhost');
    const uploadSegment = '/uploads/';
    const uploadIndex = url.pathname.lastIndexOf(uploadSegment);
    const isLegacyCafePath = /\/backend(?:%20| )cafe\/uploads\//i.test(url.pathname);
    const isLocalUpload = ['localhost', '127.0.0.1'].includes(url.hostname)
      && uploadIndex >= 0;
    if (uploadIndex >= 0 && (isLegacyCafePath || isLocalUpload)) {
      return `${uploadSegment}${url.pathname.slice(uploadIndex + uploadSegment.length)}`;
    }
    return raw;
  } catch {
    return raw;
  }
}
