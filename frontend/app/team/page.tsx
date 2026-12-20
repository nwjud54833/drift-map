import { auth } from "@/auth";
import { redirect } from "next/navigation";
import Team from "./team";
export default async function TeamPage() {
  if (!(await auth())?.user?.id) redirect("/signin");
  return (
    <main className="mx-auto max-w-5xl p-5">
      <h1 className="text-2xl font-semibold">Workspace reviews</h1>
      <Team />
    </main>
  );
}
