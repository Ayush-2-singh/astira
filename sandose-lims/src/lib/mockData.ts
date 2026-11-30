import type { ApprovalRecord, BillCase, ManageablePage, MasterRecord, RangeRecord, ReceiptRecord } from "./types";
import { todayIso } from "./format";

export const centres = ["Booking Centre", "Banjara Hills", "Jubilee Hills", "Secunderabad", "Madhapur"];
export const departments = ["All departments", "Biochemistry", "Clinical Pathology", "Haematology", "Immunology", "Microbiology"];
export const employees = ["All employees", "L. Anitha", "M. Farooq", "S. Rao", "K. Nair"];
export const machines = ["Architect i1000", "Cobas 6000", "Sysmex XN-1000", "Beckman AU680", "Select a machine"];

export const initialApprovals: ApprovalRecord[] = [
  { id: 1, labNo: "LAB-861274", visitNo: "VIS-24188", patientNo: "PAT-09821", patient: "Pooja Reddy", centre: "Banjara Hills", test: "Thyroid profile, Vitamin D", requestedBy: "L. Anitha", requestedAt: "11:42 AM", createdDate: todayIso, billAmount: 4350, discountAmount: 580, reason: "Corporate patient rate adjustment", status: "Pending" },
  { id: 2, labNo: "LAB-861258", visitNo: "VIS-24174", patientNo: "PAT-11403", patient: "Rahul Verma", centre: "Jubilee Hills", test: "Complete blood count, Ferritin", requestedBy: "M. Farooq", requestedAt: "11:19 AM", createdDate: todayIso, billAmount: 2260, discountAmount: 260, reason: "Approved package rate not applied at billing", status: "Pending" },
  { id: 3, labNo: "LAB-861230", visitNo: "VIS-24161", patientNo: "PAT-08316", patient: "Meera Sharma", centre: "Secunderabad", test: "HbA1c, Lipid profile", requestedBy: "S. Rao", requestedAt: "10:56 AM", createdDate: todayIso, billAmount: 1820, discountAmount: 220, reason: "Patient loyalty benefit", status: "Approved" },
  { id: 4, labNo: "LAB-861201", visitNo: "VIS-24140", patientNo: "PAT-10276", patient: "Arjun Nair", centre: "Madhapur", test: "Liver function, Renal profile", requestedBy: "K. Nair", requestedAt: "10:22 AM", createdDate: todayIso, billAmount: 2960, discountAmount: 420, reason: "Correction to quoted rate", status: "Pending" },
  { id: 5, labNo: "LAB-861188", visitNo: "VIS-24119", patientNo: "PAT-06721", patient: "Sana Iqbal", centre: "Banjara Hills", test: "Allergy screening panel", requestedBy: "L. Anitha", requestedAt: "09:48 AM", createdDate: todayIso, billAmount: 5100, discountAmount: 680, reason: "Service recovery adjustment", status: "Declined" },
];

export const billingCases: BillCase[] = [
  { labNo: "LAB-861274", visitNo: "VIS-24188", patientNo: "PAT-09821", patient: "Pooja Reddy", centre: "Banjara Hills", billAmount: 4350, paidAmount: 4350, balance: 0, items: ["Thyroid profile", "Vitamin D 25-OH", "Collection charge"], date: todayIso },
  { labNo: "LAB-861258", visitNo: "VIS-24174", patientNo: "PAT-11403", patient: "Rahul Verma", centre: "Jubilee Hills", billAmount: 2260, paidAmount: 2000, balance: 260, items: ["Complete blood count", "Ferritin"], date: todayIso },
  { labNo: "LAB-861230", visitNo: "VIS-24161", patientNo: "PAT-08316", patient: "Meera Sharma", centre: "Secunderabad", billAmount: 1820, paidAmount: 1820, balance: 0, items: ["HbA1c", "Lipid profile"], date: todayIso },
];

export const initialReceipts: ReceiptRecord[] = [
  { id: "r1", receiptNo: "RC-582441", labNo: "LAB-861274", patient: "Pooja Reddy", centre: "Banjara Hills", rateType: "Corporate", mode: "UPI", amount: 4350, date: todayIso, time: "11:42 AM", status: "Active" },
  { id: "r2", receiptNo: "RC-582429", labNo: "LAB-861258", patient: "Rahul Verma", centre: "Jubilee Hills", rateType: "Standard", mode: "Card", amount: 2000, date: todayIso, time: "11:19 AM", status: "Active" },
  { id: "r3", receiptNo: "RC-582406", labNo: "LAB-861230", patient: "Meera Sharma", centre: "Secunderabad", rateType: "Standard", mode: "Cash", amount: 1820, date: todayIso, time: "10:56 AM", status: "Active" },
  { id: "r4", receiptNo: "RC-582391", labNo: "LAB-861201", patient: "Arjun Nair", centre: "Madhapur", rateType: "Corporate", mode: "UPI", amount: 2540, date: todayIso, time: "10:22 AM", status: "Cancelled" },
];

export const initialRanges: RangeRecord[] = [
  { id: "m1", test: "TSH", centre: "Banjara Hills", machine: "Architect i1000", low: "0.35", high: "4.94", unit: "uIU/mL", updated: "20 Nov 2026" },
  { id: "m2", test: "Free T4", centre: "Banjara Hills", machine: "Architect i1000", low: "0.70", high: "1.48", unit: "ng/dL", updated: "20 Nov 2026" },
  { id: "m3", test: "Vitamin D 25-OH", centre: "Jubilee Hills", machine: "Cobas 6000", low: "30", high: "100", unit: "ng/mL", updated: "18 Nov 2026" },
  { id: "m4", test: "HbA1c", centre: "Secunderabad", machine: "Beckman AU680", low: "4.0", high: "5.6", unit: "%", updated: "16 Nov 2026" },
  { id: "m5", test: "Creatinine", centre: "Madhapur", machine: "Cobas 6000", low: "0.6", high: "1.2", unit: "mg/dL", updated: "14 Nov 2026" },
];

export const initialMasterRecords: Record<ManageablePage, MasterRecord[]> = {
  paymentMode: [
    { id: "pm1", code: "CASH", name: "Cash", detail: "Front desk collection", active: true, updated: "21 Nov 2026" },
    { id: "pm2", code: "UPI", name: "UPI", detail: "QR and UPI apps", active: true, updated: "20 Nov 2026" },
    { id: "pm3", code: "CARD", name: "Credit / debit card", detail: "POS terminal", active: true, updated: "20 Nov 2026" },
    { id: "pm4", code: "INS", name: "Insurance", detail: "Third-party payer", active: false, updated: "12 Nov 2026" },
  ],
  consentMaster: [
    { id: "cf1", code: "CF-001", name: "Routine laboratory testing", detail: "General diagnostics / v3.2", active: true, updated: "19 Nov 2026" },
    { id: "cf2", code: "CF-002", name: "HIV testing consent", detail: "Special testing / v2.1", active: true, updated: "15 Nov 2026" },
    { id: "cf3", code: "CF-003", name: "Genetic testing consent", detail: "Molecular diagnostics / v1.4", active: true, updated: "11 Nov 2026" },
  ],
  histoTemplate: [
    { id: "ht1", code: "HIS-014", name: "Biopsy - small specimen", detail: "Histopathology / v4.1", active: true, updated: "18 Nov 2026" },
    { id: "ht2", code: "HIS-021", name: "Cytology - fluid analysis", detail: "Cytology / v2.8", active: true, updated: "17 Nov 2026" },
    { id: "ht3", code: "HIS-032", name: "Tissue processing", detail: "Histopathology / v1.9", active: false, updated: "08 Nov 2026" },
  ],
  membershipMaster: [
    { id: "mb1", code: "FAMILY-01", name: "Family Health Plan", detail: "10% eligible test benefit", active: true, updated: "21 Nov 2026" },
    { id: "mb2", code: "CORP-04", name: "Corporate Wellness", detail: "Contract pricing enabled", active: true, updated: "19 Nov 2026" },
    { id: "mb3", code: "LOYAL-02", name: "Patient Loyalty", detail: "5% eligible test benefit", active: true, updated: "13 Nov 2026" },
  ],
};

// ── Phase 2: Core Lab Workflow mock data ──

import type { PatientRecord, LabOrder, SampleRecord, ResultRecord } from "./types";

export const initialPatients: PatientRecord[] = [
  { id: "p1", patientNo: "PAT-09821", name: "Pooja Reddy", age: "32", gender: "Female", phone: "98490 12345", abhaId: "91-2345-6789-0123", address: "Banjara Hills, Hyderabad", centre: "Banjara Hills", registeredAt: todayIso, visits: 4 },
  { id: "p2", patientNo: "PAT-11403", name: "Rahul Verma", age: "45", gender: "Male", phone: "98491 23456", abhaId: "91-3456-7890-1234", address: "Jubilee Hills, Hyderabad", centre: "Jubilee Hills", registeredAt: todayIso, visits: 2 },
  { id: "p3", patientNo: "PAT-08316", name: "Meera Sharma", age: "58", gender: "Female", phone: "98492 34567", address: "Secunderabad", centre: "Secunderabad", registeredAt: todayIso, visits: 7 },
  { id: "p4", patientNo: "PAT-10276", name: "Arjun Nair", age: "29", gender: "Male", phone: "98493 45678", abhaId: "91-4567-8901-2345", address: "Madhapur, Hyderabad", centre: "Madhapur", registeredAt: todayIso, visits: 1 },
];

export const initialLabOrders: LabOrder[] = [
  { id: "o1", labNo: "LAB-861274", visitNo: "VIS-24188", patientNo: "PAT-09821", patient: "Pooja Reddy", centre: "Banjara Hills", tests: ["Thyroid profile", "Vitamin D 25-OH"], department: "Immunology", priority: "Routine", status: "In Process", orderedAt: "09:15 AM", tatDue: "Today, 05:00 PM" },
  { id: "o2", labNo: "LAB-861258", visitNo: "VIS-24174", patientNo: "PAT-11403", patient: "Rahul Verma", centre: "Jubilee Hills", tests: ["Complete blood count", "Ferritin"], department: "Haematology", priority: "Urgent", status: "Collected", orderedAt: "09:40 AM", tatDue: "Today, 01:00 PM" },
  { id: "o3", labNo: "LAB-861230", visitNo: "VIS-24161", patientNo: "PAT-08316", patient: "Meera Sharma", centre: "Secunderabad", tests: ["HbA1c", "Lipid profile"], department: "Biochemistry", priority: "Routine", status: "Verified", orderedAt: "08:30 AM", tatDue: "Today, 03:00 PM" },
  { id: "o4", labNo: "LAB-861201", visitNo: "VIS-24140", patientNo: "PAT-10276", patient: "Arjun Nair", centre: "Madhapur", tests: ["Liver function", "Renal profile"], department: "Biochemistry", priority: "STAT", status: "Ordered", orderedAt: "10:05 AM", tatDue: "Today, 12:00 PM" },
];

export const initialSamples: SampleRecord[] = [
  { id: "s1", barcode: "BC-861274-01", labNo: "LAB-861274", patient: "Pooja Reddy", test: "Thyroid profile", department: "Immunology", status: "In Process", collectedAt: "09:20 AM", collector: "L. Anitha" },
  { id: "s2", barcode: "BC-861274-02", labNo: "LAB-861274", patient: "Pooja Reddy", test: "Vitamin D 25-OH", department: "Immunology", status: "Collected", collectedAt: "09:22 AM", collector: "L. Anitha" },
  { id: "s3", barcode: "BC-861258-01", labNo: "LAB-861258", patient: "Rahul Verma", test: "Complete blood count", department: "Haematology", status: "Received", collectedAt: "09:45 AM", collector: "M. Farooq" },
  { id: "s4", barcode: "BC-861230-01", labNo: "LAB-861230", patient: "Meera Sharma", test: "HbA1c", department: "Biochemistry", status: "Verified", collectedAt: "08:35 AM", collector: "S. Rao" },
];

export const initialResults: ResultRecord[] = [
  { id: "r1", labNo: "LAB-861230", patient: "Meera Sharma", test: "HbA1c", department: "Biochemistry", machine: "Beckman AU680", value: "6.8", unit: "%", refLow: "4.0", refHigh: "5.6", flag: "High", status: "Entered", enteredBy: "S. Rao", enteredAt: "10:15 AM" },
  { id: "r2", labNo: "LAB-861230", patient: "Meera Sharma", test: "Lipid profile", department: "Biochemistry", machine: "Beckman AU680", value: "182", unit: "mg/dL", refLow: "0", refHigh: "200", flag: "Normal", status: "Entered", enteredBy: "S. Rao", enteredAt: "10:18 AM" },
  { id: "r3", labNo: "LAB-861274", patient: "Pooja Reddy", test: "TSH", department: "Immunology", machine: "Architect i1000", value: "5.2", unit: "uIU/mL", refLow: "0.35", refHigh: "4.94", flag: "High", status: "Entered", enteredBy: "L. Anitha", enteredAt: "11:05 AM" },
  { id: "r4", labNo: "LAB-861258", patient: "Rahul Verma", test: "Ferritin", department: "Haematology", machine: "Sysmex XN-1000", value: "28", unit: "ng/mL", refLow: "30", refHigh: "400", flag: "Low", status: "Entered", enteredBy: "M. Farooq", enteredAt: "11:20 AM" },
];

export const testCatalog = [
  { code: "HEM-001", name: "Complete blood count", dept: "Haematology", price: 450 },
  { code: "BIO-014", name: "Glucose, fasting", dept: "Biochemistry", price: 120 },
  { code: "BIO-026", name: "Creatinine", dept: "Biochemistry", price: 180 },
  { code: "IMM-031", name: "TSH", dept: "Immunology", price: 380 },
  { code: "BIO-048", name: "Liver function panel", dept: "Biochemistry", price: 650 },
  { code: "HEM-012", name: "HbA1c", dept: "Biochemistry", price: 420 },
];

// ── Phase 4: MIS + QC mock data ──

export const mockTatTrend = Array.from({ length: 14 }, (_, i) => {
  const d = new Date(Date.now() - (13 - i) * 86400000);
  const total = 42 + ((i * 7) % 23);
  const breached = (i % 4 === 0 ? 3 : 1) + ((i * 3) % 2);
  return {
    date: d.toISOString().slice(0, 10),
    total,
    breached,
    stat: 6 + (i % 5),
    compliance: Math.round(((total - breached) / total) * 100),
  };
});

export const mockDepartmentLoad = [
  { department: "Biochemistry", pending: 14, done: 186 },
  { department: "Haematology", pending: 9, done: 142 },
  { department: "Immunology", pending: 11, done: 98 },
  { department: "Clinical Pathology", pending: 4, done: 74 },
  { department: "Microbiology", pending: 6, done: 41 },
];

export const mockRevenueByCentre = [
  { code: "13817", centre: "Banjara Hills", collected: 96800, receipts: 61 },
  { code: "13818", centre: "Jubilee Hills", collected: 74200, receipts: 48 },
  { code: "13819", centre: "Secunderabad", collected: 51300, receipts: 39 },
  { code: "13820", centre: "Madhapur", collected: 26600, receipts: 22 },
];

export const mockReferrers = [
  { doctor: "Dr. S. Menon", visits: 38, patients: 34, revenue: 128400, avgPerVisit: 3379 },
  { doctor: "Dr. R. Iyer", visits: 27, patients: 24, revenue: 91200, avgPerVisit: 3378 },
  { doctor: "Dr. A. Khan", visits: 19, patients: 18, revenue: 57600, avgPerVisit: 3032 },
  { doctor: "Dr. P. Desai", visits: 12, patients: 11, revenue: 38400, avgPerVisit: 3200 },
];

export type QcControlMock = {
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

export const mockQcControls: QcControlMock[] = [
  { id: "qc1", code: "QC-GLU-L1", testName: "Glucose, fasting", lotNumber: "QC-2291", level: "Level 1 (normal)", machine: "Beckman AU680", unit: "mg/dL", mean: 95, sd: 3.2 },
  { id: "qc2", code: "QC-CRE-L2", testName: "Creatinine", lotNumber: "QC-2288", level: "Level 2 (abnormal)", machine: "Cobas 6000", unit: "mg/dL", mean: 2.4, sd: 0.11 },
  { id: "qc3", code: "QC-TSH-L2", testName: "TSH", lotNumber: "QC-2301", level: "Level 2 (abnormal)", machine: "Architect i1000", unit: "uIU/mL", mean: 8.5, sd: 0.42 },
];

/** Deterministic 30-point series per control, with a plausible drift so the chart is interesting. */
export const mockQcSeries: Record<string, number[]> = {
  qc1: [
    95.4, 94.1, 96.2, 94.8, 95.9, 93.6, 96.4, 95.1, 94.4, 96.0,
    95.6, 93.9, 96.8, 94.2, 95.5, 97.1, 93.4, 95.8, 96.3, 94.7,
    95.0, 96.9, 93.8, 95.2, 96.6, 98.8, 99.4, 100.2, 101.0, 100.6,
  ],
  qc2: [
    2.41, 2.38, 2.44, 2.36, 2.42, 2.39, 2.45, 2.37, 2.43, 2.40,
    2.35, 2.46, 2.38, 2.42, 2.44, 2.39, 2.41, 2.37, 2.43, 2.45,
    2.40, 2.36, 2.42, 2.38, 2.44, 2.41, 2.39, 2.43, 2.37, 2.45,
  ],
  qc3: [
    8.6, 8.4, 8.5, 8.7, 8.3, 8.5, 8.6, 8.2, 8.4, 8.7,
    8.5, 8.3, 8.6, 8.4, 8.8, 8.2, 8.5, 8.6, 8.3, 8.4,
    8.7, 8.5, 8.4, 9.4, 9.6, 9.5, 9.7, 9.4, 9.6, 9.5,
  ],
};

export const mockReagents = [
  { code: "RGT-0001", name: "Glucose reagent kit", lotNumber: "GLU-4471", supplier: "Roche", category: "Reagent", quantity: 6, reorderAt: 10, unit: "vial", expiresAt: "2027-02-14" },
  { code: "RGT-0002", name: "Creatinine reagent", lotNumber: "CRE-2210", supplier: "Cobas", category: "Reagent", quantity: 18, reorderAt: 8, unit: "vial", expiresAt: "2027-06-30" },
  { code: "RGT-0003", name: "TSH calibrator set", lotNumber: "CAL-8871", supplier: "Abbott", category: "Calibrator", quantity: 2, reorderAt: 3, unit: "set", expiresAt: "2027-01-05" },
  { code: "RGT-0004", name: "Quality control serum L1", lotNumber: "QC-2291", supplier: "Bio-Rad", category: "Control", quantity: 9, reorderAt: 4, unit: "vial", expiresAt: "2026-12-10" },
  { code: "RGT-0005", name: "Sample cups 2mL", lotNumber: "CON-1120", supplier: "Tarsons", category: "Consumable", quantity: 480, reorderAt: 200, unit: "piece", expiresAt: null },
  { code: "RGT-0006", name: "Lancets 26G", lotNumber: "CON-1134", supplier: "BD", category: "Consumable", quantity: 120, reorderAt: 150, unit: "piece", expiresAt: null },
];

// ── Phase 5: referrer portal + home collection ──

export const mockReferrerAccounts = [
  { id: "ref1", code: "REF-001", name: "Dr. S. Menon", type: "Doctor" as const, speciality: "Endocrinology", phone: "98490 11001", commissionPct: 12, creditLimit: 0, isActive: true },
  { id: "ref2", code: "REF-002", name: "Dr. R. Iyer", type: "Doctor" as const, speciality: "Cardiology", phone: "98490 11002", commissionPct: 12, creditLimit: 0, isActive: true },
  { id: "ref3", code: "REF-003", name: "Apex Hospitals", type: "Hospital" as const, speciality: "Multi-speciality", phone: "040 2345 6789", commissionPct: 8, creditLimit: 150000, isActive: true },
  { id: "ref4", code: "REF-004", name: "TechNova Pvt Ltd", type: "Corporate" as const, speciality: "Employee health", phone: "040 4567 8901", commissionPct: 5, creditLimit: 400000, isActive: true },
  { id: "ref5", code: "REF-005", name: "Wellness Franchise — Gachibowli", type: "Franchise" as const, speciality: "Collection centre", phone: "98490 11005", commissionPct: 18, creditLimit: 80000, isActive: true },
  { id: "ref6", code: "REF-006", name: "Dr. P. Desai", type: "Doctor" as const, speciality: "General Medicine", phone: "98490 11006", commissionPct: 12, creditLimit: 0, isActive: false },
];

export const mockStatements: Record<string, { visits: number; patients: number; billed: number; collected: number; outstanding: number; paidCommission: number }> = {
  "REF-001": { visits: 38, patients: 34, billed: 128400, collected: 121000, outstanding: 7400, paidCommission: 12000 },
  "REF-002": { visits: 27, patients: 24, billed: 91200, collected: 88000, outstanding: 3200, paidCommission: 9000 },
  "REF-003": { visits: 64, patients: 58, billed: 241800, collected: 201500, outstanding: 40300, paidCommission: 14000 },
  "REF-004": { visits: 112, patients: 96, billed: 386400, collected: 386400, outstanding: 0, paidCommission: 18000 },
  "REF-005": { visits: 41, patients: 39, billed: 96700, collected: 81200, outstanding: 15500, paidCommission: 8000 },
  "REF-006": { visits: 12, patients: 11, billed: 38400, collected: 38400, outstanding: 0, paidCommission: 4000 },
};

export const mockHomeJobs = [
  { id: "h1", bookingNo: "HC-2201", patient: "Pooja Reddy", phone: "98490 12345", area: "Banjara Hills", pincode: "500034", tests: ["Thyroid profile", "Vitamin D 25-OH"], slot: "07:00 – 08:00", date: "2026-11-22", phlebotomist: "L. Anitha", status: "Collected" as const, amount: 4350, paymentMode: "Prepaid" as const, notes: "Ring bell twice" },
  { id: "h2", bookingNo: "HC-2202", patient: "Rahul Verma", phone: "98491 23456", area: "Jubilee Hills", pincode: "500033", tests: ["Complete blood count", "Ferritin"], slot: "08:00 – 09:00", date: "2026-11-22", phlebotomist: "M. Farooq", status: "En Route" as const, amount: 2260, paymentMode: "Cash on collection" as const },
  { id: "h3", bookingNo: "HC-2203", patient: "Meera Sharma", phone: "98492 34567", area: "Secunderabad", pincode: "500003", tests: ["HbA1c", "Lipid profile"], slot: "09:00 – 10:00", date: "2026-11-22", status: "Requested" as const, amount: 1820, paymentMode: "Prepaid" as const, notes: "Fasting sample" },
  { id: "h4", bookingNo: "HC-2204", patient: "Arjun Nair", phone: "98493 45678", area: "Madhapur", pincode: "500081", tests: ["Liver function", "Renal profile"], slot: "10:00 – 11:00", date: "2026-11-22", phlebotomist: "S. Rao", status: "Assigned" as const, amount: 2960, paymentMode: "Prepaid" as const },
];

export const mockPhlebotomists = ["L. Anitha", "M. Farooq", "S. Rao", "K. Nair"];

// ── Phase 7: franchise billing + report archive ──

/** Charge lines a franchise billing run starts from (editable in the UI). */
export const mockFranchiseCharges = [
  { id: "fc1", description: "Haematology — CBC with differential", quantity: 12, rate: 250 },
  { id: "fc2", description: "Biochemistry — Lipid profile", quantity: 8, rate: 480 },
  { id: "fc3", description: "Immunology — TSH / FT4", quantity: 6, rate: 620 },
  { id: "fc4", description: "Franchise service fee (monthly)", quantity: 1, rate: 1500 },
];

export const mockFranchiseInvoices = [
  {
    id: "finv1", invoiceNo: "FI/2026-27/13817/0006", franchiseCode: "REF-005", franchiseName: "Wellness Franchise — Gachibowli",
    centreCode: "13817", periodFrom: "2026-09-01", periodTo: "2026-09-30", placeOfSupply: "36", supplyType: "intra-state" as const,
    taxable: 9840, cgst: 246, sgst: 246, igst: 0, roundOff: -0.0, grandTotal: 10332,
    commission: 14616, tds: 730.8, netPayable: 13885.2, status: "Paid" as const, issuedAt: "2026-10-02", dueAt: "2026-10-17",
    lines: [],
  },
  {
    id: "finv2", invoiceNo: "FI/2026-27/13817/0005", franchiseCode: "REF-003", franchiseName: "Apex Hospitals",
    centreCode: "13817", periodFrom: "2026-09-01", periodTo: "2026-09-30", placeOfSupply: "27", supplyType: "inter-state" as const,
    taxable: 48200, cgst: 0, sgst: 0, igst: 2410, roundOff: 0, grandTotal: 50610,
    commission: 38560, tds: 1928, netPayable: 36632, status: "Overdue" as const, issuedAt: "2026-10-02", dueAt: "2026-10-17",
    lines: [],
  },
  {
    id: "finv3", invoiceNo: "FI/2026-27/13817/0004", franchiseCode: "REF-005", franchiseName: "Wellness Franchise — Gachibowli",
    centreCode: "13817", periodFrom: "2026-08-01", periodTo: "2026-08-31", placeOfSupply: "36", supplyType: "intra-state" as const,
    taxable: 10260, cgst: 256.5, sgst: 256.5, igst: 0, roundOff: 0.5, grandTotal: 10774,
    commission: 15232, tds: 761.6, netPayable: 14470.4, status: "Paid" as const, issuedAt: "2026-09-02", dueAt: "2026-09-17",
    lines: [],
  },
];

export const mockArchivedReports = [
  { id: "ar1", labNo: "LAB-2201", patientName: "Pooja Reddy", centreCode: "13817", archivedAt: "2026-11-21", retentionUntil: "2033-11-21", bytes: 184_320, sha256: "9f2c41ab77d0e8c5a1b3f6072d9e84c1ab5530de", driver: "local" as const, status: "Archived" as const },
  { id: "ar2", labNo: "LAB-2202", patientName: "Rahul Verma", centreCode: "13817", archivedAt: "2026-11-21", retentionUntil: "2033-11-21", bytes: 176_128, sha256: "3b7d90ce14f2a8b64e0d5c9a2f18b7e3cd4412aa", driver: "local" as const, status: "Archived" as const },
  { id: "ar3", labNo: "LAB-2203", patientName: "Meera Sharma", centreCode: "13818", archivedAt: "2026-11-20", retentionUntil: "2033-11-20", bytes: 201_728, sha256: "c81e5b39da70f4c2e9b18d6a5f0c73b2e8d95114", driver: "local" as const, status: "Archived" as const },
  { id: "ar4", labNo: "LAB-2199", patientName: "Arjun Nair", centreCode: "13817", archivedAt: "2026-11-18", retentionUntil: "2033-11-18", bytes: 168_960, sha256: "7a4d02f6c3b95e81d0a72c4b6e39f1802d5c7be9", driver: "local" as const, status: "Archived" as const },
  { id: "ar5", labNo: "LAB-2187", patientName: "Sunita Rao", centreCode: "13819", archivedAt: "2026-11-14", retentionUntil: "2033-11-14", bytes: 192_512, sha256: "5e0b93c7a1d84f26b7c05e9d3a18f427c6b0d951", driver: "local" as const, status: "Archived" as const },
];

// ── Phase 8: hospital + pathology as two legal entities ──

export const mockBillingEntities = [
  {
    id: "ent-hsp", code: "HSP", name: "Lapetos Hospital", legalName: "Lapetos Healthcare Pvt Ltd",
    type: "HOSPITAL" as const, gstin: "36AABCH1234M1ZQ", stateCode: "36", invoicePrefix: "HSP",
    exempt: true, gstRate: 0, defaultSacCode: "999312", address: "Jubilee Hills, Hyderabad 500033",
    bankAccount: "HDFC ••4471", isActive: true,
  },
  {
    id: "ent-path", code: "PATH", name: "Lapetos Pathology", legalName: "Lapetos Diagnostics LLP",
    type: "PATHOLOGY" as const, gstin: "27AABCP4567N1ZX", stateCode: "27", invoicePrefix: "PATH",
    exempt: false, gstRate: 5, defaultSacCode: "999312", address: "Andheri East, Mumbai 400069",
    bankAccount: "ICICI ••8812", isActive: true,
  },
];

/** Services that belong to each entity — the reason a visit can need two bills. */
export const mockEntityServices = [
  { id: "s1", description: "Cardiology consultation", amount: 800, entityCode: "HSP", department: "Consultation" },
  { id: "s2", description: "Room charge — private, 1 day", amount: 4200, entityCode: "HSP", department: "Inpatient" },
  { id: "s3", description: "Nursing & procedure charge", amount: 1250, entityCode: "HSP", department: "Inpatient" },
  { id: "s4", description: "Complete blood count (CBC)", amount: 350, entityCode: "PATH", department: "Haematology" },
  { id: "s5", description: "Lipid profile", amount: 620, entityCode: "PATH", department: "Biochemistry" },
  { id: "s6", description: "Thyroid profile (TSH, FT4)", amount: 780, entityCode: "PATH", department: "Immunology" },
];

export const mockEntityBills = [
  {
    id: "eb1", billNo: "HSP/2026-27/000231", entityCode: "HSP", patientName: "Rahul Verma", visitNo: "VIS-8841",
    placeOfSupply: "36", taxable: 6250, cgst: 0, sgst: 0, igst: 0, roundOff: 0, grandTotal: 6250, paid: 6250,
    exempt: true, createdAt: "2026-11-22", collectedBy: "HSP",
    lines: [
      { description: "Cardiology consultation", amount: 800 },
      { description: "Room charge — private, 1 day", amount: 4200 },
      { description: "Nursing & procedure charge", amount: 1250 },
    ],
  },
  {
    id: "eb2", billNo: "PATH/2026-27/001482", entityCode: "PATH", patientName: "Rahul Verma", visitNo: "VIS-8841",
    placeOfSupply: "36", taxable: 1750, cgst: 0, sgst: 0, igst: 87.5, roundOff: 0.5, grandTotal: 1838, paid: 0,
    exempt: false, createdAt: "2026-11-22",
    lines: [
      { description: "Complete blood count (CBC)", amount: 350 },
      { description: "Lipid profile", amount: 620 },
      { description: "Thyroid profile (TSH, FT4)", amount: 780 },
    ],
  },
  {
    id: "eb3", billNo: "PATH/2026-27/001481", entityCode: "PATH", patientName: "Pooja Reddy", visitNo: "VIS-8840",
    placeOfSupply: "27", taxable: 970, cgst: 24.25, sgst: 24.25, igst: 0, roundOff: 0.5, grandTotal: 1019, paid: 1019,
    collectedBy: "HSP",
    exempt: false, createdAt: "2026-11-21",
    lines: [
      { description: "Complete blood count (CBC)", amount: 350 },
      { description: "Lipid profile", amount: 620 },
    ],
  },
  {
    id: "eb4", billNo: "HSP/2026-27/000230", entityCode: "HSP", patientName: "Meera Sharma", visitNo: "VIS-8839",
    placeOfSupply: "36", taxable: 800, cgst: 0, sgst: 0, igst: 0, roundOff: 0, grandTotal: 800, paid: 800,
    exempt: true, createdAt: "2026-11-21",
    lines: [{ description: "Cardiology consultation", amount: 800 }],
  },
];

/** Money the hospital front desk took that legally belongs to the lab. */
export const mockInterEntityPositions = [
  {
    collectorEntityCode: "HSP", beneficiaryEntityCode: "PATH", collected: 6500, remitted: 2000,
    outstanding: 4500, direction: "HSP owes PATH",
  },
  {
    collectorEntityCode: "PATH", beneficiaryEntityCode: "HSP", collected: 800, remitted: 800,
    outstanding: 0, direction: "PATH owes HSP",
  },
];

// ── Phase 9: credit lines, discount policy, refund routing ──

/**
 * The same corporate account holds two unrelated credit lines. Apex has a
 * pathology line and no hospital line at all — so its hospital visits are
 * cash-only while its lab billing runs on credit. That asymmetry is the reason
 * the limit lives on (account, entity) rather than on the account.
 */
export const mockEntityCreditLines = [
  { accountCode: "APEX", accountName: "Apex Hospitals (corporate)", entityCode: "HSP", creditLimit: 0, outstanding: 0 },
  { accountCode: "APEX", accountName: "Apex Hospitals (corporate)", entityCode: "PATH", creditLimit: 150000, outstanding: 118500 },
  { accountCode: "WELL", accountName: "Wellness Franchise — Gachibowli", entityCode: "HSP", creditLimit: 40000, outstanding: 36500 },
  { accountCode: "WELL", accountName: "Wellness Franchise — Gachibowli", entityCode: "PATH", creditLimit: 0, outstanding: 0 },
];

/** Hospital: staff waive up to 10%, an approver up to 25%. Lab: 5% / 15%. */
export const mockEntityDiscountPolicies = [
  { entityCode: "HSP", autoApprovePct: 10, approvalPct: 25 },
  { entityCode: "PATH", autoApprovePct: 5, approvalPct: 15 },
];

// ── Phase 10: FHIR R4/R5 exchange ──

/** Two patients on purpose: one with ABHA identifiers, one walk-in without. */
export const mockFhirPatients = [
  {
    id: "pat-f1", patientNo: "PT-000481", name: "Rahul Verma", gender: "Male",
    birthDate: "1988-04-12", phone: "+919812345678", address: "12 Jubilee Hills",
    city: "Hyderabad", state: "Telangana", pincode: "500033",
    abhaId: "91-1234-5678-9012", abhaAddress: "rahul.verma@abdm",
  },
  {
    id: "pat-f2", patientNo: "PT-000482", name: "Meera Sharma", gender: "Female",
    age: 34, phone: "+919876500011", address: "Andheri East", city: "Mumbai", state: "Maharashtra",
  },
];

export const mockFhirVisit = {
  id: "visit-f1", visitNo: "VIS-8841", labNo: "LAB-8841", status: "Dispatched", type: "OPD",
  doctor: "Dr Anjali Rao", createdAt: "2026-11-22T04:30:00.000Z", reason: "Iron deficiency anaemia",
};

export const mockFhirResults = [
  { id: "res-hb", testName: "Hemoglobin", value: "9.4", unit: "gm/dl", flag: "Low" as const, status: "Validated", validatedAt: "2026-11-22T07:10:00.000Z" },
  { id: "res-wbc", testName: "WBC (Total count)", value: "12.4", unit: "10^3/ul", flag: "High" as const, status: "Validated", validatedAt: "2026-11-22T07:10:00.000Z" },
  { id: "res-plt", testName: "Platelet count", value: "210", unit: "10^3/ul", flag: "Normal" as const, status: "Validated", validatedAt: "2026-11-22T07:12:00.000Z" },
];

export const mockAbdmConsents = [
  {
    id: "consent-1", patientId: "pat-f1", patientName: "Rahul Verma", purpose: "CAREMGT",
    hiTypes: ["DiagnosticReport", "OPConsultation"], grantedTo: "Apex Insurance TPA",
    validFrom: "2026-11-01T00:00:00.000Z", validTo: "2027-01-30T00:00:00.000Z", status: "Active" as const,
  },
  {
    id: "consent-2", patientId: "pat-f1", patientName: "Rahul Verma", purpose: "BTG",
    hiTypes: ["DiagnosticReport"], grantedTo: "Apollo Emergency — Dr S. Nair",
    validFrom: "2026-11-18T00:00:00.000Z", validTo: "2026-11-21T00:00:00.000Z", status: "Expired" as const,
  },
  {
    id: "consent-3", patientId: "pat-f2", patientName: "Meera Sharma", purpose: "PUBHLTH",
    hiTypes: ["DiagnosticReport", "WellnessRecord"], grantedTo: "State Health Dept (IDSP)",
    validFrom: "2026-10-01T00:00:00.000Z", validTo: "2027-03-31T00:00:00.000Z", status: "Active" as const,
  },
  {
    id: "consent-4", patientId: "pat-f2", patientName: "Meera Sharma", purpose: "HPAYMT",
    hiTypes: ["DiagnosticReport"], grantedTo: "Star Health — claims",
    validFrom: "2026-09-01T00:00:00.000Z", validTo: "2027-09-01T00:00:00.000Z", status: "Revoked" as const,
  },
];

export const mockFhirCompliance = [
  { id: "capability", label: "CapabilityStatement published", detail: "10 resource types, $everything and validate declared", status: "pass" as const },
  { id: "resources", label: "Exchange resource set", detail: "13 resources: Patient through DiagnosticReport plus Consent and Provenance", status: "pass" as const },
  { id: "loinc", label: "LOINC coding coverage", detail: "25 of 25 reportable tests (100%)", status: "pass" as const },
  { id: "ucum", label: "UCUM unit coverage", detail: "Every analyte with a range carries a UCUM code", status: "pass" as const },
  { id: "r4", label: "FHIR R4 projection", detail: "The ABDM / NRCeS binding version — validated before anything leaves", status: "pass" as const },
  { id: "r5", label: "FHIR R5 projection", detail: "4 documented deltas; Encounter.status and Consent.provision translated per version", status: "pass" as const },
  { id: "validator", label: "Pre-export validation", detail: "OperationOutcome for every resource; errors block the export", status: "pass" as const },
  { id: "consent", label: "Consent artefact gating", detail: "Purpose code, HI types, period, recipient; revocation supported", status: "pass" as const },
  { id: "provenance", label: "Provenance on export", detail: "Author entity and practitioner recorded on the shared record", status: "pass" as const },
  { id: "abdm", label: "ABDM gateway registration", detail: "Needs the HFR facility id and production client credentials — configuration, not code", status: "todo" as const },
  { id: "einvoice", label: "E-invoice / IRN", detail: "Not part of clinical exchange; still open for billing", status: "todo" as const },
];

export const mockFhirInventory = [
  { resource: "Patient", purpose: "Who the patient is: name, gender, birth date, ABHA number", used: "Registration" },
  { resource: "Organization", purpose: "Which legal entity treated them — the hospital or the pathology company", used: "Billing entities" },
  { resource: "Practitioner", purpose: "The doctor or technician who ordered or signed", used: "Orders, validation" },
  { resource: "Encounter", purpose: "The visit: OPD or inpatient, started when, at which entity", used: "Visit" },
  { resource: "ServiceRequest", purpose: "What was ordered — one per test, coded to LOINC", used: "Lab order" },
  { resource: "Specimen", purpose: "The sample: barcode, type, when collected", used: "Sample collection" },
  { resource: "Observation", purpose: "One measured result: value, unit, range, high/low flag", used: "Result entry" },
  { resource: "DiagnosticReport", purpose: "The report the doctor reads — links the observations and the PDF", used: "Validation, dispatch" },
  { resource: "Composition", purpose: "Cover sheet of a shared health record, first in a document Bundle", used: "Record sharing" },
  { resource: "Consent", purpose: "Who may read the record, for what purpose, until when", used: "ABDM consent" },
  { resource: "Provenance", purpose: "Who created or changed the data — the audit trail in FHIR form", used: "Every export" },
  { resource: "Bundle", purpose: "A package: one record, one visit, or one search result", used: "Everything" },
  { resource: "CapabilityStatement", purpose: "What this server can do, so the government side knows before calling", used: "Metadata" },
];

export const mockFhirFieldMapping = [
  { ours: "Patient.patientNo", fhir: "Patient.identifier (MRN system)", status: "mapped" as const },
  { ours: "Patient.abhaId", fhir: "Patient.identifier (ABHA number)", status: "mapped" as const },
  { ours: "Patient.name / gender / age", fhir: "Patient.name, .gender, .birthDate", status: "mapped" as const },
  { ours: "Patient.address, city, state, pincode", fhir: "Patient.address", status: "mapped" as const },
  { ours: "Visit.visitNo / type / status", fhir: "Encounter.identifier, .class, .status", status: "mapped" as const },
  { ours: "Visit.doctor", fhir: "Encounter.participant → Practitioner", status: "mapped" as const },
  { ours: "Order line (test)", fhir: "ServiceRequest.code (LOINC)", status: "mapped" as const },
  { ours: "Sample.barcode / type / collectedAt", fhir: "Specimen.accessionIdentifier, .type, .collection", status: "mapped" as const },
  { ours: "Result value / unit", fhir: "Observation.valueQuantity (UCUM)", status: "mapped" as const },
  { ours: "Result refLow / refHigh", fhir: "Observation.referenceRange", status: "mapped" as const },
  { ours: "Result flag (High/Low/Critical)", fhir: "Observation.interpretation", status: "mapped" as const },
  { ours: "Result test name", fhir: "Observation.code (LOINC)", status: "mapped" as const },
  { ours: "Report PDF", fhir: "DiagnosticReport.presentedForm", status: "mapped" as const },
  { ours: "Billing entity GSTIN", fhir: "Organization.identifier (GSTIN)", status: "mapped" as const },
  { ours: "AuditLog", fhir: "Provenance", status: "mapped" as const },
  { ours: "Free-text conclusion", fhir: "DiagnosticReport.conclusion (uncoded)", status: "partial" as const },
  { ours: "Internal QC (Westgard)", fhir: "Observation (category=quality) — not emitted yet", status: "planned" as const },
  { ours: "Discount / bill amounts", fhir: "— (not clinical; deliberately excluded)", status: "excluded" as const },
];
