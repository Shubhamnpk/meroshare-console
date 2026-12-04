import { toNumber } from "@/lib/format";

/**
 * Allotment outlook for an upcoming issue.
 *
 * Nepal allots company IPOs in 10 unit lots: if the issue is oversubscribed,
 * CDSC runs a lottery and each selected applicant still gets 10 units, no
 * matter how many they applied for. Mutual fund NFOs work differently: the
 * minimum lot is 100 units and units are shared pro-rata, so almost every
 * valid applicant gets something and a lottery percentage is meaningless.
 */

/** CDSC homepage counters. Re-check and bump the month when they drift. */
export const MEROSHARE_ACTIVE_USERS = 5_076_492;
export const MEROSHARE_REGISTERED_USERS = 7_237_818;
export const MEROSHARE_COUNTS_AS_OF = "Dec 2026";

/** Verified applicant counts in recent Nepali IPOs run about 1.0 to 1.4 million. */
export const TYPICAL_IPO_APPLICANTS = 1_200_000;

export const IPO_MIN_LOT = 10;
export const MUTUAL_FUND_MIN_LOT = 100;

export type AllotmentKind = "public" | "reserved" | "mutual-fund";

export interface AllotmentOutlook {
  kind: AllotmentKind;
  /** Units on offer in this quota. */
  units: number;
  /** Units one selected applicant receives. */
  perAllottee: number;
  /** How many applicants can be allotted this issue. */
  allottees: number;
  /** Expected chance for one applicant, 0..1. Null when odds are not a lottery. */
  chance: number | null;
  /** Worst case if every active MeroShare user applied, 0..1. Public IPOs only. */
  floorChance: number | null;
  /** The typical applicant pool is smaller than the allottee count. */
  likelyFullyAllotted: boolean;
}

export interface AllotmentInput {
  company?: string | null | undefined;
  fullText?: string | null | undefined;
  reservedFor?: string | null | undefined;
  isReservedShare?: boolean | null | undefined;
  shareTypeName?: string | null | undefined;
  shareGroupName?: string | null | undefined;
  units?: string | number | null | undefined;
}

/**
 * Mutual fund NFO or a company share issue? The reserved quota of a company
 * IPO can be "mutual funds" too, so that phrase in `reservedFor` is a quota,
 * not an NFO.
 */
function isMutualFundIssue(input: AllotmentInput): boolean {
  const reserved = String(input.reservedFor ?? "").toLowerCase();
  if (/mutual\s*fund/.test(reserved)) return false;

  const company = String(input.company ?? "").toLowerCase();
  const type = [input.shareTypeName, input.shareGroupName]
    .map((v) => String(v ?? ""))
    .join(" ")
    .toLowerCase();
  const body = String(input.fullText ?? "").toLowerCase();

  if (/\bfund\b/.test(company)) return true;
  if (/mutual\s*fund|new fund offer|\bnfo\b/.test(type)) return true;
  return /mutual\s*fund|new fund offer|\bnfo\b/.test(body);
}

function isReservedIssue(input: AllotmentInput): boolean {
  if (input.isReservedShare === true) return true;
  if (String(input.reservedFor ?? "").trim() !== "") return true;
  const body = String(input.fullText ?? "").toLowerCase();
  return /local residents?|working abroad|foreign employment|project affected|severely affected|employees/.test(body);
}

export function allotmentOutlook(input: AllotmentInput): AllotmentOutlook | null {
  const units = Math.floor(toNumber(input.units));
  if (units <= 0) return null;

  const kind: AllotmentKind = isMutualFundIssue(input) ? "mutual-fund" : isReservedIssue(input) ? "reserved" : "public";

  const perAllottee = kind === "mutual-fund" ? MUTUAL_FUND_MIN_LOT : IPO_MIN_LOT;
  const allottees = Math.floor(units / perAllottee);
  if (allottees <= 0) return null;

  // Reserved quotas draw from their own small pool and mutual funds are
  // pro-rata, so the national applicant count says nothing useful there.
  const chance = kind === "public" ? Math.min(1, allottees / TYPICAL_IPO_APPLICANTS) : null;
  const floorChance = kind === "public" ? Math.min(1, allottees / MEROSHARE_ACTIVE_USERS) : null;

  return {
    kind,
    units,
    perAllottee,
    allottees,
    chance,
    floorChance,
    likelyFullyAllotted: chance !== null && chance >= 1,
  };
}

/** "~29%", "~6.8%", "100%". */
export function formatChance(chance: number | null): string | null {
  if (chance === null || !Number.isFinite(chance)) return null;
  if (chance >= 1) return "100%";
  if (chance <= 0) return "0%";
  const pct = chance * 100;
  if (pct < 0.1) return "<0.1%";
  if (pct < 10) return `~${pct.toFixed(1)}%`;
  return `~${Math.round(pct)}%`;
}

/** "1 in 3.5", "1 in 12". */
export function formatOdds(chance: number | null): string | null {
  if (chance === null || !Number.isFinite(chance) || chance <= 0) return null;
  if (chance >= 1) return "every applicant";
  const n = 1 / chance;
  return `1 in ${n >= 10 ? Math.round(n) : n.toFixed(1)}`;
}
