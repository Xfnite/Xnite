"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getAuthedUser } from "@/lib/authGuard";
import { getNormalizedRole, isStaff } from "@/config/permissions";
import { getRecruiterEmails, recruitsOfWhere } from "@/lib/recruits";
import { redis, isRedisReady } from "@/lib/redis";
import { toUserFacingError } from "@/lib/userFacingError";
import {
  PROFILE_CHANGE_STATUSES,
  buildUserUpdateFromProfileChange,
  canReviewProfileChange,
  getProfileChangeType,
  hasFacebookChange,
  hasNameChange,
  isOwnRecruitOf,
  type ProfileChangeStatus,
  type ProfileChangeType,
} from "@/lib/profileChangeRequests";

const MAX_PAGE_SIZE = 100;
const MAX_REASON_LENGTH = 500;

export interface ProfileChangeRequestItem {
  id: string;
  userEmail: string;
  currentName: string;
  currentFirstName: string | null;
  currentLastName: string | null;
  currentFacebook: string | null;
  gingerUsername: string | null;
  userRole: string;
  userStatus: string;
  recruiterLabel: string;
  requestedFirstName: string | null;
  requestedLastName: string | null;
  requestedFacebook: string | null;
  requestType: ProfileChangeType;
  status: string;
  rejectionReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileChangeCounts {
  pending: number;
  approved: number;
  rejected: number;
}

async function getActiveStaff() {
  const authed = await getAuthedUser();
  if (!authed) return null;

  const staff = await prisma.user.findUnique({
    where: { email: authed.email },
    select: {
      email: true,
      role: true,
      status: true,
    },
  });

  if (!staff || staff.status !== "Active" || !isStaff(staff.role ?? undefined)) {
    return null;
  }

  return {
    email: staff.email,
    role: getNormalizedRole(staff.role ?? undefined),
  };
}

function hasNameChangeWhere(): Prisma.ProfileChangeRequestWhereInput {
  return {
    OR: [
      { AND: [{ requestedFirstName: { not: null } }, { requestedFirstName: { not: "" } }] },
      { AND: [{ requestedLastName: { not: null } }, { requestedLastName: { not: "" } }] },
    ],
  };
}

function hasFacebookChangeWhere(): Prisma.ProfileChangeRequestWhereInput {
  return {
    AND: [{ requestedFacebook: { not: null } }, { requestedFacebook: { not: "" } }],
  };
}

function typeFilterWhere(types: ProfileChangeType[]): Prisma.ProfileChangeRequestWhereInput | null {
  const valid = types.filter((t): t is ProfileChangeType => t === "name" || t === "facebook" || t === "both");
  if (valid.length === 0 || valid.length === 3) return null;

  const clauses: Prisma.ProfileChangeRequestWhereInput[] = [];
  if (valid.includes("name")) {
    clauses.push({ AND: [hasNameChangeWhere(), { NOT: hasFacebookChangeWhere() }] });
  }
  if (valid.includes("facebook")) {
    clauses.push({ AND: [hasFacebookChangeWhere(), { NOT: hasNameChangeWhere() }] });
  }
  if (valid.includes("both")) {
    clauses.push({ AND: [hasNameChangeWhere(), hasFacebookChangeWhere()] });
  }

  return clauses.length === 1 ? clauses[0] : { OR: clauses };
}

export async function getProfileChangeRequestsAction(params?: {
  page?: number;
  limit?: number;
  searchQuery?: string;
  statuses?: string[];
  types?: string[];
}): Promise<
  | {
      success: true;
      data: ProfileChangeRequestItem[];
      total: number;
      counts: ProfileChangeCounts;
      isAdmin: boolean;
    }
  | { success: false; error: string }
> {
  try {
    const staff = await getActiveStaff();
    if (!staff) {
      return { success: false, error: "Not authorized" };
    }

    const isAdmin = staff.role === "admin";
    const page = Math.max(1, Math.floor(Number(params?.page) || 1));
    const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(params?.limit) || 25)));
    const skip = (page - 1) * limit;

    // Base scope: admins see all requests; other staff see only name-change requests from their own recruits.
    const scopeAnd: Prisma.ProfileChangeRequestWhereInput[] = [];
    if (!isAdmin) {
      const recruiterEmails = await getRecruiterEmails(staff.email);
      scopeAnd.push({ user: recruitsOfWhere(recruiterEmails) });
      scopeAnd.push(hasNameChangeWhere());
    }

    const scopeWhere: Prisma.ProfileChangeRequestWhereInput = scopeAnd.length > 0 ? { AND: scopeAnd } : {};

    const filterAnd: Prisma.ProfileChangeRequestWhereInput[] = [...scopeAnd];

    const validStatuses = (params?.statuses || [])
      .map((s) => s.trim().toUpperCase())
      .filter((s): s is ProfileChangeStatus => (PROFILE_CHANGE_STATUSES as readonly string[]).includes(s));

    if (validStatuses.length > 0 && validStatuses.length < PROFILE_CHANGE_STATUSES.length) {
      filterAnd.push({ status: { in: validStatuses } });
    }

    if (params?.types && params.types.length > 0) {
      const tWhere = typeFilterWhere(params.types as ProfileChangeType[]);
      if (tWhere) filterAnd.push(tWhere);
    }

    const q = (params?.searchQuery || "").trim().slice(0, 120);
    if (q) {
      filterAnd.push({
        OR: [
          { userEmail: { contains: q, mode: "insensitive" } },
          { requestedFirstName: { contains: q, mode: "insensitive" } },
          { requestedLastName: { contains: q, mode: "insensitive" } },
          { user: { name: { contains: q, mode: "insensitive" } } },
          { user: { gingerUsername: { contains: q, mode: "insensitive" } } },
        ],
      });
    }

    const where: Prisma.ProfileChangeRequestWhereInput = filterAnd.length > 0 ? { AND: filterAnd } : {};

    const [rows, total, groupedCounts] = await Promise.all([
      prisma.profileChangeRequest.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        skip,
        take: limit,
        select: {
          id: true,
          userEmail: true,
          requestedFirstName: true,
          requestedLastName: true,
          requestedFacebook: true,
          status: true,
          rejectionReason: true,
          reviewedBy: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              name: true,
              firstName: true,
              lastName: true,
              facebook: true,
              gingerUsername: true,
              role: true,
              status: true,
              refererEmail: true,
              labelerRefererEmail: true,
              referer: { select: { name: true } },
            },
          },
        },
      }),
      prisma.profileChangeRequest.count({ where }),
      prisma.profileChangeRequest.groupBy({
        by: ["status"],
        where: scopeWhere,
        _count: { _all: true },
      }),
    ]);

    const counts: ProfileChangeCounts = { pending: 0, approved: 0, rejected: 0 };
    for (const g of groupedCounts) {
      const s = g.status.toUpperCase();
      if (s === "PENDING") counts.pending = g._count._all;
      else if (s === "APPROVED") counts.approved = g._count._all;
      else if (s === "REJECTED") counts.rejected = g._count._all;
    }

    const data: ProfileChangeRequestItem[] = rows.map((r) => ({
      id: r.id,
      userEmail: r.userEmail,
      currentName: r.user.name,
      currentFirstName: r.user.firstName,
      currentLastName: r.user.lastName,
      currentFacebook: r.user.facebook,
      gingerUsername: r.user.gingerUsername,
      userRole: r.user.role,
      userStatus: r.user.status,
      recruiterLabel: r.user.labelerRefererEmail || r.user.referer?.name || r.user.refererEmail || "Direct",
      requestedFirstName: r.requestedFirstName,
      requestedLastName: r.requestedLastName,
      requestedFacebook: r.requestedFacebook,
      requestType: getProfileChangeType(r),
      status: r.status,
      rejectionReason: r.rejectionReason,
      reviewedBy: r.reviewedBy,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    return { success: true, data, total, counts, isAdmin };
  } catch (error) {
    console.error("getProfileChangeRequestsAction error:", error);
    return {
      success: false,
      error: toUserFacingError(error, "Could not load profile change requests. Please try again."),
    };
  }
}

export async function reviewProfileChangeRequestAction(input: {
  id: string;
  decision: "APPROVED" | "REJECTED";
  rejectionReason?: string;
}): Promise<{ success: true; facebookSplitPending: boolean } | { success: false; error: string }> {
  try {
    const staff = await getActiveStaff();
    if (!staff) {
      return { success: false, error: "Not authorized" };
    }

    const id = String(input?.id ?? "").trim();
    const decision = input?.decision;
    if (!id || (decision !== "APPROVED" && decision !== "REJECTED")) {
      return { success: false, error: "Invalid request." };
    }

    const cleanReason =
      decision === "REJECTED"
        ? (input.rejectionReason ?? "").trim().slice(0, MAX_REASON_LENGTH) || null
        : null;

    const existing = await prisma.profileChangeRequest.findUnique({
      where: { id },
      select: {
        id: true,
        userEmail: true,
        requestedFirstName: true,
        requestedLastName: true,
        requestedFacebook: true,
        status: true,
        createdAt: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
            name: true,
            facebook: true,
            refererEmail: true,
            labelerRefererEmail: true,
          },
        },
      },
    });

    if (!existing) {
      return { success: false, error: "Request not found." };
    }

    const isAdmin = staff.role === "admin";
    const isOwnRecruit = isAdmin ? true : isOwnRecruitOf(existing.user, await getRecruiterEmails(staff.email));

    if (!canReviewProfileChange(staff.role, isOwnRecruit, existing)) {
      return {
        success: false,
        error: "You can only review name change requests for your own recruits.",
      };
    }

    if (existing.status !== "PENDING") {
      return { success: false, error: "This request has already been reviewed." };
    }

    const shouldSplitFacebook = !isAdmin && hasNameChange(existing) && hasFacebookChange(existing);
    const now = new Date();

    const userUpdate =
      decision === "APPROVED"
        ? buildUserUpdateFromProfileChange(existing.user, existing, { includeFacebook: isAdmin })
        : {};

    if (decision === "APPROVED" && Object.keys(userUpdate).length === 0) {
      return { success: false, error: "This request has no valid changes to apply." };
    }

    await prisma.$transaction(async (tx) => {
      // Atomic claim prevents double-approval or double-splitting under concurrent clicks.
      const claimed = await tx.profileChangeRequest.updateMany({
        where: { id: existing.id, status: "PENDING" },
        data: {
          status: decision,
          rejectionReason: cleanReason,
          reviewedBy: staff.email,
          reviewedAt: now,
          ...(shouldSplitFacebook ? { requestedFacebook: null } : {}),
        },
      });

      if (claimed.count !== 1) {
        throw new Error("This request has already been reviewed.");
      }

      if (shouldSplitFacebook) {
        // Keep the requested Facebook change pending for admin review in its original queue position.
        await tx.profileChangeRequest.create({
          data: {
            userEmail: existing.userEmail,
            requestedFirstName: null,
            requestedLastName: null,
            requestedFacebook: existing.requestedFacebook,
            status: "PENDING",
            createdAt: existing.createdAt,
          },
        });
      }

      if (decision === "APPROVED") {
        await tx.user.update({
          where: { email: existing.userEmail },
          data: userUpdate,
        });
      }
    });

    if (isRedisReady()) {
      await redis.del(`api_account_cache:${existing.userEmail}`);
    }

    return { success: true, facebookSplitPending: shouldSplitFacebook };
  } catch (error) {
    console.error("reviewProfileChangeRequestAction error:", error);
    return {
      success: false,
      error: toUserFacingError(error, "Could not save your decision. Please try again."),
    };
  }
}
