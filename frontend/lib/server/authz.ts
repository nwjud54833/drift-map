import type { OrgRole } from "@/generated/prisma/client";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "./errors";

export const ORG_ROLE_RANK: Record<OrgRole, number> = {
  viewer: 1,
  maintainer: 2,
  admin: 3,
  owner: 4,
};

export function rolesAtLeast(minRole: OrgRole): OrgRole[] {
  const threshold = ORG_ROLE_RANK[minRole];
  return (Object.keys(ORG_ROLE_RANK) as OrgRole[]).filter((role) => ORG_ROLE_RANK[role] >= threshold);
}

export function workspaceAccessWhere(userId: string, minRole: OrgRole = "viewer") {
  return {
    OR: [
      { organizationId: null, userId },
      { organization: { memberships: { some: { userId, role: { in: rolesAtLeast(minRole) } } } } },
    ],
  };
}

export function organizationAccessWhere(userId: string, minRole: OrgRole = "viewer") {
  return {
    memberships: {
      some: {
        userId,
        role: { in: rolesAtLeast(minRole) },
      },
    },
  };
}

export async function resolveSessionUser(): Promise<{ userId: string; email: string | null }> {
  let session;
  try {
    session = await auth();
  } catch {
    throw new Error("Unable to verify your session.");
  }
  const userId = session?.user?.id;
  if (!userId) throw new UnauthorizedError("Sign in is required.");
  return { userId, email: session?.user?.email?.trim().toLowerCase() ?? null };
}

export async function requireOrgMembership(organizationId: string, userId: string, minRole: OrgRole = "viewer") {
  const membership = await prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { organizationId: true, userId: true, role: true },
  });
  if (!membership) throw new NotFoundError("Organization not found.");
  if (ORG_ROLE_RANK[membership.role] < ORG_ROLE_RANK[minRole]) {
    throw new ForbiddenError("Your organization role does not permit this action.");
  }
  return membership;
}

export async function requireWorkspaceAccess(workspaceId: string, userId: string, minRole: OrgRole = "viewer") {
  const workspace = await prisma.workspace.findFirst({
    where: { id: workspaceId, ...workspaceAccessWhere(userId, minRole) },
    select: {
      id: true,
      userId: true,
      organizationId: true,
      name: true,
      direction: true,
      defaultBranch: true,
      retentionDays: true,
      archivedAt: true,
      baselineSnapshotId: true,
      candidateSnapshotId: true,
    },
  });
  if (!workspace) throw new NotFoundError("Workspace not found.");
  return workspace;
}
