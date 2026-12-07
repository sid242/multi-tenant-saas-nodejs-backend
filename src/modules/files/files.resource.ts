import { files } from '@/db/schema/content/files';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

const fileTableResource = definePolicyResource({
  table: files,
  resource: 'files',
  displayName: 'Files and folders',
  description: 'Workspace file ownership, folder and organization scopes',
  actions: ['read', 'create', 'update', 'delete', 'share', '*'],
  attributes: [
    'id',
    'tenantId',
    'ownerMemberId',
    'folderId',
    'departmentId',
    'shiftId',
    'visibility',
    'createdAt',
  ],
});

// The file policy projection aliases ownerMemberId to createdByMemberId.
export const fileResource = {
  ...fileTableResource,
  attributes: [
    ...fileTableResource.attributes.map((attribute) =>
      attribute.name === 'visibility' ? { ...attribute, targetTypes: ['File'] } : attribute,
    ),
    {
      name: 'targetType',
      path: 'resource.targetType',
      type: 'string' as const,
      values: ['File', 'FileFolder'],
      description: 'Select File in an all group before using file-only fields',
    },
    {
      name: 'createdByMemberId',
      path: 'resource.createdByMemberId',
      type: 'string' as const,
      description: 'Member who owns the file',
    },
  ],
};
