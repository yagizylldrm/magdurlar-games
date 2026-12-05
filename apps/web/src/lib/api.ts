import type {
  ChangePasswordInput,
  ErrorCode,
  GameListItem,
  LoginInput,
  MeResponse,
  PublicConfig,
  RegisterInput,
  RoomListItem,
  UpdateProfileInput,
} from "@magdurlar/shared";
import { AppError } from "./errors.ts";

interface ErrorBody {
  error?: { code?: ErrorCode; message?: string; details?: Record<string, unknown> };
}

async function request<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers:
      body === undefined
        ? { accept: "application/json" }
        : { accept: "application/json", "content-type": "application/json" },
    body: body === undefined ? null : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (data as ErrorBody | null)?.error;
    throw new AppError(
      error?.code ?? (response.status === 401 ? "UNAUTHENTICATED" : "INTERNAL"),
      error?.message ?? "Beklenmeyen bir hata oluştu.",
      response.status,
      error?.details,
    );
  }
  return data as T;
}

export const api = {
  config: () => request<PublicConfig>("GET", "/api/config"),
  me: () => request<{ user: MeResponse }>("GET", "/api/me"),
  register: (input: RegisterInput) => request<{ user: MeResponse }>("POST", "/api/register", input),
  login: (input: LoginInput) => request<{ user: MeResponse }>("POST", "/api/login", input),
  logout: () => request<void>("POST", "/api/logout"),
  updateProfile: (input: UpdateProfileInput) => request<{ user: MeResponse }>("PATCH", "/api/me", input),
  changePassword: (input: ChangePasswordInput) => request<void>("POST", "/api/me/password", input),
  games: () => request<{ games: GameListItem[] }>("GET", "/api/games"),
  rooms: () => request<{ rooms: RoomListItem[] }>("GET", "/api/rooms"),
};
