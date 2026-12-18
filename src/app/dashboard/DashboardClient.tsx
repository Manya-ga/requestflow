"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { getRequestStats } from "@/lib/dashboard-stats";
import { formatManagerMention, resolveManagerMention } from "@/lib/manager-mention";
import { filterRequests } from "@/lib/request-filter";
import {
  Activity, ArrowDownLeft, ArrowRight, ArrowUpRight, Check, CheckCheck, Pencil, Bell, MessageCircle, Send,
  ChevronDown, Clock3, FileText, Filter, LayoutDashboard, Plus, Search,
  ShieldCheck, SlidersHorizontal, X, Menu, LogOut,
} from "lucide-react";

type Role = "CREATOR" | "REVIEWER" | "DEPARTMENT_HANDLER" | "ADMIN";
type Status = "DRAFT" | "SUBMITTED" | "MANAGER_REVIEW" | "MANAGER_APPROVED" | "MANAGER_REJECTED" | "UNDER_REVIEW" | "ADMIN_REVIEW" | "APPROVED" | "ADMIN_APPROVED" | "REJECTED" | "ADMIN_REJECTED" | "RETURNED_FOR_CLARIFICATION" | "IN_PROGRESS" | "PROCESSING" | "ON_HOLD" | "FULFILLED" | "COMPLETED" | "CANCELLED";
type Row = {
  id: string;
  title: string;
  description: string;
  status: Status;
  createdBy: string;
  assignedManagerId: string;
  departmentId: string;
  category?: string; priority?: "LOW" | "NORMAL" | "HIGH" | "URGENT"; assignedHandlerId?: string; expectedCompletionDate?: string; completionDetails?: string; receiptConfirmedAt?: string;
  messages: { id: string; requestId: string; senderId: string; content: string; createdAt: string }[];
  activityHistory: { id: string; actorId: string; action: string; timestamp: string; details?: string }[];
  assignmentHistory: { id: string; fromManagerId: string | null; toManagerId: string; fromDepartmentId: string | null; toDepartmentId: string; changedBy: string; changedAt: string }[];
  createdAt: string;
  updatedAt: string;
  rejectionReason?: string;
  statusHistory: { status: Status; changedBy: string; changedAt: string; note?: string }[];
};
type DemoIdentity = { name: string; initial: string; role: Role };
type Notice = { message: string; tone: "success" | "error" };

const people: Record<string, DemoIdentity> = {
  "creator-1": { name: "Demo Creator", initial: "DC", role: "CREATOR" },
  "reviewer-1": { name: "Demo Manager", initial: "DM", role: "REVIEWER" },
  "reviewer-2": { name: "Finance Manager", initial: "FM", role: "REVIEWER" },
  "admin-1": { name: "Demo Administrator", initial: "DA", role: "ADMIN" },
};
const colors: Record<Status, [string, string]> = {
  DRAFT: ["#a27618", "#fbf4e2"],
  SUBMITTED: ["#496ac7", "#edf0fb"],
  MANAGER_REVIEW: ["#496ac7", "#edf0fb"],
  MANAGER_APPROVED: ["#168765", "#e8f4ee"],
  MANAGER_REJECTED: ["#d15252", "#fbeeee"],
  ADMIN_REVIEW: ["#9a6b1f", "#fff4dd"],
  APPROVED: ["#168765", "#e8f4ee"],
  ADMIN_APPROVED: ["#168765", "#e8f4ee"],
  REJECTED: ["#d15252", "#fbeeee"],
  ADMIN_REJECTED: ["#d15252", "#fbeeee"],
  RETURNED_FOR_CLARIFICATION: ["#a84e1e", "#fff0e8"],
  CANCELLED: ["#718078", "#eff2f0"],
  UNDER_REVIEW: ["#496ac7", "#edf0fb"], IN_PROGRESS: ["#8a5a13", "#fff4dd"], PROCESSING: ["#8a5a13", "#fff4dd"], ON_HOLD: ["#a84e1e", "#fff0e8"], FULFILLED: ["#168765", "#e8f4ee"], COMPLETED: ["#168765", "#e8f4ee"],
};
const pretty = (value: string) => value[0] + value.slice(1).toLowerCase();
const date = (value: string) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const identityInitial = (name: string) => name.split(" ").map((part) => part[0]).join("").slice(0, 2);

type InitialSession = { user: { id: string; role: Role; name: string; email?: string; departmentId?: string }; csrfToken: string };
type DirectoryManager = { id: string; name: string; email?: string; departmentId?: string; department: string };
type DashboardNotification = { id: string; requestId: string; message: string; createdAt: string; readAt?: string };
type CreatorDirectoryEntry = { id: string; name: string };

export default function Home({ initialSession }: { initialSession: InitialSession }) {
  const [user, setUser] = useState<InitialSession["user"] | null>(initialSession.user);
  const [csrfToken, setCsrfToken] = useState(initialSession.csrfToken);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(initialSession.user.role === "REVIEWER" ? "SUBMITTED" : "ALL");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [detail, setDetail] = useState<Row | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [managers, setManagers] = useState<DirectoryManager[]>([]);
  const [handlers, setHandlers] = useState<DirectoryManager[]>([]);
  const [selectedHandlerId, setSelectedHandlerId] = useState("");
  const [category, setCategory] = useState("General");
  const [priority, setPriority] = useState<"LOW" | "NORMAL" | "HIGH" | "URGENT">("NORMAL");
  const [creators, setCreators] = useState<CreatorDirectoryEntry[]>([]);
  const [departments, setDepartments] = useState<{ id: string; name: string }[]>([]);
  const [managerSearch, setManagerSearch] = useState("");
  const [departmentId, setDepartmentId] = useState(initialSession.user.departmentId ?? "");
  const [notifications, setNotifications] = useState<DashboardNotification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [messageBody, setMessageBody] = useState("");
  const [messageComposerOpen, setMessageComposerOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const statusFilterRef = useRef<HTMLSelectElement>(null);
  const requestSequence = useRef(0);
  const createSubmitting = useRef(false);
  const selectedUser = useRef<string | null>(initialSession.user.id);
  const reviewer = user?.role === "REVIEWER";
  const router = useRouter();

  const clearClientSession = useCallback(() => {
    selectedUser.current = null;
    requestSequence.current += 1;
    setRows([]);
    setUser(null);
    setCsrfToken("");
    setDetail(null);
    setShowCreate(false);
    setBusy(false);
    setLoading(false);
    router.replace("/login");
  }, [router]);

  const refresh = useCallback(async (silent = false) => {
    const activeUserId = user?.id;
    if (!activeUserId || selectedUser.current !== activeUserId) return;
    const sequence = ++requestSequence.current;
    if (!silent) setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/requests", { credentials: "same-origin" });
      const result = await response.json();
      if (response.status === 401) { clearClientSession(); return; }
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Unable to load requests.");
      if (sequence !== requestSequence.current || selectedUser.current !== activeUserId) return;
      setRows(result.data as Row[]);
      const notificationResponse = await fetch("/api/notifications", { credentials: "same-origin" });
      const notificationResult = await notificationResponse.json();
      if (notificationResponse.ok && notificationResult.success && sequence === requestSequence.current) setNotifications(notificationResult.data as DashboardNotification[]);
    } catch (error) {
      if (sequence !== requestSequence.current || selectedUser.current !== activeUserId) return;
      const message = error instanceof Error ? error.message : "Unable to load requests. Try again.";
      setLoadError(message);
      setNotice({ message, tone: "error" });
    } finally {
      if (!silent && sequence === requestSequence.current && selectedUser.current === activeUserId) setLoading(false);
    }
  }, [user?.id, clearClientSession]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh, user]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void fetch("/api/directory", { credentials: "same-origin" }).then((response) => response.json()).then((result) => {
      if (!cancelled && result.success) { setManagers(result.data.managers); setHandlers(result.data.handlers ?? []); setDepartments(result.data.departments); setCreators(result.data.creators ?? []); }
    }).catch(() => { if (!cancelled) setNotice({ message: "Could not load the manager directory.", tone: "error" }); });
    return () => { cancelled = true; };
  }, [user]);
  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => { void refresh(true); }, 15000);
    return () => window.clearInterval(timer);
  }, [refresh, user]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  async function signOut() {
    if (!user) return;
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "x-csrf-token": csrfToken },
      });
      const result = await response.json();
      if (response.status === 401) { clearClientSession(); return; }
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Sign-out failed.");
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : "Sign-out failed.", tone: "error" });
      return;
    }
    selectedUser.current = null;
    requestSequence.current += 1;
    setRows([]);
    setUser(null);
    setCsrfToken("");
    setDetail(null);
    setFilter("ALL");
    router.replace("/login");
  }
  const counts = useMemo(() => getRequestStats(rows), [rows]);
  const visible = filterRequests(rows, query, filter as Status | "ALL");
  const applyStatusFilter = (status: Status | "ALL") => {
    setFilter(status);
    document.getElementById("requests")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const focusStatusFilter = (open = false) => {
    const select = statusFilterRef.current;
    select?.focus();
    if (open && select && "showPicker" in select) {
      try { select.showPicker(); } catch { /* Some browsers require a direct gesture to open native pickers. */ }
    }
  };
  const stats = reviewer ? [
    { name: "Pending", value: rows.filter((row) => ["SUBMITTED", "MANAGER_REVIEW", "UNDER_REVIEW", "RETURNED_FOR_CLARIFICATION"].includes(row.status)).length, icon: <Clock3 aria-hidden="true" />, tone: "blue", delta: "Awaiting your review", status: "SUBMITTED" as const },
    { name: "Approved", value: rows.filter((row) => ["ADMIN_REVIEW", "ADMIN_APPROVED", "APPROVED"].includes(row.status)).length, icon: <CheckCheck aria-hidden="true" />, tone: "green", delta: "Forwarded to Admin", status: "ADMIN_REVIEW" as const },
    { name: "Rejected", value: rows.filter((row) => ["REJECTED", "ADMIN_REJECTED"].includes(row.status)).length, icon: <ArrowDownLeft aria-hidden="true" />, tone: "red", delta: "Returned requests", status: "REJECTED" as const },
  ] : [
    { name: "Total requests", value: counts.total, icon: <FileText aria-hidden="true" />, tone: "green", delta: "Across your requests", status: "ALL" as const },
    { name: "Drafts", value: counts.draft, icon: <FileText aria-hidden="true" />, tone: "gray", delta: "Not yet submitted", status: "DRAFT" as const },
    { name: "Submitted", value: rows.filter((row) => ["SUBMITTED", "MANAGER_REVIEW", "UNDER_REVIEW", "ADMIN_REVIEW", "RETURNED_FOR_CLARIFICATION"].includes(row.status)).length, icon: <Clock3 aria-hidden="true" />, tone: "blue", delta: "In review", status: "SUBMITTED" as const },
    { name: "Approved", value: rows.filter((row) => ["ADMIN_APPROVED", "APPROVED"].includes(row.status)).length, icon: <CheckCheck aria-hidden="true" />, tone: "green", delta: "Approved for fulfillment", status: "ADMIN_APPROVED" as const },
    { name: "Processing", value: counts.processing + rows.filter((row) => row.status === "IN_PROGRESS").length, icon: <Clock3 aria-hidden="true" />, tone: "blue", delta: "Work underway", status: "IN_PROGRESS" as const },
    { name: "On hold", value: counts.onHold, icon: <Clock3 aria-hidden="true" />, tone: "gray", delta: "Awaiting fulfillment update", status: "ON_HOLD" as const },
    { name: "Fulfilled", value: counts.fulfilled, icon: <CheckCheck aria-hidden="true" />, tone: "green", delta: "Ready to confirm receipt", status: "FULFILLED" as const },
    { name: "Rejected", value: rows.filter((row) => ["REJECTED", "MANAGER_REJECTED", "ADMIN_REJECTED"].includes(row.status)).length, icon: <ArrowDownLeft aria-hidden="true" />, tone: "red", delta: "Returned for follow-up", status: "REJECTED" as const },
    { name: "Cancelled", value: counts.cancelled, icon: <X aria-hidden="true" />, tone: "gray", delta: "Closed by you", status: "CANCELLED" as const },
  ];

async function action(row: Row, verb: "submit" | "approve" | "reject" | "cancel" | "review", suppliedReason?: string) {
    if (!user) return;
    if (verb === "reject" && suppliedReason === undefined) {
      setRejecting(row);
      setRejectReason("");
      return;
    }
    if (verb === "cancel" && !window.confirm("Cancel “" + row.title + "”? This request will become terminal.")) return;
    if (verb === "approve" && !window.confirm("Approve “" + row.title + "”?")) return;
    let rejectionReason: string | undefined;
    if (verb === "reject") {
      rejectionReason = suppliedReason?.trim() || undefined;
      setRejecting(null);
      setRejectReason("");
    }
    const actionUser = user.id;
    setBusy(true);
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(row.id)}/${verb}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(verb === "reject" && rejectionReason ? { reason: rejectionReason } : {}),
      });
      const result = await response.json();
      if (response.status === 401) { clearClientSession(); return; }
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Action failed.");
      if (selectedUser.current !== actionUser) return;
      if (verb === "approve" || verb === "review") setDetail(result.data as Row);
      const past: Record<typeof verb, string> = { submit: "submitted", approve: "approved", reject: "rejected", cancel: "cancelled", review: "moved to review" };
      setNotice({ message: `${row.id} ${past[verb]} successfully.`, tone: "success" });
      if (verb !== "approve") setDetail(null);
      await refresh();
    } catch (error) {
      if (selectedUser.current === actionUser) setNotice({ message: error instanceof Error ? error.message : "Action failed. Try again.", tone: "error" });
    } finally {
      if (selectedUser.current === actionUser) setBusy(false);
    }
  }
async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || busy || createSubmitting.current) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const submitImmediately = submitter?.value === "submit";
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    const selectedManager = resolveManagerMention(managerSearch, managers.map(managerOption));
    const errors: Record<string, string> = {};
    if (cleanTitle.length < 3) errors.title = "Enter a title with at least 3 characters.";
    if (!departmentId) errors.department = "Choose a department.";
    if (!selectedManager) errors.manager = "Choose a registered manager.";
    else if (selectedManager.departmentId !== departmentId) errors.manager = "Choose a manager in the selected department.";
    if (category.trim().length < 2) errors.category = "Enter a category with at least 2 characters.";
    if (cleanDescription.length < 10) errors.description = "Enter a description with at least 10 characters.";
    if (Object.keys(errors).length) {
      setFormError(Object.entries(errors).map(([field, message]) => `${field}: ${message}`).join(" "));
      return;
    }
    if (!selectedManager) return;
    createSubmitting.current = true;
    const creatorUser = user.id;
    let savedRequestId: string | null = null;
    setBusy(true);
    setFormError("");
    try {
      const response = await fetch(editingId ? "/api/requests/" + encodeURIComponent(editingId) : "/api/requests", {
        method: editingId ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ title: cleanTitle, description: cleanDescription, assignedManagerId: selectedManager.id, departmentId, category, priority }),
      });
      const result = await response.json();
      if (response.status === 401) { clearClientSession(); return; }
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Could not save request.");
      savedRequestId = (result.data as Row).id;
      if (submitImmediately) {
        const submitResponse = await fetch(`/api/requests/${encodeURIComponent(savedRequestId)}/submit`, {
          method: "POST", credentials: "same-origin",
          headers: { "x-csrf-token": csrfToken, "content-type": "application/json" },
          body: "{}",
        });
        const submitResult = await submitResponse.json();
        if (submitResponse.status === 401) { clearClientSession(); return; }
        if (!submitResponse.ok || !submitResult.success) throw new Error(submitResult.error?.message ?? "Could not submit request.");
      }
      if (selectedUser.current !== creatorUser) return;
      setNotice({ message: submitImmediately ? `Request submitted to ${selectedManager.name} for review.` : editingId ? "Draft updated successfully." : "Request saved as a draft.", tone: "success" });
      setTitle("");
      setDescription("");
      setCategory("General"); setPriority("NORMAL");
      setManagerSearch("");
      setEditingId(null);
      setShowCreate(false);
      await refresh();
    } catch (error) {
      if (selectedUser.current === creatorUser) {
        const message = error instanceof Error ? error.message : "Could not save request.";
        if (submitImmediately && savedRequestId) {
          setTitle("");
          setDescription("");
          setManagerSearch("");
          setEditingId(null);
          setShowCreate(false);
          setNotice({ message: `Draft saved, but submission failed: ${message}`, tone: "error" });
          await refresh();
        } else {
          setFormError(message);
          setNotice({ message, tone: "error" });
        }
      }
    } finally {
      createSubmitting.current = false;
      if (selectedUser.current === creatorUser) setBusy(false);
    }
  }

async function openNotification(item: DashboardNotification) {
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(item.requestId)}`, { credentials: "same-origin" });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Could not open the request.");
      setDetail(result.data as Row);
      const readResponse = await fetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, { method: "POST", credentials: "same-origin", headers: { "x-csrf-token": csrfToken, "content-type": "application/json" }, body: "{}" });
      if (readResponse.ok) setNotifications((current) => current.map((notification) => notification.id === item.id ? { ...notification, readAt: new Date().toISOString() } : notification));
      setShowNotifications(false);
    } catch (error) { setNotice({ message: error instanceof Error ? error.message : "Could not open the request.", tone: "error" }); }
  }
  async function confirmReceipt(row: Row) {
    if (!window.confirm("Confirm that you received the requested item or service?")) return;
    setBusy(true);
    try { const response = await fetch(`/api/requests/${encodeURIComponent(row.id)}/receipt`, { method: "POST", credentials: "same-origin", headers: { "x-csrf-token": csrfToken, "content-type": "application/json" }, body: "{}" }); const result = await response.json(); if (response.status === 401) { clearClientSession(); return; } if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Could not confirm receipt."); setNotice({ message: "Receipt confirmed.", tone: "success" }); setDetail(result.data as Row); await refresh(); } catch (error) { setNotice({ message: error instanceof Error ? error.message : "Could not confirm receipt.", tone: "error" }); } finally { setBusy(false); }
  }
  async function routeToHandler(row: Row) {
    if (!selectedHandlerId) { setNotice({ message: "Select a Department Handler first.", tone: "error" }); return; }
    setBusy(true);
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(row.id)}/route-to-handler`, { method: "POST", credentials: "same-origin", headers: { "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ handlerId: selectedHandlerId }) });
      const result = await response.json(); if (response.status === 401) { clearClientSession(); return; }
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Could not route request.");
      setDetail(result.data as Row); setNotice({ message: "Request forwarded to the Department Handler.", tone: "success" }); await refresh();
    } catch (error) { setNotice({ message: error instanceof Error ? error.message : "Could not route request.", tone: "error" }); }
    finally { setBusy(false); }
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !messageBody.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(detail.id)}/messages`, { method: "POST", credentials: "same-origin", headers: { "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ content: messageBody.trim() }) });
      const result = await response.json();
      if (response.status === 401) { clearClientSession(); return; }
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Could not send message.");
      setDetail(result.data as Row); setMessageBody(""); setMessageComposerOpen(false);
      setNotice({ message: "Message sent.", tone: "success" });
      await refresh();
    } catch (error) { setNotice({ message: error instanceof Error ? error.message : "Could not send message.", tone: "error" }); }
    finally { setBusy(false); }
  }
  const departmentManagers = managers.filter((manager) => manager.departmentId === departmentId);
  const managerOption = (manager: DirectoryManager) => ({ ...manager, email: manager.email ?? "", departmentId: manager.departmentId ?? "" });
  const managerLabel = (manager: DirectoryManager) => formatManagerMention(managerOption(manager));
  const creatorName = (id: string) => creators.find((creator) => creator.id === id)?.name ?? people[id]?.name ?? id;

  function editDraft(row: Row) {
    setEditingId(row.id);
    setTitle(row.title);
    setDescription(row.description);
    setCategory(row.category ?? "General"); setPriority(row.priority ?? "NORMAL");
    const assignedManager = managers.find((manager) => manager.id === row.assignedManagerId);
    setManagerSearch(assignedManager ? managerLabel(assignedManager) : "");
    setDepartmentId(row.departmentId);
    setFormError("");
    setShowCreate(true);
  }

  async function openDetail(row: Row) {
    const detailUser = user?.id;
    if (!detailUser) return;
    try {
      const response = await fetch(`/api/requests/${encodeURIComponent(row.id)}`, { credentials: "same-origin" });
      const result = await response.json();
      if (response.status === 401) { clearClientSession(); return; }
      if (!response.ok || !result.success) throw new Error(result.error?.message ?? "Could not load request details.");
      const messagesResponse = await fetch(`/api/requests/${encodeURIComponent(row.id)}/messages`, { credentials: "same-origin" });
      const messagesResult = await messagesResponse.json();
      if (!messagesResponse.ok || !messagesResult.success) throw new Error(messagesResult.error?.message ?? "Could not load the conversation.");
      if (selectedUser.current === detailUser) setDetail({ ...result.data, messages: messagesResult.data } as Row);
    } catch (error) {
      if (selectedUser.current === detailUser) setNotice({ message: error instanceof Error ? error.message : "Could not load request details.", tone: "error" });
    }
  }
  const act = (row: Row, inDetails = false) => {
    if (reviewer) {
      if (!inDetails) return <button type="button" className="secondary small" onClick={() => void openDetail(row)}>View Details <ArrowRight size={13} /></button>;
      return ["SUBMITTED", "MANAGER_REVIEW", "UNDER_REVIEW", "RETURNED_FOR_CLARIFICATION"].includes(row.status) ? <div className="review-actions"><p className="review-actions-hint">Approve to send this request to Admin for central review</p><div className="review-action-buttons">{["SUBMITTED", "RETURNED_FOR_CLARIFICATION"].includes(row.status) && <button type="button" disabled={busy} onClick={() => void action(row, "review")} className="reviewaction review-start"><Clock3 size={15} />Start review</button>}<button type="button" disabled={busy} onClick={() => void action(row, "approve")} className="reviewaction approve"><Check size={15} />Approve &amp; forward to Admin</button><button type="button" disabled={busy} onClick={() => void action(row, "reject")} className="reviewaction reject"><X size={15} />Reject request</button><button type="button" disabled={busy} onClick={() => { setMessageComposerOpen(true); setMessageBody(""); }} className="reviewaction message"><MessageCircle size={15} />Send message</button></div></div> : row.status === "ADMIN_APPROVED" && !row.assignedHandlerId ? <div className="routehandler-inline"><select aria-label={`Select department handler for ${row.title}`} value={selectedHandlerId} onChange={(event) => setSelectedHandlerId(event.target.value)}><option value="">Select handler</option>{handlers.filter((handler) => handler.departmentId === row.departmentId).map((handler) => <option key={handler.id} value={handler.id}>{handler.name}</option>)}</select><button className="primary small" type="button" disabled={!selectedHandlerId || busy} onClick={() => void routeToHandler(row)}>Forward to department</button></div> : null;
    }
    if (row.status === "FULFILLED" && !row.receiptConfirmedAt) return <button type="button" disabled={busy} className="primary small" onClick={() => void confirmReceipt(row)}>Confirm receipt</button>;
    return <>
      {["DRAFT", "REJECTED", "MANAGER_REJECTED", "ADMIN_REJECTED"].includes(row.status) && <button disabled={busy} onClick={() => editDraft(row)} className="secondary small"><Pencil size={13} /> Edit</button>}
      {["DRAFT", "REJECTED", "MANAGER_REJECTED", "ADMIN_REJECTED"].includes(row.status) && <button disabled={busy} onClick={() => void action(row, "submit")} className="primary small"><ArrowUpRight size={14} /> Resubmit</button>}
      {["DRAFT", "SUBMITTED", "UNDER_REVIEW", "REJECTED"].includes(row.status) && <button type="button" disabled={busy} onClick={() => void action(row, "cancel")} className="iconbtn" title="Cancel request" aria-label={`Cancel request ${row.id}`}><X size={15} aria-hidden="true" /></button>}
    </>;
  };

  if (!user) return null;
  return <div className="shell">{mobile && <button className="mobilebackdrop" aria-label="Close navigation" onClick={() => setMobile(false)} />}<aside className={`sidebar ${mobile ? "open" : ""}`}><div className="brand"><div className="brandmark"><Activity size={19} /></div><span>requestflow</span><button type="button" className="mobileclose" onClick={() => setMobile(false)} aria-label="Close navigation"><X size={17} aria-hidden="true" /></button></div><div className="workspace"><div className="tinylabel">WORKSPACE</div><div className="team"><div className="teamicon">R</div><div><b>RequestFlow Demo</b><small>Request workspace</small></div></div></div><div className="navgroup"><div className="tinylabel">MENU</div><button className="navitem active" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}><LayoutDashboard size={17} />Overview</button><button className="navitem" onClick={() => { document.getElementById("requests")?.scrollIntoView({ behavior: "smooth" }); setMobile(false); }}><FileText size={17} />Requests<span className="navcount">{rows.length}</span></button></div><div className="sidebarbottom"><div className="help"><div className="helpicon"><ShieldCheck size={17} /></div><b>Clear by design</b><p>Creators submit drafts. Reviewers approve or send them back.</p></div><div className="profile"><div className="avatar">{identityInitial(user.name)}</div><div className="profilecopy"><b>{user.name}</b><small>{pretty(user.role.toLowerCase())}</small></div><button className="iconbtn" onClick={() => void signOut()} aria-label="Sign out" title="Sign out"><LogOut size={16} /></button></div></div></aside><main className="main"><header className="topbar"><button type="button" className="menubtn" onClick={() => setMobile(!mobile)} aria-label={mobile ? "Close navigation" : "Open navigation"}><Menu size={18} aria-hidden="true" /></button><div className="crumb">Workspace <span>/</span> <b>Overview</b></div><div className="topright"><span className="live"><i /> Signed in</span><span className="divider" /><button type="button" className="iconbtn notificationbutton" aria-label={`Notifications, ${notifications.filter((item) => !item.readAt).length} unread`} title="Notifications" onClick={() => setShowNotifications(!showNotifications)}><Bell size={16} /><span className="notificationcount">{notifications.filter((item) => !item.readAt).length}</span></button><div className="userselect"><div className="avatar smallavatar">{identityInitial(user.name)}</div><span className="currentidentity">{user.name} · {pretty(user.role.toLowerCase())}</span></div>{showNotifications && <div className="notificationpanel" role="region" aria-label="Notifications"><div className="notificationhead"><b>Notifications</b><button type="button" className="iconbtn" aria-label="Close notifications" onClick={() => setShowNotifications(false)}><X size={14} /></button></div>{notifications.length === 0 ? <p>No notifications yet.</p> : notifications.slice(0, 8).map((item) => <button type="button" key={item.id} className={`notificationitem ${item.readAt ? "read" : ""}`} onClick={() => { void openNotification(item); }}><span>{item.message}</span><small>{date(item.createdAt)}</small></button>)}</div>}</div></header><div className="content fade"><div className="heading"><div><div className="eyebrow"><span className="eyedot" /> YOUR WORKSPACE</div><h1>{reviewer ? "Review requests" : `Good morning, ${user.name}`}<span className="wave">{reviewer ? "" : " ✦"}</span></h1><p>{reviewer ? "A clear view of every request that needs your attention." : "Here’s what’s happening with your requests today."}</p></div>{!reviewer && <button className="primary create" onClick={() => { setEditingId(null); setTitle(""); setDescription(""); setFormError(""); setDepartmentId(user.departmentId ?? departments[0]?.id ?? ""); setManagerSearch(""); setShowCreate(true); }}><Plus size={16} /> Create request</button>}</div>

<div className="statgrid">{stats.map((stat) => <button type="button" className="panel stat" key={stat.name} onClick={() => applyStatusFilter(stat.status)} aria-label={`Show ${stat.name.toLowerCase()} requests (${stat.value})`}><span className={`sticon ${stat.tone}`} aria-hidden="true">{stat.icon}</span><span className="statname">{stat.name}</span><span className="statvalue">{stat.value.toString().padStart(2, "0")}</span><span className="statdelta">{stat.delta}</span></button>)}</div>
<div className="sectionbar"><div><h2>{reviewer ? filter === "APPROVED" ? "Approved Requests" : filter === "REJECTED" ? "Rejected Requests" : "Pending Reviews" : "Your requests"}</h2><p>{reviewer ? "Requests submitted by your team" : "Manage and track your submissions"}</p></div>{reviewer && <span className="queuebadge"><span className="dot" /> {counts.submitted} pending</span>}</div>
<section className="panel tablepanel" id="requests"><div className="tabletools"><div className="search"><button type="button" className="searchicon" aria-label="Focus request search" onClick={() => searchRef.current?.focus()}><Search size={16} aria-hidden="true" /></button><input ref={searchRef} aria-label="Search requests" placeholder="Search requests..." value={query} onChange={(event) => setQuery(event.target.value)} /></div><div className="filters"><div className="selectwrap"><button type="button" className="filtericon" aria-label="Open status filter" onClick={() => focusStatusFilter(true)}><Filter size={14} aria-hidden="true" /></button><select ref={statusFilterRef} aria-label="Filter requests by status" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="ALL">All statuses</option>{["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "CANCELLED"].map((status) => <option key={status} value={status}>{pretty(status)}</option>)}</select><button type="button" className="chevronbutton" aria-label="Open status filter" onClick={() => focusStatusFilter(true)}><ChevronDown size={14} aria-hidden="true" /></button></div><button type="button" className="secondary filterbtn" onClick={() => { setFilter("ALL"); setQuery(""); }}><SlidersHorizontal size={14} /> Filters</button></div></div><div className="tablewrap"><table><thead><tr><th>REQUEST</th><th>STATUS</th>{reviewer && <><th>CREATED BY</th><th>SUBMITTED</th></>}{!reviewer && <th>CREATED</th>}<th>LAST UPDATED</th><th>ACTIONS</th></tr></thead><tbody>{loading ? <tr><td colSpan={reviewer ? 7 : 6}><div className="empty"><span className="spinner" /> Loading requests…</div></td></tr> : loadError ? <tr><td colSpan={reviewer ? 7 : 6}><div className="empty"><div className="emptyicon"><X size={20} /></div><b>Couldn’t load requests</b><span>{loadError}</span><button className="secondary small" onClick={() => void refresh()}>Try again</button></div></td></tr> : visible.length === 0 ? <tr><td colSpan={reviewer ? 7 : 6}><div className="empty"><div className="emptyicon"><FileText size={20} /></div><b>{query || filter !== "ALL" ? "No matching requests" : "Nothing here yet"}</b><span>{query || filter !== "ALL" ? "Try adjusting your search or filters." : reviewer ? "New submissions will appear here." : "Create a request to get started."}</span>{!reviewer && !query && filter === "ALL" && <button className="primary small" onClick={() => { setDepartmentId(user.departmentId ?? departments[0]?.id ?? ""); setManagerSearch(""); setShowCreate(true); }}><Plus size={14} /> Create request</button>}</div></td></tr> : visible.map((row) => <tr key={row.id}><td><button type="button" className="requestopen" onClick={() => void openDetail(row)} aria-label={`Open request ${row.title}`}><span className="requestcell"><span className="fileicon" aria-hidden="true"><FileText size={16} /></span><span><b>{row.title}</b><small>{row.id} <span>·</span> {row.description}</small></span></span></button></td><td><button type="button" className="tag statusfilter" style={{ color: colors[row.status][0], background: colors[row.status][1] }} aria-label={`Filter by ${pretty(row.status)} status`} onClick={() => applyStatusFilter(row.status)}><i className="dot" aria-hidden="true" />{pretty(row.status)}</button></td>{(() => { const manager = managers.find((item) => item.id === row.assignedManagerId); return <td><div className="submitter"><div className="avatar mini">{identityInitial(manager?.name ?? row.assignedManagerId)}</div><span>{manager?.name ?? row.assignedManagerId}<small className="assignedmanagerdetail">{manager?.email} · {manager?.department}</small></span></div></td>; })()}{reviewer && <><td><div className="submitter"><div className="avatar mini">{identityInitial(creatorName(row.createdBy))}</div>{creatorName(row.createdBy)}</div></td><td className="datecell">{date(row.statusHistory.find((entry) => entry.status === "SUBMITTED")?.changedAt ?? row.createdAt)}</td></>}{!reviewer && <td className="datecell">{date(row.createdAt)}</td>}<td className="datecell">{date(row.updatedAt)}</td><td onClick={(event) => event.stopPropagation()}><div className="rowactions">{act(row)}{!reviewer && <button type="button" className="iconbtn viewbtn" aria-label={`View request ${row.title}`} onClick={() => void openDetail(row)}><ArrowRight size={15} aria-hidden="true" /></button>}</div></td></tr>)}</tbody></table></div><div className="tablefoot"><span>Showing <b>{visible.length}</b> of <b>{rows.length}</b> requests</span><span>{loading ? "Refreshing…" : "Loaded from RequestFlow"} <i className="refreshdot" /></span></div></section>
<footer>© {new Date().getFullYear()} RequestFlow <span>·</span> Thoughtful requests. Clear decisions.</footer></div></main>{notice && <div className={`toast ${notice.tone}`} role="status" aria-live="polite"><span className="toastcheck">{notice.tone === "success" ? <Check size={15} /> : <X size={15} />}</span>{notice.message}<button onClick={() => setNotice(null)} aria-label="Dismiss message"><X size={15} /></button></div>}
{showCreate && <div className="overlay" onClick={() => { if (!busy) { setShowCreate(false); setEditingId(null); } }}><form className="modal create-request-modal" role="dialog" aria-modal="true" aria-labelledby="create-request-heading" noValidate onChange={() => setFormError("")} onSubmit={create} onClick={(event) => event.stopPropagation()}><div className="modalhead"><div className="modalicon"><Plus size={18} /></div><button type="button" className="iconbtn" onClick={() => { if (!busy) { setShowCreate(false); setEditingId(null); } }} aria-label="Close" disabled={busy}><X size={17} /></button></div><h2 id="create-request-heading">{editingId ? "Edit request" : "Create a request"}</h2><p>{editingId ? "Update this request, then save it or send it to your assigned manager." : "Give your request a clear title, choose a manager, then save it or submit it for review."}</p><label>Request title<input autoFocus minLength={3} maxLength={120} required placeholder="e.g. New software license" value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>Department<select required aria-label="Request department" value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setManagerSearch(""); }}><option value="">Choose department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Assign to @Manager<input required list="manager-directory" value={managerSearch} onChange={(event) => setManagerSearch(event.target.value)} aria-label="Assign to Manager" placeholder="@Search managers by name or email" autoComplete="off" /><datalist id="manager-directory">{departmentManagers.map((manager) => <option key={manager.id} value={managerLabel(manager)} />)}</datalist><small className="fieldhint">Search with @ by name or email. Choose a registered manager from the selected department.</small></label><label>Category<input required minLength={2} maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="General" /></label><label>Priority<select value={priority} onChange={(event) => setPriority(event.target.value as typeof priority)}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></label><label>Description<textarea minLength={10} maxLength={4000} required rows={4} placeholder="Share the details and context..." value={description} onChange={(event) => setDescription(event.target.value)} /></label>{formError && <div className="formerror" role="alert">{formError}</div>}<div className="modalnote"><FileText size={15} /> {editingId ? "Rejected requests can be edited and resubmitted for review." : "Your request will be saved as a draft. You can review it before submitting."}</div><div className="modalactions"><button type="button" className="secondary" onClick={() => { setShowCreate(false); setEditingId(null); }} disabled={busy}>Cancel</button><button disabled={busy} className="secondary" type="submit" value="draft">{busy ? <><span className="spinner" /> Saving…</> : "Save as Draft"}</button><button disabled={busy} className="primary submit-request-button" type="submit" value="submit">{busy ? <><span className="spinner" /> Submitting…</> : <><ArrowUpRight size={15} /> {editingId ? "Save & Submit" : "Submit Request"}</>}</button></div></form></div>}
{rejecting && <div className="overlay" onClick={() => setRejecting(null)}><form className="modal" role="dialog" aria-modal="true" aria-labelledby="reject-request-heading" onSubmit={(event) => { event.preventDefault(); void action(rejecting, "reject", rejectReason); }} onClick={(event) => event.stopPropagation()}><div className="modalhead"><div className="eyebrow">REJECT REQUEST</div><button type="button" className="iconbtn" onClick={() => setRejecting(null)} aria-label="Close rejection form"><X size={17} /></button></div><h2 id="reject-request-heading">Reject {rejecting.title}</h2><p>A rejection reason is required and will be shared with the Creator.</p><label>Rejection reason<textarea minLength={3} maxLength={1000} rows={4} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="Explain why this request is being rejected" required /></label><div className="modalactions"><button type="button" className="secondary" onClick={() => setRejecting(null)}>Cancel</button><button className="primary" type="submit" disabled={busy}>Confirm rejection</button></div></form></div>}
{detail && <div className="overlay" onClick={() => setDetail(null)}><div className="modal detailmodal" role="dialog" aria-modal="true" aria-labelledby="request-detail-heading" onClick={(event) => event.stopPropagation()}><div className="modalhead"><div className="eyebrow">REQUEST DETAILS</div><button className="iconbtn" onClick={() => setDetail(null)} aria-label="Close details"><X size={17} /></button></div><span className="tag" style={{ color: colors[detail.status][0], background: colors[detail.status][1], width: "fit-content" }}><i className="dot" />{pretty(detail.status)}</span><h2 id="request-detail-heading">{detail.title}</h2><p>{detail.id} · Created by {creatorName(detail.createdBy)} · Submitted {date(detail.statusHistory.find((entry) => entry.status === "SUBMITTED")?.changedAt ?? detail.createdAt)}</p><div className="detailbox"><small>ASSIGNED MANAGER</small><div>{managers.find((manager) => manager.id === detail.assignedManagerId)?.name ?? detail.assignedManagerId} · {managers.find((manager) => manager.id === detail.assignedManagerId)?.email ?? ""} · {departments.find((department) => department.id === detail.departmentId)?.name ?? "Department"}</div></div><div className="detailbox"><small>ASSIGNMENT HISTORY</small><ol className="history">{(detail.assignmentHistory ?? []).map((entry) => <li key={entry.id}><b>{entry.fromManagerId ? `${managers.find((manager) => manager.id === entry.fromManagerId)?.name ?? entry.fromManagerId} → ` : "Initially assigned → "}{managers.find((manager) => manager.id === entry.toManagerId)?.name ?? entry.toManagerId}</b><span>{date(entry.changedAt)} · {creatorName(entry.changedBy) !== entry.changedBy ? creatorName(entry.changedBy) : entry.changedBy}</span><em>{departments.find((department) => department.id === entry.toDepartmentId)?.name ?? entry.toDepartmentId}</em></li>)}</ol></div><div className="detailbox"><small>REQUEST DETAILS</small><div>Category: {detail.category ?? "General"} · Priority: {detail.priority ?? "NORMAL"}</div>{detail.assignedHandlerId && <div className="mt-2">Department Handler: {handlers.find((item) => item.id === detail.assignedHandlerId)?.name ?? detail.assignedHandlerId}</div>}{detail.expectedCompletionDate && <div className="mt-2">Expected completion: {detail.expectedCompletionDate}</div>}{detail.completionDetails && <div className="mt-2">Completion details: {detail.completionDetails}</div>}{detail.receiptConfirmedAt && <div className="mt-2">Receipt confirmed: {date(detail.receiptConfirmedAt)}</div>}</div><div className="detailbox"><small>DESCRIPTION</small><div>{detail.description}</div></div>{detail.rejectionReason && <div className="detailbox"><small>REVIEW NOTE</small><div>{detail.rejectionReason}</div></div>}<div className="detailmeta"><div><small>CREATED BY</small><b>{creatorName(detail.createdBy)}</b></div><div><small>LAST UPDATED</small><b>{date(detail.updatedAt)}</b></div></div><div className="detailbox"><small>REQUEST HISTORY</small><ol className="history">{detail.statusHistory.map((entry, index) => <li key={index}><b>{pretty(entry.status)}</b><span>{date(entry.changedAt)} · {creatorName(entry.changedBy) !== entry.changedBy ? creatorName(entry.changedBy) : managers.find((manager) => manager.id === entry.changedBy)?.name || entry.changedBy}</span>{entry.note && <em>{entry.note}</em>}</li>)}</ol></div><div className="detailbox"><small>ACTIVITY HISTORY</small><ol className="history">{detail.activityHistory.map((entry) => <li key={entry.id}><b>{entry.action.replaceAll("_", " ")}</b><span>{date(entry.timestamp)} · {creatorName(entry.actorId) !== entry.actorId ? creatorName(entry.actorId) : managers.find((manager) => manager.id === entry.actorId)?.name || entry.actorId}</span>{entry.details && <em>{entry.details}</em>}</li>)}</ol></div>{reviewer && detail.status === "APPROVED" && <div className="detailbox"><small>DEPARTMENT ROUTING</small>{detail.assignedHandlerId ? <div>Assigned to {handlers.find((item) => item.id === detail.assignedHandlerId)?.name ?? detail.assignedHandlerId}</div> : <div className="routehandler"><label>Forward to handler<select aria-label="Department Handler" value={selectedHandlerId} onChange={(event) => setSelectedHandlerId(event.target.value)}><option value="">Choose registered handler</option>{handlers.filter((handler) => handler.departmentId === detail.departmentId).map((handler) => <option key={handler.id} value={handler.id}>{handler.name} · {handler.email}</option>)}</select></label><button type="button" className="primary" disabled={busy || !selectedHandlerId} onClick={() => void routeToHandler(detail)}>Forward to department</button></div>}</div>}<div className="detailbox"><small>CONVERSATION</small>{detail.messages.length === 0 ? <p className="conversationempty">No messages yet.</p> : <div className="chatmessages">{detail.messages.map((message) => <article key={message.id} className={`chatmessage ${message.senderId === user.id ? "mine" : ""}`}><div className="chatmeta"><b>{creatorName(message.senderId) !== message.senderId ? creatorName(message.senderId) : managers.find((manager) => manager.id === message.senderId)?.name ?? message.senderId}</b><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time></div><p>{message.content}</p></article>)}</div>}{(["SUBMITTED", "UNDER_REVIEW", "REJECTED", "APPROVED", "PROCESSING", "ON_HOLD"].includes(detail.status)) && <>{messageComposerOpen && <form className="messageform" onSubmit={(event) => void sendMessage(event)}><label htmlFor="request-message">Your message<textarea id="request-message" minLength={1} maxLength={4000} required value={messageBody} onChange={(event) => setMessageBody(event.target.value)} placeholder="Ask a question or provide clarification..." /></label><div className="modalactions"><button type="button" className="secondary" onClick={() => setMessageComposerOpen(false)}>Cancel</button><button type="submit" className="primary" disabled={busy}><Send size={14} /> Send message</button></div></form>}{!messageComposerOpen && <button type="button" className="secondary small" onClick={() => setMessageComposerOpen(true)}><MessageCircle size={13} /> Reply / ask for clarification</button>}</>}</div><div className="modalactions detailactions">{act(detail, true)}<button type="button" className="secondary" onClick={() => setDetail(null)}>Close details</button></div></div></div>}
<style jsx>{`
.shell{min-height:100vh}.sidebar{width:244px;position:fixed;inset:0 auto 0 0;background:#fff;border-right:1px solid var(--line);display:flex;flex-direction:column;padding:24px 15px 12px;z-index:3}.brand{display:flex;align-items:center;gap:9px;padding:0 10px;font-size:17px;font-weight:700;letter-spacing:-.6px}.brandmark{width:29px;height:29px;border-radius:9px;background:#13845f;color:#fff;display:grid;place-items:center}.workspace{margin-top:35px;padding:0 8px}.tinylabel,.eyebrow{font-size:10px;letter-spacing:1px;font-weight:700;color:#8a9690}.team{display:flex;align-items:center;gap:9px;margin-top:12px;padding:10px 9px;border:1px solid var(--line);border-radius:9px}.team>div:nth-child(2){flex:1}.team b,.team small,.profilecopy b,.profilecopy small{display:block}.team b{font-size:12px}.team small{font-size:10px;color:var(--muted);margin-top:3px}.teamicon{width:29px;height:29px;border-radius:8px;background:#e9f3ed;color:#21835f;display:grid;place-items:center;font-weight:700}.navgroup{margin-top:30px}.navgroup .tinylabel{padding-left:11px;margin-bottom:9px}.navitem{width:100%;height:39px;border:0;border-radius:7px;display:flex;align-items:center;gap:11px;padding:0 11px;background:transparent;color:#69766f;text-align:left;font-size:13px;margin:2px 0}.navitem.active{color:#187353;background:#eaf4ee;font-weight:600}.navcount{margin-left:auto;font-size:10px;background:white;border:1px solid var(--line);border-radius:10px;padding:2px 7px;color:#607068}.sidebarbottom{margin-top:auto}.help{background:#f6f8f7;border-radius:10px;padding:13px;margin:10px 2px 15px}.helpicon{color:#168765}.help b{display:block;font-size:12px;margin:9px 0 4px}.help p{font-size:11px;color:var(--muted);line-height:1.5;margin:0}.help button{border:0;background:none;color:#168765;font-size:11px;font-weight:600;display:flex;align-items:center;gap:5px;padding:0}.profile{display:flex;align-items:center;gap:9px;border-top:1px solid var(--line);padding:13px 5px 3px}.avatar{width:32px;height:32px;border-radius:50%;background:#e6eee9;color:#27654d;display:grid;place-items:center;font-weight:700;font-size:11px}.profilecopy{flex:1}.profilecopy b{font-size:11px}.profilecopy small{font-size:10px;color:var(--muted);margin-top:3px}.profile>svg{color:#829087}.currentidentity{font-size:11px;font-weight:600;color:#39453f}.notificationbutton{position:relative}.notificationcount{position:absolute;right:-3px;top:-4px;min-width:14px;height:14px;border-radius:9px;background:#d15252;color:#fff;font-size:8px;display:grid;place-items:center;padding:0 3px}.notificationpanel{position:absolute;right:34px;top:55px;width:min(340px,calc(100vw - 30px));max-height:360px;overflow:auto;background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:0 12px 30px #18382c1a;z-index:7;padding:10px}.notificationhead{display:flex;align-items:center;justify-content:space-between;padding:3px 5px 8px;font-size:12px}.notificationpanel>p{padding:10px;font-size:11px;color:#7d8984}.notificationitem{width:100%;display:grid;gap:5px;text-align:left;padding:9px 7px;border:0;border-top:1px solid #f0f3f1;background:white;font-size:11px;color:#34413a}.notificationitem:hover{background:#f6f8f7}.notificationitem.read{color:#88938d}.notificationitem small{color:#9aa39e;font-size:9px}.fieldhint{display:block;margin-top:5px;color:#89958e;font-size:9px;font-weight:400}.modal label select{display:block;width:100%;margin-top:7px;border:1px solid #e3e9e5;border-radius:7px;padding:10px;font-size:11px;background:white}.conversationempty{margin-top:8px;color:#87938c;font-size:11px}.chatmessages{display:grid;gap:8px;margin-top:10px}.chatmessage{max-width:88%;justify-self:start;padding:9px 11px;border:1px solid #e7ece9;border-radius:10px;background:#fff}.chatmessage.mine{justify-self:end;background:#eaf4ee;border-color:#d9eadf}.chatmeta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:10px}.chatmeta time{color:#8c9891;font-size:9px}.chatmessage p{margin:6px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;line-height:1.5;color:#526057}.messageform{margin-top:12px}.messageform label{margin:8px 0}.messageform textarea{min-height:72px}.history{list-style:none;margin:0;padding:0;display:grid;gap:11px}.history li{display:grid;grid-template-columns:1fr auto;gap:3px 8px;font-size:11px}.history li b{color:#34413a}.history li span{color:#8a9690;font-size:10px}.history li em{grid-column:1/-1;color:#6d7a72;font-size:10px;font-style:normal}.mobilebackdrop{display:none}.main{margin-left:244px}.topbar{height:61px;background:#fff;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:0 38px}.crumb{font-size:12px;color:#86918b}.crumb span{padding:0 8px;color:#c5ccc8}.crumb b{color:#34413b;font-weight:600}.topright{display:flex;align-items:center;gap:17px}.live{display:flex;align-items:center;gap:6px;font-size:10px;color:#65736b}.live i,.eyedot,.refreshdot{width:6px;height:6px;border-radius:50%;background:#39a879}.divider{height:21px;width:1px;background:var(--line)}.iconbtn{display:inline-grid;place-items:center;border:0;background:transparent;color:#77837c;width:30px;height:30px;border-radius:7px}.iconbtn:hover{background:#f2f5f3}.userselect{display:flex;align-items:center;gap:7px;border-left:1px solid var(--line);padding-left:13px}.userselect select{appearance:none;border:0;background:transparent;font-size:11px;font-weight:600;color:#39453f;outline:none;max-width:160px}.smallavatar{width:27px;height:27px}.content{max-width:1250px;margin:auto;padding:36px 38px 20px}.heading{display:flex;align-items:flex-end;justify-content:space-between}.eyebrow{display:flex;align-items:center;gap:7px}.eyedot{width:5px;height:5px}.heading h1{font-size:26px;letter-spacing:-.9px;margin:11px 0 6px}.wave{font-size:19px;color:#168765}.heading p,.sectionbar p{margin:0;color:#7e8983;font-size:12px}.primary,.secondary{display:inline-flex;justify-content:center;align-items:center;gap:7px;border-radius:7px;font-weight:600;font-size:12px;padding:10px 13px}.primary{border:1px solid #137b58;background:#168765;color:white;box-shadow:0 1px 2px #153a2a15}.primary:hover{background:#116e50}.primary:disabled,.secondary:disabled{opacity:.55;cursor:wait}.secondary{border:1px solid #e3e9e5;background:white;color:#55635b}.secondary:hover{background:#f6f8f7}.create{margin-bottom:2px}.statgrid{display:grid;grid-template-columns:repeat(6,1fr);gap:12px;margin-top:27px}.stat{padding:17px 18px;min-height:134px;text-align:left;color:inherit;cursor:pointer;transition:box-shadow .15s,border-color .15s,transform .15s}.stat:hover{border-color:#d3e5da;box-shadow:0 5px 16px #18382c0b;transform:translateY(-1px)}.stat:focus-visible,.requestopen:focus-visible,.searchicon:focus-visible,.filtericon:focus-visible,.chevronbutton:focus-visible,.statusfilter:focus-visible{outline:2px solid #168765;outline-offset:2px}.statgrid:has(.stat:nth-child(3):last-child){grid-template-columns:repeat(3,minmax(0,1fr))}.sticon{height:29px;width:29px;border-radius:8px;display:grid;place-items:center;margin-bottom:12px}.sticon :global(svg){width:15px;height:15px}.sticon.green{color:#17835f;background:#eaf5ef}.sticon.gray{color:#7b8780;background:#f0f3f1}.sticon.blue{color:#536fc6;background:#eef0fb}.sticon.amber{color:#aa811f;background:#fbf5e6}.sticon.red{color:#cf5c5c;background:#fbefef}.statname{display:block;font-size:11px;color:#718078}.statvalue{display:block;font-size:24px;font-weight:650;letter-spacing:-.6px;margin-top:2px}.statdelta{display:block;font-size:10px;color:#9aa39e;margin-top:3px}.sectionbar{display:flex;justify-content:space-between;align-items:center;margin:31px 0 13px}.sectionbar h2{font-size:15px;margin:0 0 5px;letter-spacing:-.2px}.queuebadge{font-size:10px;color:#a17a24;border:1px solid #eee5ca;background:#fffaf0;border-radius:99px;padding:7px 10px;display:flex;align-items:center;gap:6px}.queuebadge .dot{background:#d5a738}.tablepanel{overflow:hidden}.tabletools{height:62px;padding:0 17px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line)}.search{height:34px;border:1px solid #e6ebe8;border-radius:7px;display:flex;align-items:center;gap:8px;padding:0 9px;color:#9ba59f;width:260px}.searchicon,.filtericon,.chevronbutton{display:grid;place-items:center;border:0;background:transparent;color:inherit;padding:0;cursor:pointer}.searchicon{width:18px;height:24px;flex:none}.filtericon,.chevronbutton{width:18px;height:26px;flex:none}.search input{border:0;outline:0;flex:1;min-width:0;font-size:11px;color:#3d4943}.search input::placeholder{color:#a4ada8}.search kbd{font-size:9px;border:1px solid #e4e9e6;border-radius:4px;padding:2px 4px;color:#929c96;background:#fafbfa}.filters{display:flex;gap:8px}.selectwrap{display:flex;align-items:center;gap:6px;border:1px solid #e5eae7;border-radius:7px;padding:0 9px;color:#87938c}.selectwrap select{appearance:none;border:0;background:transparent;outline:0;color:#59665f;font-size:10px;padding:9px 0}.filterbtn{font-size:10px;padding:8px 10px}.tablewrap{overflow-x:auto}table{width:100%;border-collapse:collapse;text-align:left;white-space:nowrap}thead{background:#fbfcfb}th{height:39px;padding:0 16px;color:#87938c;font-size:9px;letter-spacing:.6px;font-weight:600;border-bottom:1px solid var(--line)}td{height:65px;padding:0 16px;border-bottom:1px solid #f0f3f1;font-size:11px;color:#536159}tbody tr:last-child td{border-bottom:0}tbody tr:hover{background:#fcfdfc}.rowclick{cursor:pointer}.requestopen{display:block;width:100%;border:0;background:transparent;padding:0;text-align:left;color:inherit}.requestcell{display:flex;align-items:center;gap:10px;min-width:240px}.statusfilter{border:0;cursor:pointer}.statusfilter:hover{filter:brightness(.97)}.fileicon{width:31px;height:31px;border-radius:8px;display:grid;place-items:center;color:#51826a;background:#eff5f1}.requestcell b{display:block;font-size:11px;color:#34413a;font-weight:600}.requestcell small{display:block;color:#959f99;font-size:9px;margin-top:5px;max-width:280px;overflow:hidden;text-overflow:ellipsis}.requestcell small span{padding:0 3px}.tag{font-size:10px}.tag .dot{width:5px;height:5px}.datecell{font-size:10px;color:#7b8780}.submitter{display:flex;align-items:center;gap:7px;font-size:10px}.assignedmanagerdetail{display:block;margin-top:3px;color:#98a29c;font-size:9px}.mini{width:23px;height:23px;font-size:8px}.rowactions{display:flex;align-items:center;gap:4px;justify-content:flex-end}.small{padding:7px 9px;font-size:10px}.rowactions .iconbtn{width:25px;height:25px}.viewbtn{opacity:0}.rowclick:hover .viewbtn{opacity:1}.tablefoot{height:42px;border-top:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;padding:0 17px;font-size:9px;color:#98a29c}.tablefoot b{color:#637067}.refreshdot{display:inline-block;margin-left:5px;width:5px;height:5px}.empty{height:190px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;color:#96a19a;font-size:10px}.empty b{font-size:12px;color:#425047}.emptyicon{height:37px;width:37px;display:grid;place-items:center;border-radius:10px;background:#f1f5f2;color:#75917f;margin-bottom:3px}.empty .primary{margin-top:5px}footer{padding:19px 0 6px;color:#9aa39e;font-size:9px}footer span{padding:0 5px}.toast{position:fixed;right:25px;bottom:23px;background:#fff;border:1px solid var(--line);box-shadow:0 8px 26px #18382c15;border-radius:10px;padding:12px 13px;display:flex;align-items:center;gap:9px;z-index:9;font-size:12px;max-width:min(420px,calc(100vw - 30px));animation:fade .2s}.toastcheck{width:22px;height:22px;border-radius:50%;background:#e8f4ee;color:#168765;display:grid;place-items:center}.toast.error .toastcheck{background:#fbeeee;color:#d15252}.formerror{font-size:11px;color:#bf3f3f;margin-top:-6px}.toast button{border:0;background:none;color:#859189;margin-left:6px}.overlay{position:fixed;inset:0;background:#18241e55;backdrop-filter:blur(2px);display:grid;place-items:center;z-index:8;padding:18px;animation:fade .15s}.modal{background:white;border:1px solid #e5ebe7;border-radius:14px;padding:22px;width:min(470px,100%);box-shadow:0 20px 60px #172b201c}.modalhead{display:flex;align-items:center;justify-content:space-between}.modalicon{width:35px;height:35px;border-radius:10px;background:#eaf5ef;color:#168765;display:grid;place-items:center}.modal h2{font-size:19px;letter-spacing:-.5px;margin:15px 0 5px}.modal>p{font-size:11px;color:#7e8983;margin:0 0 20px}.modal label{display:block;font-size:10px;font-weight:600;color:#4f5b54;margin:14px 0}.modal label input,.modal textarea{display:block;width:100%;margin-top:7px;border:1px solid #e3e9e5;border-radius:7px;padding:10px;font-size:11px;outline:0;resize:vertical}.modal label input:focus,.modal textarea:focus{border-color:#7db59b;box-shadow:0 0 0 3px #16876514}.modalnote{display:flex;align-items:center;gap:8px;background:#f5f8f6;border-radius:7px;padding:10px;color:#728078;font-size:10px;line-height:1.45}.modalnote svg{flex:none;color:#68917a}.modalactions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}.detailactions:has(.review-actions){display:block}.review-actions{display:grid;gap:9px;width:100%;margin-right:auto}.review-actions-hint{margin:0;color:#748078;font-size:11px}.review-action-buttons{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.reviewaction{min-height:43px;display:flex;align-items:center;justify-content:center;gap:8px;padding:10px 12px;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer}.reviewaction:disabled{opacity:.55;cursor:wait}.reviewaction:focus-visible{outline:2px solid #168765;outline-offset:2px}.reviewaction.approve{border:1px solid #168765;background:#168765;color:#fff}.reviewaction.reject{border:1px solid #f0c7c7;background:#fff5f5;color:#b43e3e}.reviewaction.message{border:1px solid #cbd8f1;background:#f4f7ff;color:#405fa5}.reviewaction.review-start{border:1px solid #e4d9bb;background:#fffbef;color:#805f12}.routehandler{display:flex;align-items:end;gap:8px;flex-wrap:wrap}.routehandler label,.routehandler-inline{display:flex;align-items:center;gap:8px}.routehandler select,.routehandler-inline select{border:1px solid #e3e9e5;border-radius:7px;background:white;padding:8px;font-size:11px}.routehandler-inline{flex-wrap:wrap}@media(max-width:520px){.review-action-buttons{grid-template-columns:1fr}}.detailmodal{width:min(510px,100%);max-height:calc(100vh - 36px);overflow-y:auto}.detailmodal .modalhead{margin-bottom:16px}.detailmodal h2{margin-top:14px}.detailbox{background:#f7f9f8;border:1px solid #edf0ee;border-radius:8px;padding:13px;margin-top:17px}.detailbox small,.detailmeta small{display:block;font-size:9px;letter-spacing:.6px;color:#929d96;margin-bottom:8px}.detailbox div{font-size:12px;line-height:1.6;color:#526057}.detailmeta{display:grid;grid-template-columns:1fr 1fr;margin-top:16px}.detailmeta b{font-size:11px;font-weight:600}.mobileclose,.menubtn{display:none}
@media(max-width:1050px){.content{padding:31px 24px 20px}.topbar{padding:0 24px}.sidebar{width:220px}.main{margin-left:220px}.stat{padding:15px}.requestcell{min-width:210px}}
@media(max-width:760px){.sidebar{transform:translateX(-100%);transition:transform .2s;width:250px;box-shadow:none}.sidebar.open{transform:translateX(0);box-shadow:10px 0 40px #13281b25}.mobilebackdrop{display:block;position:fixed;inset:0;background:#17211e66;border:0;z-index:2}.mobileclose,.menubtn{display:grid;place-items:center;border:0;background:none;color:#637168}.brand{width:100%}.mobileclose{margin-left:auto}.main{margin-left:0}.topbar{height:56px;padding:0 16px}.menubtn{margin-right:10px}.crumb{margin-right:auto}.topright{gap:9px}.live,.divider,.topright>.iconbtn{display:none}.userselect{padding-left:8px}.userselect select{max-width:110px;font-size:10px}.content{padding:27px 16px 18px}.heading{align-items:flex-start;gap:10px}.heading h1{font-size:22px}.heading p{font-size:11px;max-width:280px;line-height:1.5}.create{font-size:0;padding:9px;margin-top:17px}.create svg{width:17px;height:17px}.statgrid,.statgrid:has(.stat:nth-child(3):last-child){grid-template-columns:repeat(2,1fr);gap:9px;margin-top:20px}.stat{min-height:120px;padding:13px}.sectionbar{margin-top:25px}.tabletools{height:auto;padding:11px;align-items:stretch;gap:8px;flex-direction:column}.search{width:100%}.filters{justify-content:space-between}.tablewrap{overflow-x:auto}table{min-width:650px}th,td{padding:0 12px}.tablefoot{padding:0 11px}.heading .eyebrow{font-size:9px}footer{line-height:1.6}.toast{right:12px;bottom:12px}.modal{padding:18px}}
@media(max-width:400px){.crumb{font-size:10px}.smallavatar{display:none}}
`}</style></div>}
