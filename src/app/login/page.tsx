import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import LoginForm from "./LoginForm";
import { getSessionById, SESSION_COOKIE_NAME } from "@/lib/auth";

export default async function LoginPage() {
  const cookieStore = await cookies();
  let session = null;
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (sessionId) {
    try { session = await getSessionById(sessionId); }
    catch { /* Keep the login page available; the API returns a safe 503 until storage recovers. */ }
  }
  if (session) redirect("/dashboard");
  return <LoginForm />;
}
