"use client";

import { useState } from "react";
import { ChevronDown, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { Avatar } from "@/components/ui/avatar";
import { Menu, MenuHeader, MenuItem, MenuSeparator } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { browserPreferenceStorage, writeWorkbenchMode } from "@/lib/workbench/preferences";

interface AccountUser {
  name?: string | null;
  email?: string | null;
  image?: string | null;
}

/**
 * Account menu. Signed out it becomes a sign-in action (cloud mode only — the
 * caller decides when to render it). The trigger shows an
 * avatar with an initials fallback, so it never depends on a remote image.
 */
export function AccountMenu({ user }: { user: AccountUser | null }) {
  const [signingOut, setSigningOut] = useState(false);

  if (!user) {
    return (
      <div className="auth-google-action auth-google-action-compact">
        <Link href="/signin" className="auth-google-button" onClick={() => writeWorkbenchMode(browserPreferenceStorage(), "cloud")}>Sign in</Link>
      </div>
    );
  }

  if (signingOut) {
    return (
      <span className="ca-auth-loading ui-spinner-inline" role="status" aria-live="polite">
        <Spinner variant="flow" size={11} />
        <span>Signing out…</span>
      </span>
    );
  }

  const label = user.name ?? user.email ?? "Account";

  return (
    <Menu
      label={`Account menu for ${label}`}
      triggerClassName="dm-account-trigger"
      trigger={() => (
        <>
          <Avatar name={user.name} email={user.email} image={user.image} size={24} />
          <ChevronDown size={14} aria-hidden="true" />
        </>
      )}
    >
      {({ close }) => (
        <>
          <MenuHeader name={user.name ?? "Signed in"} meta={user.email ?? undefined} />
          <MenuItem onSelect={() => { close(); void signOut({ redirectTo: "/signin" }); setSigningOut(true); }} danger>
            <LogOut size={14} aria-hidden="true" /> Sign out
          </MenuItem>
          <MenuSeparator />
          <div className="dm-account-note">
            <UserRound size={13} aria-hidden="true" />
            Cloud workspaces are saved to your account. Local data is not synced automatically; sharing a review link can include it in the URL.
          </div>
        </>
      )}
    </Menu>
  );
}

/**
 * Session placeholder that reserves the account control's exact height, so
 * resolving the session does not move the rest of the top bar.
 */
export function AccountMenuSkeleton() {
  return (
    <span className="dm-account-skeleton" role="status" aria-label="Checking sign-in status">
      <Skeleton width={58} height={24} radius="999px" />
    </span>
  );
}
