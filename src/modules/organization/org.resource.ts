import { departments } from '@/db/schema/org/structures';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

// Department columns back the shared fields; code is retained for existing department policies.
const departmentResource = definePolicyResource({
  table: departments,
  resource: 'org',
  displayName: 'Organization Structure',
  description: 'Departments, shifts, reporting hierarchy, and member scopes',
  actions: ['read', 'create', 'update', 'delete', '*'],
  // code applies to departments only; keep it for existing policy compatibility.
  attributes: ['id', 'tenantId', 'name', 'code'],
});

export const orgResource = {
  ...departmentResource,
  attributes: [
    ...departmentResource.attributes.map((attribute) =>
      attribute.name === 'code' ? { ...attribute, targetTypes: ['Department'] } : attribute,
    ),
    {
      name: 'targetType',
      path: 'resource.targetType',
      type: 'string' as const,
      values: ['Department', 'Shift', 'Workspace'],
      description: 'Select Department in an all group before using department-only fields',
    },
  ],
};
