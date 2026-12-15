"use client";

import Link from "next/link";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Bell,
  Boxes,
  Check,
  ChevronDown,
  LayoutDashboard,
  LifeBuoy,
  LoaderCircle,
  LogOut,
  Menu,
  Monitor,
  PackageSearch,
  Search,
  Settings,
  TicketCheck,
  Users,
  UserRound,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  apiRequest,
  Asset,
  CatalogItem,
  DashboardOverview,
  Incident,
  IncidentAssignmentHistory,
  IncidentCategory,
  IncidentPage,
  LoginResponse,
  Notification,
  ServiceRequest,
  User,
  UserPage,
} from "@/lib/api";

type View = "Overview" | "Incidents" | "My Assigned Incidents" | "Service Requests" | "Assets" | "Users" | "Notifications";
type IncidentDetails = Omit<Incident, "assignmentHistory"> & {
  resolution?: string | null;
  assignmentHistory?: IncidentAssignmentHistory[] | null;
  comments?: Array<{
    id: string;
    body: string;
    isInternal: boolean;
    createdAt: string;
    author: { firstName: string; lastName: string; role: string };
  }>;
  activities?: Array<{ id: string; action: string; details: string | null; createdAt: string; actor: { id: string; firstName: string; lastName: string; role: string } | null }> | null;
  sla: { responseDueAt: string; resolutionDueAt: string; breached: boolean } | null;
};
type AssignmentOption = {
  id: string;
  firstName: string;
  lastName: string;
  department?: { id: string; name: string } | null;
  openWorkload: number;
  isAssignable: boolean;
  unavailableReason: string | null;
};
type AssignmentSupportTeam = {
  id: string;
  name: string;
  isActive: boolean;
  members: Array<{
    id: string;
    userId: string;
    isActive: boolean;
    user: {
      id: string;
      firstName: string;
      lastName: string;
      role: User["role"];
      isActive: boolean;
    };
  }>;
};

const navigation: Array<{ label: View; icon: typeof LayoutDashboard }> = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Incidents", icon: TicketCheck },
  { label: "Service Requests", icon: Boxes },
  { label: "Assets", icon: PackageSearch },
];
const statusTransitions: Record<string, string[]> = {
  NEW: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["IN_PROGRESS", "PENDING", "RESOLVED", "CANCELLED"],
  IN_PROGRESS: ["PENDING", "RESOLVED", "CANCELLED"],
  PENDING: ["IN_PROGRESS", "RESOLVED", "CANCELLED"],
  RESOLVED: ["IN_PROGRESS", "CLOSED"],
  CLOSED: [],
  CANCELLED: [],
};

function friendlyDate(date = new Date()) {
  return new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(date);
}

function formatStatus(status: string) {
  return status.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatAge(value: string) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "—";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / 1440)}d`;
}

function formatTimestamp(value: string) {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? "Date unavailable" : timestamp.toLocaleString();
}

function PriorityBadge({ value }: { value: string }) {
  const styles: Record<string, string> = {
    CRITICAL: "bg-rose-50 text-rose-600 border-rose-100",
    HIGH: "bg-orange-50 text-orange-600 border-orange-100",
    MEDIUM: "bg-amber-50 text-amber-700 border-amber-100",
    LOW: "bg-sky-50 text-sky-600 border-sky-100",
  };
  return (
    <span className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${styles[value] ?? "border-slate-200 bg-slate-50 text-slate-600"}`}>
      <span className="mr-1.5">●</span>{formatStatus(value)}
    </span>
  );
}

function StatusBadge({ value }: { value: string }) {
  const resolved = value === "RESOLVED" || value === "CLOSED" || value === "FULFILLED" || value === "APPROVED";
  const waiting = value === "PENDING" || value === "SUBMITTED" || value === "IN_PROGRESS";
  return (
    <span className={`inline-flex rounded-md px-2 py-1 text-[11px] font-medium ${resolved ? "bg-emerald-50 text-emerald-700" : waiting ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>
      {formatStatus(value)}
    </span>
  );
}

export default function Home() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.sessionStorage.getItem("unidesk.accessToken"),
  );
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mobile, setMobile] = useState(false);
  const [active, setActive] = useState<View>("Overview");
  const [globalSearch, setGlobalSearch] = useState("");
  const [incidentSearch, setIncidentSearch] = useState("");
  const [incidentStatus, setIncidentStatus] = useState("");
  const [requestStatus, setRequestStatus] = useState("");
  const [incidentPage, setIncidentPage] = useState(1);
  const incidentFilters = useRef({ search: incidentSearch, status: incidentStatus, page: incidentPage });
  const dashboardRequest = useRef(0);
  const viewRequest = useRef(0);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [incidents, setIncidents] = useState<IncidentPage | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationLoadError, setNotificationLoadError] = useState("");
  const [showNewIncident, setShowNewIncident] = useState(false);
  const [categories, setCategories] = useState<IncidentCategory[]>([]);
  const [newRequestItem, setNewRequestItem] = useState("");
  const [showNewRequest, setShowNewRequest] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState<IncidentDetails | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [supportTeams, setSupportTeams] = useState<AssignmentSupportTeam[]>([]);
  const [assignmentOptions, setAssignmentOptions] = useState<AssignmentOption[]>([]);
  const [assignmentTeamId, setAssignmentTeamId] = useState("");
  const [assignmentOptionsTeamId, setAssignmentOptionsTeamId] = useState("");
  const assignmentOptionsRequest = useRef(0);
  const [assignmentTechnicianId, setAssignmentTechnicianId] = useState("");
  const [assignmentResponseReason, setAssignmentResponseReason] = useState("");
  const [assignmentReason, setAssignmentReason] = useState("");
  const [incidentStatusDraft, setIncidentStatusDraft] = useState("");

  const canManageUsers = user?.role === "ADMINISTRATOR" || user?.role === "SUPER_ADMIN";
  const canUpdateIncidents = user?.role === "TECHNICIAN" || user?.role === "FACULTY" || canManageUsers;
  const isTechnicalStaff = user?.role === "TECHNICIAN" || user?.role === "FACULTY";
  const isRequester = user?.role === "STUDENT" || user?.role === "FACULTY";
  const initials = useMemo(
    () => `${user?.firstName?.[0] ?? ""}${user?.lastName?.[0] ?? ""}`.toUpperCase(),
    [user],
  );

  useEffect(() => {
    incidentFilters.current = { search: incidentSearch, status: incidentStatus, page: incidentPage };
  }, [incidentPage, incidentSearch, incidentStatus]);

  useEffect(() => {
    const updateUser = (event: Event) => {
      if (event instanceof CustomEvent) setUser(event.detail as User);
    };
    window.addEventListener("unidesk:profile-updated", updateUser);
    return () => window.removeEventListener("unidesk:profile-updated", updateUser);
  }, []);

  const signOut = useCallback(() => {
    dashboardRequest.current += 1;
    viewRequest.current += 1;
    assignmentOptionsRequest.current += 1;
    window.sessionStorage.removeItem("unidesk.accessToken");
    setToken(null);
    setUser(null);
    setOverview(null);
    setIncidents(null);
    setAssets([]);
    setRequests([]);
    setCatalog([]);
    setUsers([]);
    setNotifications([]);
    setNotificationLoadError("");
    setSelectedIncident(null);
    setSelectedAsset(null);
    setSupportTeams([]);
    setAssignmentOptions([]);
    setAssignmentTeamId("");
    setAssignmentOptionsTeamId("");
    setAssignmentTechnicianId("");
    setLoading(false);
    setError("");
    setNotice("");
  }, []);

  const refreshDashboard = useCallback(
    async (accessToken: string) => {
      const requestId = ++dashboardRequest.current;
      setLoading(true);
      setError("");
      try {
        const profile = await apiRequest<User>("/auth/me", accessToken);
        if (requestId !== dashboardRequest.current) return;
        setUser(profile);
        if (profile.mustChangePassword) {
          router.replace("/change-password");
          return;
        }
        const [dashboardResult, incidentResult] = await Promise.allSettled([
          apiRequest<DashboardOverview>("/analytics/overview", accessToken),
          apiRequest<IncidentPage>("/incidents?page=1&pageSize=8", accessToken),
        ]);
        if (requestId !== dashboardRequest.current) return;
        const failed = [dashboardResult, incidentResult].filter(
          (result): result is PromiseRejectedResult => result.status === "rejected",
        );
        if (failed.some(({ reason }) => reason instanceof ApiError && reason.status === 401)) {
          signOut();
          setError("Your session expired. Please sign in again.");
          return;
        }
        if (dashboardResult.status === "fulfilled") setOverview(dashboardResult.value);
        if (incidentResult.status === "fulfilled") setIncidents(incidentResult.value);
        if (failed.length) {
          setError(
            failed
              .map(({ reason }) => reason instanceof Error ? reason.message : "Some dashboard data is unavailable.")
              .join(" "),
          );
        }
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 401) {
          signOut();
          setError("Your session expired. Please sign in again.");
        } else {
          setError(cause instanceof Error ? cause.message : "Unable to load dashboard data.");
        }
      } finally {
        if (requestId === dashboardRequest.current) setLoading(false);
      }
    },
    [router, signOut],
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    let refreshing = false;
    const refreshNotifications = () => {
      if (refreshing) return;
      refreshing = true;
      void apiRequest<Notification[]>("/notifications", token)
        .then((rows) => {
          if (active) {
            setNotifications(rows);
            setNotificationLoadError("");
          }
        })
        .catch((cause: unknown) => {
          if (active) {
            if (cause instanceof ApiError && cause.status === 401) {
              signOut();
              setError("Your session expired. Please sign in again.");
            }
            setNotificationLoadError(
              cause instanceof Error ? cause.message : "Unable to load notifications.",
            );
          }
        })
        .finally(() => { refreshing = false; });
    };
    refreshNotifications();
    const interval = window.setInterval(refreshNotifications, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [signOut, token]);

  useEffect(() => {
    if (!token) {
      // Session storage is only available after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCheckingSession(false);
      return;
    }
    void refreshDashboard(token).finally(() => setCheckingSession(false));
  }, [token, refreshDashboard]);

  const loadView = useCallback(
    async (
      view: View,
      page = incidentFilters.current.page,
      search = incidentFilters.current.search,
      status = incidentFilters.current.status,
    ) => {
      if (!token) return;
      const requestId = ++viewRequest.current;
      setLoading(true);
      setError("");
      try {
        if (view === "Incidents" || view === "My Assigned Incidents") {
          const params = new URLSearchParams({ page: String(page), pageSize: "20" });
          if (search.trim()) params.set("search", search.trim());
          if (status) params.set("status", status);
          const routeParams = new URLSearchParams(window.location.search);
          for (const key of ["open", "createdFrom", "createdTo", "resolvedFrom", "resolvedTo", "slaBreached", "slaAtRisk", "slaWithin", "resolvedOnly", "priority"]) {
            const value = routeParams.get(key);
            if (value) params.set(key === "open" ? "openOnly" : key, value);
          }
          const route = view === "My Assigned Incidents" ? "/incidents/assigned" : "/incidents";
          const incidentPageResult = await apiRequest<IncidentPage>(`${route}?${params}`, token);
          if (requestId !== viewRequest.current) return;
          setIncidents(incidentPageResult);
        } else if (view === "Assets") {
          const assetRows = await apiRequest<Asset[]>("/assets", token);
          if (requestId !== viewRequest.current) return;
          setAssets(assetRows);
        } else if (view === "Service Requests") {
          const [requestResult, catalogResult] = await Promise.allSettled([
            apiRequest<ServiceRequest[]>("/service-requests", token),
            apiRequest<CatalogItem[]>("/service-requests/catalog", token),
          ]);
          if (requestId !== viewRequest.current) return;
          if (requestResult.status === "fulfilled") setRequests(requestResult.value);
          if (catalogResult.status === "fulfilled") setCatalog(catalogResult.value);
          const failures = [requestResult, catalogResult].filter(
            (result): result is PromiseRejectedResult => result.status === "rejected",
          );
          if (failures.length) {
            throw failures[0].reason instanceof Error
              ? failures[0].reason
              : new Error("Unable to load service request data.");
          }
        } else if (view === "Users" && canManageUsers) {
          const userPage = await apiRequest<UserPage>("/users?page=1&pageSize=100", token);
          if (requestId !== viewRequest.current) return;
          setUsers(userPage.items);
        } else if (view === "Notifications") {
          const notificationRows = await apiRequest<Notification[]>("/notifications", token);
          if (requestId !== viewRequest.current) return;
          setNotifications(notificationRows);
          setNotificationLoadError("");
        }
      } catch (cause) {
        if (requestId !== viewRequest.current) return;
        if (view === "Notifications") {
          setNotificationLoadError(
            cause instanceof Error ? cause.message : "Unable to load notifications.",
          );
        }
        setError(cause instanceof Error ? cause.message : `Unable to load ${view.toLowerCase()}.`);
      } finally {
        if (requestId === viewRequest.current) setLoading(false);
      }
    },
    [canManageUsers, token],
  );

  useEffect(() => {
    if (active !== "Overview" && token) {
      queueMicrotask(() => void loadView(active));
    }
  }, [active, loadView, token]);

  useEffect(() => {
    queueMicrotask(() => {
      const params = new URLSearchParams(window.location.search);
      const view = params.get("view");
      if (view === "Incidents" || view === "My Assigned Incidents" || view === "Service Requests" || view === "Assets" || view === "Users" || view === "Notifications") setActive(view);
      if (params.get("status")) setIncidentStatus(params.get("status") ?? "");
      if (params.get("requestStatus")) setRequestStatus(params.get("requestStatus") ?? "");
    });
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    try {
      const result = await apiRequest<LoginResponse>("/auth/login", undefined, {
        method: "POST",
        body: JSON.stringify({
          identifier: String(form.get("identifier") ?? "").trim(),
          password: String(form.get("password") ?? ""),
        }),
      });
      window.sessionStorage.setItem("unidesk.accessToken", result.accessToken);
      setUser(result.user);
      setToken(result.accessToken);
      setActive("Overview");
      setNotice("");
      if (result.user.mustChangePassword) router.replace("/change-password");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed.");
    } finally {
      setLoading(false);
    }
  }

  const loadAssignmentOptions = useCallback(async (teamId: string, departmentId?: string) => {
    const requestId = ++assignmentOptionsRequest.current;
    if (!token || (!teamId && !departmentId)) {
      setAssignmentOptions([]);
      setAssignmentOptionsTeamId("");
      setAssignmentTechnicianId("");
      return;
    }
    setAssignmentOptions([]);
    setAssignmentOptionsTeamId(teamId);
    try {
      const query = departmentId && !teamId ? `departmentId=${departmentId}` : `teamId=${teamId}`;
      const options = await apiRequest<AssignmentOption[]>(`/incidents/assignment-options?${query}`, token);
      if (requestId !== assignmentOptionsRequest.current) return;
      setAssignmentOptions(options);
      setAssignmentTechnicianId((current) =>
        options.some((option) => option.id === current) ? current : "",
      );
    } catch (cause) {
      if (requestId === assignmentOptionsRequest.current) {
        setError(cause instanceof Error ? cause.message : "Unable to load eligible technicians.");
      }
    }
  }, [token]);

  const openIncident = useCallback(async (id: string) => {
    if (!token) return;
    setLoadingDetails(true);
    setError("");
    try {
      const incident = await apiRequest<IncidentDetails>(`/incidents/${id}`, token);
      setSelectedIncident({
        ...incident,
        assignmentHistory: Array.isArray(incident.assignmentHistory) ? incident.assignmentHistory : [],
        comments: Array.isArray(incident.comments) ? incident.comments : [],
        activities: Array.isArray(incident.activities) ? incident.activities : [],
      });
      setIncidentStatusDraft(incident.status);
      setAssignmentResponseReason("");
      setAssignmentReason("");
      setAssignmentTeamId(incident.team?.id ?? "");
      setAssignmentTechnicianId(incident.assignee?.id ?? "");
      if (canManageUsers) {
        const teams = await apiRequest<AssignmentSupportTeam[]>("/support-teams", token);
        const teamsWithCurrent = incident.team && !teams.some((team) => team.id === incident.team?.id)
          ? [...teams, { ...incident.team, isActive: false, members: [] }]
          : teams;
        setSupportTeams(teamsWithCurrent);
        if (incident.team?.id) {
          await loadAssignmentOptions(incident.team.id);
        } else if (incident.department?.id) {
          await loadAssignmentOptions("", incident.department.id);
        } else {
          setAssignmentOptions([]);
          setAssignmentOptionsTeamId("");
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load incident details.");
    } finally {
      setLoadingDetails(false);
    }
  }, [canManageUsers, loadAssignmentOptions, token]);

  useEffect(() => {
    const incidentId = new URLSearchParams(window.location.search).get("incidentId");
    if (token && incidentId) queueMicrotask(() => void openIncident(incidentId));
  }, [openIncident, token]);

  useEffect(() => {
    if (active !== "Service Requests" || !requests.length) return;
    const requestId = new URLSearchParams(window.location.search).get("requestId");
    if (!requestId) return;
    const row = document.getElementById(`service-request-${requestId}`);
    row?.focus();
    row?.scrollIntoView({ block: "center" });
  }, [active, requests]);

  async function updateIncidentAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !selectedIncident) return;
    setLoading(true);
    setError("");
    try {
      await apiRequest(`/incidents/${selectedIncident.id}/assign`, token, {
        method: "POST",
        body: JSON.stringify({
          teamId: assignmentTeamId || undefined,
          assigneeId: assignmentTechnicianId || null,
          clearTeam: !assignmentTeamId,
          reason: assignmentReason.trim() || undefined,
        }),
      });
      await openIncident(selectedIncident.id);
      await loadView("Incidents");
      setNotice("Incident assignment updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update incident assignment.");
    } finally {
      setLoading(false);
    }
  }

  async function submitIncident(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const form = new FormData(event.currentTarget);
    setLoading(true);
    setError("");
    try {
      const created = await apiRequest<Incident>("/incidents", token, {
        method: "POST",
        body: JSON.stringify({
          title: String(form.get("title") ?? ""),
          description: String(form.get("description") ?? ""),
          categoryId: String(form.get("categoryId") ?? ""),
          impact: Number(form.get("impact") ?? 2),
          urgency: Number(form.get("urgency") ?? 2),
        }),
      });
      setShowNewIncident(false);
      setNotice(`${created.number} was created successfully.`);
      await refreshDashboard(token);
      setActive("Incidents");
      await loadView("Incidents", 1, incidentSearch, incidentStatus);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create incident.");
    } finally {
      setLoading(false);
    }
  }

  async function openIncidentForm() {
    if (!token) return;
    setError("");
    try {
      setCategories(await apiRequest<IncidentCategory[]>("/incidents/categories", token));
      setShowNewIncident(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load incident categories.");
    }
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !newRequestItem) return;
    setLoading(true);
    setError("");
    try {
      const created = await apiRequest<ServiceRequest>("/service-requests", token, {
        method: "POST",
        body: JSON.stringify({ itemId: newRequestItem, details: { campus: "Main Campus" } }),
      });
      setShowNewRequest(false);
      setNotice(`${created.number} was submitted.`);
      await loadView("Service Requests");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to submit service request.");
    } finally {
      setLoading(false);
    }
  }

  async function decideRequest(request: ServiceRequest, approved: boolean) {
    if (!token || !request.approval || request.approval.status !== "PENDING") return;
    setLoading(true);
    setError("");
    try {
      await apiRequest(`/service-requests/${request.id}/approve`, token, {
        method: "PATCH",
        body: JSON.stringify({ approved }),
      });
      await loadView("Service Requests");
      setNotice(`${request.number} was ${approved ? "approved" : "rejected"}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update the service request.");
    } finally {
      setLoading(false);
    }
  }

  async function markNotificationRead(notification: Notification) {
    if (!token || notification.readAt) return;
    setError("");
    try {
      await apiRequest(`/notifications/${notification.id}/read`, token, { method: "PATCH" });
      setNotifications((current) =>
        current.map((item) =>
          item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark notification as read.");
    }
  }

  async function markAllNotificationsRead() {
    if (!token || unreadCount === 0) return;
    setError("");
    try {
      await apiRequest("/notifications/read-all", token, { method: "PATCH" });
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark notifications as read.");
    }
  }

  async function respondToAssignment(accepted: boolean) {
    if (!token || !selectedIncident) return;
    setLoading(true);
    setError("");
    try {
      await apiRequest(`/incidents/${selectedIncident.id}/assignment/${accepted ? "accept" : "reject"}`, token, {
        method: "POST",
        body: JSON.stringify(accepted ? {} : { reason: assignmentResponseReason.trim() }),
      });
      await openIncident(selectedIncident.id);
      await loadView("My Assigned Incidents");
      setNotice(accepted ? "Incident assignment accepted." : "Incident assignment rejected and returned for reassignment.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to respond to assignment.");
    } finally {
      setLoading(false);
    }
  }

  async function updateIncidentStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !selectedIncident) return;
    const form = new FormData(event.currentTarget);
    const status = incidentStatusDraft;
    const resolution = String(form.get("resolution") ?? "").trim();
    const reason = String(form.get("reason") ?? "").trim();
    if (status === selectedIncident.status) {
      setNotice("The incident is already in that status.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await apiRequest(`/incidents/${selectedIncident.id}/status`, token, {
        method: "PATCH",
        body: JSON.stringify({ status, ...(resolution ? { resolution } : {}), ...(reason ? { reason } : {}) }),
      });
      await openIncident(selectedIncident.id);
      await refreshDashboard(token);
      await loadView("Incidents", incidentPage, incidentSearch, incidentStatus);
      setNotice(`Incident status updated to ${formatStatus(status)}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update incident.");
    } finally {
      setLoading(false);
    }
  }

  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !selectedIncident) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setLoading(true);
    setError("");
    try {
      await apiRequest(`/incidents/${selectedIncident.id}/comments`, token, {
        method: "POST",
        body: JSON.stringify({
          body: String(form.get("body") ?? ""),
          isInternal: form.get("isInternal") === "on",
        }),
      });
      await openIncident(selectedIncident.id);
      setNotice("Comment added.");
      formElement.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to add comment.");
    } finally {
      setLoading(false);
    }
  }

  const openAsset = useCallback(async (id: string) => {
    if (!token) return;
    setLoadingDetails(true);
    setError("");
    try {
      setSelectedAsset(await apiRequest<Asset>(`/assets/${id}`, token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load asset.");
    } finally {
      setLoadingDetails(false);
    }
  }, [token]);

  async function openNotification(notification: Notification) {
    await markNotificationRead(notification);
    if (!notification.link) return;
    const target = new URL(notification.link, window.location.origin);
    router.push(`${target.pathname}${target.search}`);
    const view = target.searchParams.get("view");
    if (view === "Incidents" || view === "My Assigned Incidents" || view === "Service Requests" || view === "Assets" || view === "Users" || view === "Notifications") {
      chooseView(view);
    } else {
      router.push(notification.link);
      return;
    }
    const incidentId = target.searchParams.get("incidentId");
    if (incidentId) void openIncident(incidentId);
    if (view === "Service Requests" && target.searchParams.get("requestId")) void loadView("Service Requests");
    const assetId = target.searchParams.get("assetId");
    if (assetId) void openAsset(assetId);
  }

  useEffect(() => {
    const assetId = new URLSearchParams(window.location.search).get("assetId");
    if (token && assetId) queueMicrotask(() => void openAsset(assetId));
  }, [openAsset, token]);

  async function returnAsset(id: string) {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      await apiRequest(`/assets/${id}/return`, token, { method: "POST" });
      setSelectedAsset(null);
      await loadView("Assets");
      setNotice("Asset returned successfully.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to return asset.");
    } finally {
      setLoading(false);
    }
  }

  async function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIncidentSearch(globalSearch);
    setIncidentPage(1);
    setActive("Incidents");
    await loadView("Incidents", 1, globalSearch, incidentStatus);
  }

  function chooseView(view: View) {
    setMobile(false);
    setActive(view);
    setError("");
    setNotice("");
  }

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f7f8fc] text-[#777b8c]">
        <LoaderCircle className="animate-spin" size={22} aria-label="Checking session" />
      </div>
    );
  }

  if (token && user?.mustChangePassword) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f7f8fc] text-[#777b8c]" role="status">
        <LoaderCircle className="animate-spin" size={22} aria-label="Redirecting to required password change" />
      </div>
    );
  }

  if (!token || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10">
        <section className="w-full max-w-[420px] rounded-2xl border border-[#e8e9ef] bg-white p-7 shadow-sm">
          <div className="mb-7 flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#5b53d6] text-white"><LifeBuoy size={21} /></span>
            <span className="text-xl font-bold tracking-tight">UniDesk</span>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[.13em] text-[#8d90a0]">Campus IT operations</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Sign in to your workspace</h1>
          <p className="mt-2 text-sm text-[#858999]">Use your university email or institutional ID.</p>
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <label className="block text-xs font-semibold text-[#555969]">
              Email or institutional ID
              <input required name="identifier" autoComplete="username" className="mt-1.5 h-11 w-full rounded-lg border border-[#e1e3eb] px-3 text-sm outline-none focus:border-[#7770dc] focus:ring-2 focus:ring-[#7770dc]/15" />
            </label>
            <label className="block text-xs font-semibold text-[#555969]">
              Password
              <input required name="password" type="password" autoComplete="current-password" className="mt-1.5 h-11 w-full rounded-lg border border-[#e1e3eb] px-3 text-sm outline-none focus:border-[#7770dc] focus:ring-2 focus:ring-[#7770dc]/15" />
            </label>
            <div className="-mt-2 text-right">
              <a href="/forgot-password" className="text-xs font-semibold text-[#5149c8] hover:underline">Forgot password?</a>
            </div>
            {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <button disabled={loading} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#5b53d6] text-sm font-semibold text-white hover:bg-[#4d45c3] disabled:opacity-60">
              {loading && <LoaderCircle className="animate-spin" size={16} />} Sign in
            </button>
          </form>
          {process.env.NODE_ENV !== "production" && (
            <p className="mt-5 rounded-lg bg-[#f7f7fb] p-3 text-xs leading-5 text-[#777b8c]">
              Development demo accounts use <strong>Demo1234!</strong>. Do not use demo credentials in production.
            </p>
          )}
        </section>
      </main>
    );
  }

  const navItems = canManageUsers
    ? [...navigation, { label: "Users" as const, icon: Users }]
    : navigation;
  const visibleNavItems = isTechnicalStaff
    ? [...navItems, { label: "My Assigned Incidents" as const, icon: TicketCheck }]
    : navItems;
  const assignmentHistory = Array.isArray(selectedIncident?.assignmentHistory)
    ? selectedIncident.assignmentHistory
    : [];
  const latestAssignment = assignmentHistory[assignmentHistory.length - 1];
  const isPendingAssignment = Boolean(
    isTechnicalStaff &&
    selectedIncident?.assignee?.id === user.id &&
    latestAssignment &&
    ["ASSIGNED", "REASSIGNED"].includes(latestAssignment.state),
  );
  const canUpdateIncidentStatus = Boolean(
    canManageUsers ||
    (isTechnicalStaff &&
      selectedIncident?.assignee?.id === user.id &&
      (latestAssignment?.state === "ACCEPTED" || assignmentHistory.length === 0)),
  );
  const statusOptions = selectedIncident
    ? Array.from(new Set([
        selectedIncident.status,
        ...(canManageUsers ? statusTransitions[selectedIncident.status] ?? [] : ["IN_PROGRESS", "PENDING", "RESOLVED"].filter((status) => statusTransitions[selectedIncident.status]?.includes(status))),
      ]))
    : [];
  const unreadCount = notifications.filter((item) => !item.readAt).length;

  return (
    <div className="min-h-screen bg-[#f7f8fc] text-[#242633]">
      {mobile && <button aria-label="Close navigation" className="fixed inset-0 z-40 bg-black/30 md:hidden" onClick={() => setMobile(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-[232px] flex-col border-r border-[#e8e9ef] bg-white transition-transform md:translate-x-0 ${mobile ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="flex h-[72px] items-center px-6">
          <Link href="/" onClick={() => chooseView("Overview")} aria-label="Go to UniDesk overview" className="flex items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5b53d6]">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#5b53d6] text-white shadow-[0_6px_18px_rgba(91,83,214,.25)]"><LifeBuoy size={20} /></span>
            <span className="ml-3 text-[21px] font-bold tracking-tight">UniDesk</span>
          </Link>
          <button aria-label="Close navigation" className="ml-auto md:hidden" onClick={() => setMobile(false)}><X size={18} /></button>
        </div>
        <nav className="flex-1 px-3 pt-3" aria-label="Main navigation">
          <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-[#aaaebe]">Workspace</p>
          {canManageUsers && <a href="/admin" className="mb-1 flex h-10 items-center rounded-lg px-3 text-[13px] font-medium text-[#777b8c] hover:bg-[#f7f7fb] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]"><LayoutDashboard size={17} /><span className="ml-3">Administration</span></a>}
          {visibleNavItems.map(({ label, icon: Icon }) => (
            <button key={label} onClick={() => chooseView(label)} aria-current={active === label ? "page" : undefined} className={`mb-1 flex h-10 w-full items-center rounded-lg px-3 text-[13px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6] ${active === label ? "bg-[#efeffd] text-[#5951cf]" : "text-[#777b8c] hover:bg-[#f7f7fb] hover:text-[#333643]"}`}>
              <Icon size={17} strokeWidth={active === label ? 2.3 : 1.8} /><span className="ml-3">{label}</span>
            </button>
          ))}
          <div className="my-4 border-t border-[#eff0f4]" />
          <button onClick={() => chooseView("Notifications")} className={`flex h-10 w-full items-center rounded-lg px-3 text-[13px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6] ${active === "Notifications" ? "bg-[#efeffd] text-[#5951cf]" : "text-[#777b8c] hover:bg-[#f7f7fb]"}`}>
            <Bell size={17} /><span className="ml-3">Notifications</span>
            {unreadCount > 0 && <span className="ml-auto rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600">{unreadCount}</span>}
          </button>
        </nav>
        <details className="group relative m-3 rounded-xl border border-[#ececf2] p-3">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e9e7fa] text-xs font-bold text-[#5b53d6]">{initials}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">{user.firstName} {user.lastName}</span>
              <span className="block text-[10px] text-[#9a9dab]">{formatStatus(user.role)}</span>
            </span>
            <ChevronDown size={15} className="text-[#8b8e9e] transition group-open:rotate-180" />
          </summary>
          <nav aria-label="Account menu" className="absolute bottom-full left-0 z-50 mb-2 w-full rounded-xl border border-[#e8e9ef] bg-white p-2 shadow-lg">
            <Link href="/profile" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#555969] hover:bg-[#f7f7fb]"><UserRound size={15} /> My Profile</Link>
            <Link href="/settings" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#555969] hover:bg-[#f7f7fb]"><Settings size={15} /> Account Settings</Link>
            <Link href="/change-password" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#555969] hover:bg-[#f7f7fb]"><LogOut size={15} /> Change Password</Link>
            <button onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50"><LogOut size={15} /> Sign Out</button>
          </nav>
        </details>
      </aside>

      <main className="md:ml-[232px]">
        <header className="sticky top-0 z-30 flex h-[72px] items-center border-b border-[#eaebf0] bg-white/95 px-4 backdrop-blur md:px-7">
          <button aria-label="Open navigation" className="mr-3 rounded-md p-1 md:hidden" onClick={() => setMobile(true)}><Menu size={21} /></button>
          <form onSubmit={runSearch} role="search" className="relative hidden w-[min(320px,40vw)] sm:block">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#aaaebe]" size={16} />
            <input aria-label="Search incidents" value={globalSearch} onChange={(event) => setGlobalSearch(event.target.value)} className="h-9 w-full rounded-lg border border-[#e5e6ed] bg-[#fafbfc] pl-9 pr-4 text-xs outline-none focus:border-[#aaa7eb] focus:ring-2 focus:ring-[#7770dc]/15" placeholder="Search incidents..." />
            <button type="submit" className="sr-only">Search</button>
          </form>
          <div className="ml-auto flex items-center gap-2">
            <button aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} onClick={() => chooseView("Notifications")} className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#e9eaf0] text-[#777b8c] hover:bg-[#f8f8fb]">
              <Bell size={17} />
              {unreadCount > 0 && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#ef6875] ring-2 ring-white" />}
            </button>
            <button onClick={() => void openIncidentForm()} className="ml-1 rounded-lg bg-[#5b53d6] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_5px_14px_rgba(91,83,214,.18)] hover:bg-[#4d45c3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5b53d6]">+ New incident</button>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-7">
          {error && <div role="alert" className="mb-4 flex items-center justify-between rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={16} /></button></div>}
          {notice && <div role="status" className="mb-4 flex items-center justify-between rounded-lg border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")}><X size={16} /></button></div>}

          <div className="mb-5 flex items-end justify-between">
            <div>
              <p className="mb-1 text-[11px] font-medium text-[#9a9dab]">{friendlyDate()}</p>
              <h1 className="text-[24px] font-bold tracking-tight">{active === "Overview" ? `Good morning, ${user.firstName}` : active}</h1>
            </div>
            <span className="hidden text-xs text-[#8d90a0] sm:block">{user.department?.name ?? user.email}</span>
          </div>

          {active === "Overview" && (
            <>
              {loading && !overview ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-xl border border-[#e8e9ef] bg-white" />)}</div>
              ) : overview ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {([
                      ["Open incidents", overview.open, `${overview.critical} critical`, "#5b53d6", "bg-[#eeedff]"],
                      ["In progress", overview.inProgress, "Being investigated", "#4389e8", "bg-[#edf5ff]"],
                      ["Resolved today", overview.resolvedToday, "Updated today", "#35a77a", "bg-[#ebf8f2]"],
                      ["SLA at risk", overview.breached, overview.slaCompliance === null ? "No SLA records" : `${overview.slaCompliance}% within SLA`, "#e9a23b", "bg-[#fff6e7]"],
                    ] as Array<[string, number, string, string, string]>).map(([label, value, caption, color, bg]) => (
                      <div key={label} className="rounded-xl border border-[#e8e9ef] bg-white p-4 shadow-[0_1px_2px_rgba(25,28,45,.02)]">
                        <div className="mb-4 flex items-center justify-between"><span className="text-xs font-medium text-[#858999]">{label}</span><span className={`flex h-8 w-8 items-center justify-center rounded-lg ${bg}`} style={{ color }}><Monitor size={15} /></span></div>
                        <div className="flex items-end gap-2"><span className="text-[28px] font-bold leading-none tracking-tight">{value}</span><span className="mb-0.5 text-[10px] font-semibold" style={{ color }}>{caption}</span></div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 grid gap-4 xl:grid-cols-[1.7fr_1fr]">
                    <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
                      <div className="mb-5 flex items-center justify-between"><div><h2 className="text-sm font-bold">Incident overview</h2><p className="mt-1 text-[10px] text-[#9a9dab]">Created and resolved over the last 7 days</p></div><div className="flex gap-4 text-[10px] text-[#858999]"><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#6961d8]" />Created</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#9ed6c1]" />Resolved</span></div></div>
                      <div className="h-[220px]">
                        {overview.incidentTrend.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={overview.incidentTrend} margin={{ top: 5, right: 5, left: -28, bottom: 0 }}><defs><linearGradient id="purple" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#6961d8" stopOpacity={0.16} /><stop offset="95%" stopColor="#6961d8" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="#f0f1f5" vertical={false} /><XAxis dataKey="date" tickFormatter={(value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" })} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#a1a4b1" }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#a1a4b1" }} /><Tooltip /><Area type="monotone" dataKey="created" name="Created" stroke="#6961d8" strokeWidth={2} fill="url(#purple)" /><Area type="monotone" dataKey="resolved" name="Resolved" stroke="#82bea7" strokeWidth={2} fill="transparent" /></AreaChart></ResponsiveContainer> : <EmptyState text="No incident activity in this period." /> }
                      </div>
                    </section>
                    <section className="rounded-xl border border-[#e8e9ef] bg-white p-5">
                      <div className="mb-5"><h2 className="text-sm font-bold">SLA performance</h2><p className="mt-1 text-[10px] text-[#9a9dab]">Based on tracked incidents</p></div>
                      <div className="flex h-[220px] items-center justify-center">
                        {overview.slaCompliance === null ? <p className="text-sm text-[#9a9dab]">No SLA tracking data yet</p> : <div className="relative flex h-[150px] w-[150px] items-center justify-center rounded-full" style={{ background: `conic-gradient(#5b53d6 0 ${overview.slaCompliance}%, #eff0f5 ${overview.slaCompliance}% 100%)` }}><div className="flex h-[118px] w-[118px] flex-col items-center justify-center rounded-full bg-white"><span className="text-[28px] font-bold">{overview.slaCompliance}%</span><span className="mt-1 text-[10px] text-[#9a9dab]">Within SLA</span></div></div>}
                      </div>
                    </section>
                  </div>
                  <IncidentTable incidents={incidents?.items ?? []} loading={loading} onSelect={(id) => void openIncident(id)} onViewAll={() => chooseView("Incidents")} />
                </>
              ) : <EmptyState text="Dashboard data is not available." />}
            </>
          )}

          {(active === "Incidents" || active === "My Assigned Incidents") && (
            <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
              <div className="flex flex-wrap items-center gap-3 border-b border-[#eff0f4] px-5 py-4">
                <h2 className="mr-auto text-sm font-bold">{active === "My Assigned Incidents" ? "My Assigned Incidents" : "Incidents"} <span className="ml-1 font-normal text-[#9a9dab]">{incidents?.total ?? ""}</span></h2>
                <form role="search" onSubmit={(event) => { event.preventDefault(); setIncidentPage(1); void loadView(active, 1, incidentSearch, incidentStatus); }} className="flex gap-2">
                  <label className="sr-only" htmlFor="incident-search">Search incidents</label>
                  <input id="incident-search" value={incidentSearch} onChange={(event) => setIncidentSearch(event.target.value)} placeholder="Search incidents" className="h-9 w-44 rounded-lg border border-[#e5e6ed] px-3 text-xs outline-none focus:border-[#aaa7eb]" />
                  <label className="sr-only" htmlFor="incident-status">Filter by status</label>
                  <select id="incident-status" value={incidentStatus} onChange={(event) => { setIncidentStatus(event.target.value); setIncidentPage(1); void loadView(active, 1, incidentSearch, event.target.value); }} className="h-9 rounded-lg border border-[#e5e6ed] bg-white px-2 text-xs">
                    <option value="">All statuses</option>
                    {["NEW", "ACCEPTED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED", "CANCELLED"].map((status) => <option key={status} value={status}>{formatStatus(status)}</option>)}
                  </select>
                </form>
              </div>
              <IncidentTable incidents={incidents?.items ?? []} loading={loading} onSelect={(id) => void openIncident(id)} />
              <Pagination page={incidents?.page ?? incidentPage} pageSize={incidents?.pageSize ?? 20} total={incidents?.total ?? 0} onPage={(page) => { setIncidentPage(page); void loadView(active, page); }} />
            </section>
          )}

          {active === "Assets" && (
            <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
              <div className="border-b border-[#eff0f4] px-5 py-4"><h2 className="text-sm font-bold">Asset inventory</h2><p className="mt-1 text-xs text-[#9a9dab]">Showing assets available to your account</p></div>
              {loading ? <LoadingRows /> : assets.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left"><thead><tr className="h-9 border-b bg-[#fafbfc] text-[10px] font-semibold uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Asset</th><th>Category</th><th>Status</th><th>Location</th></tr></thead><tbody>{assets.map((asset) => <tr key={asset.id} className="h-14 border-b text-xs last:border-0"><td className="px-5"><button onClick={() => void openAsset(asset.id)} className="text-left font-semibold text-[#5149c8] hover:underline">{asset.assetTag} · {asset.name}</button></td><td>{asset.category.name}</td><td><StatusBadge value={asset.status} /></td><td>{asset.location ?? "—"}</td></tr>)}</tbody></table></div> : <EmptyState text="No assets are assigned to your account." /> }
            </section>
          )}

          {active === "Service Requests" && (
            <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
              <div className="flex items-center border-b border-[#eff0f4] px-5 py-4"><div><h2 className="text-sm font-bold">Service requests</h2><p className="mt-1 text-xs text-[#9a9dab]">Track requests and approval status</p></div>{isRequester && <button onClick={() => setShowNewRequest(true)} className="ml-auto rounded-lg bg-[#5b53d6] px-3 py-2 text-xs font-semibold text-white">New request</button>}</div>
              {loading ? <LoadingRows /> : (requestStatus === "pending" ? requests.filter((request) => request.status === "SUBMITTED" || request.status === "IN_PROGRESS") : requests).length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left"><thead><tr className="h-9 border-b bg-[#fafbfc] text-[10px] font-semibold uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Request</th><th>Requested service</th><th>Status</th><th>Approval</th><th>Created</th>{canManageUsers && <th className="pr-5">Actions</th>}</tr></thead><tbody>{(requestStatus === "pending" ? requests.filter((request) => request.status === "SUBMITTED" || request.status === "IN_PROGRESS") : requests).map((request) => <tr id={`service-request-${request.id}`} tabIndex={-1} key={request.id} className="h-14 border-b text-xs last:border-0"><td className="px-5 font-semibold">{request.number}</td><td>{request.item.name}</td><td><StatusBadge value={request.status} /></td><td>{request.approval ? <StatusBadge value={request.approval.status} /> : "Not required"}</td><td>{new Date(request.createdAt).toLocaleDateString()}</td>{canManageUsers && <td className="pr-5">{request.approval?.status === "PENDING" ? <div className="flex gap-2"><button disabled={loading} onClick={() => void decideRequest(request, true)} className="rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 disabled:opacity-50">Approve</button><button disabled={loading} onClick={() => void decideRequest(request, false)} className="rounded-md border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 disabled:opacity-50">Reject</button></div> : "—"}</td>}</tr>)}</tbody></table></div> : <EmptyState text="No service requests found." /> }
            </section>
          )}

          {active === "Users" && canManageUsers && (
            <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
              <div className="border-b border-[#eff0f4] px-5 py-4"><h2 className="text-sm font-bold">Users</h2><p className="mt-1 text-xs text-[#9a9dab]">Read-only user directory</p></div>
              {loading ? <LoadingRows /> : users.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left"><thead><tr className="h-9 border-b bg-[#fafbfc] text-[10px] font-semibold uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Name</th><th>Institutional ID</th><th>Role</th><th>Department</th></tr></thead><tbody>{users.map((account) => <tr key={account.id} className="h-14 border-b text-xs last:border-0"><td className="px-5 font-medium">{account.firstName} {account.lastName}<span className="ml-2 text-[#9a9dab]">{account.email}</span></td><td>{account.institutionalId ?? "—"}</td><td>{formatStatus(account.role)}</td><td>{account.department?.name ?? "—"}</td></tr>)}</tbody></table></div> : <EmptyState text="No users found." /> }
            </section>
          )}

          {active === "Notifications" && (
            <section className="overflow-hidden rounded-xl border border-[#e8e9ef] bg-white">
              <div className="flex items-center border-b border-[#eff0f4] px-5 py-4"><div className="mr-auto"><h2 className="text-sm font-bold">Notifications</h2><p className="mt-1 text-xs text-[#9a9dab]">{unreadCount} unread</p></div>{unreadCount > 0 && <button onClick={() => void markAllNotificationsRead()} className="text-xs font-semibold text-[#5149c8] hover:underline">Mark all read</button>}</div>
              {notificationLoadError && <div role="alert" className="flex items-center justify-between gap-3 border-b border-amber-100 bg-amber-50 px-5 py-3 text-xs text-amber-800"><span>{notificationLoadError}</span><button onClick={() => void loadView("Notifications")} className="font-semibold underline">Retry</button></div>}
              {loading ? <LoadingRows /> : notifications.length ? <ul className="divide-y divide-[#eff0f4]">{notifications.map((notification) => <li key={notification.id} className={`flex items-start gap-3 px-5 py-4 ${notification.readAt ? "" : "bg-[#fbfaff]"}`}><span className="mt-1 text-[#5b53d6]">{notification.readAt ? <Check size={15} /> : <Bell size={15} />}</span><button onClick={() => void openNotification(notification)} className="min-w-0 flex-1 text-left"><p className="text-sm font-semibold hover:text-[#5149c8]">{notification.title}</p><p className="mt-1 text-xs text-[#777b8c]">{notification.body}</p><p className="mt-1 text-[10px] text-[#9a9dab]">{formatTimestamp(notification.createdAt)}</p></button>{!notification.readAt && <button onClick={() => void markNotificationRead(notification)} className="text-xs font-medium text-[#5149c8] hover:underline">Mark read</button>}</li>)}</ul> : <EmptyState text="You’re all caught up." /> }
            </section>
          )}
        </div>
      </main>

      {showNewIncident && (
        <Modal title="Report an incident" onClose={() => setShowNewIncident(false)}>
          <form onSubmit={submitIncident} className="space-y-4">
            <Field label="Short summary"><input required minLength={4} maxLength={160} name="title" className="form-input" placeholder="e.g. Unable to connect to campus Wi-Fi" /></Field>
            <Field label="Description"><textarea required minLength={10} maxLength={10000} name="description" rows={4} className="form-input" placeholder="Describe what happened and where..." /></Field>
            <Field label="Category"><select required name="categoryId" defaultValue="" className="form-input"><option value="" disabled>Select a category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="Impact"><select name="impact" defaultValue="2" className="form-input"><option value="1">Low</option><option value="2">Medium</option><option value="3">High</option></select></Field><Field label="Urgency"><select name="urgency" defaultValue="2" className="form-input"><option value="1">Low</option><option value="2">Medium</option><option value="3">High</option></select></Field></div>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setShowNewIncident(false)} className="rounded-lg border border-[#e1e3eb] px-4 py-2 text-sm">Cancel</button><button disabled={loading || !categories.length} className="flex items-center gap-2 rounded-lg bg-[#5b53d6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{loading && <LoaderCircle size={15} className="animate-spin" />} Submit incident</button></div>
          </form>
        </Modal>
      )}

      {showNewRequest && (
        <Modal title="Request a service" onClose={() => setShowNewRequest(false)}>
          <form onSubmit={submitRequest} className="space-y-4">
            <Field label="Service"><select required value={newRequestItem} onChange={(event) => setNewRequestItem(event.target.value)} className="form-input"><option value="">Choose a service</option>{catalog.map((item) => <option key={item.id} value={item.id}>{item.name}{item.requiresApproval ? " (approval required)" : ""}</option>)}</select></Field>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setShowNewRequest(false)} className="rounded-lg border border-[#e1e3eb] px-4 py-2 text-sm">Cancel</button><button disabled={loading || !newRequestItem} className="rounded-lg bg-[#5b53d6] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Submit request</button></div>
          </form>
        </Modal>
      )}

      {loadingDetails && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/20" role="status"><LoaderCircle className="animate-spin text-white" size={28} /><span className="sr-only">Loading details</span></div>}

      {selectedIncident && (
        <Modal title={`${selectedIncident.number} · ${selectedIncident.title}`} onClose={() => setSelectedIncident(null)} wide>
          <div className="mb-4 flex flex-wrap gap-2"><PriorityBadge value={selectedIncident.priority} /><StatusBadge value={selectedIncident.status} /><span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-600">{selectedIncident.category?.name ?? "Uncategorized"}</span></div>
          <p className="whitespace-pre-wrap text-sm leading-6 text-[#555969]">{selectedIncident.description}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-[#f8f8fb] p-3 text-xs"><div><dt className="text-[#9295a3]">Reporter</dt><dd className="mt-1 font-medium">{selectedIncident.requester ? `${selectedIncident.requester.firstName} ${selectedIncident.requester.lastName}` : "Reporter details unavailable"}</dd></div><div><dt className="text-[#9295a3]">Team / assignee</dt><dd className="mt-1 font-medium">{selectedIncident.team?.name ?? "No team"}{selectedIncident.assignee ? ` · ${selectedIncident.assignee.firstName} ${selectedIncident.assignee.lastName} · ${assignmentOptions.find((option) => option.id === selectedIncident.assignee?.id)?.openWorkload ?? "not eligible"} open incidents` : " · Unassigned"}</dd></div></dl>
          {selectedIncident.sla && <p className="mt-3 text-xs text-[#777b8c]">Resolution due {formatTimestamp(selectedIncident.sla.resolutionDueAt)} {selectedIncident.sla.breached && <strong className="text-rose-600">· SLA breached</strong>}</p>}
          {isPendingAssignment && <section className="mt-5 rounded-lg border border-[#dcdaf8] bg-[#f8f7ff] p-3">
            <h3 className="text-sm font-semibold">Respond to assignment</h3>
            <p className="mt-1 text-xs text-[#777b8c]">Accept to begin work, or reject with a reason so an administrator can reassign it.</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="min-w-[220px] flex-1 text-xs font-semibold">Rejection reason<textarea value={assignmentResponseReason} onChange={(event) => setAssignmentResponseReason(event.target.value)} minLength={5} maxLength={2000} rows={2} className="form-input mt-1" placeholder="Required to reject" /></label>
              <button type="button" disabled={loading} onClick={() => void respondToAssignment(true)} className="rounded-lg bg-[#5b53d6] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Accept assignment</button>
              <button type="button" disabled={loading || assignmentResponseReason.trim().length < 5} onClick={() => void respondToAssignment(false)} className="rounded-lg border border-[#e3a8aa] px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">Reject assignment</button>
            </div>
          </section>}
          {canUpdateIncidentStatus && <form onSubmit={updateIncidentStatus} className="mt-5 grid gap-3 rounded-lg border border-[#eff0f4] p-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">Update status<select name="status" value={incidentStatusDraft} onChange={(event) => setIncidentStatusDraft(event.target.value)} className="form-input mt-1">{statusOptions.map((status) => <option key={status} value={status}>{formatStatus(status)}</option>)}</select></label>
            <label className="text-xs font-semibold">Reason{["PENDING", "CANCELLED"].includes(incidentStatusDraft) ? " (required)" : ""}<textarea name="reason" required={["PENDING", "CANCELLED"].includes(incidentStatusDraft)} minLength={5} maxLength={2000} rows={2} className="form-input mt-1" placeholder="Explain why this incident is pending or cancelled" /></label>
            <label className="text-xs font-semibold sm:col-span-2">Resolution notes{incidentStatusDraft === "RESOLVED" ? " (required)" : ""}<textarea name="resolution" required={incidentStatusDraft === "RESOLVED"} minLength={5} maxLength={5000} rows={2} className="form-input mt-1" placeholder="Document the resolution" /></label>
            <button disabled={loading || incidentStatusDraft === selectedIncident.status} className="justify-self-end rounded-lg bg-[#5b53d6] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Save status</button>
          </form>}
          {canManageUsers && ["NEW", "ACCEPTED", "PENDING"].includes(selectedIncident.status) &&           <form onSubmit={updateIncidentAssignment} className="mt-3 grid gap-3 rounded-lg border border-[#eff0f4] p-3 sm:grid-cols-[1fr_1.5fr_1fr_auto]">
            <label className="text-xs font-semibold">Support team<select value={assignmentTeamId} onChange={(event) => { setAssignmentTeamId(event.target.value); setAssignmentTechnicianId(""); void loadAssignmentOptions(event.target.value); }} className="form-input mt-1"><option value="">No team</option>{supportTeams.filter((team) => team.isActive || team.id === assignmentTeamId).map((team) => <option key={team.id} value={team.id}>{team.name}{team.isActive ? "" : " (inactive — current)"}</option>)}</select></label>
            <label className="text-xs font-semibold">Assigned staff<select value={assignmentTechnicianId} onChange={(event) => setAssignmentTechnicianId(event.target.value)} disabled={!assignmentTeamId || assignmentOptionsTeamId !== assignmentTeamId} className="form-input mt-1"><option value="">Unassigned</option>{assignmentOptions.map((option) => <option key={option.id} value={option.id} disabled={!option.isAssignable}>{option.firstName} {option.lastName}{option.isAssignable ? ` · ${option.openWorkload} open${option.id === assignmentOptions.find((member) => member.isAssignable)?.id ? " · suggested" : ""}` : ` · ${option.unavailableReason ?? "Unavailable"}`}</option>)}</select>{assignmentTeamId && assignmentOptionsTeamId === assignmentTeamId && !assignmentOptions.some((option) => option.isAssignable) ? <span className="mt-1 block font-normal text-amber-700">{assignmentOptions.length ? "This team has no currently assignable members; inactive or ineligible members are shown as disabled." : "No active technicians or faculty are members of this support team."} <Link href={`/admin/support-teams/${assignmentTeamId}`} className="font-semibold underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5b53d6]">Manage team members</Link>.</span> : assignmentOptionsTeamId !== assignmentTeamId ? <span className="mt-1 block font-normal text-[#9a9dab]">Loading members for the selected support team…</span> : <span className="mt-1 block font-normal text-[#9a9dab]">Choose a member of {supportTeams.find((team) => team.id === assignmentTeamId)?.name ?? "the selected support team"}. Inactive or ineligible members remain visible but cannot receive assignments. Choose Unassigned to leave it available for reassignment.</span>}</label>
            <label className="text-xs font-semibold">Assignment note<textarea value={assignmentReason} onChange={(event) => setAssignmentReason(event.target.value)} maxLength={2000} rows={2} className="form-input mt-1" placeholder="Optional reason or handoff note" /></label>
            <button disabled={loading} className="self-end rounded-lg bg-[#5b53d6] px-3 py-2 text-xs font-semibold text-white">Save assignment</button>
          </form>}
          <section className="mt-4 rounded-lg border border-[#eff0f4] p-3"><h3 className="text-xs font-bold">Assignment history</h3>{assignmentHistory.length ? <ul className="mt-2 space-y-2">{assignmentHistory.map((entry) => <li key={entry.id} className="text-xs text-[#777b8c]"><time className="mr-2 text-[#9a9dab]">{formatTimestamp(entry.assignedAt)}</time><strong>{formatStatus(entry.state)}</strong>{entry.assignee ? ` · ${entry.assignee.firstName} ${entry.assignee.lastName}` : " · Unassigned"}{entry.team ? ` · ${entry.team.name}` : ""} · by {entry.actor.firstName} {entry.actor.lastName}{entry.rejectionReason ? ` — ${entry.rejectionReason}` : ""}</li>)}</ul> : <p className="mt-2 text-xs text-[#9a9dab]">No assignment history available yet.</p>}</section>
          <h3 className="mb-2 mt-5 text-sm font-bold">Comments</h3>
          <div className="max-h-52 space-y-3 overflow-y-auto">{selectedIncident.comments?.map((comment) => <div key={comment.id} className="rounded-lg bg-[#f8f8fb] p-3"><div className="flex justify-between text-xs font-semibold">{comment.author.firstName} {comment.author.lastName}<time className="font-normal text-[#9a9dab]">{formatTimestamp(comment.createdAt)}</time></div><p className="mt-2 whitespace-pre-wrap text-sm text-[#555969]">{comment.body}</p>{comment.isInternal && <span className="mt-2 inline-block text-[10px] font-semibold uppercase text-amber-700">Internal note</span>}</div>)}{!selectedIncident.comments?.length && <p className="text-xs text-[#9a9dab]">No comments yet.</p>}</div>
          <form onSubmit={addComment} className="mt-4 space-y-2"><label className="sr-only" htmlFor="incident-comment">Add comment</label><textarea id="incident-comment" required minLength={1} maxLength={5000} name="body" rows={2} className="form-input" placeholder="Write an update..." />{canUpdateIncidents && <label className="flex items-center gap-2 text-xs text-[#777b8c]"><input type="checkbox" name="isInternal" /> Internal note (staff only)</label>}<button disabled={loading} className="rounded-lg border border-[#dedfeb] px-3 py-2 text-xs font-semibold text-[#5149c8]">Add comment</button></form>
          <h3 className="mb-2 mt-5 text-sm font-bold">Activity</h3><div className="space-y-2">{selectedIncident.activities?.map((activity) => <p key={activity.id} className="text-xs text-[#777b8c]"><time className="mr-2 text-[#9a9dab]">{formatTimestamp(activity.createdAt)}</time>{activity.actor && <strong>{activity.actor.firstName} {activity.actor.lastName} · </strong>}{formatStatus(activity.action)}{activity.details ? ` — ${activity.details}` : ""}</p>)}{!selectedIncident.activities?.length && <p className="text-xs text-[#9a9dab]">No activity recorded.</p>}</div>
        </Modal>
      )}

      {selectedAsset && (
        <Modal title={`${selectedAsset.assetTag} · ${selectedAsset.name}`} onClose={() => setSelectedAsset(null)}>
          <p className="text-sm text-[#777b8c]">{selectedAsset.category.name} · {selectedAsset.status} · {selectedAsset.location ?? "No location"}</p>
          {selectedAsset.assignments.filter((assignment) => assignment.assignee).map((assignment) => <p key={assignment.id} className="mt-2 text-xs">Assigned to {assignment.assignee.firstName} {assignment.assignee.lastName}</p>)}
          <div className="mt-4 flex justify-end">{canUpdateIncidents && selectedAsset.status === "ASSIGNED" && <button onClick={() => void returnAsset(selectedAsset.id)} disabled={loading} className="rounded-lg bg-[#5b53d6] px-3 py-2 text-xs font-semibold text-white">Return asset</button>}</div>
        </Modal>
      )}
    </div>
  );
}

function IncidentTable({
  incidents,
  loading,
  onSelect,
  onViewAll,
}: {
  incidents: Incident[];
  loading: boolean;
  onSelect: (id: string) => void;
  onViewAll?: () => void;
}) {
  return (
    <section className={`${onViewAll ? "mt-4 " : ""}overflow-hidden rounded-xl border border-[#e8e9ef] bg-white`}>
      <div className="flex h-[58px] items-center border-b border-[#eff0f4] px-5"><h2 className="text-sm font-bold">{onViewAll ? "Recent incidents" : "Incident queue"}</h2>{onViewAll && <button onClick={onViewAll} className="ml-auto text-[11px] font-semibold text-[#5b53d6] hover:underline">View all incidents</button>}</div>
      {loading && !incidents.length ? <LoadingRows /> : incidents.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead><tr className="h-9 border-b border-[#eff0f4] bg-[#fafbfc] text-[10px] font-semibold uppercase tracking-wider text-[#9a9dab]"><th className="px-5">Incident</th><th>Requester</th><th>Team / assignee</th><th>Priority</th><th>Status</th><th className="pr-5 text-right">Age</th></tr></thead><tbody>{incidents.map((incident) => <tr key={incident.id} className="h-[58px] border-b border-[#f1f2f5] text-xs last:border-0"><td className="px-5"><button onClick={() => onSelect(incident.id)} className="text-left font-semibold text-[#343746] hover:text-[#5149c8]">{incident.title}</button><div className="mt-1 text-[10px] font-medium text-[#9a9dab]">{incident.number}</div></td><td className="text-[#747887]">{incident.requester ? `${incident.requester.firstName} ${incident.requester.lastName}` : "Unavailable"}</td><td className="text-[#747887]">{incident.team?.name ?? "No team"} · {incident.assignee ? `${incident.assignee.firstName} ${incident.assignee.lastName}` : "Unassigned"}</td><td><PriorityBadge value={incident.priority} /></td><td><StatusBadge value={incident.status} /></td><td className="pr-5 text-right text-[11px] text-[#9a9dab]">{formatAge(incident.createdAt)}</td></tr>)}</tbody></table></div> : <EmptyState text="No incidents found." />}
    </section>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="flex min-h-32 items-center justify-center px-5 text-center text-sm text-[#9a9dab]">{text}</div>;
}

function LoadingRows() {
  return <div className="space-y-3 p-5" aria-label="Loading"><div className="h-4 animate-pulse rounded bg-[#f0f1f5]" /><div className="h-4 animate-pulse rounded bg-[#f0f1f5]" /><div className="h-4 animate-pulse rounded bg-[#f0f1f5]" /></div>;
}

function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  return <div className="flex items-center justify-between border-t border-[#eff0f4] px-5 py-3 text-xs text-[#777b8c]"><span>Page {page} of {pages}</span><div className="flex gap-2"><button disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-md border px-3 py-1.5 disabled:opacity-40">Previous</button><button disabled={page >= pages} onClick={() => onPage(page + 1)} className="rounded-md border px-3 py-1.5 disabled:opacity-40">Next</button></div></div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs font-semibold text-[#555969]">{label}{children}</label>;
}

function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/35 p-0 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="modal-title" className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl ${wide ? "max-w-3xl" : "max-w-xl"}`}>
        <div className="mb-4 flex items-start justify-between gap-4"><h2 id="modal-title" className="text-lg font-bold">{title}</h2><button aria-label="Close dialog" onClick={onClose} className="rounded-md p-1 text-[#777b8c] hover:bg-[#f2f2f7]"><X size={18} /></button></div>
        {children}
      </section>
    </div>
  );
}
