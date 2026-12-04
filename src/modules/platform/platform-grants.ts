import { AppError } from '@/lib/errors';

import * as platformRepo from './platform.repository';

/**
 * Asserts platform permissions grantable.
 * @param actorStaffId - Input parameter.
 * @param permissionKeys - Input parameter.
 */
export async function assertPlatformPermissionsGrantable(
  actorStaffId: string,
  permissionKeys: string[],
): Promise<void> {
  const actor = await platformRepo.findStaffById(actorStaffId);
  if (!actor || actor.status !== 'ACTIVE')
    throw AppError.unauthorized('Active staff account required');
  if (actor.roleKey === 'SUPER_ADMIN') return;
  const held = await platformRepo.getEffectiveStaffPermissionKeys(actor.id, actor.roleId);
  if (!held.includes('*') && permissionKeys.some((permission) => !held.includes(permission))) {
    throw AppError.forbidden('You cannot grant permissions you do not hold');
  }
}

/**
 * Asserts platform role grantable.
 * @param actorStaffId - Input parameter.
 * @param roleId - Input parameter.
 */
export async function assertPlatformRoleGrantable(
  actorStaffId: string,
  roleId: string,
): Promise<void> {
  const role = await platformRepo.findRoleById(roleId);
  if (!role || !role.isActive)
    throw AppError.badRequest('Assigned platform role is invalid or inactive');
  const actor = await platformRepo.findStaffById(actorStaffId);
  if (role.key === 'SUPER_ADMIN' && actor?.roleKey !== 'SUPER_ADMIN')
    throw AppError.forbidden('Only Super Admins can assign the SUPER_ADMIN role');
  await assertPlatformPermissionsGrantable(
    actorStaffId,
    await platformRepo.getRolePermissionKeys(roleId),
  );
}
