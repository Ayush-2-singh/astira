/**
 * API client — works in two modes:
 * 1. Mock mode (default, no backend): uses in-memory mock data so the UI is fully demoable.
 * 2. Live mode: set VITE_API_URL to your NestJS backend URL.
 *
 * When backend is ready, flip USE_MOCK to false and implement the fetch calls.
 */
import type { ApprovalRecord, ApprovalStatus, BridgeMapping, BridgeScanSummary, BridgeStatus, IntegrationStatus, LabOrder, ResultRecord, SampleRecord, TestOption, UnlinkedResults, User } from "./types";
import { initialApprovals } from "./mockData";

/** Live mode expects VITE_API_URL to point at the NestJS API root, e.g. http://localhost:3001/api/v1 */
const API_URL = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_API_URL;
export const USE_MOCK = !API_URL;

/** Dispatched when the API answers 401 so the shell can drop back to the sign-in screen. */
export const SESSION_EXPIRED_EVENT = "sandose:session-expired";

const TOKEN_KEY = "sandose_token";
const USER_KEY = "sandose_user";

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // private mode / storage disabled
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Sessions simply won't survive a reload when storage is unavailable.
  }
}

export function getToken(): string | null {
  return readStorage(TOKEN_KEY);
}

export function getSessionUser(): User | null {
  const saved = readStorage(USER_KEY);
  if (!saved) return null;
  try {
    return JSON.parse(saved) as User;
  } catch {
    return null;
  }
}

export function clearSession() {
  writeStorage(TOKEN_KEY, null);
  writeStorage(USER_KEY, null);
}

let mockApprovals: ApprovalRecord[] = [...initialApprovals];
let mockBridgeMapping: Record<string, string> = { "CREAT(ENZ)": "CREAT(ENZ)" };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const res = await fetch(`${API_URL}${path}`, { ...init, headers });

  if (res.status === 401) {
    clearSession();
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    throw new Error("Session expired — sign in again.");
  }
  if (!res.ok) throw new Error(`API ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

/** Shapes the API returns for the workflow screens (only the fields the UI maps). */
export type ApiPatientRow = {
  id: string;
  patientNo: string;
  name: string;
  age: number | string;
  gender: "Male" | "Female" | "Other";
  phone: string;
  abhaId: string | null;
  address: string | null;
  centreId: string | null;
  createdAt: string;
};

export type ApiOrderRow = {
  id: string;
  labNo: string;
  visitNo: string;
  status: string;
  priority: string;
  centreId: string | null;
  createdAt: string;
  tatDue: string | null;
  patient?: { patientNo: string; name: string } | null;
  samples?: Array<{ barcode: string; testId: string | null; test?: { name: string } | null }>;
};

export type ApiResultRow = {
  id: string;
  labNo: string;
  testId: string;
  testName: string;
  testCode: string;
  department: string;
  value: string;
  unit: string | null;
  refLow: string | null;
  refHigh: string | null;
  flag: string;
  status: string;
  machine: string | null;
  createdAt: string;
  patient: string | null;
  barcode: string | null;
  linked: boolean;
};

/** Accepts both the flat list row and the nested row returned after entry. */
type RawApiResult = Partial<ApiResultRow> & {
  id: string;
  labNo: string;
  testId: string;
  value: string;
  status: string;
  createdAt: string;
  test?: { name: string; code: string; department: string } | null;
  visit?: { patient?: { name: string } | null } | null;
  sample?: { barcode: string } | null;
  sampleId?: string | null;
};

function toApiResult(raw: RawApiResult): ApiResultRow {
  return {
    id: raw.id,
    labNo: raw.labNo,
    testId: raw.testId,
    testName: raw.testName ?? raw.test?.name ?? "—",
    testCode: raw.testCode ?? raw.test?.code ?? "",
    department: raw.department ?? raw.test?.department ?? "Biochemistry",
    value: raw.value,
    unit: raw.unit ?? null,
    refLow: raw.refLow ?? null,
    refHigh: raw.refHigh ?? null,
    flag: raw.flag ?? "Normal",
    status: raw.status,
    machine: raw.machine ?? null,
    createdAt: raw.createdAt,
    patient: raw.patient ?? raw.visit?.patient?.name ?? null,
    barcode: raw.barcode ?? raw.sample?.barcode ?? null,
    linked: raw.linked ?? Boolean(raw.sampleId),
  };
}

/** API row → the shape the workflow screens already render. */
export function mapApiResult(r: ApiResultRow): ResultRecord {
  return {
    id: r.id,
    labNo: r.labNo,
    patient: r.patient ?? "—",
    test: r.testName,
    department: r.department,
    machine: r.machine ?? "—",
    value: r.value,
    unit: r.unit ?? "",
    refLow: r.refLow ?? "",
    refHigh: r.refHigh ?? "",
    flag: (r.flag as ResultRecord["flag"]) ?? "Normal",
    status: (r.status as ResultRecord["status"]) ?? "Entered",
    enteredBy: r.machine ? "Analyzer" : "Lab",
    enteredAt: new Date(r.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
  };
}

export type MisReadSource = {
  source: "replica" | "primary";
  replicaConfigured: boolean;
  ok: boolean;
  note: string;
};

export const api = {
  /**
   * JWT sign-in. The token goes in localStorage and every later request carries it,
   * so live mode works without any per-call plumbing.
   */
  async login(email: string, password: string): Promise<User> {
    if (USE_MOCK) {
      const user: User = {
        id: "u1",
        name: email.split("@")[0] || "LAPETOS-Admin",
        role: "Administrator",
        centre: "13817 · LAPETOS HEALTHCARE",
      };
      writeStorage(USER_KEY, JSON.stringify(user));
      return user;
    }

    const res = await fetch(`${API_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (res.status === 401) throw new Error("Invalid email or password.");
    if (!res.ok) throw new Error(`Sign-in failed (${res.status}): ${await res.text()}`);

    const body = (await res.json()) as {
      accessToken: string;
      user: { id: string; name: string; email: string; role: string; centreId: string | null };
    };
    const user: User = {
      id: body.user.id,
      name: body.user.name,
      role: body.user.role,
      centre: body.user.centreId ?? "",
    };
    writeStorage(TOKEN_KEY, body.accessToken);
    writeStorage(USER_KEY, JSON.stringify(user));
    return user;
  },
  /** The user saved from a previous sign-in, if the token is still around. */
  sessionUser(): User | null {
    return USE_MOCK || getToken() ? getSessionUser() : null;
  },
  logout(): void {
    clearSession();
  },

  /** Which database reporting reads hit. Demo mode mirrors the unconfigured default. */
  async misReadSource(): Promise<MisReadSource> {
    if (USE_MOCK) {
      return Promise.resolve({
        source: "primary",
        replicaConfigured: false,
        ok: true,
        note: "No read replica configured — reporting queries share the primary. Set DATABASE_REPLICA_URL to offload them.",
      });
    }
    return request<MisReadSource>("/mis/read-source");
  },
  async listApprovals(): Promise<ApprovalRecord[]> {
    if (USE_MOCK) return Promise.resolve([...mockApprovals]);
    return request<ApprovalRecord[]>("/approvals");
  },
  async decideApproval(id: number, status: ApprovalStatus, note: string): Promise<ApprovalRecord> {
    if (USE_MOCK) {
      mockApprovals = mockApprovals.map((r) => (r.id === id ? { ...r, status, decisionNote: note } : r));
      return Promise.resolve(mockApprovals.find((r) => r.id === id)!);
    }
    return request<ApprovalRecord>(`/approvals/${id}/decide`, {
      method: "POST",
      body: JSON.stringify({ status, note }),
    });
  },
  // ── Phase 2: core lab workflow ──
  async listPatients(): Promise<ApiPatientRow[]> {
    if (USE_MOCK) return Promise.resolve([]);
    return request<ApiPatientRow[]>("/patients/search?q=");
  },
  async registerPatient(payload: {
    name: string;
    age: number;
    gender: "Male" | "Female" | "Other";
    phone: string;
    abhaId?: string;
    address?: string;
    centreId: string;
  }): Promise<{ patientNo: string }> {
    if (USE_MOCK) return Promise.resolve({ patientNo: "PAT-MOCK" });
    return request<{ patientNo: string }>("/patients", { method: "POST", body: JSON.stringify(payload) });
  },
  async createOrder(payload: { patientNo: string; centreId: string; testIds: string[]; priority: LabOrder["priority"] }): Promise<{ labNo: string; visitNo: string; samples?: Array<{ barcode: string; testId: string | null }> }> {
    if (USE_MOCK) return Promise.resolve({ labNo: "LAB-MOCK", visitNo: "VIS-MOCK" });
    return request<{ labNo: string; visitNo: string; samples?: Array<{ barcode: string; testId: string | null }> }>("/workflow/orders", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  /** Orders as the API sees them (live mode only meaningful). */
  async listOrders(): Promise<ApiOrderRow[]> {
    if (USE_MOCK) return Promise.resolve([]);
    return request<ApiOrderRow[]>("/workflow/orders");
  },
  /** Every result, newest first — the review/validate/dispatch screens read this. */
  async listResults(status?: string): Promise<ApiResultRow[]> {
    if (USE_MOCK) return Promise.resolve([]);
    const rows = await request<RawApiResult[]>(
      `/workflow/results${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    );
    return rows.map(toApiResult);
  },
  /** Results imported without a matching sample/order, grouped per lab number. */
  async unlinkedResults(): Promise<UnlinkedResults> {
    if (USE_MOCK) return Promise.resolve({ count: 0, labNos: 0, groups: [] });
    return request<UnlinkedResults>("/workflow/results/unlinked");
  },
  async collectSample(barcode: string, collector: string): Promise<SampleRecord> {
    if (USE_MOCK) return Promise.resolve({} as SampleRecord);
    return request<SampleRecord>(`/workflow/samples/${barcode}/collect`, { method: "POST", body: JSON.stringify({ collector }) });
  },
  async enterResult(payload: { labNo: string; testId: string; value: string; machine?: string }): Promise<ApiResultRow> {
    if (USE_MOCK) throw new Error("Manual entry is not available in mock mode");
    return toApiResult(await request<RawApiResult>("/workflow/results", { method: "POST", body: JSON.stringify(payload) }));
  },
  async validateResult(id: string): Promise<ApiResultRow> {
    if (USE_MOCK) throw new Error("Validation is not available in mock mode");
    return toApiResult(await request<RawApiResult>(`/workflow/results/${id}/validate`, { method: "POST" }));
  },
  async dispatchResult(id: string, channel: string): Promise<ApiResultRow> {
    if (USE_MOCK) throw new Error("Dispatch is not available in mock mode");
    return toApiResult(
      await request<RawApiResult>(`/workflow/results/${id}/dispatch`, { method: "POST", body: JSON.stringify({ channel }) }),
    );
  },
  async tatSummary(): Promise<{ total: number; breached: number; compliance: number }> {
    if (USE_MOCK) return Promise.resolve({ total: 0, breached: 0, compliance: 100 });
    return request<{ total: number; breached: number; compliance: number }>("/workflow/tat");
  },
  // ── Phase 3: integrations ──
  async integrationStatus(): Promise<IntegrationStatus> {
    if (USE_MOCK)
      return Promise.resolve({
        whatsapp: { provider: "dry-run", configured: false, note: "Set WHATSAPP_API_TOKEN + WHATSAPP_PHONE_ID to go live" },
        abdm: { environment: "sandbox", configured: false, note: "Simulated — add ABDM_CLIENT_ID/SECRET" },
        gst: { ratePercent: 5, sacCode: "999312", gstinConfigured: false },
        payments: { created: 0, paid: 0, live: false },
        analyzer: { protocol: "HL7 v2.5 + ASTM E1394", lastMessage: null },
        pdf: { engine: "pdfkit", nablStyled: true, eSignature: true },
        bridge: {
          enabled: false,
          resultDir: "C:\\lis-bridge\\Result",
          pollMs: 5000,
          stateFile: "./var/bridge-state.json",
          mapFile: "./var/bridge-map.json",
          unknownTests: "skip",
          filesTracked: 0,
          lastScanAt: null,
          lastError: null,
          lastSummary: null,
          unlinkedResults: 0,
        },
      });
    return request<IntegrationStatus>("/integrations/status");
  },
  /** Bridge ingest state: watched folder, last scan counters, unmapped parameters. */
  async bridgeStatus(): Promise<BridgeStatus> {
    if (USE_MOCK)
      return Promise.resolve({
        enabled: true,
        resultDir: "C:\\lis-bridge\\Result",
        pollMs: 5000,
        stateFile: "./var/bridge-state.json",
        mapFile: "./var/bridge-map.json",
        unknownTests: "skip",
        filesTracked: 1,
        lastScanAt: new Date().toLocaleString("en-IN"),
        lastError: null,
        lastSummary: {
          scannedAt: new Date().toISOString(),
          files: 1,
          lines: 6,
          imported: 5,
          duplicates: 0,
          skipped: 1,
          invalid: 0,
          unmapped: ["GLU"],
          unlinked: 0,
          unlinkedLabNos: [],
          errors: [],
        },
        unlinkedResults: 0,
      });
    return request<BridgeStatus>("/integrations/bridge/status");
  },
  /** Import every new line the bridge has written since the last scan. */
  async bridgeScan(): Promise<BridgeScanSummary> {
    if (USE_MOCK)
      return Promise.resolve({
        scannedAt: new Date().toISOString(),
        files: 1,
        lines: 3,
        imported: 3,
        duplicates: 0,
        skipped: 0,
        invalid: 0,
        unmapped: [],
        unlinked: 0,
        unlinkedLabNos: [],
        errors: [],
      });
    return request<BridgeScanSummary>("/integrations/bridge/scan", { method: "POST" });
  },
  /** Test master rows, for the bridge mapping picker. */
  async listTests(): Promise<TestOption[]> {
    if (USE_MOCK)
      return Promise.resolve([
        { id: "t1", code: "CREAT(ENZ)", name: "Creatinine (enzymatic)" },
        { id: "t2", code: "UREA", name: "Urea" },
        { id: "t3", code: "GLU", name: "Glucose, fasting" },
        { id: "t4", code: "URIC ACID", name: "Uric acid" },
      ]);
    return request<TestOption[]>("/masters/tests");
  },
  /** Current machine-parameter → test map. */
  async bridgeMapping(): Promise<BridgeMapping> {
    if (USE_MOCK)
      return Promise.resolve({ mapFile: "./var/bridge-map.json", entries: mockBridgeMapping });
    return request<BridgeMapping>("/integrations/bridge/mapping");
  },
  /** Point one machine parameter at a test (by code or name). */
  async mapBridgeParam(param: string, testCode: string): Promise<{ param: string; test: string; entries: Record<string, string> }> {
    if (USE_MOCK) {
      mockBridgeMapping = { ...mockBridgeMapping, [param]: testCode };
      return Promise.resolve({ param, test: testCode, entries: mockBridgeMapping });
    }
    return request<{ param: string; test: string; entries: Record<string, string> }>("/integrations/bridge/mapping", {
      method: "PUT",
      body: JSON.stringify({ param, testCode }),
    });
  },
  async unmapBridgeParam(param: string): Promise<{ param: string; entries: Record<string, string> }> {
    if (USE_MOCK) {
      const next = { ...mockBridgeMapping };
      delete next[param];
      mockBridgeMapping = next;
      return Promise.resolve({ param, entries: next });
    }
    return request<{ param: string; entries: Record<string, string> }>(
      `/integrations/bridge/mapping?param=${encodeURIComponent(param)}`,
      { method: "DELETE" },
    );
  },
  reportPdfUrl(labNo: string): string {
    return USE_MOCK ? "/sample-report.pdf" : `${API_URL}/integrations/reports/${labNo}/pdf`;
  },
  /**
   * The report endpoint needs the JWT, which a plain <a href> cannot send — fetch
   * the PDF with the session token and hand back an object URL to open in a tab.
   */
  async reportPdfLink(labNo: string): Promise<string> {
    if (USE_MOCK) return "/sample-report.pdf";

    const token = getToken();
    const res = await fetch(`${API_URL}/integrations/reports/${encodeURIComponent(labNo)}/pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (res.status === 401) {
      clearSession();
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      throw new Error("Session expired — sign in again.");
    }
    if (!res.ok) throw new Error(`Report unavailable (${res.status}).`);
    return URL.createObjectURL(await res.blob());
  },
  async revertApproval(labNo: string): Promise<ApprovalRecord> {
    if (USE_MOCK) {
      mockApprovals = mockApprovals.map((r) => (r.labNo.toLowerCase() === labNo.toLowerCase() && r.status === "Approved" ? { ...r, status: "Pending" as const } : r));
      return Promise.resolve(mockApprovals.find((r) => r.labNo.toLowerCase() === labNo.toLowerCase())!);
    }
    return request<ApprovalRecord>(`/approvals/revert`, { method: "POST", body: JSON.stringify({ labNo }) });
  },
};
