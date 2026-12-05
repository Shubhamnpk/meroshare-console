// Server-only MeroShare operations. Every function here talks to CDSC with the
// caller's own bearer token, taken from the encrypted session cookie.
import capitalsFallback from "./capitals.json";
import { CDSC_URLS, cdscRequest } from "./cdsc.server";
import { readSession, requireAuth, type AuthContext } from "./session.server";
import type {
  ActivityLogItem,
  ApplicableIssue,
  ApplicationReportItem,
  BankDetail,
  BankListItem,
  Capital,
  EdisNodelItem,
  EdisStatusItem,
  EdisTransferDetail,
  EdisTransferItem,
  MyShareItem,
  OwnDetail,
  Paged,
  PortfolioResponse,
  PurchaseSourceItem,
  TransactionItem,
  JsonRecord,
  WaccPendingScrip,
  WaccReport,
  WaccSearchResponse,
} from "./types";
function fetchCapitals(): Promise<Capital[]> {
  return cdscRequest<Capital[]>(CDSC_URLS.capitals);
}

/** How long the DP list may take before callers get the vendored fallback. */
const CAPITALS_TIMEOUT_MS = 3_000;
/** How long a successful live DP list is reused before re-fetching. */
const CAPITALS_TTL_MS = 10 * 60_000;

let capitalsCache: { at: number; value: Capital[] } | null = null;
let capitalsInflight: Promise<Capital[] | null> | null = null;

/**
 * Live DP list bounded to CAPITALS_TIMEOUT_MS. The first caller starts the
 * fetch, later callers join it; on timeout (or CDSC failure) this resolves
 * null so callers serve capitals.json instead. A timed-out fetch keeps
 * running and populates the cache for the next call; a failed one clears the
 * memo so the next call retries.
 */
async function fetchCapitalsBounded(): Promise<Capital[] | null> {
  if (capitalsCache && Date.now() - capitalsCache.at < CAPITALS_TTL_MS) {
    return capitalsCache.value;
  }
  capitalsInflight ??= fetchCapitals()
    .then((value) => {
      capitalsCache = { at: Date.now(), value };
      return value;
    })
    .catch(() => {
      capitalsInflight = null;
      return null;
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      capitalsInflight,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), CAPITALS_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The DP list the login picker and performLogin validate against: live from
 * CDSC, or the vendored capitals.json when CDSC is slower than the timeout or
 * down — so signing in never waits on a hanging list fetch.
 */
export async function fetchCapitalsSafe(): Promise<Capital[]> {
  return (await fetchCapitalsBounded()) ?? capitalsFallback;
}

export async function fetchOwnDetail(auth: AuthContext): Promise<OwnDetail> {
  return cdscRequest<OwnDetail>(CDSC_URLS.ownDetail, { token: auth.token });
}

export async function fetchMyDetail(auth: AuthContext): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.myDetail(auth.demat), { token: auth.token });
}

export async function fetchBankList(auth: AuthContext): Promise<BankListItem[]> {
  return cdscRequest<BankListItem[]>(CDSC_URLS.bankList, { token: auth.token });
}

export async function fetchBankDetail(auth: AuthContext, bankId: number | string): Promise<BankDetail> {
  return cdscRequest<BankDetail>(CDSC_URLS.bankDetail(bankId), { token: auth.token });
}

export async function fetchHoldingSymbols(auth: AuthContext): Promise<unknown> {
  return cdscRequest<unknown>(CDSC_URLS.holdingSymbols, { token: auth.token });
}

export async function fetchPortfolio(auth: AuthContext): Promise<PortfolioResponse> {
  return cdscRequest<PortfolioResponse>(CDSC_URLS.myPortfolio, {
    method: "POST",
    token: auth.token,
    body: {
      sortBy: "script",
      demat: [String(auth.demat)],
      clientCode: auth.clientCode,
      page: 1,
      size: 500,
      sortAsc: true,
    },
  });
}

export async function fetchTransactions(
  auth: AuthContext,
  input: {
    symbol?: string | null | undefined;
    page?: number | undefined;
    size?: number | undefined;
  },
): Promise<{ transactionView?: TransactionItem[]; totalItems?: number }> {
  const symbol = input.symbol ?? null;
  return cdscRequest<JsonRecord>(CDSC_URLS.transactions, {
    method: "POST",
    token: auth.token,
    body: {
      boid: String(auth.demat),
      clientCode: String(auth.clientCode),
      script: symbol,
      fromDate: null,
      toDate: null,
      requestTypeScript: symbol !== null,
      page: input.page ?? 1,
      size: input.size ?? 200,
    },
  });
}

export async function fetchApplicableIssues(auth: AuthContext): Promise<Paged<ApplicableIssue>> {
  return cdscRequest<Paged<ApplicableIssue>>(CDSC_URLS.applicableIssues, {
    method: "POST",
    token: auth.token,
    body: {
      filterFieldParams: [
        { key: "companyIssue.companyISIN.script", alias: "Scrip" },
        { key: "companyIssue.companyISIN.company.name", alias: "Company Name" },
        { key: "companyIssue.assignedToClient.name", value: "", alias: "Issue Manager" },
      ],
      page: 1,
      size: 50,
      searchRoleViewConstants: "VIEW_APPLICABLE_SHARE",
      filterDateParams: [
        { key: "minIssueOpenDate", condition: "", alias: "", value: "" },
        { key: "maxIssueCloseDate", condition: "", alias: "", value: "" },
      ],
    },
  });
}

/** Every open / upcoming / recently closed issue, not just the ones this BOID can apply for. */
export async function fetchCurrentIssues(auth: AuthContext): Promise<Paged<ApplicableIssue>> {
  return cdscRequest<Paged<ApplicableIssue>>(CDSC_URLS.currentIssues, {
    method: "POST",
    token: auth.token,
    body: {
      filterFieldParams: [
        { key: "companyIssue.companyISIN.script", alias: "Scrip" },
        { key: "companyIssue.companyISIN.company.name", alias: "Company Name" },
        { key: "companyIssue.assignedToClient.name", value: "", alias: "Issue Manager" },
      ],
      page: 1,
      size: 200,
      searchRoleViewConstants: "VIEW_OPEN_SHARE",
      filterDateParams: [
        { key: "minIssueOpenDate", condition: "", alias: "", value: "" },
        { key: "maxIssueCloseDate", condition: "", alias: "", value: "" },
      ],
    },
  });
}

/** CRN / branch / KYC detail for an ASBA bank, keyed by the bank code. */
export async function fetchBankRequest(auth: AuthContext, bankCode: string): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.bankRequest(bankCode), { token: auth.token });
}

export async function checkCanApply(auth: AuthContext, companyShareId: number): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.canApply(companyShareId, auth.demat), {
    token: auth.token,
  });
}

export async function fetchApplicationReports(
  auth: AuthContext,
  input: { page?: number | undefined; size?: number | undefined } = {},
): Promise<Paged<ApplicationReportItem>> {
  return cdscRequest<Paged<ApplicationReportItem>>(CDSC_URLS.applicationReports, {
    method: "POST",
    token: auth.token,
    body: {
      filterFieldParams: [
        { key: "companyShare.companyIssue.companyISIN.script", alias: "Scrip" },
        { key: "companyShare.companyIssue.companyISIN.company.name", alias: "Company Name" },
      ],
      page: input.page ?? 1,
      size: input.size ?? 200,
      searchRoleViewConstants: "VIEW_APPLICANT_FORM_COMPLETE",
      filterDateParams: [
        { key: "appliedDate", condition: "", alias: "", value: "" },
        { key: "appliedDate", condition: "", alias: "", value: "" },
      ],
    },
  });
}

export async function fetchOldApplicationReports(
  auth: AuthContext,
  input: { page?: number | undefined; size?: number | undefined } = {},
): Promise<Paged<ApplicationReportItem>> {
  return cdscRequest<Paged<ApplicationReportItem>>(CDSC_URLS.oldApplicationReports, {
    method: "POST",
    token: auth.token,
    body: {
      filterFieldParams: [
        { key: "companyShare.companyIssue.companyISIN.script", alias: "Scrip" },
        { key: "companyShare.companyIssue.companyISIN.company.name", alias: "Company Name" },
      ],
      page: input.page ?? 1,
      size: input.size ?? 200,
      searchRoleViewConstants: "VIEW",
      filterDateParams: [
        { key: "appliedDate", condition: "", alias: "", value: "" },
        { key: "appliedDate", condition: "", alias: "", value: "" },
      ],
    },
  });
}

export async function fetchIssueManagerDetail(auth: AuthContext, companyShareId: number): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.issueManagerDetail(companyShareId), {
    token: auth.token,
  });
}

export async function fetchAppliedDetail(auth: AuthContext, formId: number, old = false): Promise<JsonRecord> {
  const url = old ? CDSC_URLS.oldAppliedDetail(formId) : CDSC_URLS.appliedDetail(formId);
  return cdscRequest<JsonRecord>(url, { token: auth.token });
}

export interface ApplyIpoInput {
  companyShareId: number;
  appliedKitta: number;
  bankId: number;
  accountBranchId: number;
  accountTypeId: number | null;
  accountNumber: string;
  customerId: number;
  crnNumber: string;
  transactionPIN: string;
}

export async function submitIpoApplication(auth: AuthContext, input: ApplyIpoInput): Promise<JsonRecord> {
  const payload: Record<string, unknown> = {
    accountBranchId: input.accountBranchId,
    accountNumber: input.accountNumber,
    appliedKitta: input.appliedKitta,
    bankId: input.bankId,
    boid: auth.boid,
    companyShareId: input.companyShareId,
    crnNumber: input.crnNumber,
    customerId: input.customerId,
    demat: auth.demat,
    shareCriteriaId: null,
    transactionPIN: input.transactionPIN,
  };
  if (input.accountTypeId != null) payload["accountTypeId"] = input.accountTypeId;
  return cdscRequest<JsonRecord>(CDSC_URLS.applyShare, {
    method: "POST",
    retry: false,
    token: auth.token,
    body: payload,
  });
}

export async function editIpoApplication(
  auth: AuthContext,
  input: ApplyIpoInput & { applicantFormId: number },
): Promise<JsonRecord> {
  const payload: Record<string, unknown> = {
    applicantFormId: input.applicantFormId,
    accountBranchId: input.accountBranchId,
    accountNumber: input.accountNumber,
    appliedKitta: input.appliedKitta,
    bankId: input.bankId,
    boid: auth.boid,
    companyShareId: input.companyShareId,
    crnNumber: input.crnNumber,
    customerId: input.customerId,
    demat: auth.demat,
    shareCriteriaId: null,
    transactionPIN: input.transactionPIN,
  };
  if (input.accountTypeId != null) payload["accountTypeId"] = input.accountTypeId;
  return cdscRequest<JsonRecord>(CDSC_URLS.applyShare, {
    method: "PUT",
    retry: false,
    token: auth.token,
    body: payload,
  });
}

export async function deleteIpoApplication(
  auth: AuthContext,
  input: { applicantFormId: number; companyShareId: number; transactionPIN: string },
): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.applyShare, {
    method: "DELETE",
    retry: false,
    token: auth.token,
    body: {
      applicantFormId: input.applicantFormId,
      companyShareId: String(input.companyShareId),
      demat: auth.demat,
      boid: auth.boid,
      transactionPIN: input.transactionPIN,
    },
  });
}

export async function fetchActivityLog(
  auth: AuthContext,
  input: {
    startDate: string;
    endDate: string;
    page?: number | undefined;
    size?: number | undefined;
  },
): Promise<Paged<ActivityLogItem>> {
  return cdscRequest<Paged<ActivityLogItem>>(CDSC_URLS.activityLog, {
    method: "POST",
    token: auth.token,
    body: {
      filterFieldParams: [{ key: "browserName" }],
      page: input.page ?? 1,
      size: input.size ?? 100,
      searchRoleViewConstants: "VIEW",
      filterDateParams: [
        {
          key: "recordedDate",
          condition: "",
          alias: "",
          value: `BETWEEN '${input.startDate}' AND '${input.endDate} 23:59:59'`,
        },
        { key: "recordedDate", condition: "", alias: "", value: "" },
      ],
    },
  });
}

export async function fetchWaccPending(auth: AuthContext, scrip: string): Promise<WaccSearchResponse> {
  const res = await cdscRequest<unknown>(CDSC_URLS.waccPending, {
    method: "POST",
    token: auth.token,
    body: { demat: auth.demat, scrip: scrip.toUpperCase() },
  });
  // cdscRequest hands back whatever JSON.parse produced, so a `null` body or a
  // bare string arrives here too. Normalize: a shape lie here used to throw
  // `res.waccSummaryResponse` and take the whole account summary down with it.
  const rec = res && typeof res === "object" ? (res as WaccSearchResponse) : ({} as WaccSearchResponse);
  return {
    waccSummaryResponse: Array.isArray(rec.waccSummaryResponse) ? rec.waccSummaryResponse : [],
    waccUpdateResponse: Array.isArray(rec.waccUpdateResponse) ? rec.waccUpdateResponse : [],
  };
}

/**
 * Scrips whose WACC calculation is still pending (myPurchase/share).
 *
 * CDSC is picky about this endpoint's shape: POST with a filter body is tried
 * first, then a plain GET (the sibling myShare/ endpoint is GET-only per the
 * API docs). Accepts a bare array, `{ object: [...] }`, or `{ scrips: [...] }`,
 * with either plain strings or `{ scrip }` objects.
 */
export async function fetchWaccPendingScrips(auth: AuthContext): Promise<WaccPendingScrip[]> {
  let res: WaccPendingScrip[] | JsonRecord | null = null;
  let postError: unknown = null;
  try {
    res = await cdscRequest<WaccPendingScrip[] | JsonRecord>(CDSC_URLS.waccScrips, {
      method: "POST",
      token: auth.token,
      body: { isFilterByAllScript: false },
    });
  } catch (error) {
    postError = error;
  }
  if (res == null) {
    try {
      res = await cdscRequest<WaccPendingScrip[] | JsonRecord>(CDSC_URLS.waccScrips, {
        token: auth.token,
      });
    } catch (getError) {
      console.error("[wacc] myPurchase/share/ failed (POST then GET)", {
        post: postError instanceof Error ? postError.message : String(postError),
        get: getError instanceof Error ? getError.message : String(getError),
      });
      throw getError;
    }
  }
  const rows = Array.isArray(res)
    ? res
    : Array.isArray((res as JsonRecord)["object"])
      ? ((res as JsonRecord)["object"] as WaccPendingScrip[])
      : Array.isArray((res as JsonRecord)["scrips"])
        ? ((res as JsonRecord)["scrips"] as WaccPendingScrip[])
        : [];
  return rows.filter(
    (r): r is WaccPendingScrip => typeof r === "string" || (typeof r === "object" && r !== null && "scrip" in r),
  );
}

/** Account-wide calculated WACC summary (myPurchase/waccReport). */
export async function fetchWaccReport(auth: AuthContext): Promise<WaccReport> {
  const raw = await cdscRequest<unknown>(CDSC_URLS.waccReport, {
    method: "POST",
    token: auth.token,
    body: { demat: auth.demat },
  });
  const res = raw && typeof raw === "object" ? (raw as WaccReport) : ({} as WaccReport);
  return {
    isWaccPending: res.isWaccPending === true,
    viewWaccSummaryReport: res.viewWaccSummaryReport === true,
    ...(res.message !== undefined ? { message: res.message } : {}),
    waccReportResponse: Array.isArray(res.waccReportResponse) ? res.waccReportResponse : [],
  };
}

export async function fetchWaccCalculated(auth: AuthContext, scrip: string): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.waccCalculated, {
    method: "POST",
    token: auth.token,
    body: { demat: auth.demat, scrip: scrip.toUpperCase() },
  });
}

export async function submitWacc(auth: AuthContext, rows: PurchaseSourceItem[]): Promise<JsonRecord> {
  // The portal echoes the search rows back with isEdit=true plus any user-set
  // price/remarks; rows without a set price keep their original rate.
  const payload = rows.map((row) => ({
    ...row,
    isEdit: true,
  }));
  return cdscRequest<JsonRecord>(CDSC_URLS.waccSubmit, {
    method: "POST",
    retry: false,
    token: auth.token,
    body: payload,
  });
}

export async function changePassword(
  auth: AuthContext,
  input: { oldPassword: string; newPassword: string },
): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.changePassword, {
    method: "POST",
    retry: false,
    token: auth.token,
    body: {
      oldPassword: input.oldPassword,
      newPassword: input.newPassword,
      confirmPassword: input.newPassword,
    },
  });
}

export async function changePin(auth: AuthContext, input: { oldPin: string; newPin: string }): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.changePin, {
    method: "POST",
    retry: false,
    token: auth.token,
    body: {
      oldTransactionPIN: input.oldPin,
      newTransactionPIN: input.newPin,
      confirmTransactionPIN: input.newPin,
    },
  });
}

export async function logoutCdsc(auth: AuthContext) {
  try {
    await cdscRequest(CDSC_URLS.logout, { token: auth.token });
  } catch {
    // logging out locally is what matters
  }
}

// ---------------------------------------------------------------------------
// EDIS (Electronic Delivery Instruction System)
// ---------------------------------------------------------------------------

export async function fetchEdisTransferActive(
  auth: AuthContext,
  input: { page?: number; size?: number } = {},
): Promise<Paged<EdisTransferItem>> {
  return cdscRequest<Paged<EdisTransferItem>>(CDSC_URLS.edisTransferActive, {
    method: "POST",
    token: auth.token,
    body: {
      filterFieldParams: [
        { key: "requestStatus.name", value: "", alias: "Status" },
        {
          key: "contractObligationMap.obligation.settleId",
          value: undefined,
          alias: "Settlement Id",
        },
        { key: "contractObligationMap.obligation.scriptCode", value: undefined, alias: "Scrip" },
        { key: "contractObligationMap.obligation.clientBoid", value: undefined, alias: "BOID" },
        { key: "contractObligationMap.obligation.sellClient", value: "", alias: "Client Code" },
      ],
      page: input.page ?? 1,
      size: input.size ?? 50,
      searchRoleViewConstants: "VIEW_EDIS_TRANSFER",
      filterDateParams: [
        { key: "settlementDate", value: "", condition: "", alias: "" },
        { key: "settlementDate", value: "", condition: "", alias: "" },
      ],
    },
  });
}

export async function fetchEdisTransferDetail(auth: AuthContext, transferId: number): Promise<EdisTransferDetail> {
  return cdscRequest<EdisTransferDetail>(CDSC_URLS.edisTransferDetail(transferId), {
    token: auth.token,
  });
}

export async function checkEdisTransfer(
  auth: AuthContext,
  requests: Array<Record<string, unknown>>,
): Promise<JsonRecord[]> {
  return cdscRequest<JsonRecord[]>(CDSC_URLS.edisTransferCheck, {
    method: "POST",
    retry: false,
    token: auth.token,
    body: requests,
  });
}

export async function submitEdisTransfer(
  auth: AuthContext,
  requests: Array<Record<string, unknown>>,
): Promise<JsonRecord> {
  return cdscRequest<JsonRecord>(CDSC_URLS.edisTransferSubmit, {
    method: "POST",
    retry: false,
    token: auth.token,
    body: requests,
  });
}

export async function fetchEdisNodel(
  auth: AuthContext,
  input: { page?: number; size?: number } = {},
): Promise<Paged<EdisNodelItem>> {
  return cdscRequest<Paged<EdisNodelItem>>(CDSC_URLS.edisNodel, {
    method: "POST",
    token: auth.token,
    body: {
      filterFieldParams: [
        { key: "requestStatus.name", value: "", alias: "Status" },
        { key: "contractObligationMap.obligation.scriptCode", value: undefined, alias: "Scrip" },
        { key: "contractObligationMap.obligation.clientBoid", value: undefined, alias: "BOID" },
      ],
      page: input.page ?? 1,
      size: input.size ?? 50,
      searchRoleViewConstants: "VIEW_EDIS_TRANSFER",
      filterDateParams: [
        { key: "settlementDate", value: "", condition: "", alias: "" },
        { key: "settlementDate", value: "", condition: "", alias: "" },
      ],
    },
  });
}

export async function fetchEdisStatuses(auth: AuthContext): Promise<EdisStatusItem[]> {
  return cdscRequest<EdisStatusItem[]>(CDSC_URLS.edisStatus, { token: auth.token });
}

export async function fetchEdisDisclaimer(auth: AuthContext): Promise<string> {
  const res = await cdscRequest<JsonRecord>(CDSC_URLS.edisDisclaimer, { token: auth.token });
  return String(res["fieldValue"] ?? "");
}

export async function checkEdisPoolAccount(auth: AuthContext): Promise<boolean> {
  const res = await cdscRequest<JsonRecord>(CDSC_URLS.edisPoolAccountCheck, {
    token: auth.token,
  });
  return res["isPoolAccount"] === true;
}

export async function checkEdisWaccLeft(auth: AuthContext): Promise<boolean> {
  const res = await cdscRequest<JsonRecord>(CDSC_URLS.edisCheckWacc, { token: auth.token });
  return res["fieldValue"] === "true";
}

export { readSession, requireAuth };
