import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import LoginForm from "./LoginForm";
import { getSessionById, SESSION_COOKIE_NAME } from "@/lib/auth";

export default async function LoginPage() {
  const cookieStore = await cookies();
  const session = getSessionById(cookieStore.get(SESSION_COOKIE_NAME)?.value);
  if (session) redirect("/dashboard");
  return <LoginForm />;
}
