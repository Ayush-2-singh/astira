export type GroupId =
  | "all"
  | "laboratory"
  | "reports"
  | "master"
  | "invoicing"
  | "administrator"
  | "collection"
  | "business"
  | "membership"
  | "interop";

export type PageId =
  | "patientRegistration"
  | "labOrder"
  | "sampleCollection"
  | "resultEntry"
  | "validation"
  | "dispatch"
  | "analyzerInbox"
  | "integrationsHub"
  | "misDashboard"
  | "qualityControl"
  | "referrerPortal"
  | "homeCollection"
  | "phlebotomyMobile"
  | "franchiseInvoicing"
  | "reportArchive"
  | "dualBilling"
  | "billingEntities"
  | "switchover"
  | "paymentMode"
  | "consentMaster"
  | "histoTemplate"
  | "changeSampleStatus"
  | "changeBarcode"
  | "downloadConsent"
  | "transferRanges"
  | "discountApproval"
  | "revertDiscount"
  | "testAutoApprove"
  | "discountAfterBill"
  | "refundAfterBill"
  | "cancelReceipt"
  | "collectionReport"
  | "collectionDeptWise"
  | "collectionClientWise"
  | "collectionItemWise"
  | "collectionUserWise"
  | "discountReport"
  | "discountReportType"
  | "outstandingReport"
  | "membershipMaster"
  | "fhirHub"
  | "fhirResources"
  | "fhirMapping"
  | "abdmConsent";

export type PageMeta = {
  title: string;
  shortTitle: string;
  group: GroupId;
  icon: string;
  route: string;
  description: string;
};

export type ToastState = { message: string; tone: "success" | "error" | "info" };
export type ApprovalStatus = "Pending" | "Approved" | "Declined";

export type ApprovalRecord = {
  id: number;
  labNo: string;
  visitNo: string;
  patientNo: string;
  patient: string;
  centre: string;
  test: string;
  requestedBy: string;
  requestedAt: string;
  createdDate: string;
  billAmount: number;
  discountAmount: number;
  reason: string;
  status: ApprovalStatus;
  decisionNote?: string;
};

export type BillCase = {
  labNo: string;
  visitNo: string;
  patientNo: string;
  patient: string;
  centre: string;
  billAmount: number;
  paidAmount: number;
  balance: number;
  items: string[];
  date: string;
};

export type ReceiptRecord = {
  id: string;
  receiptNo: string;
  labNo: string;
  patient: string;
  centre: string;
  rateType: string;
  mode: string;
  amount: number;
  date: string;
  time: string;
  status: "Active" | "Cancelled";
  cancelReason?: string;
};

export type RangeRecord = {
  id: string;
  test: string;
  centre: string;
  machine: string;
  low: string;
  high: string;
  unit: string;
  updated: string;
};

export type MasterRecord = { id: string; code: string; name: string; detail: string; active: boolean; updated: string };
export type ManageablePage = "paymentMode" | "consentMaster" | "histoTemplate" | "membershipMaster";

export type ReportCriteria = {
  fromDate: string;
  toDate: string;
  fromTime: string;
  toTime: string;
  centre: string;
  department: string;
  employee: string;
  doctor: string;
  documentType: string;
  reportType: string;
  rateType: string;
  paymentMode: string;
};

export type User = {
  id: string;
  name: string;
  role: string;
  centre: string;
};

// ── Phase 2: Core Lab Workflow ──

export type PatientRecord = {
  id: string;
  patientNo: string;
  name: string;
  age: string;
  gender: "Male" | "Female" | "Other";
  phone: string;
  abhaId?: string;
  address?: string;
  centre: string;
  registeredAt: string;
  visits: number;
};

export type LabOrder = {
  id: string;
  labNo: string;
  visitNo: string;
  patientNo: string;
  patient: string;
  centre: string;
  tests: string[];
  department: string;
  priority: "Routine" | "Urgent" | "STAT";
  status: "Ordered" | "Collected" | "In Process" | "Verified" | "Dispatched";
  orderedAt: string;
  tatDue: string;
};

export type SampleRecord = {
  id: string;
  barcode: string;
  labNo: string;
  patient: string;
  test: string;
  department: string;
  status: "Ordered" | "Collected" | "Received" | "In Process" | "Verified";
  collectedAt?: string;
  collector?: string;
};

export type ResultRecord = {
  id: string;
  labNo: string;
  patient: string;
  test: string;
  department: string;
  machine: string;
  value: string;
  unit: string;
  refLow: string;
  refHigh: string;
  flag: "Normal" | "High" | "Low" | "Critical";
  status: "Entered" | "Validated" | "Dispatched";
  enteredBy: string;
  enteredAt: string;
};

// ── Phase 3: integrations ──
/** What one bridge scan did — mirrors the backend's BridgeScanSummary. */
export type BridgeScanSummary = {
  scannedAt: string;
  files: number;
  lines: number;
  imported: number;
  duplicates: number;
  skipped: number;
  invalid: number;
  unmapped: string[];
  /** Imported results with no matching sample/order, and which lab numbers. */
  unlinked: number;
  unlinkedLabNos: string[];
  errors: string[];
};

/** State of the file-based ASTM bridge (lis-bridge writing Result/*.txt). */
export type BridgeStatus = {
  enabled: boolean;
  resultDir: string;
  pollMs: number;
  stateFile: string;
  mapFile: string;
  unknownTests: string;
  filesTracked: number;
  lastScanAt: string | null;
  lastError: string | null;
  lastSummary: BridgeScanSummary | null;
  /** Results in the database that no sample points at (wrong ID on the analyser). */
  unlinkedResults: number;
  /** file = this API polls the result folder. rabbitmq = a publisher on the lab PC feeds the queue. */
  transport?: "file" | "rabbitmq";
  queue?: {
    name: string;
    connected: boolean;
    consumed: number;
    lastError: string | null;
  } | null;
};

/** Results the bridge imported but could not attach to a sample, per lab number. */
export type UnlinkedResults = {
  count: number;
  labNos: number;
  groups: Array<{
    labNo: string;
    machine: string | null;
    firstAt: string;
    lastAt: string;
    tests: Array<{ code: string; name: string; value: string; unit: string | null; flag: string; status: string }>;
  }>;
};

/** Machine parameter → test-code map stored in BRIDGE_MAP_FILE. */
export type BridgeMapping = {
  mapFile: string;
  entries: Record<string, string>;
};

/** Minimal test-master row for pickers. */
export type TestOption = { id: string; code: string; name: string };

export type IntegrationStatus = {
  whatsapp: { provider: string; configured: boolean; note: string };
  abdm: { environment: string; configured: boolean; note: string };
  gst: { ratePercent: number; sacCode: string; gstinConfigured: boolean };
  payments: { created: number; paid: number; live: boolean };
  analyzer: { protocol: string; lastMessage: string | null };
  pdf: { engine: string; nablStyled: boolean; eSignature: boolean };
  /** Present once the backend exposes the bridge ingest (older builds omit it). */
  bridge?: BridgeStatus;
};

export type ParsedAnalyzerResult = {
  labNo: string;
  testCode: string;
  testName: string;
  value: string;
  unit?: string;
  refLow?: string;
  refHigh?: string;
};

export type AnalyzerMessage = {
  id: string;
  protocol: string;
  machine?: string;
  labNo?: string;
  status: string;
  parsedCount: number;
  receivedAt: string;
};

export type PaymentLinkRecord = {
  reference: string;
  labNo?: string;
  amount: number;
  shortUrl?: string;
  status: string;
  createdAt: string;
};

// ── Phase 4: MIS + QC ──
export type TatPoint = { date: string; total: number; breached: number; stat: number; compliance: number };
export type DeptLoad = { department: string; pending: number; done: number };
export type CentreRevenue = { code: string; centre: string; collected: number; receipts: number };
export type ReferrerRow = { doctor: string; visits: number; patients: number; revenue: number; avgPerVisit: number };

export type QcControlRecord = {
  id: string;
  code: string;
  testName: string;
  lotNumber: string;
  level: string;
  machine: string;
  unit: string;
  mean: number;
  sd: number;
};

export type QcViolation = { rule: string; severity: "none" | "warning" | "reject"; message: string; index: number };
export type ReagentRecord = {
  code: string;
  name: string;
  lotNumber: string;
  supplier: string;
  category: string;
  quantity: number;
  reorderAt: number;
  unit: string;
  expiresAt: string | null;
};

// ── Phase 5: referrer portal + home collection ──
export type ReferrerAccount = {
  id: string;
  code: string;
  name: string;
  type: "Doctor" | "Hospital" | "Corporate" | "Franchise";
  speciality?: string;
  phone?: string;
  commissionPct: number;
  creditLimit: number;
  isActive: boolean;
};

export type ReferrerStatement = {
  referrerCode: string;
  period: string;
  visits: number;
  patients: number;
  billed: number;
  collected: number;
  outstanding: number;
  commission: number;
  paidCommission: number;
};

export type HomeCollectionJob = {
  id: string;
  bookingNo: string;
  patient: string;
  phone: string;
  area: string;
  pincode: string;
  tests: string[];
  slot: string;
  date: string;
  phlebotomist?: string;
  status: "Requested" | "Assigned" | "En Route" | "Collected" | "Cancelled";
  amount: number;
  paymentMode: "Prepaid" | "Cash on collection";
  notes?: string;
};

// ── Phase 7: B2B franchise invoicing ──

export type FranchiseChargeLine = {
  id: string;
  description: string;
  quantity: number;
  rate: number;
};

export type FranchiseInvoiceStatus = "Issued" | "Paid" | "Overdue";

export type FranchiseInvoiceLine = {
  description: string;
  sacCode: string;
  quantity: number;
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
};

export type FranchiseInvoiceRecord = {
  id: string;
  invoiceNo: string;
  franchiseCode: string;
  franchiseName: string;
  centreCode: string;
  periodFrom: string;
  periodTo: string;
  placeOfSupply: string;
  supplyType: "intra-state" | "inter-state";
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;
  commission: number;
  tds: number;
  netPayable: number;
  status: FranchiseInvoiceStatus;
  issuedAt: string;
  dueAt: string;
  lines: FranchiseInvoiceLine[];
};

// ── Phase 7: 7-year report archive ──

export type ArchivedReport = {
  id: string;
  labNo: string;
  patientName: string;
  centreCode: string;
  archivedAt: string;
  retentionUntil: string;
  bytes: number;
  sha256: string;
  driver: "local" | "s3";
  status: "Archived" | "Purged";
};

// ── Phase 8: dual-entity billing (hospital + pathology) ──

export type EntityType = "HOSPITAL" | "PATHOLOGY";

export type BillingEntityRecord = {
  id: string;
  code: string;
  name: string;
  legalName: string;
  type: EntityType;
  gstin: string | null;
  stateCode: string;
  invoicePrefix: string;
  exempt: boolean;
  gstRate: number;
  defaultSacCode: string;
  address?: string;
  bankAccount?: string;
  isActive: boolean;
};

export type EntityService = {
  id: string;
  description: string;
  amount: number;
  /** Which entity owns this service — a consultation is HSP, a test is PATH. */
  entityCode: string;
  department: string;
};

export type EntityBill = {
  id: string;
  billNo: string;
  entityCode: string;
  patientName: string;
  visitNo: string;
  placeOfSupply: string;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;
  paid: number;
  exempt: boolean;
  createdAt: string;
  /** Which entity's counter physically took the money — may not be the owner. */
  collectedBy?: string;
  discount?: number;
  lines: { description: string; amount: number }[];
};

export type InterEntityPosition = {
  collectorEntityCode: string;
  beneficiaryEntityCode: string;
  collected: number;
  remitted: number;
  outstanding: number;
  direction: string;
};

// ── Phase 9: per-entity credit, discount policy, refunds, statement ──

export type CreditStatus = "cash-only" | "ok" | "near-limit" | "blocked";

/** One account's credit line with one entity. Never shared across entities. */
export type EntityCreditLine = {
  accountCode: string;
  accountName: string;
  entityCode: string;
  /** 0 means cash only for this entity — not "unlimited". */
  creditLimit: number;
  outstanding: number;
};

export type EntityDiscountPolicy = {
  entityCode: string;
  autoApprovePct: number;
  approvalPct: number;
};

export type RefundPlanLeg = {
  collectorEntityCode: string;
  amount: number;
  interEntity: boolean;
};
