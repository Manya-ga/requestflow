import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import SignupForm from "./SignupForm";
import { getSessionById, SESSION_COOKIE_NAME } from "@/lib/auth";

export default async function SignupPage() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (sessionId) {
    try {
      if (await getSessionById(sessionId)) redirect("/dashboard");
    } catch {}
  }
  return <SignupForm />;
}
