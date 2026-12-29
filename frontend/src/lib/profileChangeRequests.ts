// Shared pure rules for reviewing ProfileChangeRequest rows (name & Facebook changes).
// Kept free of database access so the permission and field-mapping logic stays clear and reusable.

import { getNormalizedRole } from "@/config/permissions";

export const PROFILE_CHANGE_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type ProfileChangeStatus = (typeof PROFILE_CHANGE_STATUSES)[number];

export type ProfileChangeType = "name" | "facebook" | "both";

export interface ProfileChangeFields {
  requestedFirstName: string | null;
  requestedLastName: string | null;
  requestedFacebook: string | null;
}

export interface ProfileChangeUserTarget {
  firstName: string | null;
  lastName: string | null;
  name: string;
  facebook: string | null;
  refererEmail: string | null;
  labelerRefererEmail: string | null;
}

const clean = (v: string | null | undefined) => (v ?? "").trim();

export function hasNameChange(req: Pick<ProfileChangeFields, "requestedFirstName" | "requestedLastName">): boolean {
  return clean(req.requestedFirstName) !== "" || clean(req.requestedLastName) !== "";
}

export function hasFacebookChange(req: Pick<ProfileChangeFields, "requestedFacebook">): boolean {
  return clean(req.requestedFacebook) !== "";
}

export function getProfileChangeType(req: ProfileChangeFields): ProfileChangeType {
  const name = hasNameChange(req);
  const fb = hasFacebookChange(req);
  if (name && fb) return "both";
  if (fb) return "facebook";
  return "name";
}

// Mirrors recruitsOfWhere() in lib/recruits.ts:
// labelerRefererEmail is the real recruiter; refererEmail only counts when unset.
export function isOwnRecruitOf(
  target: Pick<ProfileChangeUserTarget, "refererEmail" | "labelerRefererEmail">,
  recruiterEmails: string[]
): boolean {
  const normalizedSet = new Set(recruiterEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
  const labelerRef = clean(target.labelerRefererEmail).toLowerCase();
  if (labelerRef) {
    return normalizedSet.has(labelerRef);
  }
  const ref = clean(target.refererEmail).toLowerCase();
  return ref !== "" && normalizedSet.has(ref);
}

// Admins can review any request (name, Facebook, or combined).
// Other staff (recruiter, checker, judger) can review name changes of their own recruits only.
export function canReviewProfileChange(
  staffRole: string | null | undefined,
  isOwnRecruit: boolean,
  req: ProfileChangeFields
): boolean {
  if (getNormalizedRole(staffRole ?? undefined) === "admin") return true;
  return isOwnRecruit && hasNameChange(req);
}

// Builds the User update payload for an approved request.
// Matches appscript/profileChangeRequest.gs: blank requested values do not wipe existing fields,
// and `name` stays synced with firstName + lastName.
export function buildUserUpdateFromProfileChange(
  user: Pick<ProfileChangeUserTarget, "firstName" | "lastName">,
  req: ProfileChangeFields,
  options: { includeFacebook: boolean }
): { firstName?: string; lastName?: string; name?: string; facebook?: string } {
  const update: { firstName?: string; lastName?: string; name?: string; facebook?: string } = {};

  const reqFirst = clean(req.requestedFirstName);
  const reqLast = clean(req.requestedLastName);
  const reqFb = clean(req.requestedFacebook);

  if (reqFirst) update.firstName = reqFirst;
  if (reqLast) update.lastName = reqLast;

  if (reqFirst || reqLast) {
    const nextFirst = reqFirst || clean(user.firstName);
    const nextLast = reqLast || clean(user.lastName);
    const fullName = [nextFirst, nextLast].filter(Boolean).join(" ").trim();
    if (fullName) update.name = fullName;
  }

  if (options.includeFacebook && reqFb) {
    update.facebook = reqFb;
  }

  return update;
}
