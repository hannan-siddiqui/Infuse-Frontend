/**
 * API client — handles all HTTP communication with the Infuse backend.
 *
 * Provides functions for authentication (register/login), document
 * ingestion (file/URL), health checks, and streaming RAG chat.
 * All protected endpoints automatically include the JWT token from
 * localStorage in the Authorization header.
 */

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const TOKEN_KEY = "infuse_token";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A source reference from a retrieved document chunk */
export type Source = { source: string; preview: string };

/** Events streamed from the /api/chat endpoint (NDJSON) */
export type ChatStreamEvent =
  | { type: "sources"; content: Source[] }
  | { type: "token"; content: string }
  | { type: "error"; content: string };

/** Response from the auth endpoints */
export type AuthResponse = {
  access_token: string;
  token_type: string;
  username: string;
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build an Authorization header with the JWT token from localStorage.
 * Returns an empty object if no token is stored.
 */
function authHeaders(): Record<string, string> {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ---------------------------------------------------------------------------
// Auth endpoints (public)
// ---------------------------------------------------------------------------

/**
 * Register a new user account.
 *
 * @param username - Display name for the new user.
 * @param email - Email address used for login.
 * @param password - Plain-text password (min 6 chars).
 * @returns The JWT token response with access_token and username.
 * @throws Error if the email is already registered or validation fails.
 */
export async function register(
  username: string,
  email: string,
  password: string
): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? "Registration failed");
  return data;
}

/**
 * Log in an existing user.
 *
 * @param email - Registered email address.
 * @param password - Plain-text password.
 * @returns The JWT token response with access_token and username.
 * @throws Error if credentials are invalid.
 */
export async function login(
  email: string,
  password: string
): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? "Login failed");
  return data;
}

// ---------------------------------------------------------------------------
// Health endpoint
// ---------------------------------------------------------------------------

/**
 * Fetch the authenticated user's health/status info.
 *
 * Uses the /api/health/me endpoint which returns the user's personal
 * chunk count. Falls back to the public /api/health if not authenticated.
 *
 * @throws Error if the backend is unreachable.
 */
export async function getHealth() {
  const headers = authHeaders();
  const endpoint = headers.Authorization ? "/api/health/me" : "/api/health";
  const res = await fetch(`${API_BASE}${endpoint}`, { headers });
  if (!res.ok) throw new Error("Backend unreachable");
  return res.json() as Promise<{
    status: string;
    indexed_chunks: number;
    username?: string;
  }>;
}

// ---------------------------------------------------------------------------
// Ingest endpoints (protected)
// ---------------------------------------------------------------------------

/**
 * Upload and ingest a PDF or HTML file.
 *
 * @param file - The File object to upload.
 * @returns Ingestion results including chunk count.
 * @throws Error if upload fails or user is not authenticated.
 */
export async function ingestFile(file: File) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/ingest/file`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? "Ingest failed");
  return data;
}

/**
 * Ingest a web page by URL.
 *
 * @param url - The full HTTP(S) URL to ingest.
 * @returns Ingestion results including chunk count.
 * @throws Error if ingestion fails or user is not authenticated.
 */
export async function ingestUrl(url: string) {
  const res = await fetch(`${API_BASE}/api/ingest/url`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ url }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? "Ingest failed");
  return data;
}

// ---------------------------------------------------------------------------
// Chat endpoint (protected)
// ---------------------------------------------------------------------------

/**
 * Stream a RAG-powered chat response.
 *
 * Sends the question to the backend and yields NDJSON events as the
 * LLM generates the answer. Includes source references from retrieved
 * document chunks.
 *
 * @param question - The user's question.
 * @param mode - "chat" for RAG (default) or "image" for Flux generation.
 * @yields ChatStreamEvent objects (sources, tokens, or errors).
 * @throws Error if the request fails or user is not authenticated.
 */
export async function* streamChat(
  question: string,
  mode: "chat" | "image" = "chat"
): AsyncGenerator<ChatStreamEvent> {
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ question, mode }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail ?? "Chat request failed");
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("No response stream");

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) yield JSON.parse(line) as ChatStreamEvent;
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer) as ChatStreamEvent;
}

/** Response shape from the image generation endpoint */
export type ImageResponse = {
  type: "image";
  image: string;
  prompt: string;
  seed: number;
};

/**
 * Generate an image using NVIDIA Flux.
 *
 * @param prompt - Text description of the image to generate.
 * @returns The image generation result with base64 data.
 * @throws Error if the request fails or user is not authenticated.
 */
export async function generateImage(prompt: string): Promise<ImageResponse> {
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ question: prompt, mode: "image" }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? "Image generation failed");
  return data as ImageResponse;
}

// ---------------------------------------------------------------------------
// Debug / DB Visualizer endpoints
// ---------------------------------------------------------------------------

export type SystemInfo = {
  sqlite_path: string;
  sqlite_size_bytes: number;
  chroma_path: string;
  chroma_size_bytes: number;
  data_path: string;
  data_size_bytes: number;
};

export type DebugUser = {
  id: string;
  username: string;
  email: string;
  created_at: string | null;
  collection_name: string;
  chunk_count: number;
};

export type ChunkItem = {
  id: string;
  text: string;
  metadata: Record<string, any>;
};

export type CollectionChunksResponse = {
  collection_name: string;
  total_chunks: number;
  filtered_chunks_count: number;
  chunks: ChunkItem[];
  limit: number;
  offset: number;
};

export type SimilarityResult = {
  page_content: string;
  metadata: Record<string, any>;
  score: number;
};

export type SimilaritySearchResponse = {
  query: string;
  k: number;
  results: SimilarityResult[];
};

/** Get database paths and disk usage sizes */
export async function getSystemInfo(): Promise<SystemInfo> {
  const res = await fetch(`${API_BASE}/api/debug/system-info`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("Failed to fetch system info");
  return res.json();
}

/** Get list of all registered users and their collection sizes */
export async function getDebugUsers(): Promise<DebugUser[]> {
  const res = await fetch(`${API_BASE}/api/debug/users`, {
    headers: authHeaders(),
  });
  if (!res.ok) throw new Error("Failed to fetch users");
  return res.json();
}

/** Retrieve chunks for a user's collection with optional search */
export async function getCollectionChunks(
  userId: string,
  search?: string,
  limit = 50,
  offset = 0
): Promise<CollectionChunksResponse> {
  const url = new URL(`${API_BASE}/api/debug/collections/${userId}/chunks`);
  if (search) url.searchParams.append("search", search);
  url.searchParams.append("limit", limit.toString());
  url.searchParams.append("offset", offset.toString());

  const res = await fetch(url.toString(), {
    headers: authHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail ?? "Failed to fetch collection chunks");
  }
  return res.json();
}

/** Delete a specific chunk from a user's collection */
export async function deleteCollectionChunk(
  userId: string,
  chunkId: string
): Promise<{ ok: boolean; deleted_id: string }> {
  const res = await fetch(
    `${API_BASE}/api/debug/collections/${userId}/chunks/${chunkId}`,
    {
      method: "DELETE",
      headers: authHeaders(),
    }
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail ?? "Failed to delete chunk");
  }
  return res.json();
}

/** Test vector similarity search on a user's collection */
export async function testSimilaritySearch(
  userId: string,
  query: string,
  k = 5
): Promise<SimilaritySearchResponse> {
  const res = await fetch(`${API_BASE}/api/debug/collections/${userId}/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ query, k }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.detail ?? "Similarity search test failed");
  }
  return res.json();
}
