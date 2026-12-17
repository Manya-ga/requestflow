import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DashboardClient from "./DashboardClient";
import AdminDashboardClient from "./AdminDashboardClient";
import HandlerDashboardClient from "./HandlerDashboardClient";
import { getSessionById, SESSION_COOKIE_NAME } from "@/lib/auth";
export default async function DashboardPage() {
  const cookieStore = await cookies();
  const session = getSessionById(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (!session) redirect("/login");
  const initialSession = { user: session.user, csrfToken: session.csrfToken };
  return session.user.role === "ADMIN" ? <AdminDashboardClient initialSession={initialSession} /> : session.user.role === "DEPARTMENT_HANDLER" ? <HandlerDashboardClient initialSession={initialSession} /> : <DashboardClient initialSession={initialSession} />;
}
