import type { DomainModuleDefinition } from '@/modules/access/rbac/modules.types';

export const filesModuleDefinition: DomainModuleDefinition = {
  key: 'files',
  name: 'File Storage & Media',
  description: 'S3 direct presigned uploads, media asset storage, and download links',
  icon: 'folder',
  sortOrder: 10,
  permissions: [
    {
      key: 'files:create',
      name: 'Create Files',
      action: 'create',
      description: 'Upload files and create folders',
    },
    {
      key: 'files:update',
      name: 'Update Files',
      action: 'update',
      description: 'Edit, move, restore and scan files',
    },
    {
      key: 'files:share',
      name: 'Share Files',
      action: 'share',
      description: 'Create and revoke public file links',
    },
    {
      key: 'files:read',
      name: 'View & Download Files',
      action: 'read',
      description: 'Access organization files',
    },
    {
      key: 'files:write',
      name: 'Upload & Create Files',
      action: 'create',
      description: 'Upload new files to S3',
    },
    {
      key: 'files:delete',
      name: 'Delete Files',
      action: 'delete',
      description: 'Delete organization files',
    },
  ],
};
