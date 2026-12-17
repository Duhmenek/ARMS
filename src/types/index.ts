export type UserRole = 'management' | 'custodian' | 'encoder' | 'admin';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status?: 'active' | 'approved' | 'inactive' | 'pending';
  roleTitle: string;
  avatar?: string;
  department?: string;
}

export interface ActiveUserPresence {
  userId: string;
  name: string;
  email: string;
  role: string;
  onlineAt: string;
}

export type TransactionType =
  | 'Inbound'
  | 'Outbound'
  | 'Scrap Management'
  | 'Inventory Count'
  | 'Dispatch of local resupply'
  | 'Receiving of IFT deliveries'
  | 'Receiving of local deliveries'
  | 'Dispatch of scraps'
  | 'Daily cycle count'
  | 'Other';

export type RecordStatus = 'Available' | 'Borrowed' | 'Pending' | 'Posted';

export type RetentionStatus = 'Active' | 'Semi-Active' | 'Near Expiry' | 'Disposal Due';

export interface LineItem {
  id: string;
  batchCode: string;
  prodDate: string; // DD/MM/YY
  expDate: string;  // DD/MM/YY
  quantity: string;
  blockSide?: 'left' | 'right';
  rowNumber?: number;
  sap?: string;
  plCoi?: string;
}

export interface FileRecord {
  id: string;
  armsRef: string;
  transactionType: TransactionType;
  materialDoc: string;
  deliveryPo: string;
  grDate: string;
  materialNumber: string;
  materialDescription?: string;
  vendorSiteNumber: string;
  vamNumber: string;
  freightOrder: string;
  numPackages: number;
  operator?: string;
  encoder: string;
  checker: string;
  plateNumber: string;
  location: {
    id: string;
    zone: string;
    shelf: string;
    folder: string;
    code: string;
    trackType?: 'Inbound' | 'Outbound';
  };
  retentionDate: string;
  retentionStatus: RetentionStatus;
  remarks: string;
  lineItems: LineItem[];
  status: RecordStatus;
  archiveStatus?: string;
  /** Lifecycle status from the record_status enum (pending_posting → pending_archive → archived ⇄ borrowed). */
  recordStatus?: 'pending_posting' | 'pending_archive' | 'archived' | 'borrowed';
  statusUpdatedAt?: string;
  statusUpdatedBy?: string;
  archiveYear?: number;
  archiveMonth?: number;
  archiveWeek?: number;
  fileSequence?: number;
  monthBinStatus?: 'Open' | 'Archived';
  physicalStatus?: 'Stored' | 'Borrowed';
  physicalStaffName?: string;
  physicalBorrowedAt?: string;
  physicalReturnedAt?: string;
  physicalBorrowNotes?: string;
  borrowInfo?: {
    borrowerName: string;
    familyName: string;
    givenName: string;
    designation: string;
    purpose: string;
    requestDate: string;
    approvedDate?: string;
    transactionSeries: string;
    approvedBy?: string;
  };
  createdAt: string;
  updatedAt: string;
  custodian: string;
  assignedCustodian?: string;
  archivedLogEntry?: LogEntry;
}

export interface BorrowRequest {
  id: string;
  transactionSeries: string;
  armsRef: string;
  fileId: string;
  familyName: string;
  givenName: string;
  designation: string;
  purpose: string;
  requestDate: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Returned';
  approvedBy?: string;
  approvedDate?: string;
  notes?: string;
}

export interface NotificationItem {
  id: string;
  title: string; // "Pending Approval" or "Request Approved" or "Request Rejected"
  message: string;
  transactionSeries: string;
  armsRef: string;
  status: 'Pending' | 'Approved' | 'Rejected' | 'System';
  isRead: boolean;
  isStarred: boolean;
  createdAt: string;
  borrowRequestId?: string;
  borrowerName?: string;
  designation?: string;
  purpose?: string;
}

export interface DailyLogCount {
  id: string;
  date: string; // DD/MM/YYYY
  inbound: number;
  outbound: number;
  scrap: number;
  inventory: number;
  rhTemp: number;
  rackInspections: number;
  mhePreOps: number;
  submittedBy: string;
  submittedAt: string;
}

/** Outbound Activity Report check cell values: Y/N lists and OK/NOT-OK lists. */
export type CheckYN = 'Y' | 'N' | '';
export type CheckOK = 'OK' | 'NOT OK' | '';

/** One row of the Activity Report line-items table (ALI-LFS-OPS-25-008 REV 00). Default is 25 rows; grows for populated records. */
export interface LogEntryLineItem {
  materialNumber: string;   // MATERIAL #
  description: string;      // MATERIAL DESCRIPTION
  batch: string;            // BATCH
  qty: string;              // QTY (numeric)
  uom: string;              // UoM
  palletBag: string;        // PALLET/BAG #
  sled: string;             // SLED
  sscc: string;             // SSCC #
  loc: string;              // LOC
  pckr: string;             // PCKR
  chkr: string;             // CHKR
  stockCondition: string;   // STOCK CONDITION
  remarks: string;          // REMARKS
}

/** Y/N + OK/NOT-OK checklist grids of the Activity Report, keyed by row index. */
export interface OutboundChecklists {
  vanBefore: Record<string, CheckYN>;   // VAN/TRUCK CHECKLIST BEFORE LOADING (6 items)
  palletTruck: Record<string, CheckYN>; // PALLET TRUCK PRE OPERATIONAL CHECKLIST (2 items)
  material: Record<string, CheckOK>;    // MATERIAL CHECKLIST (LOADING/PUT AWAY) (9 items)
  vanAfter: Record<string, CheckYN>;    // VAN/TRUCK CHECKLIST AFTER LOADING (1 item)
}

export interface LogEntry {
  id: string;
  uniqueCode: string;
  locationId?: string;
  transactionType: TransactionType;
  materialNumber: string;
  materialDescription: string;
  date: string;
  po: string;
  drInvNumber: string;
  proNumber: string;
  vamNumber: string;
  plateNumber: string;
  operator?: string;
  // Inbound ATR form fields (ALI-LFS-OPS-25-003 REV 03) - persisted in batch_details JSON meta
  plant?: string;                 // PLANT (form control bar cell)
  vendorSiteNo?: string;          // VENDOR SITE No. (Section 1)
  vamChecking?: 'YES' | 'NO' | '';// VAM CHECKING (Section 1 single-select)
  trucking?: string;              // Trucking (Section 1)
  testWeight?: string;            // TEST WEIGHT signatory box
  materialDoc?: string;           // MATERIAL DOC signatory box
  deliveryBy?: string;            // DELIVERY BY (Trucker's Representative)
  postedBy?: string;              // POSTED BY
  materialCondition: 'OK' | 'NOT OK' | '' | null;
  truckCvCondition: 'OK' | 'NOT OK' | '' | null;
  noInfestation: 'OK' | 'NOT OK' | '' | null;
  truckCvOdor: 'OK' | 'NOT OK' | '' | null;
  truckCvSeal: 'OK' | 'NOT OK' | '' | null;
  gateIn: string | null;
  unloadingStart: string | null;
  unloadingEnd: string | null;
  dwellMinutes: number | null;
  batchDetails: { left: LogEntryBatchRow[]; right: LogEntryBatchRow[] };
  breakdown: { left: LogEntryBreakdown; right: LogEntryBreakdown };
  remarks: string;
  status: 'Pre-Print' | 'Posted' | 'Archived';
  /** Lifecycle status from the record_status enum (pending_posting → pending_archive → archived ⇄ borrowed). */
  recordStatus?: 'pending_posting' | 'pending_archive' | 'archived' | 'borrowed';
  statusUpdatedAt?: string;
  statusUpdatedBy?: string;
  createdBy: string;
  createdAt: string;
  // Outbound-specific fields (ADSIA Activity Report ALI-LFS-OPS-25-008 REV 00)
  destination?: string;           // DESTINATION
  shippingLine?: string;          // SHIPPING LINE
  trucker?: string;               // TRUCKER
  vanPlateNumber?: string;        // VAN/PLATE NUMBER
  cyLocation?: string;            // CY LOCATION
  vanType?: string;               // TYPE - free text (WV 45'/40'/10W, CV 45'/40'/20')
  sealNumber?: string;            // SEAL NUMBER
  foNumber?: string;              // FO NUMBER
  activityType?: 'STRIPPING/UNLOADING' | 'PUTAWAY' | 'ISSUANCE' | 'DISPATCH';  // Activity radio group
  cargoType?: string;             // CARGO TYPE dropdown
  preparedBy?: string;            // PREPARED BY
  checkedBy?: string;             // CHECKED BY
  approvedBy?: string;            // APPROVED BY
  verifiedBy?: string;            // VERIFIED BY
  receivedBy?: string;            // RECEIVED BY
  // Checklist fields
  vanTruckBefore?: 'OK' | 'NOT OK' | '';
  vanTruckAfter?: 'OK' | 'NOT OK' | '';
  materialConditionCheck?: 'OK' | 'NOT OK' | '';
  palletTruckCondition?: 'OK' | 'NOT OK' | '';
  // Corrective action/remarks
  correctiveAction?: string;
  // Bottom checklist fields (ALI-LFS-OPS-25-008 REV 00)
  loadingTimeS?: string;            // LOADING TIME S (Start)
  loadingTimeF?: string;            // LOADING TIME F (Finish)
  truckerRep?: string;              // TRUCKER'S REPRESENTATIVE
  truckerRepDate?: string;          // TRUCKER'S REPRESENTATIVE Date
  truckerRepTime?: string;          // TRUCKER'S REPRESENTATIVE Time
  // Signatory fields
  pickedBy?: string;                // PICKED BY
  countedCheckedBy?: string;        // COUNTED / CHECKED BY
  loadedBy?: string;                // LOADED BY
  validatedBy?: string;             // VALIDATED BY
  // Activity Report line items + checklists (persisted in batch_details.meta.outbound)
  lineItems?: LogEntryLineItem[];
  outboundChecklists?: OutboundChecklists;
  // Legacy fields (keeping for backward compatibility)
  outboundTo?: string;
  driver?: string;
  helper?: string;
  siNumber?: string;
  outboundNumber?: string;
  typeOfMovement?: string;
  startingTime?: string;
  timeFinished?: string;
  itemRows?: any[];
}

export interface LogEntryBatchRow {
  batchCode: string;
  mfgDate: string;
  sap: string;
  plCoi: string;
  sledExp: string;
}

export interface LogEntryBreakdownBox {
  bagsPerPallet: string;
  palletsUsed: string;
  qtyPerBag: string;
  breakdownQty: string;
}

export interface LogEntryBreakdown {
  bagsPerPallet: string;
  palletsUsed: string;
  weightPerBag: string;
  totalQuantity: string;
  // ATR 4-box layout: 2 boxes per side. Synthesized from the legacy single-box
  // fields (bagsPerPallet/palletsUsed/weightPerBag/totalQuantity) when absent.
  boxes: LogEntryBreakdownBox[];
  totalQty: string;
}

export interface StorageLocationOption {
  id: string;
  zone: string;
  shelf: string;
  folder: string;
  max_capacity: number;
  year?: number;
  month?: number;
  monthCount: number;
  monthStatus: 'Open' | 'Archived';
  available: boolean;
  weekCounts?: Record<number, number>;
  track_type?: 'Inbound' | 'Outbound';
  maxFilesPerWeek?: number;
  maxFilesPerMonth?: number;
  startWeek?: number;
  endWeek?: number;
  maxFilesPerYear?: number;
  occupied?: number;
}

export interface LogEntryCompletionInput {
  locationId: string;
  archiveYear?: number;
  archiveMonth?: number;
  archiveWeek?: number;
  // Inbound fields
  date?: string;
  vamNumber?: string;
  materialNumber?: string;
  materialDescription?: string;
  drInvNumber?: string;
  proNumber?: string;
  plateNumber?: string;
  operator?: string;
  po?: string;
  // Inbound ATR form fields (ALI-LFS-OPS-25-003 REV 03)
  plant?: string;                 // PLANT (form control bar cell)
  vendorSiteNo?: string;          // VENDOR SITE No. (Section 1)
  vamChecking?: 'YES' | 'NO' | '';// VAM CHECKING (Section 1 single-select)
  trucking?: string;              // Trucking (Section 1)
  testWeight?: string;            // TEST WEIGHT signatory box
  materialDoc?: string;           // MATERIAL DOC signatory box
  deliveryBy?: string;            // DELIVERY BY (Trucker's Representative)
  postedBy?: string;              // POSTED BY
  materialCondition: 'OK' | 'NOT OK' | '';
  truckCvCondition: 'OK' | 'NOT OK' | '';
  noInfestation: 'OK' | 'NOT OK' | '';
  truckCvOdor: 'OK' | 'NOT OK' | '';
  truckCvSeal: 'OK' | 'NOT OK' | '';
  gateIn: string;
  unloadingStart: string;
  unloadingEnd: string;
  dwellMinutes?: number;
  batchDetails: { left: LogEntryBatchRow[]; right: LogEntryBatchRow[] };
  breakdown: { left: LogEntryBreakdown; right: LogEntryBreakdown };
  remarks: string;
  checkedBy?: string;
  verifiedBy?: string;
  receivedBy?: string;
  approvedBy?: string;
  // Outbound fields (ADSIA Activity Report ALI-LFS-OPS-25-008 REV 00)
  destination?: string;           // DESTINATION
  shippingLine?: string;          // SHIPPING LINE
  trucker?: string;               // TRUCKER
  vanPlateNumber?: string;        // VAN/PLATE NUMBER
  cyLocation?: string;            // CY LOCATION
  vanType?: string;               // TYPE - free text (WV 45'/40'/10W, CV 45'/40'/20')
  sealNumber?: string;            // SEAL NUMBER
  foNumber?: string;              // FO NUMBER
  activityType?: 'STRIPPING/UNLOADING' | 'PUTAWAY' | 'ISSUANCE' | 'DISPATCH';  // Activity radio
  cargoType?: string;             // CARGO TYPE dropdown
  preparedBy?: string;            // PREPARED BY
  // Checklist fields
  vanTruckBefore?: 'OK' | 'NOT OK' | '';
  vanTruckAfter?: 'OK' | 'NOT OK' | '';
  materialConditionCheck?: 'OK' | 'NOT OK' | '';
  palletTruckCondition?: 'OK' | 'NOT OK' | '';
  // Corrective action/remarks
  correctiveAction?: string;
  // Bottom checklist fields (ALI-LFS-OPS-25-008 REV 00)
  loadingTimeS?: string;            // LOADING TIME S (Start)
  loadingTimeF?: string;            // LOADING TIME F (Finish)
  truckerRep?: string;              // TRUCKER'S REPRESENTATIVE
  truckerRepDate?: string;          // TRUCKER'S REPRESENTATIVE Date
  truckerRepTime?: string;          // TRUCKER'S REPRESENTATIVE Time
  // Signatory fields
  pickedBy?: string;                // PICKED BY
  countedCheckedBy?: string;        // COUNTED / CHECKED BY
  loadedBy?: string;                // LOADED BY
  validatedBy?: string;             // VALIDATED BY
  // Activity Report line items + checklists (persisted in batch_details.meta.outbound)
  lineItems?: LogEntryLineItem[];
  outboundChecklists?: OutboundChecklists;
  // Legacy fields (keeping for backward compatibility)
  outboundTo?: string;
  driver?: string;
  helper?: string;
  siNumber?: string;
  outboundNumber?: string;
  typeOfMovement?: string;
  startingTime?: string;
  timeFinished?: string;
}

export type LogEntryCreateInput = Pick<LogEntry,
  'transactionType' | 'materialNumber' | 'materialDescription' | 'date' | 'po' |
  'drInvNumber' | 'proNumber' | 'vamNumber' | 'plateNumber' | 'operator' | 'locationId' |
  'plant' | 'vendorSiteNo' | 'vamChecking' | 'trucking'
>;

export interface ActivityItem {
  id: string;
  type: 'upload' | 'borrow' | 'approval' | 'return' | 'log_count' | 'log_entry' | 'reject' | 'login' | 'logout';
  title: string;
  description: string;
  armsRef?: string;
  user: string;
  timestamp: string;
  statusBadge?: string;
}

export type ReportType = 'borrow' | 'retention' | 'compliance' | 'documents' | 'storage';
