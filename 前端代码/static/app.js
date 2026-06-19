const state = {
  module: "project",
  category: "",
  projectChartCategories: [],
  costUnit: "",
  costSource: "",
  proposalUnit: "",
  invoiceOwner: "",
  invoiceStatus: "",
  status: "",
  contractType: "",
  contractOwner: "",
  query: "",
  contracts: [],
  contractOptions: [],
  projects: [],
  proposalItems: [],
  costItems: [],
  invoiceItems: [],
  invoiceAllItems: [],
  total: 0,
  editingId: null,
  viewingCostId: null,
  viewingProposalId: null,
  viewingInvoiceId: null,
  invoiceFlowItem: null,
  projectFlowItem: null,
  viewingContractId: null,
  meta: null,
  contractMeta: null,
  costMeta: null,
  proposalMeta: null,
  invoiceMeta: null,
  contractOptionsLoaded: false,
  batchDeleteMode: false,
  batchDeleteIds: new Set(),
  contractPickerForm: null,
  contractPickerSelected: undefined,
};

const allowedInvoiceOwners = ["城区电气", "农村电力", "电力工程", "信通配网"];
const proposalStorageKey = "project-ledger-proposal-items-v1";
const invoiceFlowStorageKey = "project-ledger-invoice-flows-v1";
const invoiceFlowLayoutStorageKey = "project-ledger-invoice-flow-layout-v1";
const projectFlowStorageKey = "project-ledger-project-flows-v1";
const projectFlowSteps = [
  { key: "start", label: "开工", status: "已开工", field: "start_date", tone: "started" },
  { key: "finish", label: "完工", status: "已完工", field: "finish_date", tone: "finished" },
  { key: "accept", label: "验收", status: "已验收", field: "accept_date", tone: "accepted" },
  { key: "audit", label: "送审", status: "已送审", field: "audit_date", tone: "submitted" },
  { key: "settle", label: "结算", status: "已结算", field: "", tone: "settled" },
];
const projectStatusChartRows = [
  { status: "已开工", color: "#2f6fed", tone: "started" },
  { status: "未开工", color: "#98a6b7", tone: "pending" },
  { status: "已完工", color: "#35b981", tone: "finished" },
  { status: "已验收", color: "#f59e0b", tone: "accepted" },
  { status: "已送审", color: "#8b8cf6", tone: "submitted" },
  { status: "已结算", color: "#0f3f8a", tone: "settled" },
];
let projectStatusChart = null;

function invoiceOwnerGroup(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return allowedInvoiceOwners.find((owner) => text === owner || text.includes(owner)) || "";
}

function isAllowedInvoiceOwner(value) {
  return Boolean(invoiceOwnerGroup(value));
}

function invoiceRequestTotal(item) {
  const invoiceAmount = num(item.invoice_amount);
  const requestedAmount = num(item.request_amount) + num(item.labor_wage_amount);
  return invoiceAmount > 0 ? Math.min(requestedAmount, invoiceAmount) : requestedAmount;
}

function invoiceReceivedTotal(item) {
  const invoiceAmount = num(item.invoice_amount);
  const receivedAmount = num(item.received_amount) + num(item.labor_received_amount);
  return invoiceAmount > 0 ? Math.min(receivedAmount, invoiceAmount) : receivedAmount;
}

function allowedInvoiceItems(items = state.invoiceItems) {
  return (items || []).filter((item) => isAllowedInvoiceOwner(item.owner_unit));
}

function sortInvoiceOwnerRows(rows) {
  return rows.sort((a, b) => {
    const left = allowedInvoiceOwners.indexOf(a.owner_unit);
    const right = allowedInvoiceOwners.indexOf(b.owner_unit);
    return (left === -1 ? 999 : left) - (right === -1 ? 999 : right);
  });
}

function invoiceFinanceSummary(items = state.invoiceItems) {
  return (items || []).reduce(
    (summary, item) => {
      const amounts = invoiceOpenAmounts(item);
      summary.count += 1;
      summary.invoice_amount += amounts.invoice_amount;
      summary.labor_wage_amount += num(item.labor_wage_amount);
      summary.request_amount += amounts.request_amount;
      summary.received_amount += amounts.received_amount;
      summary.labor_received_amount += num(item.labor_received_amount);
      summary.retention_amount += num(item.retention_amount);
      summary.invoiced_unrequested_amount += amounts.invoiced_unrequested_amount;
      summary.requested_unreceived_amount += amounts.requested_unreceived_amount;
      summary.invoiced_unreceived_amount += amounts.invoiced_unreceived_amount;
      return summary;
    },
    {
      count: 0,
      invoice_amount: 0,
      labor_wage_amount: 0,
      request_amount: 0,
      received_amount: 0,
      labor_received_amount: 0,
      retention_amount: 0,
      invoiced_unrequested_amount: 0,
      requested_unreceived_amount: 0,
      invoiced_unreceived_amount: 0,
    },
  );
}

function invoiceOwnerTabRows(items = state.invoiceAllItems) {
  const grouped = new Map();
  for (const item of items || []) {
    const owner = invoiceOwnerGroup(item.owner_unit);
    if (!owner) continue;
    const row = grouped.get(owner) || { owner_unit: owner, count: 0 };
    row.count += 1;
    grouped.set(owner, row);
  }
  return sortInvoiceOwnerRows(Array.from(grouped.values()).filter((item) => item.count > 0));
}

function invoiceStatusRows(items = state.invoiceItems) {
  const grouped = new Map();
  for (const item of items || []) {
    const status = item.invoice_status || "";
    const row = grouped.get(status) || { invoice_status: status, count: 0 };
    row.count += 1;
    grouped.set(status, row);
  }
  return Array.from(grouped.values()).sort((a, b) => (b.count || 0) - (a.count || 0));
}

const modules = {
  contract: {
    title: "合同台账",
    tableTitle: "合同台账明细",
    tableDescription: "管理合同编号、名称、类型、发包单位、分包单位和合同附件",
    searchPlaceholder: "搜索合同编号、合同名称、合同类型、发包单位、分包单位、附件",
  },
  project: {
    title: "项目台账",
    tableTitle: "项目台账明细",
    tableDescription: "合同、状态、工期和资料文件夹",
    searchPlaceholder: "搜索项目名称、编号、负责人、镇区、路径",
  },
  proposal: {
    title: "立项台账",
    tableTitle: "立项台账明细",
    tableDescription: "独立管理立项记录，统计立项、预算、盈亏和附件",
    searchPlaceholder: "搜索项目、合同、总包单位、分包单位、项目类型、附件路径",
  },
  cost: {
    title: "成本台账",
    tableTitle: "成本台账明细",
    tableDescription: "独立读取成本预算总台账，统计成本、预算、盈亏和实际结算",
    searchPlaceholder: "搜索项目、合同、总包单位、分包单位、项目类型、附件路径",
  },
  invoice: {
    title: "开票台账",
    tableTitle: "开票台账明细",
    tableDescription: "按业主单位、开票金额、请款金额、到账金额和质保金单独管理",
    searchPlaceholder: "搜索业主单位、分包单位、合同、项目、开票地点",
  },
};

const contractOwnerGroups = ["农村电力", "电力工程", "信通", "城区电气", "阜沙城建", "华力水电"];

const contractFields = [
  "seq",
  "contract_no",
  "contract_name",
  "contract_type",
  "owner_unit",
  "subcontractor",
  "signing_date",
  "contract_amount",
  "folder_path",
];

const fields = [
  "category",
  "seq",
  "manager",
  "contract_no",
  "contract_name",
  "contract_date",
  "project_name",
  "our_project_name",
  "district",
  "start_date",
  "finish_date",
  "accept_date",
  "audit_date",
  "note",
  "folder_path",
];

const costFields = [
  "source_sheet",
  "seq",
  "project_type",
  "construction_type",
  "completion_month",
  "main_unit",
  "subcontractor",
  "contract_no",
  "contract_name",
  "project_name",
  "quantity_detail",
  "cost_amount",
  "budget_amount",
  "profit_amount",
  "labor_machine_cost",
  "attachment_path",
  "note",
];

function proposalRowsFromStorage() {
  try {
    const raw = localStorage.getItem(proposalStorageKey);
    const rows = raw ? JSON.parse(raw) : [];
    return Array.isArray(rows) ? rows.map(normalizeProposalItem).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function saveProposalRows(rows) {
  localStorage.setItem(proposalStorageKey, JSON.stringify((rows || []).map(normalizeProposalItem).filter(Boolean)));
}

function proposalId() {
  return `proposal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeProposalItem(item = {}) {
  const record = {};
  for (const field of costFields) {
    record[field] = item[field] ?? "";
  }
  record.id = item.id || proposalId();
  record.source_sheet = record.source_sheet || "立项台账";
  return record;
}

function proposalSearchText(item) {
  return costFields.map((field) => item[field] ?? "").join(" ").toLowerCase();
}

function proposalRowsForQuery(rows, { includeUnit = true } = {}) {
  const query = state.query.trim().toLowerCase();
  return (rows || []).filter((item) => {
    if (includeUnit && state.proposalUnit && item.main_unit !== state.proposalUnit) return false;
    if (query && !proposalSearchText(item).includes(query)) return false;
    return true;
  });
}

function groupCostLikeRows(rows, field) {
  const map = new Map();
  for (const item of rows || []) {
    const key = item[field] || "";
    const row = map.get(key) || {
      [field]: key,
      count: 0,
      cost_amount: 0,
      budget_amount: 0,
      profit_amount: 0,
      settlement_amount: 0,
    };
    row.count += 1;
    row.cost_amount += num(item.cost_amount);
    row.budget_amount += num(item.budget_amount);
    row.profit_amount += num(item.profit_amount);
    row.settlement_amount += num(item.settlement_amount);
    map.set(key, row);
  }
  return Array.from(map.values()).sort((a, b) => (b.count || 0) - (a.count || 0));
}

function costLikeStats(rows) {
  const amounts = (rows || []).reduce(
    (acc, item) => {
      acc.cost_amount += num(item.cost_amount);
      acc.budget_amount += num(item.budget_amount);
      acc.profit_amount += num(item.profit_amount);
      acc.settlement_amount += num(item.settlement_amount);
      return acc;
    },
    { cost_amount: 0, budget_amount: 0, profit_amount: 0, settlement_amount: 0 },
  );
  const records = (rows || []).reduce(
    (acc, item) => {
      if (num(item.cost_amount)) acc.cost_records += 1;
      if (num(item.budget_amount)) acc.budget_records += 1;
      if (hasUsablePath(item.attachment_path)) acc.with_attachment += 1;
      else acc.missing_attachment += 1;
      return acc;
    },
    { cost_records: 0, budget_records: 0, with_attachment: 0, missing_attachment: 0 },
  );
  return {
    total: rows.length || 0,
    amounts,
    records,
    by_source: groupCostLikeRows(rows, "source_sheet"),
    by_main_unit: groupCostLikeRows(rows, "main_unit"),
    by_project_type: groupCostLikeRows(rows, "project_type"),
  };
}

const invoiceFields = [
  "source_sheet",
  "owner_unit",
  "subcontractor",
  "submit_invoice_date",
  "contract_ref",
  "contract_name",
  "contract_no",
  "project_name",
  "location",
  "invoice_amount",
  "labor_wage_amount",
  "remaining_invoice_amount",
  "tax_amount",
  "note",
  "project_type",
  "request_time",
  "request_amount",
  "labor_received_amount",
  "received_time",
  "received_amount",
  "retention_amount",
  "retention_request_time",
  "retention_received_time",
  "retention_received_amount",
  "uninvoiced_unreceived_amount",
];

const tableLayouts = {
  contract: [
    { key: "seq", label: "序号", width: 64 },
    { key: "contract_no", label: "合同编号", width: 190 },
    { key: "contract_name", label: "合同名称", width: 360 },
    { key: "contract_type", label: "合同类型", width: 140 },
    { key: "owner_unit", label: "发包单位", width: 180 },
    { key: "subcontractor", label: "分包单位", width: 180 },
    { key: "signing_date", label: "签订日期", width: 120 },
    { key: "contract_amount", label: "合同金额（元）", width: 190 },
    { key: "contract_folder", label: "附件", width: 130 },
    { key: "contract_actions", label: "操作", width: 86 },
  ],
  project: [
    { key: "seq", label: "序号", width: 54 },
    { key: "category", label: "分类", width: 142 },
    { key: "manager", label: "资料负责人", width: 138 },
    { key: "contract_no", label: "合同/项目编号", width: 236 },
    { key: "contract_name", label: "合同名称", width: 290 },
    { key: "project_name", label: "项目名称", width: 320 },
    { key: "district", label: "镇区", width: 128 },
    { key: "status", label: "状态", width: 96 },
    { key: "start_date", label: "开工", width: 112 },
    { key: "finish_date", label: "完工", width: 112 },
    { key: "accept_date", label: "验收", width: 112 },
    { key: "audit_date", label: "送审", width: 112 },
    { key: "settle_date", label: "已结算", width: 112 },
    { key: "folder", label: "资料文件夹", width: 122 },
    { key: "actions", label: "操作", width: 138 },
  ],
  proposal: [
    { key: "seq", label: "序号", width: 64 },
    { key: "project_type", label: "项目类型", width: 132 },
    { key: "main_unit", label: "总包单位", width: 150 },
    { key: "subcontractor", label: "分包单位", width: 150 },
    { key: "contract_no", label: "合同编号", width: 160 },
    { key: "contract_name", label: "合同名称", width: 280 },
    { key: "project_name", label: "项目名称", width: 330 },
    { key: "completion_month", label: "完成月份", width: 104 },
    { key: "quantity_detail", label: "完工工程量", width: 260 },
    { key: "cost_amount", label: "立项金额", width: 126 },
    { key: "budget_amount", label: "预算金额", width: 126 },
    { key: "profit_amount", label: "盈亏金额", width: 126 },
    { key: "attachment", label: "附件", width: 122 },
    { key: "proposal_actions", label: "操作", width: 138 },
  ],
  cost: [
    { key: "seq", label: "序号", width: 64 },
    { key: "project_type", label: "项目类型", width: 132 },
    { key: "main_unit", label: "总包单位", width: 150 },
    { key: "subcontractor", label: "分包单位", width: 150 },
    { key: "contract_no", label: "合同编号", width: 160 },
    { key: "contract_name", label: "合同名称", width: 280 },
    { key: "project_name", label: "项目名称", width: 330 },
    { key: "completion_month", label: "完成月份", width: 104 },
    { key: "quantity_detail", label: "完工工程量", width: 260 },
    { key: "cost_amount", label: "成本金额", width: 126 },
    { key: "budget_amount", label: "预算金额", width: 126 },
    { key: "profit_amount", label: "盈亏金额", width: 126 },
    { key: "attachment", label: "附件", width: 122 },
    { key: "cost_actions", label: "操作", width: 138 },
  ],
  collection: [
    { key: "contract_no", label: "合同/项目编号", width: 236 },
    { key: "contract_name", label: "合同名称", width: 300 },
    { key: "project_name", label: "项目名称", width: 330 },
    { key: "category", label: "分类", width: 136 },
    { key: "district", label: "镇区", width: 116 },
    { key: "status", label: "状态", width: 96 },
    { key: "settle_amount", label: "结算金额", width: 126 },
    { key: "receivable_amount", label: "应收/开票", width: 126 },
    { key: "paid_amount", label: "已收金额", width: 132 },
    { key: "unpaid_amount", label: "未收金额", width: 132 },
    { key: "collection_rate", label: "回款率", width: 102 },
    { key: "folder", label: "资料文件夹", width: 122 },
    { key: "actions", label: "操作", width: 138 },
  ],
  invoice: [
    { key: "owner_unit", label: "业主", width: 170 },
    { key: "subcontractor", label: "分包单位", width: 170 },
    { key: "submit_invoice_date", label: "提交开票时间", width: 130 },
    { key: "contract_ref", label: "分包单位立项合同", width: 220 },
    { key: "contract_name", label: "合同名称", width: 260 },
    { key: "contract_no", label: "合同编号", width: 150 },
    { key: "project_name", label: "项目名称", width: 320 },
    { key: "location", label: "开票地点", width: 150 },
    { key: "invoice_amount", label: "开票金额（含税）", width: 135 },
    { key: "labor_wage_amount", label: "劳务工资", width: 120 },
    { key: "remaining_invoice_amount", label: "发票剩余金额", width: 135 },
    { key: "tax_amount", label: "税金", width: 90 },
    { key: "note", label: "备注", width: 140 },
    { key: "project_type", label: "项目类别", width: 115 },
    { key: "request_time", label: "请款时间", width: 120 },
    { key: "request_amount", label: "工程请款金额", width: 135 },
    { key: "labor_received_amount", label: "劳务工资到账", width: 135 },
    { key: "received_time", label: "中时讯到账时间", width: 135 },
    { key: "received_amount", label: "中时讯到账金额", width: 140 },
    { key: "retention_amount", label: "质保金", width: 110 },
    { key: "retention_request_time", label: "质保金请款时间", width: 140 },
    { key: "retention_received_time", label: "质保金到账时间", width: 140 },
    { key: "retention_received_amount", label: "质保金到账金额", width: 145 },
    { key: "uninvoiced_unreceived_amount", label: "未到账金额", width: 130 },
    { key: "invoice_actions", label: "操作", width: 128 },
  ],
};

const els = {
  shell: document.querySelector(".software-shell"),
  workspace: document.querySelector(".workspace"),
  pageTitle: document.querySelector("#pageTitle"),
  activeModuleName: document.querySelector("#activeModuleName"),
  activeModuleCrumb: document.querySelector("#activeModuleCrumb"),
  summaryText: document.querySelector("#summaryText"),
  sideTabs: document.querySelectorAll(".side-tab"),
  sideNav: document.querySelector(".side-nav"),
  moduleTabs: document.querySelectorAll(".module-tab"),
  categoryTabs: document.querySelector("#categoryTabs"),
  filters: document.querySelector(".filters"),
  searchInput: document.querySelector("#searchInput"),
  unitFilter: document.querySelector("#unitFilter"),
  statusFilter: document.querySelector("#statusFilter"),
  statusCheckTabs: document.querySelector("#statusCheckTabs"),
  tableTitle: document.querySelector("#tableTitle"),
  tableDescription: document.querySelector("#tableDescription"),
  tableCount: document.querySelector("#tableCount"),
  tableHeaderScroll: document.querySelector("#tableHeaderScroll"),
  tableHeaderTable: document.querySelector("#tableHeaderTable"),
  tableScroll: document.querySelector(".table-scroll"),
  tableBodyTable: document.querySelector("#tableBodyTable"),
  bottomScroll: document.querySelector("#bottomScroll"),
  bottomScrollInner: document.querySelector("#bottomScrollInner"),
  projectRows: document.querySelector("#projectRows"),
  emptyState: document.querySelector("#emptyState"),
  totalProjects: document.querySelector("#totalProjects"),
  contractTotal: document.querySelector("#contractTotal"),
  contractTypeCount: document.querySelector("#contractTypeCount"),
  contractOwnerCount: document.querySelector("#contractOwnerCount"),
  contractFolderMissing: document.querySelector("#contractFolderMissing"),
  contractAmount: document.querySelector("#contractAmount"),
  costAmount: document.querySelector("#costAmount"),
  budgetAmount: document.querySelector("#budgetAmount"),
  costProfitAmount: document.querySelector("#costProfitAmount"),
  costSettlementAmount: document.querySelector("#costSettlementAmount") || document.querySelector("#budgetRate"),
  profitRate: document.querySelector("#profitRate"),
  settleAmount: document.querySelector("#settleAmount"),
  receivableAmount: document.querySelector("#receivableAmount"),
  invoiceAmount: document.querySelector("#invoiceAmount"),
  pendingInvoiceAmount: document.querySelector("#pendingInvoiceAmount"),
  paidAmount: document.querySelector("#paidAmount"),
  unpaidAmount: document.querySelector("#unpaidAmount"),
  invoiceRate: document.querySelector("#invoiceRate"),
  collectionRate: document.querySelector("#collectionRate"),
  unpaidRecords: document.querySelector("#unpaidRecords"),
  settledRecords: document.querySelector("#settledRecords"),
  pendingAudit: document.querySelector("#pendingAudit"),
  pendingSettle: document.querySelector("#pendingSettle"),
  missingFolders: document.querySelector("#missingFolders"),
  notSettledText: document.querySelector("#notSettledText"),
  contractRecordText: document.querySelector("#contractRecordText"),
  costRecordText: document.querySelector("#costRecordText"),
  collectionRecordText: document.querySelector("#collectionRecordText"),
  invoiceRecordText: document.querySelector("#invoiceRecordText"),
  statusStats: document.querySelector("#statusStats"),
  statusStatsTitle: document.querySelector(".analysis-row .analysis-panel:first-child .panel-head h3"),
  statusStatsHint: document.querySelector(".analysis-row .analysis-panel:first-child .panel-head span"),
  categoryStatsTitle: document.querySelector("#categoryStatsTitle"),
  categoryStatsHint: document.querySelector("#categoryStatsHint"),
  invoiceStatsDetailBtn: document.querySelector("#invoiceStatsDetailBtn"),
  categoryStats: document.querySelector("#categoryStats"),
  projectNotSettled: document.querySelector("#projectNotSettled"),
  projectNotSettledContract: document.querySelector("#projectNotSettledContract"),
  projectMissingNote: document.querySelector("#projectMissingNote"),
  projectDashboard: document.querySelector(".project-ledger-dashboard"),
  projectCategoryTable: document.querySelector("#projectCategoryTable"),
  projectCategoryHint: document.querySelector("#projectCategoryHint"),
  projectPanorama: document.querySelector("#projectPanorama"),
  contractDialog: document.querySelector("#contractDialog"),
  contractForm: document.querySelector("#contractForm"),
  contractDialogTitle: document.querySelector("#contractDialogTitle"),
  contractDialogStatus: document.querySelector("#contractDialogStatus"),
  closeContractDialogBtn: document.querySelector("#closeContractDialogBtn"),
  contractOpenFolderBtn: document.querySelector("#contractOpenFolderBtn"),
  selectContractFolderBtn: document.querySelector("#selectContractFolderBtn"),
  contractNameOptions: document.querySelector("#contractNameOptions"),
  contractSearchOptions: document.querySelector("#contractSearchOptions"),
  contractSearchPreview: document.querySelector("#contractSearchPreview"),
  dialog: document.querySelector("#projectDialog"),
  form: document.querySelector("#projectForm"),
  dialogTitle: document.querySelector("#dialogTitle"),
  dialogStatus: document.querySelector("#dialogStatus"),
  deleteBtn: document.querySelector("#deleteBtn"),
  openFolderBtn: document.querySelector("#openFolderBtn"),
  selectFolderPathBtn: document.querySelector("#selectFolderPathBtn"),
  copyPathBtn: document.querySelector("#copyPathBtn"),
  closeDialogBtn: document.querySelector("#closeDialogBtn"),
  costDialog: document.querySelector("#costDialog"),
  costForm: document.querySelector("#costForm"),
  costDialogTitle: document.querySelector("#costDialogTitle"),
  costDialogStatus: document.querySelector("#costDialogStatus"),
  closeCostDialogBtn: document.querySelector("#closeCostDialogBtn"),
  costOpenAttachmentBtn: document.querySelector("#costOpenAttachmentBtn"),
  selectAttachmentPathBtn: document.querySelector("#selectAttachmentPathBtn"),
  invoiceDialog: document.querySelector("#invoiceDialog"),
  invoiceForm: document.querySelector("#invoiceForm"),
  invoiceDialogTitle: document.querySelector("#invoiceDialogTitle"),
  invoiceDialogStatus: document.querySelector("#invoiceDialogStatus"),
  closeInvoiceDialogBtn: document.querySelector("#closeInvoiceDialogBtn"),
  contractPickerDialog: document.querySelector("#contractPickerDialog"),
  contractPickerForm: document.querySelector("#contractPickerForm"),
  contractPickerSearch: document.querySelector("#contractPickerSearch"),
  contractPickerResults: document.querySelector("#contractPickerResults"),
  contractPickerBackBtn: document.querySelector("#contractPickerBackBtn"),
  contractPickerBackTopBtn: document.querySelector("#contractPickerBackTopBtn"),
  contractPickerConfirmBtn: document.querySelector("#contractPickerConfirmBtn"),
  viewDialog: document.querySelector("#viewDialog"),
  viewTitle: document.querySelector("#viewTitle"),
  viewSubtitle: document.querySelector("#viewSubtitle"),
  viewDetails: document.querySelector("#viewDetails"),
  closeViewBtn: document.querySelector("#closeViewBtn"),
  viewOpenFolderBtn: document.querySelector("#viewOpenFolderBtn"),
  viewEditBtn: document.querySelector("#viewEditBtn"),
  newBtn: document.querySelector("#newBtn"),
  importBtn: document.querySelector("#importBtn"),
  importFileBtn: document.querySelector("#importFileBtn"),
  importFileInput: document.querySelector("#importFileInput"),
  exportBtn: document.querySelector("#exportBtn"),
  batchDeleteBtn: document.querySelector("#batchDeleteBtn"),
  batchCancelBtn: document.querySelector("#batchCancelBtn"),
  resetFiltersBtn: document.querySelector("#resetFiltersBtn"),
  toast: document.querySelector("#toast"),
};

function debounce(fn, delay = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function runSafely(fn) {
  Promise.resolve()
    .then(fn)
    .catch((error) => toast(friendlyErrorMessage(error)));
}

let syncingCostTextareas = false;

function costSyncedTextareas() {
  return Array.from(els.costForm?.querySelectorAll("[data-cost-sync-textarea]") || []);
}

function syncCostTextareas(source) {
  const textareas = costSyncedTextareas();
  if (textareas.length < 2 || syncingCostTextareas) return;
  const sourceHeight = source?.getBoundingClientRect?.().height || Math.max(...textareas.map((item) => item.getBoundingClientRect().height));
  const nextHeight = Math.max(sourceHeight, 72);
  syncingCostTextareas = true;
  for (const textarea of textareas) {
    textarea.style.height = `${nextHeight}px`;
  }
  requestAnimationFrame(() => {
    syncingCostTextareas = false;
  });
}

function resetCostTextareaSync() {
  for (const textarea of costSyncedTextareas()) {
    textarea.style.height = "";
  }
  requestAnimationFrame(() => syncCostTextareas());
}

function attachCostTextareaSync() {
  const textareas = costSyncedTextareas();
  for (const textarea of textareas) {
    textarea.addEventListener("input", () => syncCostTextareas(textarea));
    textarea.addEventListener("mouseup", () => requestAnimationFrame(() => syncCostTextareas(textarea)));
    textarea.addEventListener("keyup", () => syncCostTextareas(textarea));
  }
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver((entries) => {
      if (syncingCostTextareas) return;
      const entry = entries[0];
      if (entry?.target) syncCostTextareas(entry.target);
    });
    for (const textarea of textareas) observer.observe(textarea);
  }
}

function setDialogReadOnly(dialog, form, readOnly) {
  if (!dialog || !form) return;
  dialog.classList.toggle("is-readonly", Boolean(readOnly));
  form.dataset.readonly = readOnly ? "true" : "false";
  const controls = form.querySelectorAll("input, textarea, select");
  for (const control of controls) {
    if (control.type === "hidden") continue;
    if (!control.dataset.baseReadonly) control.dataset.baseReadonly = control.hasAttribute("readonly") ? "true" : "false";
    if (!control.dataset.baseDisabled) control.dataset.baseDisabled = control.hasAttribute("disabled") ? "true" : "false";
    if (readOnly) {
      if ("readOnly" in control) control.readOnly = true;
      if (control.tagName === "SELECT") control.disabled = true;
    } else {
      if ("readOnly" in control) control.readOnly = control.dataset.baseReadonly === "true";
      control.disabled = control.dataset.baseDisabled === "true";
    }
  }
}

function isFormReadOnly(form) {
  return form?.dataset?.readonly === "true";
}

function friendlyErrorMessage(error) {
  if (error?.message === "Failed to fetch") {
    return "本地服务未连接，请关闭软件后重新打开";
  }
  return error?.message || "操作失败";
}

const fallbackApiOrigin = "http://127.0.0.1:18080";

function apiOptions(options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = { ...(options.headers || {}) };
  if (options.body || method !== "GET") headers["Content-Type"] = "application/json";
  return { ...options, headers };
}

async function fetchJson(path, options = {}) {
  const response = await fetch(path, apiOptions(options));
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(data.error || "操作失败");
  return data;
}

async function api(path, options = {}) {
  try {
    return await fetchJson(path, options);
  } catch (error) {
    if (error?.message === "Failed to fetch" && path.startsWith("/")) {
      return fetchJson(`${fallbackApiOrigin}${path}`, options);
    }
    throw error;
  }
}

async function apiBinary(path, options = {}) {
  let response;
  try {
    response = await fetch(path, apiOptions(options));
  } catch (error) {
    if (error?.message === "Failed to fetch" && path.startsWith("/")) {
      response = await fetch(`${fallbackApiOrigin}${path}`, apiOptions(options));
    } else {
      throw error;
    }
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "操作失败");
  }
  return response;
}

async function refresh() {
  if (state.module === "contract") {
    await refreshContracts();
    return;
  }
  if (state.module === "cost") {
    await refreshCost();
    return;
  }
  if (state.module === "proposal") {
    await refreshProposal();
    return;
  }
  if (state.module === "invoice") {
    await refreshInvoice();
    return;
  }
  await refreshProjects();
}

async function refreshContracts() {
  const params = new URLSearchParams();
  if (state.contractType) params.set("contract_type", state.contractType);
  if (state.contractOwner) params.set("owner_group", state.contractOwner);
  if (state.query) params.set("q", state.query);
  params.set("limit", "1000");

  const [meta, items] = await Promise.all([
    api(`/api/contract-meta?${params.toString()}`),
    api(`/api/contracts?${params.toString()}`),
  ]);
  state.contractMeta = meta;
  state.contracts = items.items;
  state.total = items.total;
  renderContractMeta(meta);
  renderTable();
}

async function refreshProjects() {
  const params = new URLSearchParams();
  if (state.category) params.set("category", state.category);
  if (state.query) params.set("q", state.query);
  params.set("limit", "1000");

  const [meta, projects] = await Promise.all([
    api(`/api/meta?${params.toString()}`),
    api(`/api/projects?${params.toString()}`),
  ]);
  state.meta = meta;
  state.projects = state.status ? projects.items.filter((project) => projectEffectiveStatus(project) === state.status) : projects.items;
  state.total = state.projects.length;
  renderProjectMeta(meta);
  renderTable();
}

async function refreshCost() {
  const params = new URLSearchParams();
  if (state.costSource) params.set("source", state.costSource);
  if (state.costUnit) params.set("main_unit", state.costUnit);
  if (state.query) params.set("q", state.query);
  params.set("limit", "1000");

  const [meta, items] = await Promise.all([
    api(`/api/cost-meta?${params.toString()}`),
    api(`/api/cost-items?${params.toString()}`),
  ]);
  state.costMeta = meta;
  state.costItems = items.items;
  state.total = items.total;
  renderCostMeta(meta);
  renderTable();
}

async function refreshProposal() {
  const allRows = proposalRowsFromStorage();
  const tabRows = proposalRowsForQuery(allRows, { includeUnit: false });
  const rows = proposalRowsForQuery(allRows, { includeUnit: true });
  state.proposalItems = rows;
  state.total = rows.length;
  state.proposalMeta = {
    stats: costLikeStats(rows),
    units: groupCostLikeRows(tabRows, "main_unit"),
    sources: groupCostLikeRows(tabRows, "source_sheet"),
  };
  renderProposalMeta(state.proposalMeta);
  renderTable();
}

async function refreshInvoice() {
  const params = new URLSearchParams();
  if (state.invoiceStatus) params.set("invoice_status", state.invoiceStatus);
  if (state.query) params.set("q", state.query);
  params.set("limit", "1000");

  const [meta, items] = await Promise.all([
    api(`/api/invoice-meta?${params.toString()}`),
    api(`/api/invoice-items?${params.toString()}`),
  ]);
  state.invoiceMeta = meta;
  state.invoiceAllItems = allowedInvoiceItems(items.items);
  state.invoiceItems = state.invoiceAllItems.filter((item) => !state.invoiceOwner || invoiceOwnerGroup(item.owner_unit) === state.invoiceOwner);
  state.total = state.invoiceItems.length;
  renderInvoiceMeta(meta);
  renderTable();
}

function setModule(moduleName, shouldRefresh = true) {
  if (!modules[moduleName]) return;
  els.sideTabs.forEach((button) => {
    button.classList.toggle("active", button.dataset.module === moduleName);
  });
  updateSideNavIndicator();
  const applyModule = () => {
    state.module = moduleName;
    exitBatchDeleteMode(false);
    els.shell.dataset.module = moduleName;
    const module = modules[moduleName];
    if (els.pageTitle) els.pageTitle.textContent = module.title;
    els.activeModuleName.textContent = module.title;
    if (els.activeModuleCrumb) els.activeModuleCrumb.textContent = module.title;
    els.tableTitle.textContent = module.tableTitle;
    els.tableDescription.textContent = module.tableDescription;
    els.searchInput.placeholder = module.searchPlaceholder;
    configureStatusFilter(moduleName);
    els.newBtn.hidden = false;
    els.newBtn.textContent = moduleName === "contract" ? "新增合同" : moduleName === "proposal" ? "新增立项" : moduleName === "cost" ? "新增成本" : moduleName === "invoice" ? "新增开票" : "新增项目";
    if (els.exportBtn) els.exportBtn.textContent = moduleName === "contract" ? "导出模板" : "导出Excel";
    if (els.importFileBtn) els.importFileBtn.hidden = false;
    els.moduleTabs.forEach((button) => {
      button.classList.toggle("active", button.dataset.moduleTab === moduleName);
    });
    resetRowsForModule(moduleName);
    renderPlaceholderForModule(moduleName);
  };

  if (shouldRefresh) {
    return switchWithMotion(async () => {
      applyModule();
      await refresh();
    }, modules[moduleName].title);
  }
  applyModule();
  return Promise.resolve();
}

function resetRowsForModule(moduleName) {
  state.total = 0;
  if (moduleName === "contract") {
    state.contracts = [];
  } else if (moduleName === "proposal") {
    state.proposalItems = [];
  } else if (moduleName === "cost") {
    state.costItems = [];
  } else if (moduleName === "invoice") {
    state.invoiceItems = [];
    state.invoiceAllItems = [];
  } else {
    state.projects = [];
  }
}

function renderPlaceholderForModule(moduleName) {
  if (moduleName === "contract") {
    renderContractMeta({ stats: {}, types: [], owners: [] });
  } else if (moduleName === "proposal") {
    renderProposalMeta({ stats: {}, sources: [], units: [] });
  } else if (moduleName === "cost") {
    renderCostMeta({ stats: {}, sources: [], units: [] });
  } else if (moduleName === "invoice") {
    renderInvoiceMeta({ stats: {}, owners: [], statuses: [] });
  }
  renderTable();
}

function configureStatusFilter(moduleName) {
  if (moduleName === "contract") {
    state.status = "";
    state.contractType = "";
    state.contractOwner = "";
    setStatusFilterOptions([["", "全部状态"]]);
    els.statusFilter.value = "";
    els.statusFilter.disabled = false;
    updateStatusCheckButtons();
    return;
  }
  if (moduleName === "cost") {
    state.status = "";
    state.costSource = "";
    setStatusFilterOptions([["", "全部状态"]]);
    els.statusFilter.value = "";
    els.statusFilter.disabled = false;
    updateStatusCheckButtons();
    return;
  }
  if (moduleName === "proposal") {
    state.status = "";
    state.proposalUnit = "";
    setStatusFilterOptions([["", "全部状态"]]);
    els.statusFilter.value = "";
    els.statusFilter.disabled = false;
    updateStatusCheckButtons();
    return;
  }
  if (moduleName === "invoice") {
    state.status = "";
    state.invoiceStatus = "";
    setStatusFilterOptions([["", "全部状态"]]);
    els.statusFilter.value = "";
    els.statusFilter.disabled = false;
    updateStatusCheckButtons();
    return;
  }
  setStatusFilterOptions([
    ["", "全部状态"],
    ["未开工", "未开工"],
    ["已开工", "已开工"],
    ["已完工", "已完工"],
    ["已验收", "已验收"],
    ["已送审", "已送审"],
    ["已结算", "已结算"],
  ]);
  els.statusFilter.value = state.status;
  els.statusFilter.disabled = false;
  updateStatusCheckButtons();
}

function setStatusFilterOptions(options) {
  els.statusFilter.innerHTML = options
    .map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`)
    .join("");
  renderStatusCheckButtons();
}

function renderStatusCheckButtons() {
  if (els.statusCheckTabs) els.statusCheckTabs.innerHTML = "";
}

function updateStatusCheckButtons() {
  if (els.statusCheckTabs) els.statusCheckTabs.innerHTML = "";
}

function currentUnitFilterValue() {
  if (state.module === "contract") return state.contractOwner || "";
  if (state.module === "proposal") return state.proposalUnit || "";
  if (state.module === "cost") return state.costUnit || "";
  if (state.module === "invoice") return state.invoiceOwner || "";
  return state.category || "";
}

function unitValueFromCategoryButton(button) {
  if (!button) return "";
  if ("contractOwner" in button.dataset) return button.dataset.contractOwner || "";
  if ("proposalUnit" in button.dataset) return button.dataset.proposalUnit || "";
  if ("costUnit" in button.dataset) return button.dataset.costUnit || "";
  if ("invoiceOwner" in button.dataset) return button.dataset.invoiceOwner || "";
  if ("category" in button.dataset) return button.dataset.category || "";
  return "";
}

function unitLabelFromCategoryButton(button) {
  const value = unitValueFromCategoryButton(button);
  const text = (button?.textContent || "").trim().replace(/\s+/g, " ");
  if (!value) return text.replace(/^全部\b/, "全部单位") || "全部单位";
  return text || value;
}

function syncUnitFilterFromCategoryTabs() {
  if (!els.unitFilter) return;
  const buttons = Array.from(els.categoryTabs?.querySelectorAll("button") || []);
  const current = currentUnitFilterValue();
  if (!buttons.length) {
    els.unitFilter.innerHTML = `<option value="">全部单位</option>`;
    els.unitFilter.value = "";
    return;
  }
  els.unitFilter.innerHTML = buttons
    .map((button) => {
      const value = unitValueFromCategoryButton(button);
      const selected = value === current ? " selected" : "";
      return `<option value="${escapeHtml(value)}"${selected}>${escapeHtml(unitLabelFromCategoryButton(button))}</option>`;
    })
    .join("");
  els.unitFilter.value = current;
}

async function applyUnitFilter(value) {
  if (state.module === "contract") {
    state.contractType = "";
    state.contractOwner = value || "";
  } else if (state.module === "proposal") {
    state.proposalUnit = value || "";
  } else if (state.module === "cost") {
    state.costUnit = value || "";
  } else if (state.module === "invoice") {
    state.invoiceOwner = value || "";
  } else {
    state.category = value || "";
  }
  await refresh();
}

function updateSideNavIndicator() {
  if (!els.sideNav) return;
  const activeTab = Array.from(els.sideTabs).find((button) => button.classList.contains("active"));
  if (!activeTab) return;
  els.sideNav.style.setProperty("--active-nav-y", `${activeTab.offsetTop}px`);
  els.sideNav.style.setProperty("--active-nav-height", `${activeTab.offsetHeight}px`);
}

function setModuleSwitchOverlay(active, label = "正在切换台账") {
  const overlay = document.querySelector("#moduleSwitchOverlay");
  if (overlay) {
    const labelEl = overlay.querySelector("[data-switch-label]");
    if (labelEl) labelEl.textContent = label ? `正在打开${label}` : "正在切换台账";
  }
  els.shell?.classList.toggle("is-module-switching", Boolean(active));
}

async function switchWithMotion(callback, label = "台账") {
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (reduceMotion) {
    await callback();
    return;
  }
  const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const startedAt = performance.now();
  setModuleSwitchOverlay(true, label);
  els.workspace?.classList.add("is-switching-out");
  try {
    await nextPaint();
    await callback();
    const elapsed = performance.now() - startedAt;
    if (elapsed < 360) await wait(360 - elapsed);
    els.workspace?.classList.remove("is-switching-out");
    els.workspace?.classList.add("is-switching-in");
    await nextPaint();
  } finally {
    els.workspace?.classList.remove("is-switching-out");
    els.workspace?.classList.remove("is-switching-in");
    setModuleSwitchOverlay(false);
  }
}

function setOptionalText(element, text) {
  if (element) element.textContent = text;
}

function renderProjectMeta(meta) {
  setStatusStatsCopy("状态统计", "点击状态可筛选");
  setCategoryStatsAction(false);
  const counts = projectStatusCounts(meta.stats);
  setOptionalText(els.summaryText, `当前显示 ${state.total} 条，未开工 ${counts["未开工"] || 0}，已开工 ${counts["已开工"] || 0}，已结算 ${counts["已结算"] || 0}`);
  renderProjectStats(meta.stats);

  const categories = [{ category: "", count: "" }, ...(meta.categories || [])];
  els.categoryTabs.innerHTML = categories
    .map((item) => {
      const label = item.category || "全部";
      const active = item.category === state.category ? " active" : "";
      const count = item.count === "" ? "" : ` ${item.count}`;
      return `<button class="tab${active}" data-category="${escapeHtml(item.category)}">${escapeHtml(label)}${count}</button>`;
    })
    .join("");
  requestAnimationFrame(updateStickyOffsets);
}

function renderContractMeta(meta) {
  setStatusStatsCopy("发包单位统计", "点击发包单位可筛选");
  setCategoryStatsAction(false);
  const stats = meta.stats || {};
  const types = meta.types || stats.by_type || [];
  const owners = meta.owners || stats.by_owner || [];
  const ownersWithData = owners.filter((item) => (Number(item.count) || 0) > 0 || (Number(item.contract_amount) || 0) !== 0);
  const ownerTotal = meta.ownerTotal ?? meta.owner_total ?? stats.total ?? state.total ?? "";
  const folderStats = stats.folders || {};
  const typeCount = types.filter((item) => item.contract_type).length;
  const ownerCount = ownersWithData.filter((item) => item.owner_unit).length;

  setOptionalText(els.summaryText, `当前显示 ${state.total} 条合同，合同类型 ${typeCount} 个，发包单位 ${ownerCount} 个`);
  setOptionalText(els.contractRecordText, `合同记录 ${stats.total || 0} 条`);
  setOptionalText(els.contractTotal, stats.total || 0);
  setOptionalText(els.contractTypeCount, typeCount);
  setOptionalText(els.contractOwnerCount, ownerCount);
  setOptionalText(els.contractFolderMissing, folderStats.missing_folder || 0);

  setStatusFilterOptions([["", "全部状态"]]);
  els.statusFilter.value = "";
  els.statusFilter.disabled = false;
  updateStatusCheckButtons();

  const ownerFilterRows = ownersWithData.filter((item) => item.owner_unit);
  const tabs = [{ owner_unit: "", count: ownerTotal }, ...ownerFilterRows];
  els.categoryTabs.innerHTML = tabs
    .map((item) => {
      const label = item.owner_unit || "全部";
      const active = item.owner_unit === state.contractOwner ? " active" : "";
      const count = item.count === "" ? "" : ` ${item.count}`;
      return `<button class="tab${active}" data-contract-owner="${escapeHtml(item.owner_unit || "")}">${escapeHtml(label)}${count}</button>`;
    })
    .join("");

  renderContractOwnerFilterStats(ownersWithData, ownerTotal || 0);
  renderContractOwnerStats(ownersWithData, {
    total: stats.total || 0,
    typeCount,
    ownerCount,
    missingFolder: folderStats.missing_folder || 0,
  });
  requestAnimationFrame(updateStickyOffsets);
}

function renderCostMeta(meta) {
  setStatusStatsCopy("总包单位统计", "点击总包单位可筛选");
  setCategoryStatsAction(false);
  const stats = meta.stats || {};
  const amounts = stats.amounts || {};
  setOptionalText(els.summaryText, `当前显示 ${state.total} 条成本记录，成本 ${compactMoney(amounts.cost_amount)}，预算 ${compactMoney(amounts.budget_amount)}，盈亏 ${compactMoney(amounts.profit_amount)}`);
  renderCostStats(stats);
  setStatusFilterOptions([["", "全部状态"]]);
  els.statusFilter.value = "";
  els.statusFilter.disabled = false;
  updateStatusCheckButtons();

  const units = [{ main_unit: "", count: "" }, ...(meta.units || [])];
  els.categoryTabs.innerHTML = units
    .map((item) => {
      const label = item.main_unit || "全部";
      const active = item.main_unit === state.costUnit ? " active" : "";
      const count = item.count === "" ? "" : ` ${item.count}`;
      return `<button class="tab${active}" data-cost-unit="${escapeHtml(item.main_unit)}">${escapeHtml(label)}${count}</button>`;
    })
    .join("");
  requestAnimationFrame(updateStickyOffsets);
}

function renderProposalMeta(meta) {
  setStatusStatsCopy("总包单位统计", "点击总包单位可筛选");
  setCategoryStatsAction(false);
  const stats = meta.stats || {};
  const amounts = stats.amounts || {};
  setOptionalText(els.summaryText, `当前显示 ${state.total} 条立项记录，立项 ${compactMoney(amounts.cost_amount)}，预算 ${compactMoney(amounts.budget_amount)}，盈亏 ${compactMoney(amounts.profit_amount)}`);
  renderProposalStats(stats);
  setStatusFilterOptions([["", "全部状态"]]);
  els.statusFilter.value = "";
  els.statusFilter.disabled = false;
  updateStatusCheckButtons();

  const units = [{ main_unit: "", count: "" }, ...(meta.units || [])];
  els.categoryTabs.innerHTML = units
    .map((item) => {
      const label = item.main_unit || "全部";
      const active = item.main_unit === state.proposalUnit ? " active" : "";
      const count = item.count === "" ? "" : ` ${item.count}`;
      return `<button class="tab${active}" data-proposal-unit="${escapeHtml(item.main_unit)}">${escapeHtml(label)}${count}</button>`;
    })
    .join("");
  requestAnimationFrame(updateStickyOffsets);
}

function renderInvoiceMeta(meta) {
  setStatusStatsCopy("开票状态统计", "点击状态可筛选");
  setCategoryStatsAction(false);
  const stats = meta.stats || {};
  const amounts = invoiceFinanceSummary(state.invoiceItems);
  const ownerRows = invoiceOwnerTabRows(state.invoiceItems);
  const ownerCount = ownerRows.length;
  setOptionalText(els.summaryText, `当前显示 ${state.total} 条开票记录，业主单位 ${ownerCount} 个，开票金额 ${compactMoney(amounts.invoice_amount)}`);
  setOptionalText(els.invoiceRecordText, `开票记录 ${state.total || 0} 条，业主 ${ownerCount} 个`);

  setMetricCopy(els.invoiceAmount, "开票金额", "已登记开票金额");
  setMetricCopy(els.settleAmount, "劳务工资金额", "劳务工资金额合计");
  setMetricCopy(els.pendingInvoiceAmount, "请款金额", "工程请款金额合计");
  setMetricCopy(els.invoiceRate, "到账金额", "中时讯到账金额合计");
  setMetricCopy(els.settledRecords, "质保金金额", "质保金金额合计");

  els.invoiceAmount.textContent = compactMoney(amounts.invoice_amount);
  els.settleAmount.textContent = compactMoney(amounts.labor_wage_amount);
  els.pendingInvoiceAmount.textContent = compactMoney(amounts.request_amount);
  els.invoiceRate.textContent = compactMoney(amounts.received_amount);
  els.settledRecords.textContent = compactMoney(amounts.retention_amount);

  const invoiceStatusOptions = invoiceStatusRows(state.invoiceAllItems?.length ? state.invoiceAllItems : state.invoiceItems)
    .filter((item) => item.invoice_status)
    .map((item) => [item.invoice_status, `${item.invoice_status} ${item.count || 0}`]);
  setStatusFilterOptions([["", "全部状态"], ...invoiceStatusOptions]);
  els.statusFilter.value = state.invoiceStatus || "";
  els.statusFilter.disabled = false;
  updateStatusCheckButtons();

  const owners = [{ owner_unit: "", count: state.invoiceItems.length }, ...ownerRows];
  els.categoryTabs.innerHTML = owners
    .map((item) => {
      const label = item.owner_unit || "全部";
      const active = item.owner_unit === state.invoiceOwner ? " active" : "";
      const count = item.count === "" || item.count === undefined ? "" : ` ${item.count}`;
      return `<button class="tab${active}" data-invoice-owner="${escapeHtml(item.owner_unit)}">${escapeHtml(label)}${count}</button>`;
    })
    .join("");

  renderInvoiceStatusStats(stats);
  renderInvoiceOwnerStats(stats);
  requestAnimationFrame(updateStickyOffsets);
}

function setMetricCopy(valueElement, label, helper) {
  const card = valueElement?.closest(".metric-hero, .metric-row");
  const labelElement = card?.querySelector("span");
  const helperElement = card?.querySelector("small");
  if (labelElement) labelElement.textContent = label;
  if (helperElement) helperElement.textContent = helper;
}

function setStatusStatsCopy(title, hint) {
  if (els.statusStatsTitle) els.statusStatsTitle.textContent = title;
  if (els.statusStatsHint) els.statusStatsHint.textContent = hint;
}

function setCategoryStatsAction(showDetailButton = false) {
  if (els.categoryStatsHint) els.categoryStatsHint.hidden = false;
  if (els.invoiceStatsDetailBtn) els.invoiceStatsDetailBtn.hidden = true;
}

function renderProjectStats(stats) {
  const amounts = stats.amounts || {};
  const finance = stats.finance || deriveFinance(amounts);
  setOptionalText(els.totalProjects, stats.total || 0);
  if (els.contractAmount) els.contractAmount.textContent = compactMoney(amounts.contract_amount);
  els.settleAmount.textContent = compactMoney(finance.settle_amount);
  els.receivableAmount.textContent = compactMoney(finance.invoice_amount);
  els.invoiceAmount.textContent = compactMoney(finance.invoice_amount);
  els.pendingInvoiceAmount.textContent = compactMoney(finance.pending_invoice_amount);
  els.paidAmount.textContent = compactMoney(finance.paid_amount);
  els.unpaidAmount.textContent = compactMoney(finance.unpaid_amount);
  els.invoiceRate.textContent = percent(finance.invoice_rate);
  els.collectionRate.textContent = percent(finance.collection_rate);
  els.unpaidRecords.textContent = finance.unpaid_records || 0;
  els.settledRecords.textContent = finance.settled_records || 0;
  setOptionalText(els.pendingAudit, stats.reminders?.pending_audit || 0);
  setOptionalText(els.pendingSettle, stats.reminders?.pending_settle || 0);
  setOptionalText(els.missingFolders, stats.folders?.missing_folder || 0);
  setOptionalText(els.notSettledText, `未结算 ${stats.reminders?.not_settled || 0} 条`);
  setOptionalText(els.projectNotSettled, stats.reminders?.not_settled || 0);
  setOptionalText(els.projectNotSettledContract, "未结算项目数量");
  setOptionalText(els.projectMissingNote, `资料缺失 ${stats.folders?.missing_folder || 0} 条`);
  els.collectionRecordText.textContent = `应收 ${finance.invoiced_records || 0} 条，未收 ${finance.unpaid_records || 0} 条`;
  els.invoiceRecordText.textContent = `结算 ${finance.settled_records || 0} 条，开票 ${finance.invoiced_records || 0} 条`;

  renderProjectInsight(stats);
  renderStatusStats(stats);
  renderProjectCategoryStats(stats);
}

function renderCostStats(stats) {
  const amounts = stats.amounts || {};
  const records = stats.records || {};
  const profitRate = num(amounts.budget_amount) ? num(amounts.profit_amount) / num(amounts.budget_amount) : 0;
  setCostPanelTitle("成本台账");
  setMetricCopy(els.costAmount, "成本金额", "独立成本台账合计");
  setMetricCopy(els.budgetAmount, "预算金额", "成本预算金额合计");
  setMetricCopy(els.costProfitAmount, "成本盈亏", "预算减成本");
  setMetricCopy(els.profitRate, "盈亏率", "盈亏 / 预算");
  els.costAmount.textContent = compactMoney(amounts.cost_amount);
  els.budgetAmount.textContent = compactMoney(amounts.budget_amount);
  els.costProfitAmount.textContent = compactMoney(amounts.profit_amount);
  if (els.costSettlementAmount) els.costSettlementAmount.textContent = compactMoney(amounts.settlement_amount);
  els.profitRate.textContent = percent(profitRate);
  els.costRecordText.textContent = `成本记录 ${stats.total || 0} 条，附件 ${records.with_attachment || 0} 条`;
  renderCostUnitStats(stats);
  renderCostCategoryStats(stats);
}

function renderProposalStats(stats) {
  const amounts = stats.amounts || {};
  const records = stats.records || {};
  const profitRate = num(amounts.budget_amount) ? num(amounts.profit_amount) / num(amounts.budget_amount) : 0;
  setCostPanelTitle("立项台账");
  setMetricCopy(els.costAmount, "立项金额", "独立立项台账合计");
  setMetricCopy(els.budgetAmount, "预算金额", "立项预算金额合计");
  setMetricCopy(els.costProfitAmount, "立项盈亏", "预算减立项");
  setMetricCopy(els.profitRate, "盈亏率", "盈亏 / 预算");
  els.costAmount.textContent = compactMoney(amounts.cost_amount);
  els.budgetAmount.textContent = compactMoney(amounts.budget_amount);
  els.costProfitAmount.textContent = compactMoney(amounts.profit_amount);
  if (els.costSettlementAmount) els.costSettlementAmount.textContent = compactMoney(amounts.settlement_amount);
  els.profitRate.textContent = percent(profitRate);
  els.costRecordText.textContent = `立项记录 ${stats.total || 0} 条，附件 ${records.with_attachment || 0} 条`;
  renderProposalUnitStats(stats);
  renderProposalCategoryStats(stats);
}

function setCostPanelTitle(title) {
  const titleEl = els.costAmount?.closest(".metric-panel")?.querySelector(".panel-head h3");
  if (titleEl) titleEl.textContent = title;
}

function deriveFinance(amounts) {
  const settle = num(amounts.settle_amount);
  const invoice = num(amounts.invoice_amount);
  const unpaid = num(amounts.unpaid_amount);
  const paid = Math.max(invoice - unpaid, 0);
  return {
    settle_amount: settle,
    invoice_amount: invoice,
    pending_invoice_amount: Math.max(settle - invoice, 0),
    paid_amount: paid,
    unpaid_amount: unpaid,
    invoice_rate: settle ? invoice / settle : 0,
    collection_rate: invoice ? paid / invoice : 0,
  };
}

function renderStatusStats(stats) {
  const statusOrder = ["未开工", "已开工", "已完工", "已验收", "已送审", "已结算"];
  const counts = (stats.statuses || []).reduce((acc, item) => {
    acc[item.status] = item.count;
    return acc;
  }, {});
  els.statusStats.innerHTML = statusOrder
    .map(
      (status) => {
        const active = state.status === status ? " active" : "";
        return `
        <button class="status-item${active}" data-status-card="${escapeHtml(status)}" type="button" aria-pressed="${active ? "true" : "false"}">
          <span class="status" data-status="${escapeHtml(status)}">${escapeHtml(status)}</span>
          <strong>${counts[status] || 0}</strong>
        </button>
      `;
      },
    )
    .join("");
}

function renderContractOwnerFilterStats(owners, total) {
  const rows = [{ owner_unit: "", count: total }, ...(owners || [])];
  els.statusStats.innerHTML = rows.length
    ? rows
        .map((item) => {
          const value = item.owner_unit || "";
          const active = state.contractOwner === value ? " active" : "";
          const label = value || "全部";
          return `
            <button class="status-item${active}" data-contract-owner-card="${escapeHtml(value)}" type="button" aria-pressed="${active ? "true" : "false"}">
              <span>${escapeHtml(label)}</span>
              <strong>${item.count || 0}</strong>
            </button>
          `;
        })
        .join("")
    : `<div class="empty-inline">暂无合同数据</div>`;
}

function renderProjectInsight(stats) {
  renderProjectCategoryDashboard(stats);
}

function renderProjectCategoryDashboard(stats) {
  if (!els.projectCategoryTable) return;
  const categories = projectChartCategoryRows(stats);
  const validCategories = new Set(categories.map((item) => item.category));
  state.projectChartCategories = (state.projectChartCategories || []).filter((category) => validCategories.has(category));
  const selectedCategories = new Set(state.projectChartCategories || []);
  const chartProjects = projectProjectsForStatusChart();
  const counts = projectStatusCountsFromProjects(chartProjects);
  const rows = projectStatusChartRows.map((item) => ({ ...item, count: Number(counts[item.status] || 0) }));
  const total = rows.reduce((sum, item) => sum + item.count, 0);
  els.projectCategoryTable.innerHTML = `
    <div class="project-status-donut-panel project-status-bars-layout" data-total="${total}">
      <div class="project-chart-category-panel" role="group" aria-label="项目分类统计范围">
        <label class="project-chart-check all${selectedCategories.size ? "" : " active"}">
          <input type="checkbox" data-chart-category="" ${selectedCategories.size ? "" : "checked"} />
          <span>全部分类</span>
          <strong>${state.projects.length || 0}</strong>
        </label>
        ${categories
          .map((item) => {
            const checked = selectedCategories.has(item.category);
            return `
              <label class="project-chart-check${checked ? " active" : ""}">
                <input type="checkbox" data-chart-category="${escapeHtml(item.category)}" ${checked ? "checked" : ""} />
                <span>${escapeHtml(item.category)}</span>
                <strong>${item.count || 0}</strong>
              </label>
            `;
          })
          .join("") || `<div class="empty-inline">暂无分类数据</div>`}
      </div>
      <div class="project-status-bars-wrap">
        <div id="projectStatusBars" class="project-status-bars" aria-label="项目状态数量横向图表"></div>
        <div class="project-status-list project-status-bars-legend" role="list" aria-label="项目状态数量列表">
          ${rows
            .map((item, index) => {
              const ratio = total ? item.count / total : 0;
              return `
                <button class="project-status-list-row ${item.tone}" data-project-status="${escapeHtml(item.status)}" data-status-index="${index}" type="button" style="--status-color:${item.color}" aria-pressed="false">
                  <span class="status-swatch"></span>
                  <span class="status-name">${escapeHtml(item.status)}</span>
                  <strong>${item.count}</strong>
                  <em>${percent(ratio)}</em>
                </button>
              `;
            })
            .join("")}
        </div>
      </div>
    </div>
  `;
  requestAnimationFrame(() => renderProjectStatusBars(rows, total));
}

function projectStatusCounts(stats = {}) {
  if (Array.isArray(state.projects)) {
    return projectStatusCountsFromProjects(state.projects);
  }
  return (stats.statuses || []).reduce((acc, item) => {
    acc[item.status] = item.count;
    return acc;
  }, {});
}

function projectChartCategoryRows(stats = {}) {
  const grouped = new Map();
  for (const project of state.projects || []) {
    const category = String(project.category || "未分类").trim() || "未分类";
    grouped.set(category, (grouped.get(category) || 0) + 1);
  }
  if (!grouped.size && Array.isArray(state.meta?.categories)) {
    for (const item of state.meta.categories) {
      const category = String(item.category || "未分类").trim() || "未分类";
      grouped.set(category, Number(item.count) || 0);
    }
  }
  if (!grouped.size && Array.isArray(stats.categories)) {
    for (const item of stats.categories) {
      const category = String(item.category || "未分类").trim() || "未分类";
      grouped.set(category, Number(item.count) || 0);
    }
  }
  return Array.from(grouped, ([category, count]) => ({ category, count })).sort((a, b) => (b.count || 0) - (a.count || 0));
}

function projectProjectsForStatusChart() {
  const selected = new Set(state.projectChartCategories || []);
  const projects = Array.isArray(state.projects) ? state.projects : [];
  if (!selected.size) return projects;
  return projects.filter((project) => selected.has(String(project.category || "未分类").trim() || "未分类"));
}

function projectStatusCountsFromProjects(projects = []) {
  return (projects || []).reduce((acc, project) => {
    const status = projectEffectiveStatus(project);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});
}

function projectEffectiveStatus(project) {
  return projectSettlementDate(project) ? "已结算" : (project?.status || "未开工");
}

function projectSettlementDate(project) {
  if (!project?.id) return "";
  const records = projectFlowRecordsFor(project.id);
  return projectFlowStepTime(project, records, projectFlowStepByKey("settle"));
}

function statusClassName(status) {
  const map = {
    已开工: "started",
    未开工: "pending",
    已完工: "finished",
    已验收: "accepted",
    已送审: "submitted",
    已结算: "settled",
  };
  return map[status] || "default";
}

function renderProjectStatusBars(rows, total) {
  const container = document.querySelector("#projectStatusBars");
  if (!container || !window.echarts) {
    renderProjectStatusBarsFallback(rows, total);
    return;
  }
  if (projectStatusChart && projectStatusChart.getDom && projectStatusChart.getDom() !== container) {
    projectStatusChart.dispose();
    projectStatusChart = null;
  }
  projectStatusChart = window.echarts.getInstanceByDom(container) || window.echarts.init(container, null, { renderer: "canvas" });
  const max = Math.max(1, ...rows.map((item) => Number(item.count) || 0));
  projectStatusChart.setOption(
    {
      animationDuration: 420,
      animationEasing: "cubicOut",
      grid: { left: 72, right: 56, top: 14, bottom: 12, containLabel: false },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(239, 68, 68, .08)" } },
        appendToBody: true,
        backgroundColor: "#fff",
        borderColor: "#f6c4c4",
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { fontFamily: 'SimSun, "宋体", serif', color: "#16345a" },
        extraCssText: "box-shadow:0 10px 24px rgba(15,47,92,.12);border-radius:8px;pointer-events:none;",
        formatter: (params) => {
          const item = params?.[0];
          const value = Number(item?.value || 0);
          const ratio = total ? percent(value / total) : "0%";
          return `<div class="project-bar-tooltip"><span>${escapeHtml(item?.name || "")}</span><strong>${value}</strong><em>${ratio}</em></div>`;
        },
      },
      xAxis: {
        type: "value",
        max,
        show: false,
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: rows.map((item) => item.status),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: "#173b67",
          fontFamily: 'SimSun, "宋体", serif',
          fontSize: 15,
          margin: 12,
        },
      },
      series: [
        {
          name: "项目数量",
          type: "bar",
          barWidth: 15,
          silent: false,
          data: rows.map((item) => ({
            value: item.count,
            itemStyle: { color: "#ef4444", borderRadius: [9, 9, 9, 9] },
          })),
          showBackground: true,
          backgroundStyle: { color: "#fff1f1", borderRadius: 9 },
          label: {
            show: true,
            position: "right",
            color: "#b42323",
            fontFamily: 'Consolas, "Courier New", SimSun, "宋体", monospace',
            fontSize: 13,
            fontWeight: 400,
          },
          emphasis: {
            itemStyle: { color: "#dc2626" },
          },
        },
      ],
    },
    true,
  );
  projectStatusChart.resize();
  requestAnimationFrame(() => projectStatusChart?.resize());
  projectStatusChart.off("mouseover");
  projectStatusChart.off("mouseout");
  projectStatusChart.off("click");
  projectStatusChart.on("mouseover", (params) => setProjectStatusHighlight(params.dataIndex));
  projectStatusChart.on("mouseout", () => setProjectStatusHighlight(-1));
  projectStatusChart.on("click", () => setProjectStatusHighlight(-1));
  bindProjectStatusListInteractions(rows);
}

function renderProjectStatusBarsFallback(rows, total) {
  const chart = document.querySelector("#projectStatusBars");
  if (!chart) return;
  const max = Math.max(1, ...rows.map((item) => Number(item.count) || 0));
  chart.innerHTML = rows
    .map((item, index) => {
      const width = percentValue(item.count, max);
      const ratio = total ? item.count / total : 0;
      return `
        <div class="project-status-bar-fallback" data-project-status="${escapeHtml(item.status)}" data-status-index="${index}">
          <span>${escapeHtml(item.status)}</span>
          <i style="--w:${width}%"></i>
          <strong>${item.count}</strong>
          <em>${percent(ratio)}</em>
        </div>
      `;
    })
    .join("");
  bindProjectStatusListInteractions(rows);
}

function renderProjectStatusDonut(rows, total) {
  const container = document.querySelector("#projectStatusDonut");
  if (!container || !window.echarts) {
    renderProjectStatusFallback(rows, total);
    return;
  }
  if (projectStatusChart && projectStatusChart.getDom && projectStatusChart.getDom() !== container) {
    projectStatusChart.dispose();
    projectStatusChart = null;
  }
  projectStatusChart = window.echarts.getInstanceByDom(container) || window.echarts.init(container, null, { renderer: "canvas" });
  const option = {
    animationDuration: 560,
    animationEasing: "cubicOut",
    color: rows.map((item) => item.color),
    tooltip: {
      trigger: "item",
      appendToBody: true,
      backgroundColor: "#fff",
      borderColor: "#d6e3f5",
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { fontFamily: 'SimSun, "宋体", serif', color: "#16345a" },
      extraCssText: "box-shadow:0 10px 24px rgba(15,47,92,.12);border-radius:8px;pointer-events:none;",
      formatter: (params) => `
        <div class="project-donut-tooltip" style="--tip-color:${params.color}">
          <span>${escapeHtml(params.name)}</span>
          <strong>${params.value}</strong>
          <em>${params.percent}%</em>
        </div>
      `,
    },
    series: [
      {
        name: "项目状态",
        type: "pie",
        radius: ["63%", "80%"],
        center: ["50%", "50%"],
        startAngle: 90,
        minAngle: 2.5,
        padAngle: 1.8,
        avoidLabelOverlap: true,
        selectedMode: false,
        stillShowZeroSum: true,
        label: { show: false },
        labelLine: { show: false },
        itemStyle: {
          borderColor: "#fff",
          borderWidth: 3,
          borderRadius: 6,
        },
        emphasis: {
          scale: true,
          scaleSize: 5,
          itemStyle: { shadowBlur: 0 },
        },
        data: rows.map((item) => ({ name: item.status, value: item.count, itemStyle: { color: item.color } })),
      },
    ],
    graphic: [
      {
        type: "group",
        left: "center",
        top: "center",
        children: [
          {
            type: "text",
            top: -14,
            left: "center",
            style: { text: "项目总数", fill: "#64748b", fontSize: 17, fontWeight: 400, textAlign: "center" },
          },
          {
            type: "text",
            top: 10,
            left: "center",
            style: { text: String(total || 0), fill: "#0f4f9e", fontSize: 17, fontWeight: 400, textAlign: "center" },
          },
        ],
      },
    ],
  };
  projectStatusChart.setOption(option, true);
  projectStatusChart.resize();
  requestAnimationFrame(() => projectStatusChart?.resize());
  projectStatusChart.off("mouseover");
  projectStatusChart.off("mouseout");
  projectStatusChart.off("click");
  projectStatusChart.on("mouseover", (params) => setProjectStatusHighlight(params.dataIndex));
  projectStatusChart.on("mouseout", () => setProjectStatusHighlight(-1));
  projectStatusChart.on("click", () => setProjectStatusHighlight(-1));
  bindProjectStatusListInteractions(rows);
}

function renderProjectStatusFallback(rows, total) {
  const panel = document.querySelector(".project-status-donut-panel");
  if (!panel) return;
  const chart = panel.querySelector("#projectStatusDonut");
  if (!chart) return;
  let cursor = 0;
  const segments = rows
    .map((item) => {
      const next = cursor + (total ? (item.count / total) * 100 : 0);
      const segment = `${item.color} ${cursor.toFixed(2)}% ${next.toFixed(2)}%`;
      cursor = next;
      return segment;
    })
    .join(", ");
  chart.innerHTML = `<div class="project-status-fallback-ring" style="background: conic-gradient(${segments || "#dbe8f7 0 100%"})"><span>项目总数<strong>${total || 0}</strong></span></div>`;
  bindProjectStatusListInteractions(rows);
}

function bindProjectStatusListInteractions(rows) {
  document.querySelectorAll(".project-status-list-row").forEach((button) => {
    const index = Number(button.dataset.statusIndex);
    button.addEventListener("mouseenter", () => {
      setProjectStatusHighlight(index);
      if (projectStatusChart) {
        projectStatusChart.dispatchAction({ type: "highlight", seriesIndex: 0, dataIndex: index });
        projectStatusChart.dispatchAction({ type: "showTip", seriesIndex: 0, dataIndex: index });
      }
    });
    button.addEventListener("mouseleave", () => {
      setProjectStatusHighlight(-1);
      if (projectStatusChart) {
        projectStatusChart.dispatchAction({ type: "downplay", seriesIndex: 0 });
        projectStatusChart.dispatchAction({ type: "hideTip" });
      }
    });
  });
}

function setProjectStatusHighlight(index) {
  document.querySelectorAll(".project-status-list-row").forEach((row) => {
    row.classList.toggle("is-hovered", Number(row.dataset.statusIndex) === index);
  });
}

function filterProjectStatus(status) {
  runSafely(async () => {
    state.status = status || "";
    els.statusFilter.value = state.status;
    updateStatusCheckButtons();
    await refresh();
  });
}

function renderCostUnitStats(stats) {
  const rows = (stats.by_main_unit || []).slice(0, 6);
  els.statusStats.innerHTML = rows.length
    ? rows
        .map(
          (item) => {
            const active = state.costUnit === item.main_unit ? " active" : "";
            return `
            <button class="status-item${active}" data-cost-unit-card="${escapeHtml(item.main_unit)}" type="button" aria-pressed="${active ? "true" : "false"}">
              <span>${escapeHtml(item.main_unit || "未填写总包单位")}</span>
              <strong>${item.count || 0}</strong>
            </button>
          `;
          },
        )
        .join("")
    : `<div class="empty-inline">暂无成本数据</div>`;
}

function renderProposalUnitStats(stats) {
  const rows = (stats.by_main_unit || []).slice(0, 6);
  els.statusStats.innerHTML = rows.length
    ? rows
        .map(
          (item) => {
            const active = state.proposalUnit === item.main_unit ? " active" : "";
            return `
            <button class="status-item${active}" data-proposal-unit-card="${escapeHtml(item.main_unit)}" type="button" aria-pressed="${active ? "true" : "false"}">
              <span>${escapeHtml(item.main_unit || "未填写总包单位")}</span>
              <strong>${item.count || 0}</strong>
            </button>
          `;
          },
        )
        .join("")
    : `<div class="empty-inline">暂无立项数据</div>`;
}

function renderInvoiceStatusStats(stats) {
  const rows = invoiceStatusRows().slice(0, 6);
  els.statusStats.innerHTML = rows.length
    ? rows
        .map((item) => {
          const status = item.invoice_status || "未填写开票情况";
          const value = item.invoice_status || "";
          const active = state.invoiceStatus === value ? " active" : "";
          return `
            <button class="status-item${active}" data-invoice-status-card="${escapeHtml(value)}" type="button" aria-pressed="${active ? "true" : "false"}">
              <span>${escapeHtml(status)}</span>
              <strong>${item.count || 0}</strong>
            </button>
          `;
        })
        .join("")
    : `<div class="empty-inline">暂无开票数据</div>`;
}

function renderProjectCategoryStats(stats) {
  els.categoryStats.classList.remove("contract-owner-stats");
  const rows = (stats.by_category || []).slice(0, 6);
  if (state.module === "collection") {
    els.categoryStatsTitle.textContent = "分类收款统计";
    els.categoryStats.innerHTML = `
      <div class="category-row finance header">
        <span>分类</span><span class="number">数量</span><span class="number">应收金额</span><span class="number">已收款</span><span class="number">未收款</span><span class="number">回款率</span><span class="number">未结算</span>
      </div>
      ${rows
        .map((item) => {
          const paid = item.paid_amount ?? Math.max(num(item.invoice_amount) - num(item.unpaid_amount), 0);
          return `
            <div class="category-row finance">
              <span>${escapeHtml(item.category || "未分类")}</span>
              <span class="number">${item.count || 0}</span>
              <span class="number">${compactMoney(item.invoice_amount)}</span>
              <span class="number">${compactMoney(paid)}</span>
              <span class="number">${compactMoney(item.unpaid_amount)}</span>
              <span class="number">${percent(num(item.invoice_amount) ? paid / num(item.invoice_amount) : 0)}</span>
              <span class="number">${item.not_settled || 0}</span>
            </div>
          `;
        })
        .join("")}
    `;
    return;
  }

  if (state.module === "invoice") {
    els.categoryStatsTitle.textContent = "分类开票统计";
    els.categoryStats.innerHTML = `
      <div class="category-row finance header">
        <span>分类</span><span class="number">数量</span><span class="number">结算金额</span><span class="number">开票金额</span><span class="number">待开票</span><span class="number">开票率</span><span class="number">未结算</span>
      </div>
      ${rows
        .map((item) => {
          const pendingInvoice = item.pending_invoice_amount ?? Math.max(num(item.settle_amount) - num(item.invoice_amount), 0);
          return `
            <div class="category-row finance">
              <span>${escapeHtml(item.category || "未分类")}</span>
              <span class="number">${item.count || 0}</span>
              <span class="number">${compactMoney(item.settle_amount)}</span>
              <span class="number">${compactMoney(item.invoice_amount)}</span>
              <span class="number">${compactMoney(pendingInvoice)}</span>
              <span class="number">${percent(num(item.settle_amount) ? num(item.invoice_amount) / num(item.settle_amount) : 0)}</span>
              <span class="number">${item.not_settled || 0}</span>
            </div>
          `;
        })
        .join("")}
    `;
    return;
  }

  els.categoryStatsTitle.textContent = "分类项目统计";
  els.categoryStats.innerHTML = `
    <div class="category-row project-summary header">
      <span>分类</span><span class="number">数量</span><span class="number">未结算</span><span class="number">资料缺失</span>
    </div>
    ${rows
      .map(
        (item) => `
          <div class="category-row project-summary">
            <span>${escapeHtml(item.category || "未分类")}</span>
            <span class="number">${item.count || 0}</span>
            <span class="number">${item.not_settled || 0}</span>
            <span class="number">${item.missing_folder || 0}</span>
          </div>
        `,
      )
      .join("")}
  `;
}

function renderCostCategoryStats(stats) {
  els.categoryStats.classList.remove("contract-owner-stats", "invoice-detail-inline", "ledger-finance-inline");
  const rows = stats.by_main_unit || [];
  els.categoryStatsTitle.textContent = "总包单位成本统计";
  els.categoryStats.classList.add("ledger-finance-inline");
  els.categoryStats.innerHTML = renderCostLikeFinanceBoard(rows, "成本金额", stats.amounts || {}, [
        ["成本金额", compactMoney(stats.amounts?.cost_amount), "独立成本台账合计"],
        ["预算金额", compactMoney(stats.amounts?.budget_amount), "成本预算金额合计"],
        ["成本盈亏", compactMoney(stats.amounts?.profit_amount), "预算减成本"],
        ["盈亏率", percent(num(stats.amounts?.budget_amount) ? num(stats.amounts?.profit_amount) / num(stats.amounts?.budget_amount) : 0), "盈亏 / 预算"],
      ], "暂无成本统计数据");
}

function renderCostLikeFinanceBoard(rows, amountLabel, amounts = {}, kpis = [], emptyText = "暂无统计数据") {
  const totals = rows.reduce(
    (acc, item) => {
      acc.count += Number(item.count) || 0;
      acc.cost_amount += num(item.cost_amount);
      acc.budget_amount += num(item.budget_amount);
      acc.profit_amount += num(item.profit_amount);
      return acc;
    },
    { count: 0, cost_amount: 0, budget_amount: 0, profit_amount: 0 },
  );
  const totalRate = totals.budget_amount ? totals.profit_amount / totals.budget_amount : 0;
  return `
    <div class="ledger-finance-board">
      <div class="ledger-finance-table">
        <div class="category-row finance cost-finance header">
          <span>总包单位</span><span class="number">数量</span><span class="number">${escapeHtml(amountLabel)}</span><span class="number">预算金额</span><span class="number">盈亏金额</span><span class="number">盈亏率</span>
        </div>
        ${rows.length
          ? rows
          .map((item) => {
            const rate = num(item.budget_amount) ? num(item.profit_amount) / num(item.budget_amount) : 0;
            return `
              <div class="category-row finance cost-finance">
                <span>${escapeHtml(item.main_unit || "未填写总包单位")}</span>
                <span class="number">${item.count || 0}</span>
                <span class="number">${compactMoney(item.cost_amount)}</span>
                <span class="number">${compactMoney(item.budget_amount)}</span>
                <span class="number">${compactMoney(item.profit_amount)}</span>
                <span class="number">${percent(rate)}</span>
              </div>
            `;
          })
          .join("")
          : `<div class="empty-inline ledger-finance-empty">${escapeHtml(emptyText)}</div>`}
        ${rows.length ? `
          <div class="category-row finance cost-finance total">
            <span>合计</span>
            <span class="number">${totals.count || 0}</span>
            <span class="number">${compactMoney(totals.cost_amount)}</span>
            <span class="number">${compactMoney(totals.budget_amount)}</span>
            <span class="number">${compactMoney(totals.profit_amount)}</span>
            <span class="number">${percent(totalRate)}</span>
          </div>
        ` : ""}
      </div>
    </div>
  `;
}

function renderCostCategoryStatsLegacy(stats) {
  const rows = (stats.by_main_unit || []).slice(0, 6);
  els.categoryStats.innerHTML = `
    <div class="category-row finance cost-finance header">
      <span>总包单位</span><span class="number">数量</span><span class="number">成本金额</span><span class="number">预算金额</span><span class="number">盈亏金额</span><span class="number">盈亏率</span>
    </div>
    ${rows
      .map((item) => {
        const rate = num(item.budget_amount) ? num(item.profit_amount) / num(item.budget_amount) : 0;
        return `
          <div class="category-row finance cost-finance">
            <span>${escapeHtml(item.main_unit || "未填写总包单位")}</span>
            <span class="number">${item.count || 0}</span>
            <span class="number">${compactMoney(item.cost_amount)}</span>
            <span class="number">${compactMoney(item.budget_amount)}</span>
            <span class="number">${compactMoney(item.profit_amount)}</span>
            <span class="number">${percent(rate)}</span>
          </div>
        `;
      })
      .join("")}
  `;
}

function renderProposalCategoryStats(stats) {
  els.categoryStats.classList.remove("contract-owner-stats", "invoice-detail-inline", "ledger-finance-inline");
  const rows = stats.by_main_unit || [];
  els.categoryStatsTitle.textContent = "总包单位立项统计";
  els.categoryStats.classList.add("ledger-finance-inline");
  els.categoryStats.innerHTML = renderCostLikeFinanceBoard(rows, "立项金额", stats.amounts || {}, [
        ["立项金额", compactMoney(stats.amounts?.cost_amount), "独立立项台账合计"],
        ["预算金额", compactMoney(stats.amounts?.budget_amount), "立项预算金额合计"],
        ["立项盈亏", compactMoney(stats.amounts?.profit_amount), "预算减立项"],
        ["盈亏率", percent(num(stats.amounts?.budget_amount) ? num(stats.amounts?.profit_amount) / num(stats.amounts?.budget_amount) : 0), "盈亏 / 预算"],
      ], "暂无立项统计数据");
}

function renderContractOwnerStats(stats, summary = {}) {
  els.categoryStats.classList.remove("invoice-detail-inline", "ledger-finance-inline");
  els.categoryStats.classList.add("contract-owner-stats");
  const rows = (Array.isArray(stats) ? stats : stats.by_owner || [])
    .filter((item) => (Number(item.count) || 0) > 0 || (Number(item.contract_amount) || 0) !== 0)
    .slice(0, 10);
  els.categoryStatsTitle.textContent = "合同分类统计";
  els.categoryStats.innerHTML = `
    <div class="ledger-overview-kpis contract-overview-kpis">
      <div class="ledger-overview-kpi">
        <span>合同数量</span>
        <strong>${escapeHtml(String(summary.total ?? 0))}</strong>
        <small>合同台账记录数</small>
      </div>
      <div class="ledger-overview-kpi">
        <span>合同类型</span>
        <strong>${escapeHtml(String(summary.typeCount ?? 0))}</strong>
        <small>按合同类型汇总</small>
      </div>
      <div class="ledger-overview-kpi">
        <span>发包单位</span>
        <strong>${escapeHtml(String(summary.ownerCount ?? 0))}</strong>
        <small>按发包单位汇总</small>
      </div>
      <div class="ledger-overview-kpi">
        <span>缺附件</span>
        <strong>${escapeHtml(String(summary.missingFolder ?? 0))}</strong>
        <small>未填写合同附件路径</small>
      </div>
    </div>
    <div class="contract-owner-table">
    <div class="contract-owner-row header">
      <span>发包单位</span><span class="number">数量</span><span class="number">合同签订金额合计（元）</span>
    </div>
    ${rows
      .map(
        (item) => `
          <div class="contract-owner-row">
            <span>${escapeHtml(item.owner_unit || "未填写发包单位")}</span>
            <span class="number">${item.count || 0}</span>
            <span class="number">${money(item.contract_amount) || "0"}</span>
          </div>
        `,
      )
      .join("")}
    </div>
  `;
}

function renderInvoiceOwnerStats(stats) {
  els.categoryStats.classList.remove("contract-owner-stats", "ledger-finance-inline");
  els.categoryStats.classList.add("invoice-detail-inline");
  const rows = invoiceOwnerFinanceRows(stats).slice(0, 8);
  els.categoryStatsTitle.textContent = "业主单位开票统计";
  if (!rows.length) {
    els.categoryStats.innerHTML = `<div class="empty-inline">暂无开票统计数据</div>`;
    return;
  }
  const total = invoiceDetailTotals(rows);
  els.categoryStats.innerHTML = `
    <div class="invoice-stats-kpis inline">
      <div><span>已开票金额</span><strong class="amount-blue">${moneyFixed(total.invoice_amount)}</strong></div>
      <div><span>已请款金额</span><strong class="amount-green">${moneyFixed(total.request_amount)}</strong></div>
      <div><span>已到账金额</span><strong class="amount-orange">${moneyFixed(total.received_amount)}</strong></div>
      <div><span>未请款金额</span><strong class="amount-gap">${moneyFixed(total.invoiced_unrequested_amount)}</strong></div>
      <div><span>未到账金额</span><strong class="amount-gap">${moneyFixed(total.invoiced_unreceived_amount)}</strong></div>
    </div>
    ${renderInvoiceStatsChart(rows)}
    ${renderInvoiceDetailTable(rows, total)}
  `;
}

function invoiceOwnerFinanceRows(stats) {
  const source = Array.isArray(state.invoiceItems) && state.invoiceItems.length ? allowedInvoiceItems(state.invoiceItems) : null;
  if (!source) {
    return (stats.by_owner || [])
      .filter((item) => isAllowedInvoiceOwner(item.owner_unit))
      .map((item) => ({
        ...item,
        owner_unit: invoiceOwnerGroup(item.owner_unit),
        ...invoiceOpenAmounts(item),
      }))
      .filter((item) => item.owner_unit)
      .sort((a, b) => allowedInvoiceOwners.indexOf(a.owner_unit) - allowedInvoiceOwners.indexOf(b.owner_unit));
  }

  const groups = new Map();
  for (const item of source) {
    const owner = invoiceOwnerGroup(item.owner_unit);
    if (!owner) continue;
    const current = groups.get(owner) || {
      owner_unit: owner,
      count: 0,
      invoice_amount: 0,
      labor_wage_amount: 0,
      request_amount: 0,
      invoiced_unrequested_amount: 0,
      requested_unreceived_amount: 0,
      received_amount: 0,
      labor_received_amount: 0,
      invoiced_unreceived_amount: 0,
    };
    const amounts = invoiceOpenAmounts(item);
    current.count += 1;
    current.invoice_amount += amounts.invoice_amount;
    current.labor_wage_amount += num(item.labor_wage_amount);
    current.request_amount += amounts.request_amount;
    current.invoiced_unrequested_amount += amounts.invoiced_unrequested_amount;
    current.requested_unreceived_amount += amounts.requested_unreceived_amount;
    current.received_amount += amounts.received_amount;
    current.labor_received_amount += num(item.labor_received_amount);
    current.invoiced_unreceived_amount += amounts.invoiced_unreceived_amount;
    groups.set(owner, current);
  }
  return sortInvoiceOwnerRows(Array.from(groups.values()));
}

function invoiceOpenAmounts(item) {
  const invoiceAmount = num(item.invoice_amount);
  const requestAmount = invoiceRequestTotal(item);
  const receivedAmount = invoiceReceivedTotal(item);
  const requestedUnreceivedAmount = Math.max(requestAmount - receivedAmount, 0);
  return {
    invoice_amount: invoiceAmount,
    request_amount: requestAmount,
    invoiced_unrequested_amount: Math.max(invoiceAmount - requestAmount, 0),
    requested_unreceived_amount: requestedUnreceivedAmount,
    received_amount: receivedAmount,
    invoiced_unreceived_amount: requestedUnreceivedAmount,
  };
}

function moneyFixed(input) {
  return Number(input || 0).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function ensureInvoiceStatsDialog() {
  let dialog = document.querySelector("#invoiceStatsDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML(
    "beforeend",
    `
      <dialog id="invoiceStatsDialog" class="invoice-stats-dialog">
        <div class="dialog-head">
          <div>
            <h2>开票详细统计</h2>
            <p>按当前筛选汇总，金额精确到小数点后两位</p>
          </div>
          <button type="button" id="closeInvoiceStatsDialogBtn" class="icon-button">关闭</button>
        </div>
        <div id="invoiceStatsDetail" class="invoice-stats-detail"></div>
      </dialog>
    `,
  );
  dialog = document.querySelector("#invoiceStatsDialog");
  dialog.querySelector("#closeInvoiceStatsDialogBtn").addEventListener("click", () => dialog.close());
  return dialog;
}

function invoiceDetailTotals(rows) {
  return rows.reduce(
    (total, row) => {
      total.invoice_amount += num(row.invoice_amount);
      total.labor_wage_amount += num(row.labor_wage_amount);
      total.request_amount += num(row.request_amount);
      total.invoiced_unrequested_amount += num(row.invoiced_unrequested_amount);
      total.requested_unreceived_amount += num(row.requested_unreceived_amount);
      total.labor_received_amount += num(row.labor_received_amount);
      total.received_amount += num(row.received_amount);
      return total;
    },
    {
      owner_unit: "合计",
      invoice_amount: 0,
      labor_wage_amount: 0,
      request_amount: 0,
      invoiced_unrequested_amount: 0,
      requested_unreceived_amount: 0,
      labor_received_amount: 0,
      received_amount: 0,
    },
  );
}

function renderInvoiceStatsChart(rows) {
  return `
    <div class="invoice-stats-chart">
      ${rows
        .map((row, index) => {
          const invoiceAmount = num(row.invoice_amount);
          const requestAmount = num(row.request_amount);
          const receivedAmount = num(row.received_amount);
          const requestWidth = percentValue(requestAmount, invoiceAmount || requestAmount || receivedAmount || 1);
          const receivedWidth = percentValue(receivedAmount, invoiceAmount || requestAmount || receivedAmount || 1);
          return `
            <div class="invoice-chart-row" style="--delay:${index * 70}ms">
              <div class="invoice-chart-owner">
                <strong>${escapeHtml(row.owner_unit || "未填写业主单位")}</strong>
              </div>
              <div class="invoice-chart-stack">
                <div class="stacked-labels">
                  <span class="invoice" title="已开票金额：${moneyFixed(invoiceAmount)}">已开票 ${moneyFixed(invoiceAmount)}</span>
                  <span class="request" title="已请款金额：${moneyFixed(requestAmount)}">已请款 ${moneyFixed(requestAmount)}</span>
                  <span class="received" title="已到账金额：${moneyFixed(receivedAmount)}">已到账 ${moneyFixed(receivedAmount)}</span>
                </div>
                <div class="stacked-track" title="蓝色为已开票，绿色为已请款，橙色为已到账">
                  <i class="layer invoice" style="--w:100%"></i>
                  <i class="layer request" style="--w:${requestWidth}%"></i>
                  <i class="layer received" style="--w:${receivedWidth}%"></i>
                </div>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderInvoiceDetailTable(rows, total) {
  const allRows = [...rows, total];
  return `
    <div class="invoice-stats-section-title">
      <strong>业主单位明细</strong>
      <span>金额单位：元，保留两位小数</span>
    </div>
    <div class="invoice-stats-table-wrap dense">
      <table class="invoice-stats-table dense">
        <colgroup>
          <col style="width:128px" />
          <col style="width:128px" />
          <col style="width:154px" />
          <col style="width:128px" />
          <col style="width:142px" />
          <col style="width:142px" />
          <col style="width:154px" />
          <col style="width:126px" />
          <col style="width:126px" />
        </colgroup>
        <thead>
          <tr>
            <th>业主单位</th>
            <th>已开票金额</th>
            <th>劳务工资请款金额</th>
            <th>已请款金额</th>
            <th>开票未请款金额</th>
            <th>请款未到账金额</th>
            <th>劳务工资到账金额</th>
            <th>已到账金额</th>
            <th>未到账金额</th>
          </tr>
        </thead>
        <tbody>
          ${allRows
            .map(
              (row) => `
                <tr class="${row.owner_unit === "合计" ? "total" : ""}">
                  <td>${escapeHtml(row.owner_unit || "未填写业主单位")}</td>
                  <td class="amount-blue">${moneyFixed(row.invoice_amount)}</td>
                  <td class="amount-green">${moneyFixed(row.labor_wage_amount)}</td>
                  <td class="amount-green">${moneyFixed(row.request_amount)}</td>
                  <td class="amount-gap">${moneyFixed(row.invoiced_unrequested_amount)}</td>
                  <td class="amount-gap">${moneyFixed(row.requested_unreceived_amount)}</td>
                  <td class="amount-orange">${moneyFixed(row.labor_received_amount)}</td>
                  <td class="amount-orange">${moneyFixed(row.received_amount)}</td>
                  <td class="amount-gap">${moneyFixed(row.invoiced_unreceived_amount)}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function openInvoiceStatsDetail() {
  const dialog = ensureInvoiceStatsDialog();
  const rows = invoiceOwnerFinanceRows({}).slice(0, 8);
  const total = invoiceDetailTotals(rows);
  const content = dialog.querySelector("#invoiceStatsDetail");
  content.innerHTML = rows.length
    ? `
      <div class="invoice-stats-kpis">
        <div><span>已开票金额</span><strong>${moneyFixed(total.invoice_amount)}</strong></div>
        <div><span>已请款金额</span><strong>${moneyFixed(total.request_amount)}</strong></div>
        <div><span>已到账金额</span><strong>${moneyFixed(total.received_amount)}</strong></div>
        <div><span>未请款金额</span><strong>${moneyFixed(total.invoiced_unrequested_amount)}</strong></div>
        <div><span>未到账金额</span><strong>${moneyFixed(total.invoiced_unreceived_amount)}</strong></div>
      </div>
      ${renderInvoiceStatsChart(rows)}
      ${renderInvoiceDetailTable(rows, total)}
    `
    : `<div class="empty-inline">暂无开票统计数据</div>`;
  dialog.showModal();
}

function renderTable() {
  renderTableFrame();
  const columns = activeTableColumns();
  const rows = currentRows();
  syncBatchSelectionWithRows(rows);
  els.projectRows.innerHTML = rows.map((item, index) => renderRow(item, columns, index)).join("");
  els.emptyState.hidden = rows.length > 0;
  els.emptyState.textContent = state.module === "contract" ? "没有找到合同记录" : state.module === "proposal" ? "没有找到立项记录" : state.module === "cost" ? "没有找到成本记录" : state.module === "invoice" ? "没有找到开票记录" : "没有找到项目";
  els.tableCount.textContent = `${state.total} 条`;
  updateBatchDeleteControls();
  requestAnimationFrame(() => {
    updateStickyOffsets();
    syncHorizontalScrollbar();
  });
}

function renderTableFrame() {
  const columns = activeTableColumns();
  const baseMinWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const minWidth = state.module === "contract"
    ? Math.max(baseMinWidth, Math.ceil(window.innerWidth - 32))
    : baseMinWidth;
  const folderColumn = columns.find((column) => column.key === "folder" || column.key === "attachment" || column.key === "contract_folder");
  const actionsColumn = columns.find((column) => ["actions", "contract_actions", "proposal_actions", "cost_actions", "invoice_actions"].includes(column.key));
  const isInvoiceTable = state.module === "invoice";
  const hasStickyActions = Boolean(actionsColumn && (folderColumn || isInvoiceTable));
  const stickyActionsWidth = actionsColumn?.width || 0;
  const stickyFolderWidth = hasStickyActions && folderColumn && !isInvoiceTable ? folderColumn.width : 0;
  const stickyLastOnly = hasStickyActions && isInvoiceTable;
  document.documentElement.style.setProperty("--table-min-width", `${minWidth}px`);
  document.documentElement.style.setProperty("--folder-column-width", `${stickyFolderWidth}px`);
  document.documentElement.style.setProperty("--actions-column-width", `${hasStickyActions ? stickyActionsWidth : 0}px`);
  els.tableHeaderTable.classList.toggle("no-sticky-actions", !hasStickyActions);
  els.tableBodyTable.classList.toggle("no-sticky-actions", !hasStickyActions);
  els.tableHeaderTable.classList.toggle("sticky-last-only", stickyLastOnly);
  els.tableBodyTable.classList.toggle("sticky-last-only", stickyLastOnly);

  const colgroup = `<colgroup>${columns.map((column) => `<col style="width:${column.width}px" />`).join("")}</colgroup>`;
  const header = `<thead><tr>${columns.map((column) => renderHeaderCell(column)).join("")}</tr></thead>`;
  els.tableHeaderTable.innerHTML = `${colgroup}${header}`;
  els.tableBodyTable.querySelectorAll("colgroup").forEach((node) => node.remove());
  els.tableBodyTable.insertAdjacentHTML("afterbegin", colgroup);
}

function renderRow(item, columns, index = 0) {
  const attr = state.module === "contract" ? `data-contract-id="${item.id}"` : state.module === "proposal" ? `data-proposal-id="${item.id}"` : state.module === "cost" ? `data-cost-id="${item.id}"` : state.module === "invoice" ? `data-invoice-id="${item.id}"` : `data-id="${item.id}"`;
  const selected = state.batchDeleteMode && state.batchDeleteIds.has(String(item.id)) ? " is-batch-selected" : "";
  return `
    <tr ${attr} class="${selected}">
      ${columns.map((column) => renderCell(item, column, index)).join("")}
    </tr>
  `;
}

function renderCell(item, column, index = 0) {
  if (column.key === "__select") {
    return renderBatchSelectCell(item);
  }
  if (state.module === "contract") {
    return renderContractCell(item, column, index);
  }
  if (state.module === "proposal") {
    return renderProposalCell(item, column, index);
  }
  if (state.module === "cost") {
    return renderCostCell(item, column, index);
  }
  if (state.module === "invoice") {
    return renderInvoiceCell(item, column);
  }
  return renderProjectCell(item, column, index);
}

function activeTableColumns() {
  const columns = tableLayouts[state.module] || tableLayouts.project;
  if (!state.batchDeleteMode) return columns;
  return [{ key: "__select", label: "全选", width: 64 }, ...columns];
}

function renderHeaderCell(column) {
  if (column.key !== "__select") return `<th>${escapeHtml(column.label)}</th>`;
  return `
    <th class="batch-select-header">
      <input type="checkbox" data-batch-select-all />
      <span>全选</span>
    </th>
  `;
}

function renderBatchSelectCell(item) {
  const id = String(item.id);
  const checked = state.batchDeleteIds.has(id) ? "checked" : "";
  return `
    <td class="batch-select-cell">
      <input class="batch-row-checkbox" type="checkbox" data-batch-id="${escapeHtml(id)}" ${checked} />
    </td>
  `;
}

function currentRows() {
  if (state.module === "contract") return state.contracts;
  if (state.module === "proposal") return state.proposalItems;
  if (state.module === "cost") return state.costItems;
  if (state.module === "invoice") return state.invoiceItems;
  return state.projects;
}

function syncBatchSelectionWithRows(rows = currentRows()) {
  if (!state.batchDeleteMode) return;
  const visibleIds = new Set(rows.map((item) => String(item.id)));
  state.batchDeleteIds.forEach((id) => {
    if (!visibleIds.has(id)) state.batchDeleteIds.delete(id);
  });
}

function updateBatchDeleteControls() {
  if (!els.batchDeleteBtn) return;
  const active = state.batchDeleteMode;
  const selectedCount = state.batchDeleteIds.size;
  if (els.batchCancelBtn) els.batchCancelBtn.hidden = !active;
  els.batchDeleteBtn.textContent = active ? `确认删除${selectedCount ? ` (${selectedCount})` : ""}` : "批量删除";
  els.batchDeleteBtn.classList.toggle("is-confirming", active);
  els.shell?.classList.toggle("batch-delete-mode", active);
  const rows = currentRows();
  const selectAll = els.tableHeaderTable?.querySelector("[data-batch-select-all]");
  if (selectAll) {
    selectAll.checked = rows.length > 0 && selectedCount === rows.length;
    selectAll.indeterminate = selectedCount > 0 && selectedCount < rows.length;
  }
}

function enterBatchDeleteMode() {
  const password = prompt("请输入批量删除密码");
  if (password === null) return;
  if (password !== "581425") {
    toast("密码错误");
    return;
  }
  state.batchDeleteMode = true;
  state.batchDeleteIds.clear();
  renderTable();
  toast("请选择要删除的记录");
}

function exitBatchDeleteMode(shouldRender = true) {
  state.batchDeleteMode = false;
  state.batchDeleteIds.clear();
  if (shouldRender) renderTable();
  updateBatchDeleteControls();
}

function rowIdFromElement(row) {
  return row?.dataset.contractId || row?.dataset.proposalId || row?.dataset.costId || row?.dataset.invoiceId || row?.dataset.id || "";
}

function setBatchSelection(id, selected) {
  if (!id) return;
  if (selected) {
    state.batchDeleteIds.add(String(id));
  } else {
    state.batchDeleteIds.delete(String(id));
  }
}

function toggleBatchRow(row, selected = null) {
  const id = rowIdFromElement(row);
  if (!id) return;
  const nextSelected = selected ?? !state.batchDeleteIds.has(String(id));
  setBatchSelection(id, nextSelected);
  renderTable();
}

function batchDeleteEndpoint(id) {
  if (state.module === "contract") return `/api/contracts/${encodeURIComponent(id)}`;
  if (state.module === "cost") return `/api/cost-items/${encodeURIComponent(id)}`;
  if (state.module === "invoice") return `/api/invoice-items/${encodeURIComponent(id)}`;
  return `/api/projects/${encodeURIComponent(id)}`;
}

function batchDeleteLabel() {
  if (state.module === "collection") return "收款台账对应项目";
  return modules[state.module]?.title || "记录";
}

async function confirmBatchDelete() {
  const ids = Array.from(state.batchDeleteIds);
  if (!ids.length) {
    toast("请先选择要删除的记录");
    return;
  }
  const label = batchDeleteLabel();
  if (!confirm(`确定删除选中的 ${ids.length} 条${label}记录吗？删除后不可撤销。`)) return;
  if (state.module === "proposal") {
    const idSet = new Set(ids.map(String));
    saveProposalRows(proposalRowsFromStorage().filter((item) => !idSet.has(String(item.id))));
    exitBatchDeleteMode(false);
    await refresh();
    toast(`已删除 ${ids.length} 条记录`);
    return;
  }
  for (const id of ids) {
    await api(batchDeleteEndpoint(id), { method: "DELETE" });
  }
  exitBatchDeleteMode(false);
  await refresh();
  toast(`已删除 ${ids.length} 条记录`);
}

function renderContractCell(contract, column, index = 0) {
  const folderDisabled = hasUsablePath(contract.folder_path) ? "" : "disabled";
  switch (column.key) {
    case "seq":
      return `<td>${index + 1}</td>`;
    case "contract_name":
      return `<td class="name-cell"><div>${escapeHtml(contract.contract_name || "-")}</div></td>`;
    case "signing_date":
      return `<td>${dateValue(contract.signing_date)}</td>`;
    case "contract_amount":
      return `<td class="number">${money(contract.contract_amount)}</td>`;
    case "owner_unit":
      return `<td>${escapeHtml(contractOwnerGroupLabel(contract.owner_unit))}</td>`;
    case "contract_actions":
      return `
        <td>
          <div class="row-actions">
            <button class="row-action primary" data-contract-edit="${contract.id}">修改</button>
          </div>
        </td>
      `;
    case "contract_folder":
      return `<td class="folder-cell"><button class="link-button" data-contract-open="${contract.id}" ${folderDisabled}>打开附件</button></td>`;
    default:
      return `<td>${escapeHtml(contract[column.key] ?? "")}</td>`;
  }
}

function renderProjectCell(project, column, index = 0) {
  const projectName = project.project_name || project.our_project_name || "未填写项目名称";
  const folderDisabled = hasUsablePath(project.folder_path) ? "" : "disabled";
  switch (column.key) {
    case "seq":
      return `<td>${index + 1}</td>`;
    case "category":
      return `<td>${escapeHtml(project.category)}</td>`;
    case "manager":
      return `<td>${escapeHtml(project.manager)}</td>`;
    case "contract_no":
      return `<td>${escapeHtml(project.contract_no || "")}</td>`;
    case "contract_name":
      return `<td class="name-cell"><div>${escapeHtml(project.contract_name || "-")}</div></td>`;
    case "project_name":
      return `
        <td class="name-cell">
          <div>${escapeHtml(projectName)}</div>
          <div class="muted">${escapeHtml(project.our_project_name && project.our_project_name !== project.project_name ? project.our_project_name : "")}</div>
        </td>
      `;
    case "district":
      return `<td>${escapeHtml(project.district)}</td>`;
    case "status":
      {
        const status = projectEffectiveStatus(project);
        return `<td><span class="status" data-status="${escapeHtml(status)}">${escapeHtml(status)}</span></td>`;
      }
    case "start_date":
    case "finish_date":
    case "accept_date":
    case "audit_date":
      return `<td>${dateValue(project[column.key])}</td>`;
    case "settle_date":
      return `<td>${dateValue(projectSettlementDate(project))}</td>`;
    case "contract_amount":
    case "budget_amount":
    case "cost_amount":
    case "settle_amount":
    case "invoice_amount":
    case "unpaid_amount":
      return `<td class="number">${money(project[column.key])}</td>`;
    case "receivable_amount":
      return `<td class="number">${money(project.invoice_amount)}</td>`;
    case "pending_invoice":
      return `<td class="number">${money(Math.max(num(project.settle_amount) - num(project.invoice_amount), 0))}</td>`;
    case "paid_amount":
      return `<td class="number">${money(Math.max(num(project.invoice_amount) - num(project.unpaid_amount), 0))}</td>`;
    case "collection_rate":
      return `<td class="number">${percent(num(project.invoice_amount) ? Math.max(num(project.invoice_amount) - num(project.unpaid_amount), 0) / num(project.invoice_amount) : 0)}</td>`;
    case "invoice_rate":
      return `<td class="number">${percent(num(project.settle_amount) ? num(project.invoice_amount) / num(project.settle_amount) : 0)}</td>`;
    case "folder":
      return `<td class="folder-cell"><button class="link-button" data-open="${project.id}" ${folderDisabled}>打开文件夹</button></td>`;
    case "actions":
      return `
        <td>
          <div class="row-actions">
            <button class="row-action" data-project-flow="${project.id}">下一步</button>
            <button class="row-action primary" data-edit="${project.id}">修改</button>
          </div>
        </td>
      `;
    default:
      return `<td>${escapeHtml(project[column.key] ?? "")}</td>`;
  }
}

function renderCostCell(item, column, index = 0) {
  const attachmentDisabled = hasUsablePath(item.attachment_path) ? "" : "disabled";
  switch (column.key) {
    case "seq":
      return `<td>${index + 1}</td>`;
    case "source_sheet":
    case "project_type":
    case "main_unit":
    case "subcontractor":
    case "completion_month":
      return `<td>${escapeHtml(item[column.key])}</td>`;
    case "contract_name":
    case "project_name":
    case "quantity_detail":
      return `<td class="name-cell"><div>${escapeHtml(item[column.key] || "-")}</div></td>`;
    case "cost_amount":
    case "budget_amount":
    case "profit_amount":
    case "settlement_amount":
      return `<td class="number">${money(item[column.key])}</td>`;
    case "attachment":
      return `<td class="folder-cell"><button class="link-button" data-cost-open="${item.id}" ${attachmentDisabled}>打开附件</button></td>`;
    case "cost_actions":
      return `
        <td>
          <div class="row-actions">
            <button class="row-action" data-cost-view="${item.id}">查看</button>
            <button class="row-action primary" data-cost-edit="${item.id}">修改</button>
          </div>
        </td>
      `;
    default:
      return `<td>${escapeHtml(item[column.key] ?? "")}</td>`;
  }
}

function renderProposalCell(item, column, index = 0) {
  const attachmentDisabled = hasUsablePath(item.attachment_path) ? "" : "disabled";
  switch (column.key) {
    case "seq":
      return `<td>${index + 1}</td>`;
    case "source_sheet":
    case "project_type":
    case "main_unit":
    case "subcontractor":
    case "completion_month":
      return `<td>${escapeHtml(item[column.key])}</td>`;
    case "contract_name":
    case "project_name":
    case "quantity_detail":
      return `<td class="name-cell"><div>${escapeHtml(item[column.key] || "-")}</div></td>`;
    case "cost_amount":
    case "budget_amount":
    case "profit_amount":
    case "settlement_amount":
      return `<td class="number">${money(item[column.key])}</td>`;
    case "attachment":
      return `<td class="folder-cell"><button class="link-button" data-proposal-open="${item.id}" ${attachmentDisabled}>打开附件</button></td>`;
    case "proposal_actions":
      return `
        <td>
          <div class="row-actions">
            <button class="row-action" data-proposal-view="${item.id}">查看</button>
            <button class="row-action primary" data-proposal-edit="${item.id}">修改</button>
          </div>
        </td>
      `;
    default:
      return `<td>${escapeHtml(item[column.key] ?? "")}</td>`;
  }
}

function renderInvoiceCell(item, column) {
  switch (column.key) {
    case "contract_name":
    case "project_name":
    case "contract_ref":
    case "note":
      return `<td class="name-cell"><div>${escapeHtml(item[column.key] || "-")}</div></td>`;
    case "invoice_amount":
    case "labor_wage_amount":
    case "request_amount":
    case "received_amount":
    case "retention_amount":
    case "remaining_invoice_amount":
    case "tax_amount":
      return `<td class="number">${money(item[column.key])}</td>`;
    case "uninvoiced_unreceived_amount":
      return `<td class="number">${money(invoiceOpenAmounts(item).invoiced_unreceived_amount)}</td>`;
    case "submit_invoice_date":
    case "request_time":
    case "received_time":
    case "retention_request_time":
    case "retention_received_time":
      return `<td>${dateYmdValue(item[column.key])}</td>`;
    case "invoice_status":
      return `<td><span class="status-badge">${escapeHtml(item.invoice_status || "-")}</span></td>`;
    case "invoice_actions":
      return `
        <td>
          <div class="row-actions">
            <button class="row-action primary" data-invoice-edit="${item.id}">修改</button>
            <button class="row-action" data-invoice-flow="${item.id}">下一步</button>
          </div>
        </td>
      `;
    default:
      return `<td>${escapeHtml(item[column.key] ?? "")}</td>`;
  }
}

function syncHorizontalScrollbar() {
  const table = els.tableBodyTable;
  if (!table || !els.tableScroll || !els.bottomScroll || !els.bottomScrollInner) return;
  if (state.module === "contract") {
    const columnsWidth = activeTableColumns().reduce((sum, column) => sum + column.width, 0);
    const minWidth = Math.max(columnsWidth, Math.ceil(window.innerWidth - 32));
    document.documentElement.style.setProperty("--table-min-width", `${minWidth}px`);
  }
  const cssMinWidth = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--table-min-width")) || 0;
  const scrollWidth = Math.max(table.scrollWidth, els.tableHeaderTable?.scrollWidth || 0, cssMinWidth);
  const clientWidth = els.tableScroll.clientWidth || els.workspace?.clientWidth || 0;
  els.bottomScrollInner.style.width = `${scrollWidth}px`;
  els.bottomScroll.hidden = scrollWidth <= clientWidth + 1;
  els.tableHeaderScroll.scrollLeft = els.tableScroll.scrollLeft;
  els.bottomScroll.scrollLeft = els.tableScroll.scrollLeft;
}

function updateStickyOffsets() {
  if (!els.filters) return;
  const style = getComputedStyle(els.filters);
  const margin = Number.parseFloat(style.marginBottom) || 0;
  const height = Math.ceil(els.filters.getBoundingClientRect().height + margin);
  document.documentElement.style.setProperty("--filters-sticky-height", `${height}px`);
}

function openContractEditor(contract = {}, options = {}) {
  const readOnly = Boolean(options.readOnly);
  state.editingId = null;
  state.viewingProposalId = null;
  state.viewingCostId = null;
  state.viewingInvoiceId = null;
  state.viewingContractId = contract?.id || null;
  els.contractForm.reset();
  els.contractDialogTitle.textContent = contract?.id ? (readOnly ? "查看合同" : "编辑合同") : "新增合同";
  els.contractDialogStatus.textContent = contract?.id
    ? `${contract.contract_type || "未填写合同类型"} · ${contract.owner_unit || "未填写发包单位"}`
    : "合同保存后，可作为项目、成本、开票台账里的合同名称来源";
  for (const field of contractFields) {
    const input = els.contractForm.elements[field];
    if (!input) continue;
    input.value = input.type === "date" ? dateInputValue(contract?.[field]) : contract?.[field] ?? "";
  }
  if (els.contractOpenFolderBtn) els.contractOpenFolderBtn.disabled = !hasUsablePath(contract?.folder_path);
  setDialogReadOnly(els.contractDialog, els.contractForm, readOnly);
  els.contractDialog.showModal();
}

function openEditor(project = null, options = {}) {
  const readOnly = Boolean(options.readOnly);
  state.editingId = project?.id || null;
  state.viewingCostId = null;
  state.viewingProposalId = null;
  state.viewingInvoiceId = null;
  state.viewingContractId = null;
  els.form.reset();
  runSafely(ensureContractOptions);
  els.dialogTitle.textContent = project ? (readOnly ? "查看项目" : "编辑项目") : "新增项目";
  els.dialogStatus.textContent = project ? `当前状态：${projectEffectiveStatus(project)}` : "状态会根据时间节点自动计算";
  els.deleteBtn.hidden = readOnly || !project;
  for (const field of fields) {
    const input = els.form.elements[field];
    if (input) input.value = project?.[field] ?? "";
  }
  syncContractSearchInput(els.form, project || {});
  if (els.openFolderBtn) els.openFolderBtn.disabled = !hasUsablePath(project?.folder_path);
  if (els.copyPathBtn) els.copyPathBtn.disabled = !hasUsablePath(project?.folder_path);
  setDialogReadOnly(els.dialog, els.form, readOnly);
  els.dialog.showModal();
}

function openViewer(project) {
  state.editingId = project?.id || null;
  state.viewingCostId = null;
  state.viewingInvoiceId = null;
  state.viewingContractId = null;
  els.viewTitle.textContent = project?.project_name || project?.our_project_name || project?.contract_name || "项目详情";
  els.viewSubtitle.textContent = `${project?.category || "未分类"} · ${project?.status || ""}`;
  els.viewDetails.innerHTML = projectDetailItems(project).join("");
  els.viewEditBtn.hidden = false;
  els.viewOpenFolderBtn.hidden = false;
  els.viewOpenFolderBtn.textContent = "打开文件夹";
  els.viewOpenFolderBtn.disabled = !hasUsablePath(project?.folder_path);
  els.viewDialog.showModal();
}

function openCostViewer(item) {
  state.editingId = null;
  state.viewingProposalId = null;
  state.viewingCostId = item?.id || null;
  state.viewingInvoiceId = null;
  state.viewingContractId = null;
  els.viewTitle.textContent = item?.project_name || item?.contract_name || "成本记录详情";
  els.viewSubtitle.textContent = `${item?.main_unit || "未填写总包单位"} · ${item?.project_type || "未填写类型"}`;
  els.viewDetails.innerHTML = costDetailItems(item).join("");
  els.viewEditBtn.hidden = false;
  els.viewOpenFolderBtn.hidden = false;
  els.viewOpenFolderBtn.textContent = "打开附件";
  els.viewOpenFolderBtn.disabled = !hasUsablePath(item?.attachment_path);
  els.viewDialog.showModal();
}

function openCostEditor(item = {}, options = {}) {
  const readOnly = Boolean(options.readOnly);
  state.editingId = null;
  state.viewingProposalId = null;
  state.viewingCostId = item?.id || null;
  state.viewingInvoiceId = null;
  state.viewingContractId = null;
  els.costForm.reset();
  runSafely(ensureContractOptions);
  els.costDialogTitle.textContent = item?.id ? (readOnly ? "查看成本记录" : "编辑成本记录") : "新增成本记录";
  els.costDialogStatus.textContent = item?.id
    ? `${item.main_unit || "未填写总包单位"} · ${item.project_type || "未填写类型"}`
    : "可手动新增完工工程量汇总或成本预算记录";
  for (const field of costFields) {
    const input = els.costForm.elements[field];
    if (input) input.value = item?.[field] ?? "";
  }
  syncContractSearchInput(els.costForm, item || {});
  if (els.costOpenAttachmentBtn) els.costOpenAttachmentBtn.disabled = !hasUsablePath(item?.attachment_path);
  if (!item?.id) {
    if (els.costForm.elements.source_sheet) els.costForm.elements.source_sheet.value = state.costSource || "成本台账";
    if (els.costForm.elements.main_unit) els.costForm.elements.main_unit.value = state.costUnit || "";
  }
  updateCostDialogCopy("成本");
  setDialogReadOnly(els.costDialog, els.costForm, readOnly);
  els.costDialog.showModal();
  resetCostTextareaSync();
}

function updateCostDialogCopy(kind) {
  const isProposal = kind === "立项";
  const amountSection = Array.from(els.costForm?.querySelectorAll(".form-section span") || []).find((node) => node.textContent.includes("成本金额") || node.textContent.includes("立项金额"));
  if (amountSection) amountSection.textContent = isProposal ? "立项金额" : "成本金额";
  const amountInput = els.costForm?.elements?.cost_amount;
  const amountLabel = amountInput?.closest("label");
  if (amountLabel?.firstChild) amountLabel.firstChild.textContent = isProposal ? "立项金额" : "成本金额";
}

function openProposalEditor(item = {}, options = {}) {
  const readOnly = Boolean(options.readOnly);
  state.editingId = null;
  state.viewingProposalId = item?.id || null;
  state.viewingCostId = null;
  state.viewingInvoiceId = null;
  state.viewingContractId = null;
  els.costForm.reset();
  runSafely(ensureContractOptions);
  els.costDialogTitle.textContent = item?.id ? (readOnly ? "查看立项记录" : "编辑立项记录") : "新增立项记录";
  els.costDialogStatus.textContent = item?.id
    ? `${item.main_unit || "未填写总包单位"} · ${item.project_type || "未填写类型"}`
    : "可手动新增立项工程量汇总或立项预算记录";
  for (const field of costFields) {
    const input = els.costForm.elements[field];
    if (input) input.value = item?.[field] ?? "";
  }
  syncContractSearchInput(els.costForm, item || {});
  if (els.costOpenAttachmentBtn) els.costOpenAttachmentBtn.disabled = !hasUsablePath(item?.attachment_path);
  if (!item?.id) {
    if (els.costForm.elements.source_sheet) els.costForm.elements.source_sheet.value = "立项台账";
    if (els.costForm.elements.main_unit) els.costForm.elements.main_unit.value = state.proposalUnit || "";
  }
  updateCostDialogCopy("立项");
  setDialogReadOnly(els.costDialog, els.costForm, readOnly);
  els.costDialog.showModal();
  resetCostTextareaSync();
}

function openInvoiceEditor(item = {}, options = {}) {
  const readOnly = Boolean(options.readOnly);
  state.editingId = null;
  state.viewingProposalId = null;
  state.viewingCostId = null;
  state.viewingInvoiceId = item?.id || null;
  state.viewingContractId = null;
  els.invoiceForm.reset();
  runSafely(ensureContractOptions);
  els.invoiceDialogTitle.textContent = item?.id ? (readOnly ? "查看开票记录" : "编辑开票记录") : "新增开票";
  els.invoiceDialogStatus.textContent = item?.id
    ? `${item.owner_unit || "未填写业主单位"} · ${item.project_name || item.contract_name || "未填写项目"}`
    : "填写项目名称后，可自动带出合同编号和合同名称";
  for (const field of invoiceFields) {
    const input = els.invoiceForm.elements[field];
    if (!input) continue;
    input.value = input.type === "date" ? dateInputValue(item?.[field]) : item?.[field] ?? "";
  }
  syncContractSearchInput(els.invoiceForm, item || {});
  if (!item?.id) {
    if (els.invoiceForm.elements.source_sheet) els.invoiceForm.elements.source_sheet.value = "开票台账";
    if (els.invoiceForm.elements.owner_unit) els.invoiceForm.elements.owner_unit.value = state.invoiceOwner || "";
  }
  setDialogReadOnly(els.invoiceDialog, els.invoiceForm, readOnly);
  els.invoiceDialog.showModal();
}

function projectDetailItems(project) {
  const items = [
    ["资料负责人", project.manager],
    ["镇区", project.district],
    ["工程状态", projectEffectiveStatus(project)],
    ["合同/项目编号", project.contract_no],
    ["合同签订时间", project.contract_date],
    ["合同名称", project.contract_name, "wide"],
    ["项目名称", project.project_name, "wide"],
    ["乙方项目名称", project.our_project_name, "wide"],
    ["开工时间", project.start_date],
    ["完工时间", project.finish_date],
    ["验收时间", project.accept_date],
    ["送审时间", project.audit_date],
    ["已结算时间", projectSettlementDate(project)],
    ["文件夹路径", project.folder_path, "full"],
    ["备注", project.note, "full"],
  ];
  return detailHtml(items);
}

function costDetailItems(item) {
  const items = [
    ["序号", item.seq],
    ["项目类型", item.project_type],
    ["施工类型", item.construction_type],
    ["完成月份", item.completion_month],
    ["总包单位", item.main_unit],
    ["分包单位", item.subcontractor],
    ["合同编号", item.contract_no],
    ["合同名称", item.contract_name, "wide"],
    ["项目名称", item.project_name, "wide"],
    ["完工工程量", item.quantity_detail, "wide"],
    ["成本金额", money(item.cost_amount)],
    ["预算金额", money(item.budget_amount)],
    ["盈亏金额", money(item.profit_amount)],
    ["人材机消耗", item.labor_machine_cost],
    ["附件路径", item.attachment_path, "full"],
    ["备注", item.note, "full"],
  ];
  return detailHtml(items);
}

function detailHtml(items) {
  return items.map(([label, itemValue, size]) => `
    <div class="detail-item ${size || ""}">
      <div class="detail-label">${escapeHtml(label)}</div>
      <div class="detail-value">${escapeHtml(itemValue || "-")}</div>
    </div>
  `);
}

function formData() {
  const data = {};
  for (const field of fields) {
    data[field] = els.form.elements[field]?.value ?? "";
  }
  return data;
}

function contractFormData() {
  const data = {};
  for (const field of contractFields) {
    data[field] = els.contractForm.elements[field]?.value ?? "";
  }
  return data;
}

function costFormData() {
  const data = {};
  for (const field of costFields) {
    data[field] = els.costForm.elements[field]?.value ?? "";
  }
  return data;
}

function invoiceFormData() {
  const data = {};
  for (const field of invoiceFields) {
    data[field] = els.invoiceForm.elements[field]?.value ?? "";
  }
  return data;
}

async function saveProject() {
  if (isFormReadOnly(els.form)) return;
  if (!(await validateContractAssociation(els.form))) return;
  const data = formData();
  if (state.editingId) {
    await api(`/api/projects/${state.editingId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  } else {
    await api("/api/projects", {
      method: "POST",
      body: JSON.stringify(data),
    });
  }
  els.dialog.close();
  toast("已保存");
  await refresh();
}

function projectFlowRecords() {
  try {
    const raw = localStorage.getItem(projectFlowStorageKey);
    const records = raw ? JSON.parse(raw) : [];
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

function saveProjectFlowRecords(records) {
  try {
    localStorage.setItem(projectFlowStorageKey, JSON.stringify(records));
  } catch {
    // 项目日期会优先写回台账；本地流程记录失败时不影响主数据保存。
  }
}

function projectFlowRecordsFor(projectId) {
  const id = String(projectId || "");
  return projectFlowRecords()
    .filter((record) => String(record.project_id || "") === id)
    .sort((a, b) => String(a.time || a.created_at || "").localeCompare(String(b.time || b.created_at || "")));
}

function upsertProjectFlowRecord(record) {
  const records = projectFlowRecords();
  const projectId = String(record.project_id || "");
  const index = records.findIndex((item) => String(item.project_id || "") === projectId && item.step === record.step);
  const nextRecord = {
    id: index >= 0 ? records[index].id : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    created_at: index >= 0 ? records[index].created_at : new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...record,
  };
  if (index >= 0) records[index] = nextRecord;
  else records.push(nextRecord);
  saveProjectFlowRecords(records);
}

function projectFlowPayload(project) {
  const payload = {};
  for (const field of fields) payload[field] = project?.[field] ?? "";
  return payload;
}

function projectFlowStepByKey(key) {
  return projectFlowSteps.find((step) => step.key === key) || projectFlowSteps[0];
}

function projectFlowStepTime(project, records, step) {
  if (step.field && project?.[step.field]) return project[step.field];
  const record = records.find((item) => item.step === step.key);
  return record?.time || "";
}

function nextProjectFlowStep(project, records) {
  return projectFlowSteps.find((step) => !projectFlowStepTime(project, records, step)) || projectFlowSteps[projectFlowSteps.length - 1];
}

function renderProjectFlowSummary(project, records) {
  return `
    <div class="project-flow-steps">
      ${projectFlowSteps
        .map((step) => {
          const time = projectFlowStepTime(project, records, step);
          const done = time ? " done" : "";
          return `
            <div class="project-flow-step ${step.tone}${done}">
              <span>${escapeHtml(step.label)}</span>
              <strong>${time ? dateYmdValue(time) : "待办理"}</strong>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderProjectFlowTimeline(project, records) {
  return `
    <div class="invoice-flow-timeline project-flow-timeline" data-flow-layout="timeline">
      ${projectFlowSteps
        .map((step) => {
          const time = projectFlowStepTime(project, records, step);
          const done = time ? " done" : " pending";
          return `
            <div class="flow-node project-step-node ${step.tone}${done}">
              <span class="flow-node-dot" aria-hidden="true"></span>
              <div class="flow-node-card">
                <strong>${escapeHtml(step.label)}</strong>
                <span>发生时间：${time ? escapeHtml(dateYmdValue(time)) : "待办理"}</span>
                <em>${time ? "已登记" : "下一步可登记"}</em>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function ensureProjectFlowDialog() {
  let dialog = document.querySelector("#projectFlowDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML(
    "beforeend",
    `
      <dialog id="projectFlowDialog" class="invoice-flow-dialog project-flow-dialog">
        <form id="projectFlowForm" method="dialog">
          <div class="dialog-head">
            <div>
              <h2>项目流程</h2>
              <p id="projectFlowSubtitle">开工、完工、验收、送审、结算</p>
            </div>
            <button type="button" id="closeProjectFlowDialogBtn" class="icon-button">关闭</button>
          </div>
          <div class="invoice-flow-body project-flow-body">
            <div id="projectFlowSummary" class="project-flow-summary"></div>
            <div class="invoice-flow-section-title">
              <strong>登记下一步</strong>
              <span>保存后自动刷新项目状态和下方列表</span>
            </div>
            <div class="invoice-flow-fields project-flow-fields">
              <label>流程节点<select name="step"></select></label>
              <label>发生时间<input name="time" type="date" required /></label>
            </div>
            <div id="projectFlowPreview" class="invoice-flow-preview"></div>
          </div>
          <div class="dialog-actions">
            <div class="spacer"></div>
            <button type="button" id="cancelProjectFlowBtn" class="button secondary">取消</button>
            <button type="submit" class="button primary">保存流程</button>
          </div>
        </form>
      </dialog>
    `,
  );
  dialog = document.querySelector("#projectFlowDialog");
  const form = dialog.querySelector("#projectFlowForm");
  dialog.querySelector("#closeProjectFlowDialogBtn").addEventListener("click", () => dialog.close());
  dialog.querySelector("#cancelProjectFlowBtn").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    runSafely(saveProjectFlow);
  });
  return dialog;
}

function updateProjectFlowDialog() {
  const project = state.projectFlowItem;
  const dialog = document.querySelector("#projectFlowDialog");
  if (!project || !dialog) return;
  const records = projectFlowRecordsFor(project.id);
  const form = dialog.querySelector("#projectFlowForm");
  const nextStep = nextProjectFlowStep(project, records);
  form.elements.step.innerHTML = projectFlowSteps
    .map((step) => {
      const time = projectFlowStepTime(project, records, step);
      return `<option value="${step.key}">${step.label}${time ? "（已登记，可更新）" : ""}</option>`;
    })
    .join("");
  form.elements.step.value = nextStep.key;
  if (!form.elements.time.value) form.elements.time.value = todayInputValue();
  dialog.querySelector("#projectFlowSubtitle").textContent = `${project.category || "未分类"} · ${project.project_name || project.our_project_name || project.contract_name || "未填写项目"}`;
  dialog.querySelector("#projectFlowSummary").innerHTML = renderProjectFlowSummary(project, records);
  dialog.querySelector("#projectFlowPreview").innerHTML = `
    <div class="invoice-flow-section-title timeline-title">
      <strong>流程节点时序</strong>
      <span>按开工、完工、验收、送审、结算排列</span>
    </div>
    ${renderProjectFlowTimeline(project, records)}
  `;
}

function openProjectFlow(project) {
  state.projectFlowItem = project;
  const dialog = ensureProjectFlowDialog();
  const form = dialog.querySelector("#projectFlowForm");
  form.reset();
  form.elements.time.value = todayInputValue();
  updateProjectFlowDialog();
  dialog.showModal();
}

async function saveProjectFlow() {
  const project = state.projectFlowItem;
  const dialog = document.querySelector("#projectFlowDialog");
  const form = dialog?.querySelector("#projectFlowForm");
  if (!project || !form) return;
  const step = projectFlowStepByKey(form.elements.step.value);
  const time = form.elements.time.value;
  if (!time) {
    toast("请选择发生时间");
    return;
  }
  const updated = { ...project };
  if (step.field) {
    updated[step.field] = time;
    await api(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: "PUT",
      body: JSON.stringify(projectFlowPayload(updated)),
    });
  }
  upsertProjectFlowRecord({
    project_id: project.id,
    step: step.key,
    label: step.label,
    time,
    project_name: project.project_name || project.our_project_name || "",
    contract_name: project.contract_name || "",
  });
  toast(`${step.label}流程已登记`);
  await refresh();
  const refreshedProject = state.projects.find((entry) => String(entry.id) === String(project.id));
  state.projectFlowItem = refreshedProject || updated;
  if (dialog.open) {
    form.elements.time.value = todayInputValue();
    updateProjectFlowDialog();
  }
}

async function saveContract() {
  if (isFormReadOnly(els.contractForm)) return;
  const endpoint = state.viewingContractId ? `/api/contracts/${state.viewingContractId}` : "/api/contracts";
  await api(endpoint, {
    method: state.viewingContractId ? "PUT" : "POST",
    body: JSON.stringify(contractFormData()),
  });
  els.contractDialog.close();
  state.contractOptionsLoaded = false;
  toast("合同已保存");
  await refresh();
}

async function saveCostItem() {
  if (state.module === "proposal" || state.viewingProposalId) {
    await saveProposalItem();
    return;
  }
  if (isFormReadOnly(els.costForm)) return;
  if (!(await validateContractAssociation(els.costForm))) return;
  const endpoint = state.viewingCostId ? `/api/cost-items/${state.viewingCostId}` : "/api/cost-items";
  await api(endpoint, {
    method: state.viewingCostId ? "PUT" : "POST",
    body: JSON.stringify(costFormData()),
  });
  els.costDialog.close();
  toast("成本记录已保存");
  await refresh();
}

async function saveProposalItem() {
  if (isFormReadOnly(els.costForm)) return;
  if (!(await validateContractAssociation(els.costForm))) return;
  const rows = proposalRowsFromStorage();
  const nextItem = normalizeProposalItem({
    ...costFormData(),
    id: state.viewingProposalId || undefined,
    source_sheet: "立项台账",
  });
  const index = rows.findIndex((item) => String(item.id) === String(nextItem.id));
  if (index >= 0) rows[index] = nextItem;
  else rows.unshift(nextItem);
  saveProposalRows(rows);
  state.viewingProposalId = nextItem.id;
  els.costDialog.close();
  toast("立项记录已保存");
  await refresh();
}

async function saveInvoiceItem() {
  if (isFormReadOnly(els.invoiceForm)) return;
  if (!(await validateContractAssociation(els.invoiceForm))) return;
  const endpoint = state.viewingInvoiceId ? `/api/invoice-items/${state.viewingInvoiceId}` : "/api/invoice-items";
  await api(endpoint, {
    method: state.viewingInvoiceId ? "PUT" : "POST",
    body: JSON.stringify(invoiceFormData()),
  });
  els.invoiceDialog.close();
  toast("开票记录已保存");
  await refresh();
}

function invoiceFlowRecords() {
  try {
    const raw = localStorage.getItem(invoiceFlowStorageKey);
    const records = raw ? JSON.parse(raw) : [];
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

function saveInvoiceFlowRecords(records) {
  try {
    localStorage.setItem(invoiceFlowStorageKey, JSON.stringify(records));
  } catch {
    // 流程汇总已写回开票记录；历史预览保存失败时不影响台账金额。
  }
}

function invoiceFlowRecordsFor(invoiceId) {
  const id = String(invoiceId || "");
  return invoiceFlowRecords()
    .filter((record) => String(record.invoice_id || "") === id)
    .sort((a, b) => String(a.time || a.created_at || "").localeCompare(String(b.time || b.created_at || "")));
}

function invoiceFlowLayoutMode() {
  try {
    const saved = localStorage.getItem(invoiceFlowLayoutStorageKey);
    return saved === "timeline" ? saved : "timeline";
  } catch {
    return "timeline";
  }
}

function saveInvoiceFlowLayoutMode(mode = "timeline") {
  try {
    localStorage.setItem(invoiceFlowLayoutStorageKey, mode);
  } catch {
    // 视图记忆失败不影响流程登记。
  }
}

function addInvoiceFlowRecord(record) {
  const records = invoiceFlowRecords();
  records.push({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    created_at: new Date().toISOString(),
    ...record,
  });
  saveInvoiceFlowRecords(records);
}

function invoiceFlowTotals(item) {
  const invoiceAmount = num(item.invoice_amount);
  const requestedAmount = invoiceRequestTotal(item);
  const receivedAmount = invoiceReceivedTotal(item);
  const requestedUnreceived = Math.max(requestedAmount - receivedAmount, 0);
  return {
    invoiceAmount,
    requestedAmount,
    receivedAmount,
    remainingRequest: Math.max(invoiceAmount - requestedAmount, 0),
    remainingReceived: requestedUnreceived,
    requestedUnreceived,
  };
}

function percentValue(value, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, (num(value) / num(total)) * 100));
}

function renderInvoiceFlowProgress(totals) {
  const requestPercent = percentValue(totals.requestedAmount, totals.invoiceAmount);
  const receivedPercent = percentValue(totals.receivedAmount, totals.requestedAmount);
  return `
    <div class="invoice-flow-dashboard">
      <div class="invoice-flow-amount-title">
        <span>开票金额</span>
        <strong>${moneyFixed(totals.invoiceAmount)}</strong>
        <small>当前流程以此金额作为请款与到账上限</small>
      </div>
      <div class="invoice-flow-progress">
        <div class="invoice-flow-progress-card request">
          <div class="progress-copy">
            <span>还能请款</span>
            <strong>${moneyFixed(totals.remainingRequest)}</strong>
            <small>已请款 ${moneyFixed(totals.requestedAmount)} / 发票 ${moneyFixed(totals.invoiceAmount)}</small>
          </div>
          <div class="progress-track" aria-label="请款进度">
            <i style="--w:${requestPercent}%"></i>
          </div>
        </div>
        <div class="invoice-flow-progress-card received">
          <div class="progress-copy">
            <span>未到账金额</span>
            <strong>${moneyFixed(totals.requestedUnreceived)}</strong>
            <small>已到账 ${moneyFixed(totals.receivedAmount)} / 已请款 ${moneyFixed(totals.requestedAmount)}</small>
          </div>
          <div class="progress-track" aria-label="到账进度">
            <i style="--w:${receivedPercent}%"></i>
          </div>
        </div>
      </div>
    </div>
  `;
}

function todayInputValue() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function flowBusinessLabel(value) {
  return value === "received" ? "到账" : "请款";
}

function flowCategoryLabel(value, business = "request") {
  if (business === "received") return value === "labor" ? "劳务工资到账" : "工程款到账";
  return value === "labor" ? "劳务工资请款" : "工程款请款";
}

function firstFlowSummary(item, records, business) {
  const firstRecord = records.find((record) => record.business === business);
  if (firstRecord) {
    return `${flowCategoryLabel(firstRecord.category, business)} ${money(firstRecord.amount)}，${dateYmdValue(firstRecord.time) || "未填时间"}`;
  }
  if (business === "request") {
    if (num(item.labor_wage_amount)) return `原有劳务工资请款 ${money(item.labor_wage_amount)}，${dateYmdValue(item.request_time) || "未填时间"}`;
    if (num(item.request_amount)) return `原有工程款请款 ${money(item.request_amount)}，${dateYmdValue(item.request_time) || "未填时间"}`;
  }
  if (business === "received") {
    if (num(item.labor_received_amount)) return `原有劳务工资到账 ${money(item.labor_received_amount)}，${dateYmdValue(item.received_time) || "未填时间"}`;
    if (num(item.received_amount)) return `原有工程款到账 ${money(item.received_amount)}，${dateYmdValue(item.received_time) || "未填时间"}`;
  }
  return "暂无记录";
}

function invoiceFlowTimelineRecords(item, records) {
  const tracked = {
    "request:labor": 0,
    "request:engineering": 0,
    "received:labor": 0,
    "received:engineering": 0,
  };
  for (const record of records) {
    const key = `${record.business || "request"}:${record.category || "labor"}`;
    if (key in tracked) tracked[key] += num(record.amount);
  }
  const baseNodes = [
    {
      business: "request",
      category: "labor",
      amount: Math.max(num(item.labor_wage_amount) - tracked["request:labor"], 0),
      time: item.request_time,
      source: "base",
    },
    {
      business: "request",
      category: "engineering",
      amount: Math.max(num(item.request_amount) - tracked["request:engineering"], 0),
      time: item.request_time,
      source: "base",
    },
    {
      business: "received",
      category: "labor",
      amount: Math.max(num(item.labor_received_amount) - tracked["received:labor"], 0),
      time: item.received_time,
      source: "base",
    },
    {
      business: "received",
      category: "engineering",
      amount: Math.max(num(item.received_amount) - tracked["received:engineering"], 0),
      time: item.received_time,
      source: "base",
    },
  ].filter((record) => record.amount > 0);
  return [...baseNodes, ...records]
    .map((record, index) => ({
      ...record,
      sortTime: record.time || record.created_at || "",
      index,
    }))
    .sort((a, b) => String(a.sortTime).localeCompare(String(b.sortTime)) || a.index - b.index);
}

function renderInvoiceFlowTimeline(item, records) {
  saveInvoiceFlowLayoutMode(invoiceFlowLayoutMode());
  const nodes = invoiceFlowTimelineRecords(item, records);
  if (!nodes.length) {
    return `<div class="invoice-flow-timeline empty-inline">暂无资金节点记录</div>`;
  }
  return `
    <div class="invoice-flow-timeline" data-flow-layout="${escapeHtml(invoiceFlowLayoutMode())}">
      ${nodes
        .map((record) => {
          const business = record.business === "received" ? "received" : "request";
          const amountLabel = business === "received" ? "到账金额" : "申请金额";
          const timeText = dateYmdValue(record.time) || "未填时间";
          return `
            <div class="flow-node ${business}">
              <span class="flow-node-dot" aria-hidden="true"></span>
              <div class="flow-node-card">
                <strong>${escapeHtml(flowCategoryLabel(record.category, business))}</strong>
                <span>发生时间：${escapeHtml(timeText)}</span>
                <em>${amountLabel}：${moneyFixed(record.amount)}</em>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function invoiceFlowPayload(item) {
  const payload = {};
  for (const field of invoiceFields) payload[field] = item[field] ?? "";
  return payload;
}

function ensureInvoiceFlowDialog() {
  let dialog = document.querySelector("#invoiceFlowDialog");
  if (dialog) return dialog;
  document.body.insertAdjacentHTML(
    "beforeend",
    `
      <dialog id="invoiceFlowDialog" class="invoice-flow-dialog">
        <form id="invoiceFlowForm" method="dialog">
          <div class="dialog-head">
            <div>
              <h2>开票流程</h2>
              <p id="invoiceFlowSubtitle">选择下一步办理事项</p>
            </div>
            <button type="button" id="closeInvoiceFlowDialogBtn" class="icon-button">关闭</button>
          </div>
          <div class="invoice-flow-body">
            <div id="invoiceFlowSummary" class="invoice-flow-summary"></div>
            <div class="invoice-flow-section-title">
              <strong>选择办理事项</strong>
              <span>每次登记后自动累计到这张发票</span>
            </div>
            <div class="invoice-flow-choice">
              <label><input type="radio" name="business" value="request" checked />办理请款</label>
              <label><input type="radio" name="business" value="received" />办理到账</label>
            </div>
            <div class="invoice-flow-fields">
              <label>类型<select name="category"></select></label>
              <label>金额<input name="amount" type="number" step="0.01" min="0.01" required /></label>
              <label>时间<input name="time" type="date" required /></label>
            </div>
            <div id="invoiceFlowPreview" class="invoice-flow-preview"></div>
          </div>
          <div class="dialog-actions">
            <div class="spacer"></div>
            <button type="button" id="cancelInvoiceFlowBtn" class="button secondary">取消</button>
            <button type="submit" class="button primary">保存流程</button>
          </div>
        </form>
      </dialog>
    `,
  );
  dialog = document.querySelector("#invoiceFlowDialog");
  const form = dialog.querySelector("#invoiceFlowForm");
  dialog.querySelector("#closeInvoiceFlowDialogBtn").addEventListener("click", () => dialog.close());
  dialog.querySelector("#cancelInvoiceFlowBtn").addEventListener("click", () => dialog.close());
  Array.from(form.elements.business).forEach((input) => {
    input.addEventListener("change", () => updateInvoiceFlowDialog());
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    runSafely(saveInvoiceFlow);
  });
  return dialog;
}

function updateInvoiceFlowDialog() {
  const item = state.invoiceFlowItem;
  const dialog = document.querySelector("#invoiceFlowDialog");
  if (!item || !dialog) return;
  const form = dialog.querySelector("#invoiceFlowForm");
  const business = form.elements.business.value || "request";
  const category = form.elements.category;
  category.innerHTML = business === "received"
    ? `<option value="labor">劳务工资到账</option><option value="engineering">工程款到账</option>`
    : `<option value="labor">劳务工资请款</option><option value="engineering">工程款请款</option>`;

  const totals = invoiceFlowTotals(item);
  const records = invoiceFlowRecordsFor(item.id);
  const remaining = business === "received" ? totals.remainingReceived : totals.remainingRequest;
  form.elements.amount.max = remaining || "";
  dialog.querySelector("#invoiceFlowSubtitle").textContent = `${item.owner_unit || "未填写业主"} · ${item.project_name || item.contract_name || "未填写项目"}`;
  dialog.querySelector("#invoiceFlowSummary").innerHTML = renderInvoiceFlowProgress(totals);

  dialog.querySelector("#invoiceFlowPreview").innerHTML = `
    <div class="invoice-flow-section-title timeline-title">
      <strong>资金节点时序</strong>
      <span>蓝色为请款节点，绿色为到账节点</span>
    </div>
    ${renderInvoiceFlowTimeline(item, records)}
  `;
}

function openInvoiceFlow(item) {
  state.invoiceFlowItem = item;
  saveInvoiceFlowLayoutMode("timeline");
  const dialog = ensureInvoiceFlowDialog();
  const form = dialog.querySelector("#invoiceFlowForm");
  form.reset();
  form.elements.business.value = "request";
  form.elements.time.value = todayInputValue();
  form.elements.amount.value = "";
  updateInvoiceFlowDialog();
  dialog.showModal();
}

async function saveInvoiceFlow() {
  const item = state.invoiceFlowItem;
  const dialog = document.querySelector("#invoiceFlowDialog");
  const form = dialog?.querySelector("#invoiceFlowForm");
  if (!item || !form) return;
  const business = form.elements.business.value || "request";
  const category = form.elements.category.value || "labor";
  const amount = num(form.elements.amount.value);
  const time = form.elements.time.value;
  if (!amount || amount <= 0) {
    toast("请填写有效金额");
    return;
  }
  if (!time) {
    toast("请选择办理时间");
    return;
  }

  const totals = invoiceFlowTotals(item);
  const remaining = business === "received" ? totals.remainingReceived : totals.remainingRequest;
  if (remaining <= 0) {
    toast(`这张发票已经没有剩余${business === "received" ? "未到账" : "未请款"}金额`);
    return;
  }
  if (amount > remaining + 0.0001) {
    toast(`金额不能超过剩余${business === "received" ? "未到账" : "未请款"}：${compactMoney(remaining)}`);
    return;
  }

  const updated = { ...item };
  if (business === "request") {
    if (category === "labor") updated.labor_wage_amount = num(updated.labor_wage_amount) + amount;
    else updated.request_amount = num(updated.request_amount) + amount;
    if (!updated.request_time) updated.request_time = time;
    updated.invoice_status = updated.invoice_status || "已请款";
  } else {
    if (category === "labor") updated.labor_received_amount = num(updated.labor_received_amount) + amount;
    else updated.received_amount = num(updated.received_amount) + amount;
    if (!updated.received_time) updated.received_time = time;
    updated.invoice_status = invoiceReceivedTotal(updated) >= num(updated.invoice_amount) ? "已到账" : (updated.invoice_status || "部分到账");
  }

  await api(`/api/invoice-items/${encodeURIComponent(item.id)}`, {
    method: "PUT",
    body: JSON.stringify(invoiceFlowPayload(updated)),
  });
  addInvoiceFlowRecord({
    invoice_id: item.id,
    business,
    category,
    amount,
    time,
    owner_unit: item.owner_unit || "",
    project_name: item.project_name || "",
    contract_name: item.contract_name || "",
  });
  state.invoiceFlowItem = updated;
  toast(`${flowCategoryLabel(category, business)}已登记`);
  await refresh();
  const refreshedItem = state.invoiceItems.find((entry) => String(entry.id) === String(item.id));
  state.invoiceFlowItem = refreshedItem || updated;
  if (dialog.open) {
    form.elements.business.value = business;
    form.elements.amount.value = "";
    form.elements.time.value = todayInputValue();
    updateInvoiceFlowDialog();
    if (form.elements.category.querySelector(`option[value="${category}"]`)) {
      form.elements.category.value = category;
    }
  }
}

async function autofillInvoiceProject() {
  if (!els.invoiceDialog?.open) return;
  const form = els.invoiceForm;
  const projectName = form.elements.project_name?.value.trim();
  if (!projectName) return;
  const projectMatch = await findProjectForInvoice(projectName);
  const match = projectMatch ? invoiceMatchFromProject(projectMatch) : (await api(`/api/invoice-autofill?q=${encodeURIComponent(projectName)}`)).item;
  if (!match) return;
  for (const field of ["owner_unit", "contract_ref", "location", "project_type"]) {
    const input = form.elements[field];
    if (input && !input.value && match[field]) input.value = match[field];
  }
  for (const field of ["contract_no", "contract_name"]) {
    const input = form.elements[field];
    if (input && match[field]) input.value = match[field];
  }
  if (form.elements.project_name && projectMatch && match.project_name) {
    form.elements.project_name.value = match.project_name;
  } else if (form.elements.project_name && !form.elements.project_name.value && match.project_name) {
    form.elements.project_name.value = match.project_name;
  }
  syncContractSearchInput(form, match);
  els.invoiceDialogStatus.textContent = `已匹配：${match.project_name || match.contract_name || match.contract_no || "项目信息"}`;
}

async function findProjectForInvoice(projectName) {
  const value = String(projectName || "").trim();
  if (!value) return null;
  const params = new URLSearchParams({ q: value, limit: "50" });
  const result = await api(`/api/projects?${params.toString()}`);
  const items = result.items || [];
  const normalized = normalizeLookup(value);
  return (
    items.find((item) => normalizeLookup(item.project_name) === normalized || normalizeLookup(item.our_project_name) === normalized) ||
    items.find((item) => normalizeLookup(item.contract_name) === normalized) ||
    items.find((item) =>
      [item.project_name, item.our_project_name, item.contract_name, item.contract_no]
        .filter(Boolean)
        .some((part) => normalizeLookup(part).includes(normalized)),
    ) ||
    null
  );
}

function invoiceMatchFromProject(project) {
  return {
    owner_unit: project.category || "",
    contract_ref: project.contract_no || "",
    contract_no: project.contract_no || "",
    contract_name: project.contract_name || "",
    project_name: project.project_name || project.our_project_name || "",
    location: project.district || "",
    project_type: project.category || "",
  };
}

async function deleteCurrent() {
  if (!state.editingId) return;
  if (!confirm("确定删除这条项目记录吗？")) return;
  await api(`/api/projects/${state.editingId}`, { method: "DELETE" });
  els.dialog.close();
  toast("已删除");
  await refresh();
}

async function openProjectFolder(project) {
  if (!hasUsablePath(project?.folder_path)) {
    toast("这个项目还没有填写文件夹路径");
    return;
  }
  await openPath(project.folder_path);
}

async function openContractAttachment(contract) {
  const attachmentPath = contract?.folder_path;
  if (!hasUsablePath(attachmentPath)) {
    toast("这份合同还没有填写附件路径");
    return;
  }
  if (!looksLikeFilePath(attachmentPath)) {
    toast("请先选择具体的合同附件文件，不能只填附件所在文件夹");
    return;
  }
  await openPath(attachmentPath);
}

async function openCostAttachment(item) {
  if (!hasUsablePath(item?.attachment_path)) {
    toast("这条成本记录没有附件路径");
    return;
  }
  await openPath(item.attachment_path);
}

async function openProposalAttachment(item) {
  if (!hasUsablePath(item?.attachment_path)) {
    toast("这条立项记录没有附件路径");
    return;
  }
  await openPath(item.attachment_path);
}

async function openPath(path) {
  try {
    await api("/api/open-folder", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
    toast("已请求打开");
  } catch (error) {
    toast(`${error.message}：${path}`);
  }
}

async function selectProjectFolderPath() {
  toast("正在打开文件夹选择窗口...");
  const selected = await api("/api/select-folder", { method: "POST" });
  if (selected.cancelled) {
    toast("已取消选择");
    return;
  }
  const input = els.form.elements.folder_path;
  input.value = selected.path || "";
  input.focus();
  if (els.openFolderBtn) els.openFolderBtn.disabled = !hasUsablePath(input.value);
  if (els.copyPathBtn) els.copyPathBtn.disabled = !hasUsablePath(input.value);
  toast("已选择文件夹路径");
}

async function selectContractFolderPath() {
  toast("正在打开附件选择窗口...");
  const selected = await api("/api/select-file", { method: "POST" });
  if (selected.cancelled) {
    toast("已取消选择");
    return;
  }
  els.contractForm.elements.folder_path.value = selected.path || "";
  if (els.contractOpenFolderBtn) els.contractOpenFolderBtn.disabled = !hasUsablePath(selected.path);
  toast("已选择合同附件路径");
}

async function selectCostAttachmentPath() {
  const selected = await api("/api/select-file", { method: "POST" });
  if (selected.cancelled) {
    toast("已取消选择");
    return;
  }
  els.costForm.elements.attachment_path.value = selected.path || "";
  if (els.costOpenAttachmentBtn) els.costOpenAttachmentBtn.disabled = !hasUsablePath(selected.path);
  toast("已选择附件路径");
}

const proposalExportColumns = [
  ["source_sheet", "台账类型"],
  ["seq", "序号"],
  ["project_type", "项目类型"],
  ["construction_type", "施工类型"],
  ["completion_month", "完工月份"],
  ["main_unit", "总包单位"],
  ["subcontractor", "分包单位"],
  ["contract_no", "合同编号"],
  ["contract_name", "合同名称"],
  ["project_name", "项目名称"],
  ["quantity_detail", "工程量/说明"],
  ["cost_amount", "立项金额"],
  ["budget_amount", "预算金额"],
  ["profit_amount", "盈亏金额"],
  ["labor_machine_cost", "人工机械费"],
  ["attachment_path", "附件路径"],
  ["note", "备注"],
];

function proposalHeaderMap() {
  return proposalExportColumns.reduce((acc, [field, label]) => {
    acc[field] = field;
    acc[label] = field;
    return acc;
  }, {});
}

function downloadTextFile(filename, content, type = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  requestAnimationFrame(() => {
    URL.revokeObjectURL(link.href);
    link.remove();
  });
}

function csvValue(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function proposalCsvText(rows) {
  const header = proposalExportColumns.map(([, label]) => label).join(",");
  const body = (rows || []).map((item) => proposalExportColumns.map(([field]) => csvValue(item[field])).join(","));
  return `\ufeff${[header, ...body].join("\r\n")}`;
}

function proposalExcelHtml(rows) {
  const headers = proposalExportColumns.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join("");
  const body = (rows || [])
    .map((item) => `<tr>${proposalExportColumns.map(([field]) => `<td>${escapeHtml(item[field] ?? "")}</td>`).join("")}</tr>`)
    .join("");
  return `\ufeff<!doctype html><html><head><meta charset="utf-8" /><style>
    body{font-family:"Microsoft YaHei",Arial,sans-serif;color:#0f172a}
    h1{font-size:18px}
    table{border-collapse:collapse;width:100%}
    th{background:#eaf2ff;color:#153e75;font-weight:700}
    th,td{border:1px solid #d8e6f7;padding:8px 10px;font-size:12px;mso-number-format:"\\@";}
  </style></head><body><h1>立项台账</h1><table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></body></html>`;
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  const source = String(text || "").replace(/^\ufeff/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n") {
      row.push(value.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }
  row.push(value.replace(/\r$/, ""));
  if (row.some((cell) => cell !== "")) rows.push(row);
  return rows;
}

function proposalRowsFromMatrix(matrix) {
  if (!matrix?.length) return [];
  const headers = matrix[0].map((cell) => String(cell || "").trim());
  const headerMap = proposalHeaderMap();
  return matrix
    .slice(1)
    .map((line) => {
      const record = { source_sheet: "立项台账" };
      headers.forEach((header, index) => {
        const field = headerMap[header];
        if (field) record[field] = line[index] ?? "";
      });
      return normalizeProposalItem(record);
    })
    .filter((item) => costFields.some((field) => field !== "source_sheet" && String(item[field] || "").trim()));
}

function proposalRowsFromHtmlTable(text) {
  const documentFromText = new DOMParser().parseFromString(text, "text/html");
  const matrix = Array.from(documentFromText.querySelectorAll("tr")).map((row) =>
    Array.from(row.children).map((cell) => cell.textContent?.trim() || ""),
  );
  return proposalRowsFromMatrix(matrix);
}

function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file, "utf-8");
  });
}

function createProposalTemplate() {
  downloadTextFile("立项台账导入模板.csv", proposalCsvText([]), "text/csv;charset=utf-8");
  toast("立项导入模板已生成");
}

async function importProposalFile(file) {
  if (!file) return;
  if (!confirm(`确定导入这个文件并覆盖当前立项台账吗？\n\n${file.name}`)) return;
  const text = await readTextFile(file);
  let rows = [];
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".json")) {
    const parsed = JSON.parse(text);
    rows = Array.isArray(parsed) ? parsed.map(normalizeProposalItem) : [];
  } else if (text.trim().startsWith("<") || lowerName.endsWith(".xls") || lowerName.endsWith(".html")) {
    rows = proposalRowsFromHtmlTable(text);
  } else {
    rows = proposalRowsFromMatrix(parseCsvRows(text));
  }
  saveProposalRows(rows);
  toast(`已导入 ${rows.length} 条立项记录`);
  await refresh();
}

function exportProposalFile() {
  const rows = proposalRowsFromStorage();
  downloadTextFile("立项台账导出.xls", proposalExcelHtml(rows), "application/vnd.ms-excel;charset=utf-8");
  toast(`已导出立项台账：${rows.length} 条记录`);
}

async function copyCurrentPath() {
  const path = els.form.elements.folder_path.value.trim();
  if (!path) {
    toast("没有可复制的路径");
    return;
  }
  await navigator.clipboard.writeText(path);
  toast("路径已复制");
}

async function createImportTemplate() {
  if (state.module === "proposal") {
    createProposalTemplate();
    return;
  }
  const result = await api(`/api/import-template?module=${encodeURIComponent(state.module)}`, { method: "POST" });
  toast(`模板已生成到桌面并打开：${result.path}`);
}

async function importExcelFile(file) {
  if (!file) return;
  if (state.module === "proposal") {
    await importProposalFile(file);
    return;
  }
  const title = modules[state.module]?.title || "台账";
  if (!confirm(`确定导入这个 Excel 并覆盖当前${title}吗？\n\n${file.name}`)) return;
  const response = await apiBinary(`/api/import-upload?module=${encodeURIComponent(state.module)}&filename=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: file,
  });
  const result = await response.json();
  toast(`已导入 ${result.count} 条${title}记录`);
  await refresh();
}

async function exportExcelFile() {
  if (state.module === "proposal") {
    exportProposalFile();
    return;
  }
  const result = await api("/api/export-save-as", {
    method: "POST",
    body: JSON.stringify({ module: state.module }),
  });
  if (result.cancelled) {
    toast("已取消导出");
    return;
  }
  toast(`已导出 ${result.title || modules[state.module].title}：${result.record_count ?? result.count} 条记录，含独立统计图表：${result.path}`);
}

function currentProjectFromForm() {
  return { folder_path: els.form.elements.folder_path.value.trim() };
}

function currentContractFromForm() {
  return { folder_path: els.contractForm.elements.folder_path.value.trim() };
}

function currentCostFromForm() {
  return { attachment_path: els.costForm.elements.attachment_path.value.trim() };
}

async function ensureContractOptions() {
  if (state.contractOptionsLoaded && state.contractOptions.length) return;
  const result = await api("/api/contracts?limit=5000");
  refreshContractOptions(result.items || []);
}

function refreshContractOptions(items) {
  state.contractOptionsLoaded = true;
  state.contractOptions = items || [];
  const seen = new Set();
  const nameOptions = [];
  const searchOptions = [];
  for (const item of items || []) {
    const name = item.contract_name || "";
    const detail = [item.contract_no, item.contract_type, item.owner_unit].filter(Boolean).join(" · ");
    if (name && !seen.has(name)) {
      seen.add(name);
      nameOptions.push(`<option value="${escapeHtml(name)}" label="${escapeHtml(detail)}"></option>`);
    }
    searchOptions.push(`<option value="${escapeHtml(contractSearchLabel(item))}"></option>`);
  }
  if (els.contractNameOptions) {
    els.contractNameOptions.innerHTML = nameOptions.join("");
  }
  if (els.contractSearchOptions) {
    els.contractSearchOptions.innerHTML = searchOptions.join("");
  }
}

function contractByName(name) {
  const target = String(name || "").trim();
  if (!target) return null;
  return state.contractOptions.find((item) => item.contract_name === target) || null;
}

function contractSearchLabel(item) {
  const parts = [
    item.contract_no || "无编号",
    item.contract_name || "未填写合同名称",
    item.contract_type,
    contractOwnerGroupLabel(item.owner_unit),
  ].filter(Boolean);
  return parts.join(" | ");
}

function contractByLookup(value) {
  const target = String(value || "").trim();
  if (!target) return null;
  const lower = target.toLocaleLowerCase();
  return (
    state.contractOptions.find((item) => contractSearchLabel(item) === target) ||
    state.contractOptions.find((item) => item.contract_no === target || item.contract_name === target) ||
    state.contractOptions.find((item) =>
      [item.contract_no, item.contract_name, item.contract_type, item.owner_unit, contractOwnerGroupLabel(item.owner_unit), item.subcontractor]
        .filter(Boolean)
        .some((part) => String(part).toLocaleLowerCase().includes(lower)),
    ) ||
    null
  );
}

function contractSearchMatches(value, limit = 20) {
  const target = String(value || "").trim().toLocaleLowerCase();
  const source = state.contractOptions || [];
  if (!target) return source.slice(0, limit);
  return source
    .filter((item) =>
      [item.contract_no, item.contract_name, item.contract_type, item.owner_unit, contractOwnerGroupLabel(item.owner_unit), item.subcontractor]
        .filter(Boolean)
        .some((part) => String(part).toLocaleLowerCase().includes(target)),
    )
    .slice(0, limit);
}

function contractIdentity(item) {
  if (!item) return "";
  return `${item.contract_no || ""}\u0001${item.contract_name || ""}`;
}

function contractFromForm(form) {
  const no = form?.elements?.contract_no?.value.trim() || "";
  const name = form?.elements?.contract_name?.value.trim() || "";
  if (!no && !name) return null;
  return state.contractOptions.find((item) => {
    const itemNo = String(item.contract_no || "").trim();
    const itemName = String(item.contract_name || "").trim();
    if (no && name) return itemNo === no && itemName === name;
    if (name) return itemName === name;
    return itemNo === no;
  }) || undefined;
}

function clearContractAssociation(form) {
  if (!form) return;
  for (const field of ["contract_search", "contract_no", "contract_name"]) {
    if (form.elements[field]) form.elements[field].value = "";
  }
}

async function validateContractAssociation(form) {
  const no = form?.elements?.contract_no?.value.trim() || "";
  const name = form?.elements?.contract_name?.value.trim() || "";
  if (!no && !name) return true;
  await ensureContractOptions();
  const match = contractFromForm(form);
  if (match) {
    syncContractSearchInput(form, match);
    return true;
  }
  toast("关联合同只能留空，或通过“添加合同”选择合同台账里的合同");
  return false;
}

function activeContractMode(form) {
  if (form === els.form) return "project";
  if (form === els.costForm) return "cost";
  if (form === els.invoiceForm) return "invoice";
  return "";
}

function activeContractFormFromInput(input) {
  return input?.closest("form") || null;
}

function hideContractSearchPreview() {
  if (!els.contractSearchPreview) return;
  els.contractSearchPreview.hidden = true;
  els.contractSearchPreview.innerHTML = "";
  els.contractSearchPreview.dataset.formId = "";
}

function positionContractSearchPreview(input) {
  if (!els.contractSearchPreview || !input) return;
  const rect = input.getBoundingClientRect();
  els.contractSearchPreview.style.left = `${rect.left}px`;
  els.contractSearchPreview.style.top = `${rect.bottom + 4}px`;
  els.contractSearchPreview.style.width = `${rect.width}px`;
}

async function showContractSearchPreview(input) {
  if (!els.contractSearchPreview || !input) return;
  await ensureContractOptions();
  const matches = contractSearchMatches(input.value);
  positionContractSearchPreview(input);
  const form = activeContractFormFromInput(input);
  els.contractSearchPreview.dataset.formId = form?.id || "";
  els.contractSearchPreview.innerHTML = matches.length
    ? matches
        .map((item, index) => {
          const no = item.contract_no || "无编号";
          const name = item.contract_name || "未填写合同名称";
          const meta = [item.contract_type, contractOwnerGroupLabel(item.owner_unit)].filter(Boolean).join(" · ");
          return `
            <button type="button" data-contract-option-index="${index}">
              <strong>${escapeHtml(no)} | ${escapeHtml(name)}</strong>
              ${meta ? `<span>${escapeHtml(meta)}</span>` : ""}
            </button>
          `;
        })
        .join("")
    : `<div class="contract-search-empty">没有匹配的合同</div>`;
  els.contractSearchPreview.hidden = false;
  els.contractSearchPreview._matches = matches;
}

function setContractField(form, field, value, { force = false, date = false } = {}) {
  const input = form.elements[field];
  if (!input || value === null || value === undefined || value === "") return;
  if (!force && input.value) return;
  input.value = date ? dateInputValue(value) : value;
}

function syncContractSearchInput(form, contract) {
  const input = form.elements.contract_search;
  if (!input) return;
  const label = contractSearchLabel(contract || {
    contract_no: form.elements.contract_no?.value,
    contract_name: form.elements.contract_name?.value,
  });
  input.value = label.includes("未填写合同名称") && label.includes("无编号") ? "" : label;
}

function applyContractMatch(form, mode, match, force = false) {
  if (!match) return;
  syncContractSearchInput(form, match);
  setContractField(form, "contract_no", match.contract_no, { force });
  setContractField(form, "contract_name", match.contract_name, { force });
  if (mode === "project") {
    setContractField(form, "category", match.contract_type, { force });
    setContractField(form, "contract_date", match.signing_date, { force, date: true });
    setContractField(form, "folder_path", match.folder_path, { force });
  } else if (mode === "cost") {
    setContractField(form, "project_type", match.contract_type, { force });
    setContractField(form, "main_unit", contractOwnerGroupLabel(match.owner_unit), { force });
    setContractField(form, "subcontractor", match.subcontractor, { force });
    setContractField(form, "attachment_path", match.folder_path, { force });
  } else if (mode === "invoice") {
    setContractField(form, "owner_unit", contractOwnerGroupLabel(match.owner_unit), { force });
    setContractField(form, "subcontractor", match.subcontractor, { force });
    setContractField(form, "project_type", match.contract_type, { force });
  }
}

function chooseContractSearchOption(index) {
  const matches = els.contractSearchPreview?._matches || [];
  const match = matches[index];
  if (!match) return;
  const formId = els.contractSearchPreview?.dataset.formId;
  const form = formId ? document.getElementById(formId) : null;
  const mode = activeContractMode(form);
  if (!form || !mode) return;
  applyContractMatch(form, mode, match, true);
  hideContractSearchPreview();
}

function renderContractPickerResults() {
  if (!els.contractPickerResults) return;
  const matches = contractSearchMatches(els.contractPickerSearch?.value || "", 80);
  els.contractPickerResults._matches = matches;
  const selectedKey = contractIdentity(state.contractPickerSelected);
  const blankActive = state.contractPickerSelected === null ? " active" : "";
  const rows = [
    `<button type="button" class="contract-picker-row${blankActive}" data-contract-picker-clear="true">
      <strong>不关联合同（留空）</strong>
      <span>保存时合同编号和合同名称为空</span>
    </button>`,
    ...matches.map((item, index) => {
      const active = selectedKey && contractIdentity(item) === selectedKey ? " active" : "";
      const no = item.contract_no || "无编号";
      const name = item.contract_name || "未填写合同名称";
      const meta = [item.contract_type, contractOwnerGroupLabel(item.owner_unit), item.subcontractor].filter(Boolean).join(" · ");
      return `<button type="button" class="contract-picker-row${active}" data-contract-picker-index="${index}">
        <strong>${escapeHtml(name)}</strong>
        <span>${escapeHtml(no)}${meta ? ` · ${escapeHtml(meta)}` : ""}</span>
      </button>`;
    }),
  ];
  els.contractPickerResults.innerHTML = rows.join("");
}

async function openContractPicker(form) {
  const mode = activeContractMode(form);
  if (!form || !mode) return;
  hideContractSearchPreview();
  await ensureContractOptions();
  state.contractPickerForm = form;
  state.contractPickerSelected = contractFromForm(form);
  if (state.contractPickerSelected === null) {
    state.contractPickerSelected = null;
  }
  if (els.contractPickerSearch) {
    els.contractPickerSearch.value = "";
  }
  renderContractPickerResults();
  els.contractPickerDialog?.showModal();
  setTimeout(() => els.contractPickerSearch?.focus(), 0);
}

function closeContractPicker() {
  els.contractPickerDialog?.close();
  state.contractPickerForm = null;
  state.contractPickerSelected = undefined;
}

function confirmContractPicker() {
  const form = state.contractPickerForm;
  const mode = activeContractMode(form);
  if (!form || !mode) return closeContractPicker();
  if (state.contractPickerSelected === undefined) {
    toast("请选择合同，或选择留空");
    return;
  }
  if (state.contractPickerSelected === null) {
    clearContractAssociation(form);
  } else {
    applyContractMatch(form, mode, state.contractPickerSelected, true);
  }
  closeContractPicker();
}

async function applyContractToForm(form, mode, source = "name") {
  await ensureContractOptions();
  const rawValue = source === "search" ? form.elements.contract_search?.value : form.elements.contract_name?.value;
  const match = source === "search" ? contractByLookup(rawValue) : contractByName(rawValue) || contractByLookup(rawValue);
  if (!match) return;
  applyContractMatch(form, mode, match, source === "search");
}

function contractSearchInputFromEvent(event) {
  const target = event.target;
  if (target?.readOnly) return null;
  return target?.matches?.('input[name="contract_search"]') ? target : null;
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    els.toast.hidden = true;
  }, 5600);
}

function value(input) {
  return input ?? "";
}

function normalizeLookup(input) {
  return String(input ?? "").trim().replace(/\s+/g, "").toLocaleLowerCase();
}

function hasUsablePath(input) {
  const text = String(input ?? "").trim();
  if (!text) return false;
  return !["-", "无", "无路径", "未填写", "未填写路径", "未填写文件夹路径", "资料缺失"].includes(text);
}

function looksLikeFilePath(path) {
  const value = String(path ?? "").trim().replace(/[\\/]+$/, "");
  if (!value) return false;
  const fileName = value.split(/[\\/]/).pop() || "";
  return /\.[^.\s\\/]+$/.test(fileName);
}

function dateValue(input) {
  return input || "";
}

function dateYmdValue(input) {
  const value = String(input || "").trim();
  const match = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!match) return value;
  const [, year, month, day] = match;
  return `${year}年${month.padStart(2, "0")}月${day.padStart(2, "0")}日`;
}

function dateInputValue(input) {
  const value = String(input || "").trim();
  const match = value.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
  if (!match) return value;
  const [, year, month, day] = match;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function num(input) {
  if (input === null || input === undefined || input === "") return 0;
  const value = Number(input);
  return Number.isFinite(value) ? value : 0;
}

function money(input) {
  if (input === null || input === undefined || input === "") return "";
  return Number(input).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function compactMoney(input) {
  const value = Number(input || 0);
  if (Math.abs(value) >= 100000000) {
    return `${(value / 100000000).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}亿`;
  }
  if (Math.abs(value) >= 10000) {
    return `${(value / 10000).toLocaleString("zh-CN", { maximumFractionDigits: 1 })}万`;
  }
  return value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

function percent(input) {
  return `${(Number(input || 0) * 100).toLocaleString("zh-CN", { maximumFractionDigits: 1 })}%`;
}

function escapeHtml(input) {
  return String(input ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function contractOwnerGroupLabel(input) {
  const text = String(input || "").trim();
  return contractOwnerGroups.find((group) => text.startsWith(group)) || text;
}

function attachKpiActions() {
  const statusActions = [
    [els.totalProjects, ""],
    [els.pendingAudit, "已验收"],
    [els.pendingSettle, "已送审"],
    [els.settledRecords, "已结算"],
  ];
  statusActions.forEach(([element, status]) => {
    const card = element?.closest(".metric-hero, .metric-row");
    if (!card) return;
    card.classList.add("clickable-card");
    card.title = status ? `筛选：${status}` : "查看全部项目";
    card.addEventListener("click", () => {
      runSafely(async () => {
      if (state.module === "cost" || state.module === "invoice") return;
        state.status = status;
        els.statusFilter.value = status;
        await refresh();
      });
    });
  });
  const missingCard = els.missingFolders?.closest(".metric-row");
  if (missingCard) {
    missingCard.classList.add("clickable-card");
    missingCard.title = "资料缺失统计来自文件夹路径字段";
    missingCard.addEventListener("click", () => toast("资料缺失已统计，下一步可以单独增加“只看缺失资料”筛选"));
  }
}

els.sideTabs.forEach((button) => {
  button.addEventListener("click", () => {
    runSafely(() => setModule(button.dataset.module));
  });
});

els.moduleTabs.forEach((button) => {
  button.addEventListener("click", () => {
    runSafely(() => setModule(button.dataset.moduleTab));
  });
});

if (els.resetFiltersBtn) {
  els.resetFiltersBtn.addEventListener("click", () => {
    runSafely(async () => {
      exitBatchDeleteMode(false);
      state.category = "";
      state.contractType = "";
      state.contractOwner = "";
      state.proposalUnit = "";
      state.costUnit = "";
      state.costSource = "";
      state.invoiceOwner = "";
      state.invoiceStatus = "";
      state.status = "";
      state.query = "";
      els.searchInput.value = "";
      if (els.unitFilter) els.unitFilter.value = "";
      els.statusFilter.value = "";
      updateStatusCheckButtons();
      await refresh();
      toast("筛选已重置");
    });
  });
}

els.batchDeleteBtn?.addEventListener("click", () => {
  runSafely(async () => {
    if (state.batchDeleteMode) {
      await confirmBatchDelete();
      return;
    }
    enterBatchDeleteMode();
  });
});

els.batchCancelBtn?.addEventListener("click", () => {
  exitBatchDeleteMode();
  toast("已取消批量删除");
});

els.categoryTabs.addEventListener("click", (event) => {
  runSafely(async () => {
    const contractOwnerButton = event.target.closest("[data-contract-owner]");
    if (contractOwnerButton) {
      state.contractType = "";
      state.contractOwner = contractOwnerButton.dataset.contractOwner;
      await refresh();
      return;
    }
    const unitButton = event.target.closest("[data-cost-unit]");
    if (unitButton) {
      state.costUnit = unitButton.dataset.costUnit;
      await refresh();
      return;
    }
    const proposalUnitButton = event.target.closest("[data-proposal-unit]");
    if (proposalUnitButton) {
      state.proposalUnit = proposalUnitButton.dataset.proposalUnit;
      await refresh();
      return;
    }
    const ownerButton = event.target.closest("[data-invoice-owner]");
    if (ownerButton) {
      state.invoiceOwner = ownerButton.dataset.invoiceOwner;
      await refresh();
      return;
    }
    const categoryButton = event.target.closest("[data-category]");
    if (!categoryButton) return;
    state.category = categoryButton.dataset.category;
    await refresh();
  });
});

els.statusCheckTabs?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-status-check-value]");
  if (!button || !els.statusFilter) return;
  els.statusFilter.value = button.dataset.statusCheckValue || "";
  updateStatusCheckButtons();
  els.statusFilter.dispatchEvent(new Event("change", { bubbles: true }));
});

els.invoiceStatsDetailBtn?.addEventListener("click", () => {
  openInvoiceStatsDetail();
});

els.projectCategoryTable?.addEventListener("click", (event) => {
  const statusButton = event.target.closest("[data-project-status]");
  if (!statusButton) return;
  event.preventDefault();
  setProjectStatusHighlight(Number(statusButton.dataset.statusIndex));
});

els.projectCategoryTable?.addEventListener("change", (event) => {
  const checkbox = event.target.closest("input[data-chart-category]");
  if (!checkbox) return;
  const category = checkbox.dataset.chartCategory || "";
  const selected = new Set(state.projectChartCategories || []);
  if (!category) {
    selected.clear();
  } else if (checkbox.checked) {
    selected.add(category);
  } else {
    selected.delete(category);
  }
  state.projectChartCategories = Array.from(selected);
  renderProjectCategoryDashboard(state.meta?.stats || {});
});

els.statusStats.addEventListener("click", (event) => {
  runSafely(async () => {
    const contractOwnerButton = event.target.closest("[data-contract-owner-card]");
    if (contractOwnerButton) {
      state.contractType = "";
      state.contractOwner = state.contractOwner === contractOwnerButton.dataset.contractOwnerCard ? "" : contractOwnerButton.dataset.contractOwnerCard;
      await refresh();
      return;
    }
    const unitButton = event.target.closest("[data-cost-unit-card]");
    if (unitButton) {
      state.costUnit = state.costUnit === unitButton.dataset.costUnitCard ? "" : unitButton.dataset.costUnitCard;
      await refresh();
      return;
    }
    const proposalUnitButton = event.target.closest("[data-proposal-unit-card]");
    if (proposalUnitButton) {
      state.proposalUnit = state.proposalUnit === proposalUnitButton.dataset.proposalUnitCard ? "" : proposalUnitButton.dataset.proposalUnitCard;
      await refresh();
      return;
    }
    const invoiceStatusButton = event.target.closest("[data-invoice-status-card]");
    if (invoiceStatusButton) {
      state.invoiceStatus = state.invoiceStatus === invoiceStatusButton.dataset.invoiceStatusCard ? "" : invoiceStatusButton.dataset.invoiceStatusCard;
      els.statusFilter.value = state.invoiceStatus;
      updateStatusCheckButtons();
      await refresh();
      return;
    }
    const statusButton = event.target.closest("[data-status-card]");
    if (!statusButton) return;
    state.status = state.status === statusButton.dataset.statusCard ? "" : statusButton.dataset.statusCard;
    els.statusFilter.value = state.status;
    updateStatusCheckButtons();
    await refresh();
  });
});

els.searchInput.addEventListener(
  "input",
  debounce(() => {
    runSafely(async () => {
      state.query = els.searchInput.value.trim();
      await refresh();
    });
  }),
);

els.unitFilter?.addEventListener("change", () => {
  runSafely(async () => {
    await applyUnitFilter(els.unitFilter.value || "");
  });
});

els.statusFilter.addEventListener("change", () => {
  runSafely(async () => {
    if (state.module === "invoice") {
      state.invoiceStatus = els.statusFilter.value || "";
    } else if (state.module === "project") {
      state.status = els.statusFilter.value || "";
    } else {
      state.status = "";
    }
    updateStatusCheckButtons();
    await refresh();
  });
});

if (els.categoryTabs && els.unitFilter) {
  new MutationObserver(syncUnitFilterFromCategoryTabs).observe(els.categoryTabs, { childList: true });
  syncUnitFilterFromCategoryTabs();
}

window.addEventListener("resize", () => {
  requestAnimationFrame(updateSideNavIndicator);
});

let syncingHorizontalScroll = false;
els.tableScroll.addEventListener("scroll", () => {
  if (syncingHorizontalScroll) return;
  syncingHorizontalScroll = true;
  els.tableHeaderScroll.scrollLeft = els.tableScroll.scrollLeft;
  els.bottomScroll.scrollLeft = els.tableScroll.scrollLeft;
  syncingHorizontalScroll = false;
});

els.bottomScroll.addEventListener("scroll", () => {
  if (syncingHorizontalScroll) return;
  syncingHorizontalScroll = true;
  els.tableHeaderScroll.scrollLeft = els.bottomScroll.scrollLeft;
  els.tableScroll.scrollLeft = els.bottomScroll.scrollLeft;
  syncingHorizontalScroll = false;
});

els.tableHeaderTable.addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-batch-select-all]");
  if (!checkbox) return;
  const rows = currentRows();
  if (checkbox.checked) {
    rows.forEach((item) => state.batchDeleteIds.add(String(item.id)));
  } else {
    state.batchDeleteIds.clear();
  }
  renderTable();
});

document.addEventListener("click", (event) => {
  const pickerButton = event.target.closest("[data-open-contract-picker]");
  if (!pickerButton) return;
  const form = pickerButton.closest("form");
  runSafely(() => openContractPicker(form));
});

window.addEventListener("resize", syncHorizontalScrollbar);
window.addEventListener("resize", updateStickyOffsets);
window.addEventListener("resize", () => projectStatusChart?.resize());

els.projectRows.addEventListener("click", (event) => {
  runSafely(async () => {
    if (state.batchDeleteMode) {
      const checkbox = event.target.closest("[data-batch-id]");
      const row = event.target.closest("tr[data-contract-id], tr[data-id], tr[data-proposal-id], tr[data-cost-id], tr[data-invoice-id]");
      if (!row) return;
      toggleBatchRow(row, checkbox ? checkbox.checked : null);
      return;
    }

    const contractRow = event.target.closest("tr[data-contract-id]");
    if (contractRow) {
      const item = state.contracts.find((entry) => String(entry.id) === contractRow.dataset.contractId);
      if (!item) return;
      const openButton = event.target.closest("[data-contract-open]");
      const contractEditButton = event.target.closest("[data-contract-edit]");
      if (openButton) {
        event.stopPropagation();
        await openContractAttachment(item);
        return;
      }
      if (contractEditButton) {
        event.stopPropagation();
        openContractEditor(item);
        return;
      }
      openContractEditor(item, { readOnly: true });
      return;
    }

    const costOpenButton = event.target.closest("[data-cost-open]");
    const costViewButton = event.target.closest("[data-cost-view]");
    const costEditButton = event.target.closest("[data-cost-edit]");
    const costRow = event.target.closest("tr[data-cost-id]");
    if (costRow) {
      const item = state.costItems.find((entry) => String(entry.id) === costRow.dataset.costId);
      if (costOpenButton) {
        event.stopPropagation();
        await openCostAttachment(item);
        return;
      }
      if (costViewButton) {
        event.stopPropagation();
        openCostEditor(item, { readOnly: true });
        return;
      }
      if (costEditButton) {
        event.stopPropagation();
        openCostEditor(item);
        return;
      }
      openCostEditor(item, { readOnly: true });
      return;
    }

    const proposalOpenButton = event.target.closest("[data-proposal-open]");
    const proposalViewButton = event.target.closest("[data-proposal-view]");
    const proposalEditButton = event.target.closest("[data-proposal-edit]");
    const proposalRow = event.target.closest("tr[data-proposal-id]");
    if (proposalRow) {
      const item = state.proposalItems.find((entry) => String(entry.id) === proposalRow.dataset.proposalId);
      if (!item) return;
      if (proposalOpenButton) {
        event.stopPropagation();
        await openProposalAttachment(item);
        return;
      }
      if (proposalViewButton) {
        event.stopPropagation();
        openProposalEditor(item, { readOnly: true });
        return;
      }
      if (proposalEditButton) {
        event.stopPropagation();
        openProposalEditor(item);
        return;
      }
      openProposalEditor(item, { readOnly: true });
      return;
    }

    const invoiceRow = event.target.closest("tr[data-invoice-id]");
    if (invoiceRow) {
      const item = state.invoiceItems.find((entry) => String(entry.id) === invoiceRow.dataset.invoiceId);
      if (!item) return;
      const invoiceEditButton = event.target.closest("[data-invoice-edit]");
      if (invoiceEditButton) {
        event.stopPropagation();
        openInvoiceEditor(item);
        return;
      }
      const invoiceFlowButton = event.target.closest("[data-invoice-flow]");
      if (invoiceFlowButton) {
        event.stopPropagation();
        openInvoiceFlow(item);
        return;
      }
      openInvoiceEditor(item, { readOnly: true });
      return;
    }

    const openButton = event.target.closest("[data-open]");
    const editButton = event.target.closest("[data-edit]");
    const projectFlowButton = event.target.closest("[data-project-flow]");
    const row = event.target.closest("tr[data-id]");
    if (!row) return;
    const project = state.projects.find((item) => String(item.id) === row.dataset.id);
    if (openButton) {
      event.stopPropagation();
      await openProjectFolder(project);
      return;
    }
    if (editButton) {
      event.stopPropagation();
      openEditor(project);
      return;
    }
    if (projectFlowButton) {
      event.stopPropagation();
      openProjectFlow(project);
      return;
    }
    openEditor(project, { readOnly: true });
  });
});

els.newBtn.addEventListener("click", () => {
  if (state.module === "contract") {
    openContractEditor({ contract_type: state.contractType || "", owner_unit: state.contractOwner || "" });
    return;
  }
  if (state.module === "cost") {
    openCostEditor({ source_sheet: state.costSource || "成本台账", main_unit: state.costUnit || "" });
    return;
  }
  if (state.module === "proposal") {
    openProposalEditor({ source_sheet: "立项台账", main_unit: state.proposalUnit || "" });
    return;
  }
  if (state.module === "invoice") {
    openInvoiceEditor({ source_sheet: "开票台账", owner_unit: state.invoiceOwner || "" });
    return;
  }
  openEditor({ category: state.category || "城区电气" });
});
els.closeContractDialogBtn?.addEventListener("click", () => els.contractDialog.close());
els.closeDialogBtn.addEventListener("click", () => els.dialog.close());
els.closeCostDialogBtn.addEventListener("click", () => els.costDialog.close());
els.closeInvoiceDialogBtn?.addEventListener("click", () => els.invoiceDialog.close());
els.contractPickerBackBtn?.addEventListener("click", closeContractPicker);
els.contractPickerBackTopBtn?.addEventListener("click", closeContractPicker);
els.contractPickerConfirmBtn?.addEventListener("click", confirmContractPicker);
els.contractPickerSearch?.addEventListener("input", () => {
  state.contractPickerSelected = undefined;
  renderContractPickerResults();
});
els.contractPickerResults?.addEventListener("click", (event) => {
  const clearButton = event.target.closest("[data-contract-picker-clear]");
  if (clearButton) {
    state.contractPickerSelected = null;
    renderContractPickerResults();
    return;
  }
  const itemButton = event.target.closest("[data-contract-picker-index]");
  if (!itemButton) return;
  const matches = els.contractPickerResults?._matches || [];
  state.contractPickerSelected = matches[Number(itemButton.dataset.contractPickerIndex)];
  renderContractPickerResults();
});
els.closeViewBtn.addEventListener("click", () => els.viewDialog.close());
els.viewEditBtn.addEventListener("click", () => {
  if (state.viewingContractId) {
    const item = state.contracts.find((entry) => entry.id === state.viewingContractId);
    els.viewDialog.close();
    openContractEditor(item);
    return;
  }
  if (state.viewingCostId) {
    const item = state.costItems.find((entry) => entry.id === state.viewingCostId);
    els.viewDialog.close();
    openCostEditor(item);
    return;
  }
  const project = state.projects.find((item) => item.id === state.editingId);
  els.viewDialog.close();
  openEditor(project);
});
els.viewOpenFolderBtn.addEventListener("click", () => {
  runSafely(() => {
    if (state.viewingContractId) {
      const item = state.contracts.find((entry) => entry.id === state.viewingContractId);
      return openContractAttachment(item);
    }
    if (state.viewingCostId) {
      const item = state.costItems.find((entry) => entry.id === state.viewingCostId);
      return openCostAttachment(item);
    }
    const project = state.projects.find((item) => item.id === state.editingId);
    return openProjectFolder(project);
  });
});
els.deleteBtn.addEventListener("click", () => runSafely(deleteCurrent));
els.copyPathBtn.addEventListener("click", () => runSafely(copyCurrentPath));
els.openFolderBtn.addEventListener("click", () => runSafely(async () => {
  const folderPath = els.form.elements.folder_path.value.trim();
  if (!folderPath) {
    toast("请先填写或选择文件夹路径");
    return;
  }
  await openProjectFolder(currentProjectFromForm());
}));
els.contractOpenFolderBtn?.addEventListener("click", () => runSafely(async () => {
  const folderPath = els.contractForm.elements.folder_path.value.trim();
  if (!folderPath) {
    toast("请先填写或选择合同附件路径");
    return;
  }
  await openContractAttachment(currentContractFromForm());
}));
els.costOpenAttachmentBtn.addEventListener("click", () => runSafely(async () => {
  const attachmentPath = els.costForm.elements.attachment_path.value.trim();
  if (!attachmentPath) {
    toast("请先填写或选择附件路径");
    return;
  }
  if (state.module === "proposal" || state.viewingProposalId) {
    await openProposalAttachment(currentCostFromForm());
    return;
  }
  await openCostAttachment(currentCostFromForm());
}));
els.selectFolderPathBtn?.addEventListener("click", () => runSafely(selectProjectFolderPath));
els.selectContractFolderBtn?.addEventListener("click", () => runSafely(selectContractFolderPath));
els.selectAttachmentPathBtn?.addEventListener("click", () => runSafely(selectCostAttachmentPath));
els.contractForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  runSafely(saveContract);
});
els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  runSafely(saveProject);
});
els.costForm.addEventListener("submit", (event) => {
  event.preventDefault();
  runSafely(saveCostItem);
});
els.invoiceForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  runSafely(saveInvoiceItem);
});
els.invoiceForm?.elements?.project_name?.addEventListener(
  "input",
  debounce(() => runSafely(autofillInvoiceProject), 450),
);
els.invoiceForm?.elements?.project_name?.addEventListener("blur", () => runSafely(autofillInvoiceProject));
els.form?.elements?.contract_name?.addEventListener("change", () => runSafely(() => applyContractToForm(els.form, "project")));
els.costForm?.elements?.contract_name?.addEventListener("change", () => runSafely(() => applyContractToForm(els.costForm, "cost")));
els.invoiceForm?.elements?.contract_name?.addEventListener("change", () => runSafely(() => applyContractToForm(els.invoiceForm, "invoice")));
els.form?.elements?.contract_search?.addEventListener("change", () => runSafely(() => applyContractToForm(els.form, "project", "search")));
els.costForm?.elements?.contract_search?.addEventListener("change", () => runSafely(() => applyContractToForm(els.costForm, "cost", "search")));
els.invoiceForm?.elements?.contract_search?.addEventListener("change", () => runSafely(() => applyContractToForm(els.invoiceForm, "invoice", "search")));

document.addEventListener("focusin", (event) => {
  const input = contractSearchInputFromEvent(event);
  if (!input) return;
  runSafely(() => showContractSearchPreview(input));
});
document.addEventListener("input", (event) => {
  const input = contractSearchInputFromEvent(event);
  if (!input) return;
  runSafely(() => showContractSearchPreview(input));
});
document.addEventListener("keydown", (event) => {
  const input = contractSearchInputFromEvent(event);
  if (!input) return;
  if (event.key === "Escape") {
    hideContractSearchPreview();
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    if (els.contractSearchPreview?._matches?.length) {
      chooseContractSearchOption(0);
    } else {
      const form = activeContractFormFromInput(input);
      const mode = activeContractMode(form);
      if (form && mode) runSafely(() => applyContractToForm(form, mode, "search"));
    }
  }
});
els.contractSearchPreview?.addEventListener("mousedown", (event) => {
  const option = event.target.closest("[data-contract-option-index]");
  if (!option) return;
  event.preventDefault();
  chooseContractSearchOption(Number(option.dataset.contractOptionIndex));
});
document.addEventListener("mousedown", (event) => {
  const target = event.target;
  if (target?.closest?.("#contractSearchPreview") || target?.matches?.('input[name="contract_search"]')) return;
  hideContractSearchPreview();
});
window.addEventListener("resize", hideContractSearchPreview);
window.addEventListener("scroll", hideContractSearchPreview, true);

els.importBtn.addEventListener("click", () => runSafely(createImportTemplate));
els.importFileBtn.addEventListener("click", () => {
  els.importFileInput.click();
});
els.importFileInput.addEventListener("change", () => {
  const file = els.importFileInput.files[0];
  els.importFileInput.value = "";
  runSafely(() => importExcelFile(file));
});
els.exportBtn.addEventListener("click", () => runSafely(exportExcelFile));

setModule("project", false);
attachKpiActions();
attachCostTextareaSync();
updateStickyOffsets();
refresh().catch((error) => toast(error.message));
