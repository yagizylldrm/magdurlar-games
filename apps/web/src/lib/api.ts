import type {
  AcceptTermsInput,
  AccountExport,
  ChangePasswordInput,
  ChangeUsernameInput,
  DeleteAccountInput,
  DeletionPreview,
  ErrorCode,
  GameListItem,
  LegalStatus,
  LoginInput,
  MeResponse,
  OperatorResponse,
  PublicConfig,
  RegisterInput,
  RoomListItem,
  SessionListItem,
  UpdateProfileInput,
} from "@magdurlar/shared";
import { AppError } from "./errors.ts";

interface ErrorBody {
  error?: { code?: ErrorCode; message?: string; details?: Record<string, unknown> };
}

async function request<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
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
  legalOperator: () => request<OperatorResponse>("GET", "/api/legal/operator"),
  legalStatus: () => request<LegalStatus>("GET", "/api/me/legal"),
  acceptTerms: (input: AcceptTermsInput) => request<LegalStatus>("POST", "/api/me/legal/accept", input),
  me: () => request<{ user: MeResponse }>("GET", "/api/me"),
  register: (input: RegisterInput) => request<{ user: MeResponse }>("POST", "/api/register", input),
  login: (input: LoginInput) => request<{ user: MeResponse }>("POST", "/api/login", input),
  logout: () => request<void>("POST", "/api/logout"),
  updateProfile: (input: UpdateProfileInput) => request<{ user: MeResponse }>("PATCH", "/api/me", input),
  changePassword: (input: ChangePasswordInput) => request<void>("POST", "/api/me/password", input),
  changeUsername: (input: ChangeUsernameInput) => request<{ user: MeResponse }>("POST", "/api/me/username", input),
  sessions: () => request<{ sessions: SessionListItem[] }>("GET", "/api/me/sessions"),
  revokeSession: (id: string) => request<void>("DELETE", `/api/me/sessions/${encodeURIComponent(id)}`),
  revokeOtherSessions: () => request<void>("POST", "/api/me/sessions/revoke-others"),
  exportData: (password: string) => request<AccountExport>("POST", "/api/me/export", { password }),
  deletionPreview: () => request<DeletionPreview>("GET", "/api/me/deletion-preview"),
  deleteAccount: (input: DeleteAccountInput) => request<{ status: "deleted" }>("POST", "/api/me/delete", input),
  games: () => request<{ games: GameListItem[] }>("GET", "/api/games"),
  rooms: () => request<{ rooms: RoomListItem[] }>("GET", "/api/rooms"),
};
