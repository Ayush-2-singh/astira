-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'CENTRE_ADMIN', 'BILLING_EXECUTIVE', 'LAB_TECHNICIAN', 'VIEWER');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('Pending', 'Approved', 'Declined');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('Active', 'Cancelled');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'VIEWER',
    "centreId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Centre" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Centre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Patient" (
    "id" TEXT NOT NULL,
    "patientNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "age" INTEGER,
    "gender" TEXT,
    "abhaId" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "consentDpdp" BOOLEAN NOT NULL DEFAULT true,
    "centreId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Patient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" TEXT NOT NULL,
    "visitNo" TEXT NOT NULL,
    "labNo" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'Routine',
    "status" TEXT NOT NULL DEFAULT 'Ordered',
    "doctor" TEXT,
    "tatDue" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "entityId" TEXT,
    "billNo" TEXT,
    "placeOfSupply" TEXT,
    "exempt" BOOLEAN NOT NULL DEFAULT false,
    "cgst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "centreId" TEXT NOT NULL,
    "billAmount" DECIMAL(12,2) NOT NULL,
    "paidAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "balance" DECIMAL(12,2) NOT NULL,
    "gstin" TEXT,
    "referrerCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillItem" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "testId" TEXT,
    "testName" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "BillItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "receiptNo" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "entityId" TEXT,
    "collectedByEntityCode" TEXT,
    "centreId" TEXT NOT NULL,
    "rateType" TEXT NOT NULL DEFAULT 'Standard',
    "mode" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'Active',
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountRequest" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "billAmount" DECIMAL(12,2) NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL,
    "entityCode" TEXT,
    "policyStatus" TEXT,
    "discountPct" DOUBLE PRECISION,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'Pending',
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "DiscountRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sample" (
    "id" TEXT NOT NULL,
    "barcode" TEXT NOT NULL,
    "labNo" TEXT NOT NULL,
    "visitId" TEXT,
    "testId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Ordered',
    "collectedAt" TIMESTAMP(3),
    "collectedBy" TEXT,
    "centreId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestMaster" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "machine" TEXT,
    "price" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tatHours" INTEGER NOT NULL DEFAULT 8,
    "autoApprove" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TestMaster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferenceRange" (
    "id" TEXT NOT NULL,
    "test" TEXT NOT NULL,
    "testId" TEXT,
    "centreId" TEXT NOT NULL,
    "machine" TEXT NOT NULL,
    "low" TEXT NOT NULL,
    "high" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferenceRange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Result" (
    "id" TEXT NOT NULL,
    "labNo" TEXT NOT NULL,
    "visitId" TEXT,
    "sampleId" TEXT,
    "testId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "unit" TEXT,
    "refLow" TEXT,
    "refHigh" TEXT,
    "flag" TEXT NOT NULL DEFAULT 'Normal',
    "machine" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Entered',
    "enteredById" TEXT,
    "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validatedById" TEXT,
    "validatedAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "dispatchChannel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentMode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "detail" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentMode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentForm" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "detail" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsentForm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoTemplate" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "detail" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipPlan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "detail" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MembershipPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageLog" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "template" TEXT,
    "labNo" TEXT,
    "body" TEXT,
    "provider" TEXT,
    "providerRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Queued',
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyzerMessage" (
    "id" TEXT NOT NULL,
    "protocol" TEXT NOT NULL DEFAULT 'HL7',
    "machine" TEXT,
    "rawMessage" TEXT NOT NULL,
    "controlId" TEXT,
    "labNo" TEXT,
    "messageType" TEXT,
    "parsedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Received',
    "error" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyzerMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentLink" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "billId" TEXT,
    "labNo" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "provider" TEXT NOT NULL DEFAULT 'razorpay',
    "providerRef" TEXT,
    "shortUrl" TEXT,
    "qrData" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Created',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QcControl" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "testId" TEXT,
    "testName" TEXT NOT NULL,
    "lotNumber" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "machine" TEXT,
    "targetMean" DOUBLE PRECISION NOT NULL,
    "targetSd" DOUBLE PRECISION NOT NULL,
    "unit" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QcControl_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QcResult" (
    "id" TEXT NOT NULL,
    "controlId" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "zScore" DOUBLE PRECISION NOT NULL,
    "operator" TEXT,
    "measuredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QcResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReagentLot" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lotNumber" TEXT NOT NULL,
    "supplier" TEXT,
    "category" TEXT NOT NULL DEFAULT 'Reagent',
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "reorderAt" INTEGER NOT NULL DEFAULT 10,
    "unit" TEXT NOT NULL DEFAULT 'vial',
    "expiresAt" TIMESTAMP(3),
    "centreId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReagentLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Referrer" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'Doctor',
    "speciality" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "commissionPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "creditLimit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Referrer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HomeCollection" (
    "id" TEXT NOT NULL,
    "bookingNo" TEXT NOT NULL,
    "patient" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "tests" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "phlebotomist" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Requested',
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "paymentMode" TEXT NOT NULL DEFAULT 'Prepaid',
    "notes" TEXT,
    "centreId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HomeCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FranchiseInvoice" (
    "id" TEXT NOT NULL,
    "invoiceNo" TEXT NOT NULL,
    "franchiseCode" TEXT NOT NULL,
    "franchiseName" TEXT NOT NULL,
    "centreCode" TEXT NOT NULL,
    "financialYear" TEXT NOT NULL,
    "periodFrom" TIMESTAMP(3) NOT NULL,
    "periodTo" TIMESTAMP(3) NOT NULL,
    "placeOfSupply" TEXT NOT NULL,
    "supplyType" TEXT NOT NULL DEFAULT 'intra-state',
    "taxable" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "cgst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "roundOff" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "commission" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tds" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "netPayable" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "issuedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FranchiseInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FranchiseInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sacCode" TEXT NOT NULL DEFAULT '999312',
    "quantity" INTEGER NOT NULL,
    "rate" DECIMAL(12,2) NOT NULL,
    "taxable" DECIMAL(12,2) NOT NULL,
    "cgst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sgst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "igst" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "FranchiseInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportArchive" (
    "id" TEXT NOT NULL,
    "labNo" TEXT NOT NULL,
    "patientName" TEXT,
    "centreCode" TEXT,
    "storageKey" TEXT NOT NULL,
    "driver" TEXT NOT NULL DEFAULT 'local',
    "contentType" TEXT NOT NULL DEFAULT 'application/pdf',
    "bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Archived',
    "archivedBy" TEXT,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retentionUntil" TIMESTAMP(3) NOT NULL,
    "lastVerifiedAt" TIMESTAMP(3),

    CONSTRAINT "ReportArchive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingEntity" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'PATHOLOGY',
    "gstin" TEXT,
    "stateCode" TEXT NOT NULL DEFAULT '36',
    "invoicePrefix" TEXT NOT NULL,
    "exempt" BOOLEAN NOT NULL DEFAULT false,
    "gstRate" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "defaultSacCode" TEXT NOT NULL DEFAULT '999312',
    "discountAutoPct" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "discountMaxPct" DOUBLE PRECISION NOT NULL DEFAULT 25,
    "address" TEXT,
    "bankAccount" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntitySequence" (
    "id" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "financialYear" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BILL',
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EntitySequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntitySettlement" (
    "id" TEXT NOT NULL,
    "collectorEntityCode" TEXT NOT NULL,
    "beneficiaryEntityCode" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'NEFT',
    "reference" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntitySettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferrerCredit" (
    "id" TEXT NOT NULL,
    "referrerCode" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "creditLimit" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferrerCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntityRefund" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "entityCode" TEXT NOT NULL,
    "collectedByEntityCode" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "interEntity" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntityRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsentArtefact" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "abhaAddress" TEXT,
    "purpose" TEXT NOT NULL,
    "hiTypes" TEXT[],
    "grantedTo" TEXT NOT NULL,
    "requesterName" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentArtefact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Centre_code_key" ON "Centre"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_patientNo_key" ON "Patient"("patientNo");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_abhaId_key" ON "Patient"("abhaId");

-- CreateIndex
CREATE INDEX "Patient_phone_idx" ON "Patient"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_visitNo_key" ON "Visit"("visitNo");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_labNo_key" ON "Visit"("labNo");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_billNo_key" ON "Bill"("billNo");

-- CreateIndex
CREATE INDEX "Bill_referrerCode_idx" ON "Bill"("referrerCode");

-- CreateIndex
CREATE INDEX "Bill_entityId_idx" ON "Bill"("entityId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_visitId_entityId_key" ON "Bill"("visitId", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_receiptNo_key" ON "Receipt"("receiptNo");

-- CreateIndex
CREATE UNIQUE INDEX "Sample_barcode_key" ON "Sample"("barcode");

-- CreateIndex
CREATE UNIQUE INDEX "TestMaster_code_key" ON "TestMaster"("code");

-- CreateIndex
CREATE INDEX "Result_labNo_idx" ON "Result"("labNo");

-- CreateIndex
CREATE INDEX "Result_status_idx" ON "Result"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMode_code_key" ON "PaymentMode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ConsentForm_code_key" ON "ConsentForm"("code");

-- CreateIndex
CREATE UNIQUE INDEX "HistoTemplate_code_key" ON "HistoTemplate"("code");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipPlan_code_key" ON "MembershipPlan"("code");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "MessageLog_labNo_idx" ON "MessageLog"("labNo");

-- CreateIndex
CREATE INDEX "MessageLog_status_idx" ON "MessageLog"("status");

-- CreateIndex
CREATE INDEX "AnalyzerMessage_status_idx" ON "AnalyzerMessage"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentLink_reference_key" ON "PaymentLink"("reference");

-- CreateIndex
CREATE INDEX "PaymentLink_labNo_idx" ON "PaymentLink"("labNo");

-- CreateIndex
CREATE UNIQUE INDEX "QcControl_code_key" ON "QcControl"("code");

-- CreateIndex
CREATE INDEX "QcResult_controlId_measuredAt_idx" ON "QcResult"("controlId", "measuredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReagentLot_code_key" ON "ReagentLot"("code");

-- CreateIndex
CREATE INDEX "ReagentLot_category_idx" ON "ReagentLot"("category");

-- CreateIndex
CREATE UNIQUE INDEX "Referrer_code_key" ON "Referrer"("code");

-- CreateIndex
CREATE UNIQUE INDEX "HomeCollection_bookingNo_key" ON "HomeCollection"("bookingNo");

-- CreateIndex
CREATE INDEX "HomeCollection_status_idx" ON "HomeCollection"("status");

-- CreateIndex
CREATE INDEX "HomeCollection_area_idx" ON "HomeCollection"("area");

-- CreateIndex
CREATE UNIQUE INDEX "FranchiseInvoice_invoiceNo_key" ON "FranchiseInvoice"("invoiceNo");

-- CreateIndex
CREATE INDEX "FranchiseInvoice_franchiseCode_idx" ON "FranchiseInvoice"("franchiseCode");

-- CreateIndex
CREATE INDEX "FranchiseInvoice_status_idx" ON "FranchiseInvoice"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ReportArchive_storageKey_key" ON "ReportArchive"("storageKey");

-- CreateIndex
CREATE INDEX "ReportArchive_labNo_idx" ON "ReportArchive"("labNo");

-- CreateIndex
CREATE INDEX "ReportArchive_retentionUntil_idx" ON "ReportArchive"("retentionUntil");

-- CreateIndex
CREATE INDEX "ReportArchive_archivedAt_idx" ON "ReportArchive"("archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BillingEntity_code_key" ON "BillingEntity"("code");

-- CreateIndex
CREATE UNIQUE INDEX "BillingEntity_invoicePrefix_key" ON "BillingEntity"("invoicePrefix");

-- CreateIndex
CREATE UNIQUE INDEX "EntitySequence_entityId_financialYear_kind_key" ON "EntitySequence"("entityId", "financialYear", "kind");

-- CreateIndex
CREATE INDEX "EntitySettlement_beneficiaryEntityCode_idx" ON "EntitySettlement"("beneficiaryEntityCode");

-- CreateIndex
CREATE INDEX "ReferrerCredit_referrerCode_idx" ON "ReferrerCredit"("referrerCode");

-- CreateIndex
CREATE UNIQUE INDEX "ReferrerCredit_referrerCode_entityId_key" ON "ReferrerCredit"("referrerCode", "entityId");

-- CreateIndex
CREATE INDEX "EntityRefund_billId_idx" ON "EntityRefund"("billId");

-- CreateIndex
CREATE INDEX "EntityRefund_entityCode_idx" ON "EntityRefund"("entityCode");

-- CreateIndex
CREATE INDEX "ConsentArtefact_patientId_idx" ON "ConsentArtefact"("patientId");

-- CreateIndex
CREATE INDEX "ConsentArtefact_status_idx" ON "ConsentArtefact"("status");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "BillingEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillItem" ADD CONSTRAINT "BillItem_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "BillingEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Receipt" ADD CONSTRAINT "Receipt_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRequest" ADD CONSTRAINT "DiscountRequest_billId_fkey" FOREIGN KEY ("billId") REFERENCES "Bill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRequest" ADD CONSTRAINT "DiscountRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRequest" ADD CONSTRAINT "DiscountRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sample" ADD CONSTRAINT "Sample_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sample" ADD CONSTRAINT "Sample_testId_fkey" FOREIGN KEY ("testId") REFERENCES "TestMaster"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceRange" ADD CONSTRAINT "ReferenceRange_testId_fkey" FOREIGN KEY ("testId") REFERENCES "TestMaster"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceRange" ADD CONSTRAINT "ReferenceRange_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Result" ADD CONSTRAINT "Result_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Result" ADD CONSTRAINT "Result_sampleId_fkey" FOREIGN KEY ("sampleId") REFERENCES "Sample"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Result" ADD CONSTRAINT "Result_testId_fkey" FOREIGN KEY ("testId") REFERENCES "TestMaster"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QcResult" ADD CONSTRAINT "QcResult_controlId_fkey" FOREIGN KEY ("controlId") REFERENCES "QcControl"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FranchiseInvoiceLine" ADD CONSTRAINT "FranchiseInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "FranchiseInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntitySequence" ADD CONSTRAINT "EntitySequence_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "BillingEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferrerCredit" ADD CONSTRAINT "ReferrerCredit_entityId_fkey" FOREIGN KEY ("entityId") REFERENCES "BillingEntity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

