import { prisma } from "@/lib/db/prisma";
import { NotFoundError } from "../errors";
import { deleteOffloadedSnapshotBlob } from "../storage";
import { recordAuditLog } from "./audit-service";

export async function saveUserOnboardingProfile(
  userId: string,
  input: {
    companySize: "solo" | "2-10" | "11-50" | "51-200" | "201-1000" | "1000+";
    primaryApiType: "rest" | "graphql" | "grpc" | "event-driven" | "other";
    cicdTool: "github-actions" | "gitlab-ci" | "circleci" | "jenkins" | "azure-devops" | "other";
  },
) {
  await prisma.$transaction([
    prisma.userProfile.upsert({
      where: { userId },
      create: { userId, ...input },
      update: input,
      select: { userId: true },
    }),
    prisma.user.update({
      where: { id: userId },
      data: { surveyCompleted: true },
      select: { id: true },
    }),
  ]);
}

export async function getUserAccountSummary(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      surveyCompleted: true,
      profile: {
        select: { companySize: true, primaryApiType: true, cicdTool: true, updatedAt: true },
      },
      memberships: {
        select: {
          role: true,
          organization: { select: { id: true, name: true, slug: true, plan: true, isPersonal: true } },
        },
      },
      _count: { select: { workspaces: true, createdTokens: true } },
    },
  });
  if (!user) throw new NotFoundError("Account not found.");
  return user;
}

export async function deleteUserAccount(userId: string, ipAddress?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!user) throw new NotFoundError("Account not found.");

  const offloadedSnapshots = await prisma.contractSnapshot.findMany({
    where: {
      storageKey: { not: null },
      workspace: { userId },
    },
    select: { storageKey: true },
  });
  const storageKeys = offloadedSnapshots.map((s) => s.storageKey).filter((k): k is string => Boolean(k));

  await prisma.$transaction(async (tx) => {
    const personalOrgs = await tx.organization.findMany({
      where: {
        isPersonal: true,
        memberships: { some: { userId } },
      },
      select: { id: true },
    });
    const personalOrgIds = personalOrgs.map((org) => org.id);

    await tx.workspace.deleteMany({ where: { userId } });
    if (personalOrgIds.length) {
      await tx.organization.deleteMany({ where: { id: { in: personalOrgIds } } });
    }
    await tx.user.delete({ where: { id: userId } });
  });

  await Promise.all(storageKeys.map((key) => deleteOffloadedSnapshotBlob(key)));
  await recordAuditLog({
    action: "user.account_deleted",
    targetType: "user",
    targetId: userId,
    ipAddress,
  });
}
