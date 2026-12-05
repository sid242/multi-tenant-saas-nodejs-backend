import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import * as service from '@/modules/platform/support-access/support-approvals.service';

export const requestApproval = asyncHandler(async (req, res) => {
  if (!req.staff) throw AppError.unauthorized();
  AppResponse.created(
    await service.requestSupportApproval(
      req.staff.id,
      String(req.params.id),
      service.requestSupportApprovalDto.parse(req.body),
      String(req.id),
    ),
    'Support approval requested',
  ).send(res);
});
export const listStaffApprovals = asyncHandler(async (req, res) => {
  if (!req.staff) throw AppError.unauthorized();
  AppResponse.ok(await service.listStaffSupportApprovals(req.staff.id)).send(res);
});
export const approveAsStaff = asyncHandler(async (req, res) => {
  if (!req.staff) throw AppError.unauthorized();
  AppResponse.ok(
    await service.approveSupportAccess(
      String(req.params.approvalId),
      { staffId: req.staff.id },
      String(req.id),
    ),
    'Support access approved',
  ).send(res);
});
export const listTenantApprovals = asyncHandler(async (req, res) => {
  if (!req.user || !req.tenant || req.isSupportSession) throw AppError.forbidden();
  AppResponse.ok(await service.listTenantSupportApprovals(req.tenant.id, req.user.id)).send(res);
});
export const approveAsTenant = asyncHandler(async (req, res) => {
  if (!req.user || !req.tenant || req.isSupportSession) throw AppError.forbidden();
  AppResponse.ok(
    await service.approveSupportAccess(
      String(req.params.approvalId),
      { tenantId: req.tenant.id, userId: req.user.id },
      String(req.id),
    ),
    'Support access approved',
  ).send(res);
});
