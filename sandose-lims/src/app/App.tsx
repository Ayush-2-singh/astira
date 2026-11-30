import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { BrowserRouter, Routes, Route, useNavigate, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Icon, EmptyState } from "@/components/ui";
import { pageCatalog, pageOrder, primaryNav, groupPages, groupDefault, getPageFromPath } from "@/lib/catalog";
import { todayIso, formatCurrency } from "@/lib/format";
import { initialApprovals, billingCases, initialReceipts, initialRanges, initialMasterRecords, initialPatients, initialLabOrders, initialSamples, initialResults, mockQcControls, mockQcSeries, mockReagents, mockReferrerAccounts, mockStatements, mockHomeJobs } from "@/lib/mockData";
import { exportCsv } from "@/lib/export";
import { api, mapApiResult } from "@/lib/api";
import type { AnalyzerMessage, ApprovalRecord, BillCase, GroupId, HomeCollectionJob, IntegrationStatus, LabOrder, ManageablePage, PageId, PatientRecord, PaymentLinkRecord, ReceiptRecord, RangeRecord, ReferrerAccount, ResultRecord, SampleRecord, ToastState } from "@/lib/types";
import { DiscountApprovalTool, type ApprovalFilters } from "@/features/approvals/DiscountApproval";
import { ApprovalDrawer, ConfirmDialog, QuickLookupDialog, AddMasterDialog, type Confirmation } from "@/features/approvals/Dialogs";
import { RevertDiscountTool, BillAfterTool, CancelReceiptTool } from "@/features/billing/BillingTools";
import { DualBillingTool } from "@/features/billing/DualBilling";
import { FhirHubTool } from "@/features/interop/FhirHub";
import { FhirExplorerTool } from "@/features/interop/FhirExplorer";
import { FhirMappingTool } from "@/features/interop/FhirMapping";
import { AbdmConsentTool } from "@/features/interop/AbdmConsent";
import { BillingEntitiesTool } from "@/features/billing/BillingEntities";
import { SwitchoverTool } from "@/features/admin/Switchover";
import { ReportTool } from "@/features/reports/ReportTool";
import { MasterManagementTool } from "@/features/masters/MasterTools";
import { ChangeSampleStatusTool, ChangeBarcodeTool } from "@/features/lab/LabTools";
import { PatientRegistrationTool, LabOrderTool, SampleCollectionTool, ResultEntryTool, ValidationTool, DispatchTool } from "@/features/lab/Phase2Tools";
import { AnalyzerInboxTool, IntegrationsHubTool } from "@/features/integrations/IntegrationsTools";
import { MisDashboardTool, QualityControlTool } from "@/features/mis/MisTools";
import { ReferrerPortalTool, HomeCollectionTool } from "@/features/portal/PortalTools";
import { PhlebotomyMobileTool } from "@/features/mobile/PhlebotomyMobile";
import { FranchiseInvoicingTool } from "@/features/business/FranchiseInvoicing";
import { ReportArchiveTool } from "@/features/reports/ReportArchive";
import { TransferRangesTool, TestAutoApproveTool, ConsentDownloadTool, initialAutoApproveTests, type AutoApproveRecord } from "@/features/admin/AdminTools";
import { Dashboard } from "@/pages/Dashboard";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { USE_MOCK } from "@/lib/api";
import { LoginScreen } from "@/features/auth/LoginScreen";

const queryClient = new QueryClient();

function isManageablePage(pageId: PageId): pageId is ManageablePage {
  return pageId === "paymentMode" || pageId === "consentMaster" || pageId === "histoTemplate" || pageId === "membershipMaster";
}

function Workspace() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();

  const initialPage = getPageFromPath(location.pathname);
  const isDashboardRoute = location.pathname === "/" || location.pathname === "/dashboard";
  const [activePage, setActivePage] = useState<PageId>(initialPage);
  const [activeGroup, setActiveGroup] = useState<GroupId>(pageCatalog[initialPage].group);
  const [showSessionNotice, setShowSessionNotice] = useState(true);
  const [useAlternateAccent, setUseAlternateAccent] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [pageSearch, setPageSearch] = useState("");
  const [pageSearchOpen, setPageSearchOpen] = useState(false);
  const [topLookup, setTopLookup] = useState("");
  const [quickLookupRecord, setQuickLookupRecord] = useState<BillCase | null>(null);
  const [billLookupSeed, setBillLookupSeed] = useState("");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmReason, setConfirmReason] = useState("");
  const [selectedApprovalId, setSelectedApprovalId] = useState<number | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [approvalFilters, setApprovalFilters] = useState<ApprovalFilters>({ fromDate: todayIso, toDate: todayIso, visit: "", patient: "", centre: "All centres", status: "Pending" });
  const [appliedApprovalFilters, setAppliedApprovalFilters] = useState<ApprovalFilters>({ fromDate: todayIso, toDate: todayIso, visit: "", patient: "", centre: "All centres", status: "Pending" });
  const [approvals, setApprovals] = useState<ApprovalRecord[]>(initialApprovals);
  const [receipts, setReceipts] = useState<ReceiptRecord[]>(initialReceipts);
  const [ranges, setRanges] = useState<RangeRecord[]>(initialRanges);
  const [autoApproveTests, setAutoApproveTests] = useState<AutoApproveRecord[]>(initialAutoApproveTests);
  const [masterRecords, setMasterRecords] = useState(initialMasterRecords);
  const [showAddMaster, setShowAddMaster] = useState(false);
  const [masterDraft, setMasterDraft] = useState("");
  const [billingActivities, setBillingActivities] = useState<Record<string, string>>({});
  // Live mode starts empty so the workflow screens never offer demo records the
  // API does not have; mock mode keeps the seeded sample data.
  const [patients, setPatients] = useState<PatientRecord[]>(USE_MOCK ? initialPatients : []);

  // Live mode: the workflow screens read the real patient/order lists.
  useEffect(() => {
    if (USE_MOCK) return;
    let cancelled = false;
    Promise.all([api.listPatients(), api.listOrders(), api.listResults()])
      .then(([apiPatients, apiOrders, apiResults]) => {
        if (cancelled) return;
        setResults(apiResults.map(mapApiResult));
        setPatients(
          apiPatients.map((p) => ({
            id: p.id,
            patientNo: p.patientNo,
            name: p.name,
            age: String(p.age),
            gender: p.gender,
            phone: p.phone,
            abhaId: p.abhaId ?? undefined,
            address: p.address ?? undefined,
            centre: p.centreId ?? "",
            registeredAt: p.createdAt.slice(0, 10),
            visits: 1,
          })),
        );
        setLabOrders(
          apiOrders.map((o) => ({
            id: o.id,
            labNo: o.labNo,
            visitNo: o.visitNo,
            patientNo: o.patient?.patientNo ?? "",
            patient: o.patient?.name ?? "",
            centre: o.centreId ?? "",
            tests: (o.samples ?? []).map((s) => s.test?.name ?? s.testId ?? "—"),
            department: "Biochemistry",
            priority: (o.priority as LabOrder["priority"]) ?? "Routine",
            status: (o.status as LabOrder["status"]) ?? "Ordered",
            orderedAt: new Date(o.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
            tatDue: o.tatDue ? new Date(o.tatDue).toLocaleString("en-IN") : "—",
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // A bridge scan adds results while the tab is open — refresh them when the lab
  // screens are opened or a review action happened, so counters match the server.
  const refreshResults = useCallback(async () => {
    if (USE_MOCK) return;
    const rows = await api.listResults().catch(() => null);
    if (rows) setResults(rows.map(mapApiResult));
  }, []);

  useEffect(() => {
    if (USE_MOCK) return;
    if (activePage === "resultEntry" || activePage === "validation" || activePage === "dispatch") {
      void refreshResults();
    }
  }, [activePage, refreshResults]);

  const [labOrders, setLabOrders] = useState<LabOrder[]>(initialLabOrders);
  const [samples, setSamples] = useState<SampleRecord[]>(initialSamples);
  const [results, setResults] = useState<ResultRecord[]>(USE_MOCK ? initialResults : []);
  const [analyzerMessages, setAnalyzerMessages] = useState<AnalyzerMessage[]>([]);
  const [paymentLinks, setPaymentLinks] = useState<PaymentLinkRecord[]>([]);
  const [qcSeries, setQcSeries] = useState<Record<string, number[]>>(mockQcSeries);
  const [referrerAccounts] = useState<ReferrerAccount[]>(mockReferrerAccounts);
  const [homeJobs, setHomeJobs] = useState<HomeCollectionJob[]>(mockHomeJobs);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus>({
    whatsapp: { provider: "dry-run", configured: false, note: "" },
    abdm: { environment: "sandbox", configured: false, note: "" },
    gst: { ratePercent: 5, sacCode: "999312", gstinConfigured: false },
    payments: { created: 0, paid: 0, live: false },
    analyzer: { protocol: "HL7 v2.5 + ASTM E1394", lastMessage: null },
    pdf: { engine: "pdfkit", nablStyled: true, eSignature: true },
  });
  const subnavRef = useRef<HTMLDivElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);

  const notify = useCallback((message: string, tone: ToastState["tone"] = "success") => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    const nextPage = getPageFromPath(location.pathname);
    setActivePage(nextPage);
    setActiveGroup(pageCatalog[nextPage].group);
  }, [location.pathname]);

  useEffect(() => {
    // The dashboard is not in pageCatalog, so it needs its own title.
    document.title = isDashboardRoute ? "Dashboard | SanDose LIMS" : `${pageCatalog[activePage].title} | SanDose LIMS`;
  }, [activePage, isDashboardRoute]);

  // Load integration connection state (mock in demo mode, live from /integrations/status)
  useEffect(() => {
    let alive = true;
    api
      .integrationStatus()
      .then((s) => {
        if (alive) setIntegrationStatus(s);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (activePage === "discountAfterBill" && billLookupSeed) setBillLookupSeed("");
  }, [activePage, billLookupSeed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmation(null);
        setConfirmReason("");
        setSelectedApprovalId(null);
        setQuickLookupRecord(null);
        setShowAddMaster(false);
        setUserMenuOpen(false);
        setNotificationsOpen(false);
        setPageSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const closeSearch = (event: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target as Node)) setPageSearchOpen(false);
    };
    document.addEventListener("mousedown", closeSearch);
    return () => document.removeEventListener("mousedown", closeSearch);
  }, []);

  const navigateToPage = useCallback(
    (pageId: PageId, groupOverride?: GroupId) => {
      setActivePage(pageId);
      setActiveGroup(groupOverride ?? pageCatalog[pageId].group);
      setMobileNavOpen(false);
      setPageSearch("");
      setPageSearchOpen(false);
      setShowAddMaster(false);
      navigate(pageCatalog[pageId].route);
    },
    [navigate]
  );

  const selectGroup = (groupId: GroupId) => {
    setActiveGroup(groupId);
    setMobileNavOpen(false);
    if (groupId !== "all" && groupDefault[groupId]) navigateToPage(groupDefault[groupId]!, groupId);
  };

  const approvalResults = useMemo(
    () =>
      approvals.filter((record) => {
        const filters = appliedApprovalFilters;
        const visitMatch = !filters.visit || record.visitNo.toLowerCase().includes(filters.visit.toLowerCase());
        const patientMatch = !filters.patient || `${record.patientNo} ${record.patient}`.toLowerCase().includes(filters.patient.toLowerCase());
        const centreMatch = filters.centre === "All centres" || record.centre === filters.centre;
        const statusMatch = filters.status === "All statuses" || record.status === filters.status;
        const startMatch = !filters.fromDate || record.createdDate >= filters.fromDate;
        const endMatch = !filters.toDate || record.createdDate <= filters.toDate;
        return visitMatch && patientMatch && centreMatch && statusMatch && startMatch && endMatch;
      }),
    [approvals, appliedApprovalFilters]
  );

  const selectedApproval = approvals.find((record) => record.id === selectedApprovalId) ?? null;
  const pageSearchResults = useMemo(() => {
    const query = pageSearch.trim().toLowerCase();
    if (!query) return [];
    return pageOrder.filter((id) => `${pageCatalog[id].title} ${pageCatalog[id].group}`.toLowerCase().includes(query)).slice(0, 7);
  }, [pageSearch]);

  const updateApprovalFilter = (key: keyof ApprovalFilters, value: string) => setApprovalFilters((current) => ({ ...current, [key]: value }));
  const resetApprovalFilters = () => {
    const reset = { fromDate: todayIso, toDate: todayIso, visit: "", patient: "", centre: "All centres", status: "Pending" };
    setApprovalFilters(reset);
    setAppliedApprovalFilters(reset);
  };

  const askDecision = (status: "Approved" | "Declined") => {
    if (!selectedApproval) return;
    if (status === "Declined" && decisionNote.trim().length < 4) {
      notify("Add a short decision note before declining this request.", "error");
      return;
    }
    const target = selectedApproval;
    setConfirmation({
      title: status === "Approved" ? "Approve this discount?" : "Decline this request?",
      description:
        status === "Approved"
          ? `${formatCurrency(target.discountAmount)} will be approved for ${target.patient}. This decision is recorded in the audit history.`
          : `The discount request for ${target.patient} will be marked as declined. The requester can review the decision note.`,
      confirmLabel: status === "Approved" ? "Approve discount" : "Decline request",
      danger: status === "Declined",
      onConfirm: async () => {
        await api.decideApproval(target.id, status, decisionNote.trim());
        setApprovals((current) => current.map((record) => (record.id === target.id ? { ...record, status, decisionNote: decisionNote.trim() } : record)));
        notify(status === "Approved" ? `Discount approved for ${target.patient}.` : `Discount request declined for ${target.patient}.`);
        setDecisionNote("");
      },
    });
  };

  const askRevert = (record: ApprovalRecord) =>
    setConfirmation({
      title: "Revert discount approval?",
      description: `The approval for ${record.labNo} will return to Pending. The original decision remains visible in the audit history.`,
      confirmLabel: "Revert approval",
      danger: true,
      onConfirm: async () => {
        await api.revertApproval(record.labNo);
        setApprovals((current) => current.map((item) => (item.id === record.id ? { ...item, status: "Pending" } : item)));
        notify(`Approval reverted for ${record.labNo}.`);
      },
    });

  const askCancelReceipt = (receipt: ReceiptRecord) => {
    setConfirmReason("");
    setConfirmation({
      title: `Cancel receipt ${receipt.receiptNo}?`,
      description: `This will mark the ${formatCurrency(receipt.amount)} receipt for ${receipt.patient} as cancelled. The original transaction will remain in the receipt history.`,
      confirmLabel: "Cancel receipt",
      danger: true,
      reasonPrompt: "Cancellation reason",
      reasonRequired: true,
      onConfirm: (reason) => {
        setReceipts((current) => current.map((item) => (item.id === receipt.id ? { ...item, status: "Cancelled", cancelReason: reason?.trim() } : item)));
        notify(`Receipt ${receipt.receiptNo} has been cancelled.`);
      },
    });
  };

  const submitBillAction = (payload: { kind: "discount" | "refund"; bill: BillCase; amount: number; reason: string; method: string }) => {
    const label = payload.kind === "discount" ? "discount" : "refund";
    setConfirmation({
      title: `Submit ${label} request?`,
      description: `${formatCurrency(payload.amount)} for ${payload.bill.patient} (${payload.bill.labNo}). Reason: ${payload.reason}. This request will be routed for authorization.`,
      confirmLabel: "Submit request",
      onConfirm: () => {
        setBillingActivities((current) => ({
          ...current,
          [payload.bill.labNo]: `${label === "discount" ? "Discount" : "Refund"} request for ${formatCurrency(payload.amount)} submitted for review${payload.kind === "refund" ? ` to ${payload.method}` : ""}.`,
        }));
        notify(`${label.charAt(0).toUpperCase()}${label.slice(1)} request submitted for review.`);
      },
    });
  };

  const toggleAutoApprove = (id: string) => {
    setAutoApproveTests((current) => current.map((test) => (test.id === id ? { ...test, enabled: !test.enabled } : test)));
    const target = autoApproveTests.find((test) => test.id === id);
    if (target) notify(`${target.test} auto-approval ${target.enabled ? "disabled" : "enabled"}.`);
  };

  const toggleMasterRecord = (pageId: ManageablePage, id: string) => {
    setMasterRecords((current) => ({
      ...current,
      [pageId]: current[pageId].map((record) => (record.id === id ? { ...record, active: !record.active, updated: "Just now" } : record)),
    }));
    const target = masterRecords[pageId].find((record) => record.id === id);
    if (target) notify(`${target.name} ${target.active ? "deactivated" : "activated"}.`);
  };

  const addMasterRecord = () => {
    if (!isManageablePage(activePage)) return;
    const name = masterDraft.trim();
    if (!name) {
      notify("Enter a name for the new record.", "error");
      return;
    }
    const pageId = activePage;
    const code = `${pageId.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-4)}`;
    setMasterRecords((current) => ({
      ...current,
      [pageId]: [{ id: `${pageId}-${Date.now()}`, code, name, detail: "Newly configured", active: true, updated: "Just now" }, ...current[pageId]],
    }));
    setMasterDraft("");
    setShowAddMaster(false);
    notify(`${name} added to ${pageCatalog[pageId].shortTitle}.`);
  };

  const submitTopLookup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = topLookup.trim().toLowerCase();
    const match = billingCases.find((bill) => [bill.labNo, bill.visitNo, bill.patientNo].some((value) => value.toLowerCase() === query));
    if (!query) {
      notify("Enter a visit number, patient number or barcode.", "error");
      return;
    }
    if (!match) {
      notify("No record found for that visit or barcode.", "info");
      return;
    }
    setQuickLookupRecord(match);
    setTopLookup("");
  };

  const subnavPages = groupPages[activeGroup];
  const pendingCount = approvals.filter((a) => a.status === "Pending").length;

  const renderTool = () => {
    switch (activePage) {
      case "phlebotomyMobile":
        return (
          <PhlebotomyMobileTool
            jobs={homeJobs}
            onStatus={(id, status) => setHomeJobs((cur) => cur.map((j) => (j.id === id ? { ...j, status } : j)))}
            notify={notify}
          />
        );
      case "referrerPortal":
        return <ReferrerPortalTool accounts={referrerAccounts} statements={mockStatements} notify={notify} />;
      case "dualBilling":
        return <DualBillingTool notify={notify} />;
      case "fhirHub":
        return <FhirHubTool notify={notify} />;
      case "fhirResources":
        return <FhirExplorerTool notify={notify} />;
      case "fhirMapping":
        return <FhirMappingTool />;
      case "abdmConsent":
        return <AbdmConsentTool notify={notify} />;
      case "billingEntities":
        return <BillingEntitiesTool notify={notify} />;
      case "switchover":
        return <SwitchoverTool notify={notify} />;
      case "franchiseInvoicing":
        return <FranchiseInvoicingTool accounts={referrerAccounts} notify={notify} />;
      case "reportArchive":
        return <ReportArchiveTool notify={notify} />;
      case "homeCollection":
        return (
          <HomeCollectionTool
            jobs={homeJobs}
            onCreate={(j) => setHomeJobs((cur) => [j, ...cur])}
            onAssign={(id, phleb) => setHomeJobs((cur) => cur.map((j) => (j.id === id ? { ...j, phlebotomist: phleb || undefined } : j)))}
            onStatus={(id, status) => setHomeJobs((cur) => cur.map((j) => (j.id === id ? { ...j, status } : j)))}
            notify={notify}
          />
        );
      case "misDashboard":
        return <MisDashboardTool />;
      case "qualityControl":
        return (
          <QualityControlTool
            controls={mockQcControls}
            series={qcSeries}
            reagents={mockReagents}
            onMeasure={(id, value) => setQcSeries((cur) => ({ ...cur, [id]: [...(cur[id] ?? []), value] }))}
            notify={notify}
          />
        );
      case "analyzerInbox":
        return <AnalyzerInboxTool messages={analyzerMessages} onImport={(m) => setAnalyzerMessages((cur) => [m, ...cur])} notify={notify} />;
      case "integrationsHub":
        return (
          <IntegrationsHubTool
            status={integrationStatus}
            paymentLinks={paymentLinks}
            onCreateLink={(l) => setPaymentLinks((cur) => [l, ...cur])}
            notify={notify}
            onNavigate={(p) => navigateToPage(p)}
          />
        );
      case "patientRegistration":
        return (
          <PatientRegistrationTool
            patients={patients}
            onRegister={(p) => setPatients((cur) => [p, ...cur])}
            notify={notify}
            centreId={user?.centre}
          />
        );
      case "labOrder":
        return (
          <LabOrderTool
            orders={labOrders}
            patients={patients}
            onCreate={(o) => setLabOrders((cur) => [o, ...cur])}
            onStatus={(id, s) => setLabOrders((cur) => cur.map((o) => (o.id === id ? { ...o, status: s } : o)))}
            notify={notify}
            centreId={user?.centre}
          />
        );
      case "sampleCollection":
        return <SampleCollectionTool samples={samples} onCollect={(s) => setSamples((cur) => [s, ...cur])} notify={notify} />;
      case "resultEntry":
        return (
          <ResultEntryTool
            results={results}
            onEnter={(r) => {
              setResults((cur) => [r, ...cur]);
              void refreshResults();
            }}
            notify={notify}
          />
        );
      case "validation":
        return (
          <ValidationTool
            results={results}
            onValidate={async (id) => {
              if (!USE_MOCK) await api.validateResult(id);
              setResults((cur) => cur.map((r) => (r.id === id ? { ...r, status: "Validated" as const } : r)));
              void refreshResults();
            }}
            notify={notify}
          />
        );
      case "dispatch":
        return (
          <DispatchTool
            results={results}
            onDispatch={async (id, channel) => {
              if (!USE_MOCK) await api.dispatchResult(id, channel);
              setResults((cur) => cur.map((r) => (r.id === id ? { ...r, status: "Dispatched" as const } : r)));
              void refreshResults();
            }}
            notify={notify}
          />
        );
      case "discountApproval":
        return (
          <DiscountApprovalTool
            records={approvals}
            filters={approvalFilters}
            results={approvalResults}
            onChange={updateApprovalFilter}
            onSearch={() => setAppliedApprovalFilters(approvalFilters)}
            onReset={resetApprovalFilters}
            onReview={(id) => {
              setSelectedApprovalId(id);
              setDecisionNote("");
            }}
            onExport={() => {
              const rows = approvalResults.map((record) => ({
                "Lab number": record.labNo,
                "Visit number": record.visitNo,
                Patient: record.patient,
                Centre: record.centre,
                "Bill amount": record.billAmount,
                Discount: record.discountAmount,
                "Requested by": record.requestedBy,
                Status: record.status,
              }));
              if (!exportCsv(`discount-approvals-${todayIso}.csv`, rows)) notify("There are no requests to export.", "info");
            }}
          />
        );
      case "transferRanges":
        return <TransferRangesTool ranges={ranges} setRanges={setRanges} notify={notify} />;
      case "revertDiscount":
        return <RevertDiscountTool records={approvals} onRevert={askRevert} notify={notify} />;
      case "testAutoApprove":
        return <TestAutoApproveTool tests={autoApproveTests} onToggle={toggleAutoApprove} />;
      case "discountAfterBill":
        return <BillAfterTool kind="discount" cases={billingCases} activities={billingActivities} notify={notify} onSubmit={submitBillAction} initialQuery={billLookupSeed} />;
      case "refundAfterBill":
        return <BillAfterTool kind="refund" cases={billingCases} activities={billingActivities} notify={notify} onSubmit={submitBillAction} />;
      case "cancelReceipt":
        return <CancelReceiptTool receipts={receipts} onCancel={askCancelReceipt} notify={notify} />;
      case "collectionReport":
      case "collectionDeptWise":
      case "collectionClientWise":
      case "collectionItemWise":
      case "collectionUserWise":
      case "discountReport":
      case "discountReportType":
      case "outstandingReport":
        return <ReportTool key={activePage} pageId={activePage} />;
      case "downloadConsent":
        return <ConsentDownloadTool cases={billingCases} notify={notify} />;
      case "changeSampleStatus":
        return <ChangeSampleStatusTool cases={billingCases} notify={notify} />;
      case "changeBarcode":
        return <ChangeBarcodeTool cases={billingCases} notify={notify} />;
      case "paymentMode":
      case "consentMaster":
      case "histoTemplate":
      case "membershipMaster":
        return (
          <MasterManagementTool
            pageId={activePage}
            records={masterRecords[activePage]}
            onToggle={(id) => toggleMasterRecord(activePage, id)}
            onAdd={() => {
              setMasterDraft("");
              setShowAddMaster(true);
            }}
          />
        );
      default:
        return <EmptyState title="Choose a workspace" detail="Select a tool from the navigation above." />;
    }
  };

  const isDashboard = isDashboardRoute;

  // Live mode has no default user: nothing but /auth/login works without a token.
  if (!USE_MOCK && !user) return <LoginScreen />;

  return (
    <div className={`app-root ${useAlternateAccent ? "alternate-accent" : ""}`}>
      {showSessionNotice && (
        <div className="session-notice">
          <span className="notice-dot" />
          <p>
            Your account will be locked on <strong>30 Nov 2026 at 15:00</strong>
          </p>
          <button className="notice-dismiss" type="button" aria-label="Dismiss account notice" onClick={() => setShowSessionNotice(false)}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      <header className="app-header">
        <a
          className="brand-block"
          href={pageCatalog.discountApproval.route}
          onClick={(event) => {
            event.preventDefault();
            navigateToPage("discountApproval", "administrator");
          }}
          aria-label="SanDose LIMS home"
        >
          <span className="brand-mark">
            <span />
            <i />
          </span>
          <span className="brand-wordmark">
            <strong>SanDose</strong>
            <small>LAB MANAGEMENT</small>
          </span>
        </a>
        <div className="header-main">
          <div className="header-context">
            <label className="site-select-wrap" aria-label="Active centre">
              <span className="site-mark">
                <Icon name="home" size={15} />
              </span>
              <select className="site-select" defaultValue="13817 · LAPETOS HEALTHCARE" aria-label="Select organization">
                <option>13817 · LAPETOS HEALTHCARE</option>
                <option>13818 · LAPETOS DIAGNOSTICS</option>
                <option>13819 · LAPETOS NORTH REGION</option>
              </select>
              <Icon name="chevronDown" size={14} />
            </label>
            <form className="quick-lookup" onSubmit={submitTopLookup}>
              <Icon name="scan" size={16} />
              <input aria-label="Find visit or barcode" placeholder="Visit no. / Barcode no." value={topLookup} onChange={(event) => setTopLookup(event.target.value)} />
              <button type="submit" aria-label="Search visit or barcode">
                <Icon name="search" size={17} />
              </button>
            </form>
          </div>
          <div className="header-tools">
            <button className="icon-button header-tool-button" type="button" aria-label="Change accent color" title="Change accent color" onClick={() => setUseAlternateAccent((value) => !value)}>
              <Icon name="palette" size={18} />
            </button>
            <div className="popover-wrap">
              <button
                className={`icon-button header-tool-button ${notificationsOpen ? "is-open" : ""}`}
                type="button"
                aria-label="Notifications"
                title="Notifications"
                onClick={() => {
                  setNotificationsOpen((value) => !value);
                  setUserMenuOpen(false);
                }}
              >
                <Icon name="bell" size={18} />
                <span className="notification-dot" />
              </button>
              {notificationsOpen && (
                <div className="header-popover notification-popover">
                  <strong>Notifications</strong>
                  <p className="notification-item">
                    <span className="notification-line" />
                    {pendingCount} discount requests are waiting for review.
                  </p>
                  <p className="notification-item">
                    <span className="notification-line muted" />
                    Reference ranges last synced 20 Nov 2026.
                  </p>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      setNotificationsOpen(false);
                      navigateToPage("discountApproval", "administrator");
                    }}
                  >
                    View approval queue <Icon name="chevronRight" size={14} />
                  </button>
                </div>
              )}
            </div>
            <button className="language-button" type="button" onClick={() => notify("English is the current display language.", "info")} aria-label="Current language English">
              <span className="flag-mark">EN</span>
              <span>EN</span>
            </button>
            <div className="popover-wrap">
              <button
                className={`user-trigger ${userMenuOpen ? "is-open" : ""}`}
                type="button"
                onClick={() => {
                  setUserMenuOpen((value) => !value);
                  setNotificationsOpen(false);
                }}
                aria-expanded={userMenuOpen}
              >
                <span className="user-avatar">
                  <Icon name="user" size={17} />
                </span>
                <span className="user-name">
                  <strong>{user?.name ?? "LAPETOS-Admin"}</strong>
                  <small>{user?.role ?? "Administrator"}</small>
                </span>
                <Icon name="chevronDown" size={14} />
              </button>
              {userMenuOpen && (
                <div className="header-popover user-popover">
                  <div className="popover-user">
                    <span className="user-avatar">
                      <Icon name="user" size={17} />
                    </span>
                    <div>
                      <strong>{user?.name ?? "LAPETOS-Admin"}</strong>
                      <small>{user?.role ?? "Administrator"} access</small>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      notify("Profile settings are managed by your organization administrator.", "info");
                    }}
                  >
                    <Icon name="user" size={15} /> Profile settings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      logout();
                      notify("You have been signed out.", "info");
                    }}
                  >
                    <Icon name="lock" size={15} /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <nav className={`primary-nav ${mobileNavOpen ? "mobile-open" : ""}`} aria-label="Main navigation">
        <button className="mobile-nav-toggle" type="button" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen((value) => !value)}>
          <Icon name={mobileNavOpen ? "close" : "menu"} size={18} />
          <span>{mobileNavOpen ? "Close menu" : "Menu"}</span>
        </button>
        <div className="primary-nav-list">
          <button className={`primary-nav-item ${isDashboard ? "active" : ""}`} type="button" onClick={() => navigate("/")}>
            <Icon name="grid" size={16} />
            <span>Dashboard</span>
          </button>
          {primaryNav.map((item) => (
            <button key={item.id} className={`primary-nav-item ${activeGroup === item.id && !isDashboard ? "active" : ""}`} type="button" onClick={() => selectGroup(item.id)}>
              <Icon name={item.icon} size={16} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </nav>

      {!isDashboard && (
        <div className="secondary-nav">
          <button className="scroll-nav-button" type="button" aria-label="Scroll navigation left" onClick={() => subnavRef.current?.scrollBy({ left: -280, behavior: "smooth" })}>
            <Icon name="chevronLeft" size={17} />
          </button>
          <div className="secondary-nav-scroll" ref={subnavRef}>
            {subnavPages.map((id) => (
              <button key={id} type="button" className={`secondary-nav-item ${activePage === id ? "active" : ""}`} onClick={() => navigateToPage(id, activeGroup)} title={pageCatalog[id].title}>
                <Icon name={pageCatalog[id].icon} size={14} />
                <span>{pageCatalog[id].shortTitle}</span>
              </button>
            ))}
          </div>
          <button className="scroll-nav-button" type="button" aria-label="Scroll navigation right" onClick={() => subnavRef.current?.scrollBy({ left: 280, behavior: "smooth" })}>
            <Icon name="chevronRight" size={17} />
          </button>
          <div className="page-search-wrap" ref={searchWrapRef}>
            <Icon name="search" size={16} />
            <input
              aria-label="Search pages"
              placeholder="Search pages"
              value={pageSearch}
              onFocus={() => setPageSearchOpen(true)}
              onChange={(event) => {
                setPageSearch(event.target.value);
                setPageSearchOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && pageSearchResults[0]) {
                  event.preventDefault();
                  navigateToPage(pageSearchResults[0]);
                }
              }}
            />
            {pageSearchOpen && pageSearch.trim() && (
              <div className="page-search-results">
                {pageSearchResults.length ? (
                  pageSearchResults.map((id) => (
                    <button key={id} type="button" onClick={() => navigateToPage(id)}>
                      <span className="search-result-icon">
                        <Icon name={pageCatalog[id].icon} size={15} />
                      </span>
                      <span>
                        <strong>{pageCatalog[id].shortTitle}</strong>
                        <small>{primaryNav.find((item) => item.id === pageCatalog[id].group)?.label ?? "Workspace"}</small>
                      </span>
                      <Icon name="chevronRight" size={14} />
                    </button>
                  ))
                ) : (
                  <p>No pages found</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <main className="workspace-main">
        <div className="workspace-content" key={isDashboard ? "dashboard" : activePage}>
          {isDashboard ? (
            <>
              <div className="workspace-heading">
                <div className="heading-icon">
                  <Icon name="grid" size={20} />
                </div>
                <div className="heading-copy">
                  <div className="breadcrumbs">
                    <Icon name="home" size={13} />
                    <span>Workspace</span>
                    <Icon name="chevronRight" size={12} />
                    <span>Dashboard</span>
                  </div>
                  <h1>Dashboard</h1>
                  <p>Overview of approvals, collections and outstanding balances.</p>
                </div>
                <div className="workspace-status">
                  <span className="online-dot" />
                  <span>Secure workspace</span>
                  <span className="status-divider" /> <span>Centre 13817</span>
                </div>
              </div>
              <div className="workspace-rule" />
              <Dashboard onNavigate={(p) => navigateToPage(p)} pendingCount={pendingCount} labStats={{ orders: labOrders.length, samples: samples.length, pendingValidation: results.filter((r) => r.status === "Entered").length, readyDispatch: results.filter((r) => r.status === "Validated").length }} />
            </>
          ) : (
            <>
              <div className="workspace-heading">
                <div className="heading-icon">
                  <Icon name={pageCatalog[activePage].icon} size={20} />
                </div>
                <div className="heading-copy">
                  <div className="breadcrumbs">
                    <Icon name="home" size={13} />
                    <span>Workspace</span>
                    <Icon name="chevronRight" size={12} />
                    <span>{primaryNav.find((item) => item.id === activeGroup)?.label ?? "All Menu"}</span>
                  </div>
                  <h1>{pageCatalog[activePage].title}</h1>
                  <p>{pageCatalog[activePage].description}</p>
                </div>
                <div className="workspace-status">
                  <span className="online-dot" />
                  <span>Secure workspace</span>
                  <span className="status-divider" /> <span>Centre 13817</span>
                </div>
              </div>
              <div className="workspace-rule" />
              {renderTool()}
            </>
          )}
          <footer className="app-footer">
            <span>
              SanDose LIMS <span className="footer-divider">/</span> Lapetos Healthcare
            </span>
            <span>
              <Icon name="lock" size={13} /> Authorized access only
            </span>
          </footer>
        </div>
      </main>

      {selectedApproval && <ApprovalDrawer record={selectedApproval} note={decisionNote} onNoteChange={setDecisionNote} onClose={() => setSelectedApprovalId(null)} onDecision={askDecision} />}
      {confirmation && (
        <ConfirmDialog
          confirmation={confirmation}
          reason={confirmReason}
          onReasonChange={setConfirmReason}
          onClose={() => {
            setConfirmation(null);
            setConfirmReason("");
          }}
          onConfirm={() => {
            confirmation.onConfirm(confirmReason.trim());
            setConfirmation(null);
            setConfirmReason("");
          }}
        />
      )}
      {quickLookupRecord && (
        <QuickLookupDialog
          bill={quickLookupRecord}
          onClose={() => setQuickLookupRecord(null)}
          onOpen={() => {
            setBillLookupSeed(quickLookupRecord.labNo);
            setQuickLookupRecord(null);
            navigateToPage("discountAfterBill", "administrator");
          }}
        />
      )}
      {showAddMaster && isManageablePage(activePage) && <AddMasterDialog title={pageCatalog[activePage].shortTitle} value={masterDraft} onChange={setMasterDraft} onClose={() => setShowAddMaster(false)} onSave={addMasterRecord} />}
      {toast && (
        <div className={`toast toast-${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"} aria-live="polite">
          <span className="toast-icon">
            <Icon name={toast.tone === "success" ? "check" : "info"} size={17} />
          </span>
          <span>{toast.message}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setToast(null)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/*" element={<Workspace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
