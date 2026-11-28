import { randomBytes } from "node:crypto";
import type { OrgRole } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import { organizationAccessWhere, requireOrgMembership } from "../authz";
import { getPlanEntitlements } from "../config";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../errors";
import { recordAuditLog } from "./audit-service";

function personalSlugFor(userId: string): string {
  return `personal-${userId.toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`.slice(0, 80);
}

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 52);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "org"}-${suffix}`.slice(0, 64);
}

export async function ensurePersonalOrganization(userId: string, name?: string | null, email?: string | null) {
  const slug = personalSlugFor(userId);
  const existing = await prisma.organization.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, plan: true, isPersonal: true },
  });
  if (existing) {
    await prisma.membership.upsert({
      where: { organizationId_userId: { organizationId: existing.id, userId } },
      create: { organizationId: existing.id, userId, role: "owner" },
      update: {},
    });
    return existing;
  }

  const label = name?.trim() || email?.split("@")[0] || "Personal";
  const orgName = `${label} Workspace`.slice(0, 120);
  try {
    return await prisma.organization.create({
      data: {
        slug,
        name: orgName,
        isPersonal: true,
        plan: "free",
        memberships: { create: { userId, role: "owner" } },
      },
      select: { id: true, slug: true, name: true, plan: true, isPersonal: true },
    });
  } catch {
    return await prisma.organization.findUniqueOrThrow({
      where: { slug },
      select: { id: true, slug: true, name: true, plan: true, isPersonal: true },
    });
  }
}

export async function listOrganizations(userId: string) {
  return prisma.organization.findMany({
    where: organizationAccessWhere(userId, "viewer"),
    orderBy: [{ isPersonal: "desc" }, { createdAt: "asc" }],
    select: {
      id: true,
      slug: true,
      name: true,
      plan: true,
      isPersonal: true,
      createdAt: true,
      updatedAt: true,
      memberships: {
        where: { userId },
        select: { role: true },
      },
      _count: {
        select: { workspaces: true, memberships: true },
      },
    },
  });
}

export async function createOrganization(userId: string, input: { name: string; slug?: string }, ipAddress?: string) {
  const slug = input.slug ?? slugifyName(input.name);
  const existing = await prisma.organization.findUnique({ where: { slug }, select: { id: true } });
  if (existing) throw new ConflictError("An organization with this slug already exists.");

  const organization = await prisma.organization.create({
    data: {
      name: input.name,
      slug,
      plan: "free",
      isPersonal: false,
      memberships: { create: { userId, role: "owner" } },
    },
    select: {
      id: true,
      slug: true,
      name: true,
      plan: true,
      isPersonal: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  await recordAuditLog({
    organizationId: organization.id,
    actorUserId: userId,
    action: "organization.created",
    targetType: "organization",
    targetId: organization.id,
    metadata: { name: organization.name, slug: organization.slug },
    ipAddress,
  });

  return organization;
}

export async function getOrganizationDetail(userId: string, organizationId: string) {
  const membership = await requireOrgMembership(organizationId, userId, "viewer");
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      slug: true,
      name: true,
      plan: true,
      isPersonal: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { workspaces: true, memberships: true, apiTokens: true } },
    },
  });
  if (!organization) throw new NotFoundError("Organization not found.");
  return { ...organization, role: membership.role, entitlements: getPlanEntitlements(organization.plan) };
}

export async function updateOrganization(
  userId: string,
  organizationId: string,
  input: { name?: string; slug?: string },
  ipAddress?: string,
) {
  await requireOrgMembership(organizationId, userId, "admin");
  if (input.slug) {
    const conflict = await prisma.organization.findFirst({
      where: { slug: input.slug, NOT: { id: organizationId } },
      select: { id: true },
    });
    if (conflict) throw new ConflictError("An organization with this slug already exists.");
  }

  const updated = await prisma.organization.update({
    where: { id: organizationId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
    },
    select: { id: true, slug: true, name: true, plan: true, isPersonal: true, createdAt: true, updatedAt: true },
  });

  await recordAuditLog({
    organizationId,
    actorUserId: userId,
    action: "organization.updated",
    targetType: "organization",
    targetId: organizationId,
    metadata: input,
    ipAddress,
  });
  return updated;
}

export async function deleteOrganization(userId: string, organizationId: string, ipAddress?: string) {
  await requireOrgMembership(organizationId, userId, "owner");
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, isPersonal: true },
  });
  if (!org) throw new NotFoundError("Organization not found.");
  if (org.isPersonal) throw new BadRequestError("Your personal organization cannot be deleted directly.");

  await prisma.$transaction(async (tx) => {
    await tx.workspace.deleteMany({ where: { organizationId } });
    await tx.organization.delete({ where: { id: organizationId } });
  });

  await recordAuditLog({
    actorUserId: userId,
    action: "organization.deleted",
    targetType: "organization",
    targetId: organizationId,
    ipAddress,
  });
}

export async function listOrganizationMembers(userId: string, organizationId: string) {
  await requireOrgMembership(organizationId, userId, "viewer");
  return prisma.membership.findMany({
    where: { organizationId },
    orderBy: [{ role: "desc" }, { createdAt: "asc" }],
    select: {
      organizationId: true,
      userId: true,
      role: true,
      createdAt: true,
      user: { select: { id: true, name: true, email: true, image: true } },
    },
  });
}

export async function upsertOrganizationMember(
  actorUserId: string,
  organizationId: string,
  input: { email: string; role: OrgRole },
  ipAddress?: string,
) {
  const actorMembership = await requireOrgMembership(organizationId, actorUserId, "admin");
  if (input.role === "owner" && actorMembership.role !== "owner") {
    throw new ForbiddenError("Only an organization owner can assign the owner role.");
  }

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, plan: true, isPersonal: true, _count: { select: { memberships: true } } },
  });
  if (!org) throw new NotFoundError("Organization not found.");
  if (org.isPersonal) throw new BadRequestError("Create a team organization to invite members.");

  const targetUser = await prisma.user.findUnique({
    where: { email: input.email },
    select: { id: true, name: true, email: true, image: true },
  });
  if (!targetUser) throw new NotFoundError("No user account exists for that email address yet.");

  const existing = await prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId: targetUser.id } },
    select: { role: true },
  });

  if (!existing) {
    const limits = getPlanEntitlements(org.plan);
    if (org._count.memberships >= limits.maxMembers) {
      throw new ForbiddenError(`Your ${org.plan} plan allows up to ${limits.maxMembers} organization members.`);
    }
  } else if (existing.role === "owner" && actorMembership.role !== "owner") {
    throw new ForbiddenError("Only an organization owner can change another owner's role.");
  }

  const membership = await prisma.membership.upsert({
    where: { organizationId_userId: { organizationId, userId: targetUser.id } },
    create: { organizationId, userId: targetUser.id, role: input.role },
    update: { role: input.role },
    select: {
      organizationId: true,
      userId: true,
      role: true,
      createdAt: true,
      user: { select: { id: true, name: true, email: true, image: true } },
    },
  });

  await recordAuditLog({
    organizationId,
    actorUserId,
    action: existing ? "member.role_updated" : "member.added",
    targetType: "user",
    targetId: targetUser.id,
    metadata: { role: input.role },
    ipAddress,
  });

  return membership;
}

export async function removeOrganizationMember(
  actorUserId: string,
  organizationId: string,
  targetUserId: string,
  ipAddress?: string,
) {
  const actorMembership = await requireOrgMembership(organizationId, actorUserId, actorUserId === targetUserId ? "viewer" : "admin");
  const targetMembership = await prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId: targetUserId } },
    select: { role: true },
  });
  if (!targetMembership) throw new NotFoundError("Member not found.");
  if (targetMembership.role === "owner" && actorMembership.role !== "owner") {
    throw new ForbiddenError("Only an owner can remove an organization owner.");
  }
  if (targetMembership.role === "owner") {
    const ownerCount = await prisma.membership.count({ where: { organizationId, role: "owner" } });
    if (ownerCount <= 1) throw new ConflictError("Organizations must retain at least one owner.");
  }

  await prisma.membership.delete({ where: { organizationId_userId: { organizationId, userId: targetUserId } } });
  await recordAuditLog({
    organizationId,
    actorUserId,
    action: "member.removed",
    targetType: "user",
    targetId: targetUserId,
    ipAddress,
  });
}
