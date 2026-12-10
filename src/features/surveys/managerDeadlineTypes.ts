export type ManagerAssignmentStatus =
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'CHECKED_OUT'
  | 'REASSIGNED'
  | 'CANCELLED'

export type ManagerOrderAssignmentActionView = {
  assignmentId: string
  surveyOrderId: string
  orderVersion: number
  orderStatus: string
  systemManagerProfileId: string
  assignmentStatus: string
  managerAvailability: string
  acceptedAt: string | null
  rejectedAt: string | null
  checkedOutAt: string | null
  updatedAt: string
  isReplay: boolean
}

export type ManagerFlightDeadlinePolicyItem = {
  id: string
  versionNumber: number
  predecessorVersionId: string | null
  defaultDeadlineDays: number
  minAllowedDeadlineDays: number
  maxAllowedDeadlineDays: number
  allowPerOrderOverride: boolean
  timeZoneId: string
  effectiveFrom: string
  effectiveTo: string | null
  createdBy: string
  createdAt: string
  reasonCode: string
  evidenceReference: string | null
}

export type PublishManagerFlightDeadlinePolicyBody = {
  defaultDeadlineDays: number
  minAllowedDeadlineDays: number
  maxAllowedDeadlineDays: number
  allowPerOrderOverride: boolean
  timeZoneId: string
  expectedLatestVersion: number | null
  reasonCode: string
  evidenceReference: string | null
}

export type ManagerDeadlineOverrunKind = 'EXTENSION_REQUEST' | 'OVERRUN_EXPLANATION'
export type ManagerDeadlineOverrunReviewStatus = 'PENDING_ADMIN_REVIEW' | 'APPROVED' | 'REJECTED'
export type ManagerDeadlineOverrunReasonCode =
  | 'WEATHER_ADVERSE'
  | 'CUSTOMER_RESCHEDULE'
  | 'EQUIPMENT_INCIDENT'
  | 'AIRSPACE_RESTRICTION'
  | 'SITE_ACCESS_BLOCKED'
  | 'OTHER_VERIFIED'

export type DeadlineEvidenceUploadResult = {
  evidenceReference: string
  contentType: string
  sizeBytes: number
}

export type SubmitManagerDeadlineOverrunBody = {
  kind: ManagerDeadlineOverrunKind
  reasonCode: ManagerDeadlineOverrunReasonCode
  reasonDescription: string
  evidenceReference: string
  evidenceSummary: string
  requestedExtensionDays: number | null
  operationId: string
}

export type DecideManagerDeadlineOverrunBody = {
  approved: boolean
  reviewNote: string
  approvedExtensionDays: number | null
}

export type ManagerDeadlineOverrunView = {
  id: string
  assignmentId: string
  surveyOrderId: string
  systemManagerProfileId: string
  kind: ManagerDeadlineOverrunKind
  reasonCode: string
  reasonDescription: string
  evidenceReference: string
  evidenceSummary: string
  overdueDurationMinutes: number
  deadlineAtSubmissionUtc: string
  requestedExtensionDays: number | null
  operationId: string
  submittedBy: string
  submittedAt: string
  reviewStatus: ManagerDeadlineOverrunReviewStatus
  reviewedBy: string | null
  reviewedAt: string | null
  reviewNote: string | null
  approvedExtensionDays: number | null
  newFlightDeadlineAt: string | null
  isReplay?: boolean
}

export type ManagerScheduledFlightSlot = {
  appointmentId: string
  orderId: string
  orderNumber: string
  purpose: string
  status: string
  startAt: string
  endAt: string
}

export type ManagerActiveAssignmentScheduleItem = {
  assignmentId: string
  orderId: string
  orderNumber: string
  tenantName: string
  farmName: string
  serviceCode: string
  orderStatus: string
  assignmentStatus: ManagerAssignmentStatus
  assignedAt: string
  acceptedAt: string | null
  flightDeadlineDays: number | null
  initialFlightDeadlineAt: string | null
  currentFlightDeadlineAt: string | null
  deadlineLocalDate: string | null
  deadlineTimeZoneId: string | null
  daysRemaining: number | null
  overdueDurationMinutes: number
  isOverdue: boolean
  pendingOverrunRequestCount: number
  approvedOverrunCount: number
  canCheckout: boolean
  checkoutBlockReason: string | null
  nextAppointmentStartAt: string | null
  nextAppointmentEndAt: string | null
  nextAppointmentStatus: string | null
}

export type ManagerAvailabilityBoardItem = {
  managerProfileId: string
  userId: string
  fullName: string
  email: string
  phoneNumber: string | null
  profileStatus: string
  availability: string
  canBeAssignedNewOrder: boolean
  assignmentBlockReason: string | null
  activeAssignment: ManagerActiveAssignmentScheduleItem | null
  upcomingAppointments: ManagerScheduledFlightSlot[]
}

export type ManagerHistoricalAssignmentItem = {
  assignmentId: string
  orderId: string
  orderNumber: string
  farmName: string
  status: ManagerAssignmentStatus
  assignedAt: string
  acceptedAt: string | null
  checkedOutAt: string | null
  releasedAt: string | null
  currentFlightDeadlineAt: string | null
  wasOverdue: boolean
}

export type ManagerScheduleDetail = {
  summary: ManagerAvailabilityBoardItem
  activeAssignmentOverruns: ManagerDeadlineOverrunView[]
  recentCompletedAssignments: ManagerHistoricalAssignmentItem[]
}

export type MyManagerScheduleView = {
  managerProfileId: string
  profileStatus: string
  availability: string
  activeAssignment: ManagerActiveAssignmentScheduleItem | null
  upcomingAppointments: ManagerScheduledFlightSlot[]
  activeAssignmentOverruns: ManagerDeadlineOverrunView[]
  recentCompletedAssignments: ManagerHistoricalAssignmentItem[]
}

export type ManagerAvailabilityBoardFilters = {
  availability?: string
  onlyAssignable?: boolean
  hasOverdueDeadline?: boolean
  search?: string
}

export type AssignOrderManagerBody = {
  expectedOrderVersion: number
  operationId: string
  managerProfileId: string
  reason: string
  flightDeadlineDays: number | null
}

export type V3OrderManagerChangeView = {
  orderId: string
  orderVersion: number
  managerProfileId: string
  operationId: string
  changedAt: string
  flightDeadlineAt?: string | null
  flightDeadlineDays?: number | null
}
