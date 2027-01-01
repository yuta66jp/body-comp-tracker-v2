import { DataRequestError } from "./errors";

export async function fetchClientData<T>(url: string): Promise<T> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new DataRequestError(response.status);
    const body = await response.json();
    if (!body || typeof body !== "object" || !("data" in body)) throw new DataRequestError(500);
    return body.data as T;
  } catch (error) {
    if (error instanceof DataRequestError) throw error;
    throw new DataRequestError(500);
  }
}
