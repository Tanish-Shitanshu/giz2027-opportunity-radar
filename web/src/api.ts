export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let message = `${res.status} ${res.statusText}`;
  try {
    const body = await res.json();
    if (body && typeof body.detail === "string") message = body.detail;
  } catch {
    /* body was not JSON */
  }
  return new ApiError(message, res.status);
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    });
  } catch {
    throw new ApiError("The radar API is not reachable. Is 'radar serve' running?", 0);
  }
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

export async function download(path: string): Promise<{ filename: string; count: string | null }> {
  let res: Response;
  try {
    res = await fetch(path);
  } catch {
    throw new ApiError("The radar API is not reachable. Is 'radar serve' running?", 0);
  }
  if (!res.ok) throw await parseError(res);
  const filename = res.headers.get("X-Export-Filename") || "export";
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, count: res.headers.get("X-Export-Count") };
}
