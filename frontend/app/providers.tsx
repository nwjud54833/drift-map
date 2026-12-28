"use client";

import { usePathname } from "next/navigation";
import { SessionProvider } from "next-auth/react";

export function Providers({ children }: { children: React.ReactNode }) {
  const workbench = usePathname() === "/workbench";
  return (
    <SessionProvider refetchInterval={workbench ? 300 : 0} refetchWhenOffline={false}>
      {children}
    </SessionProvider>
  );
}
