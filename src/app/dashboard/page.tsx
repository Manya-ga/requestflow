import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DashboardClient from "./DashboardClient";
import AdminDashboardClient from "./AdminDashboardClient";
import HandlerDashboardClient from "./HandlerDashboardClient";
import { getSessionById, SESSION_COOKIE_NAME } from "@/lib/auth";
export default async function DashboardPage() {
  const cookieStore = await cookies();
  let session;
  try { session = await getSessionById(cookieStore.get(SESSION_COOKIE_NAME)?.value); }
  catch { return <main className="grid min-h-screen place-items-center bg-[#f6f8f7] p-6 text-center"><section role="alert" className="max-w-lg rounded-xl border border-[#e9eeeb] bg-white p-8"><h1 className="text-lg font-semibold">Session service unavailable</h1><p className="mt-2 text-sm text-[#718078]">RequestFlow could not reach its session database. Check the Vercel database configuration and try again.</p><a href="/login" className="mt-4 inline-block text-sm font-semibold text-[#168765]">Return to sign in</a></section></main>; }
  if (!session) redirect("/login");
  const initialSession = { user: session.user, csrfToken: session.csrfToken };
  return session.user.role === "ADMIN" ? <AdminDashboardClient initialSession={initialSession} /> : session.user.role === "DEPARTMENT_HANDLER" ? <HandlerDashboardClient initialSession={initialSession} /> : <DashboardClient initialSession={initialSession} />;
}
