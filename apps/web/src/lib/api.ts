const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api'
).replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiRequest<T>(
  path: string,
  token?: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Unable to reach UniDesk API. Check the backend connection.', 0);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      payload &&
      typeof payload === 'object' &&
      'message' in payload &&
      typeof payload.message === 'string'
        ? payload.message
        : `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

export interface User {
  id: string;
  email: string;
  institutionalId: string | null;
  firstName: string;
  lastName: string;
  role: 'STUDENT' | 'FACULTY' | 'TECHNICIAN' | 'ADMINISTRATOR' | 'SUPER_ADMIN';
  mustChangePassword?: boolean;
  isActive?: boolean;
  emailVerifiedAt?: string | null;
  pendingEmail?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  department?: { id?: string; name: string; code?: string } | null;
}

export function notifyProfileUpdated(user: User) {
  window.dispatchEvent(new CustomEvent<User>("unidesk:profile-updated", { detail: user }));
}

export interface UserPage {
  items: User[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LoginResponse {
  accessToken: string;
  user: User;
}

export interface Incident {
  id: string;
  number: string;
  title: string;
  description: string;
  status: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  createdAt: string;
  category: { name: string };
  requester: { id: string; firstName: string; lastName: string; institutionalId?: string | null };
  assignee?: { id: string; firstName: string; lastName: string } | null;
  team?: { id: string; name: string } | null;
}

export interface IncidentPage {
  items: Incident[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DashboardOverview {
  incidents: number;
  open: number;
  inProgress: number;
  critical: number;
  resolvedToday: number;
  assets: number;
  users: number | null;
  requests: number;
  breached: number;
  slaCompliance: number | null;
  byStatus: Array<{ status: string; count: number }>;
  incidentTrend: Array<{ date: string; created: number; resolved: number }>;
}

export interface IncidentCategory {
  id: string;
  name: string;
  description: string | null;
}

export interface Asset {
  id: string;
  assetTag: string;
  name: string;
  status: string;
  location: string | null;
  serialNumber?: string | null;
  purchaseDate?: string | null;
  warrantyEnd?: string | null;
  category: { name: string };
  assignments: Array<{
    id: string;
    assignee: {
      id: string;
      firstName: string;
      lastName: string;
      department?: { id: string; name: string } | null;
    };
  }>;
}

export interface AssetCategory {
  id: string;
  name: string;
  _count?: { assets: number };
}

export interface AdminAssetPage {
  items: Asset[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ServiceRequest {
  id: string;
  number: string;
  status: string;
  createdAt: string;
  item: { name: string; requiresApproval: boolean };
  requester?: { firstName: string; lastName: string };
  approval?: { status: string; comments: string | null } | null;
}

export interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  category: string;
  requiresApproval: boolean;
}

export interface Notification {
  id: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}
