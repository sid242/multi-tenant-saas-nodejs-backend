import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

import { POLICY_RESOURCES } from '@/modules/access/pbac/registry/pbac.registry';

/** A newly advertised action must have an engine/middleware call in domain code. */
test('every declared policy action has a domain enforcement call', () => {
  const configFile = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
  const config = ts.parseJsonConfigFileContent(configFile.config, ts.sys, process.cwd());
  const program = ts.createProgram(config.fileNames, config.options);
  const checker = program.getTypeChecker();
  const enforced = new Map<string, Set<string>>();
  const literals = (node: ts.Node | undefined): string[] => {
    if (!node) return [];
    const type = checker.getTypeAtLocation(node);
    const values = type.isUnion() ? type.types : [type];
    return values
      .filter((value): value is ts.StringLiteralType => value.isStringLiteral())
      .map((value) => value.value);
  };
  const record = (resource: string[], actions: string[]) => {
    if (resource.length !== 1 || !resource[0]) return;
    const set = enforced.get(resource[0]) ?? new Set<string>();
    for (const action of actions) set.add(action);
    enforced.set(resource[0], set);
  };
  for (const source of program.getSourceFiles()) {
    const filename = source.fileName.replaceAll('\\', '/');
    if (
      !filename.includes('/src/modules/') ||
      (filename.includes('/access/pbac/') && !filename.includes('/access/pbac/admin/')) ||
      !/\.(routes|guard|policy|service|repository)\.ts$/.test(filename)
    )
      continue;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const name = ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name.text
          : node.expression.getText(source);
        if (['requirePolicy', 'requireResourcePolicy'].includes(name)) {
          const input = node.arguments[0];
          if (input && ts.isObjectLiteralExpression(input)) {
            const property = (key: string) =>
              input.properties.find(
                (item) =>
                  (ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)) &&
                  item.name.getText(source) === key,
              );
            const resource = property('resource');
            const action = property('action');
            const value = (property: ts.ObjectLiteralElementLike | undefined) =>
              property && ts.isPropertyAssignment(property)
                ? property.initializer
                : property && ts.isShorthandPropertyAssignment(property)
                  ? property.name
                  : undefined;
            record(literals(value(resource)), literals(value(action)));
          }
        }
        if (
          [
            'evaluateAccess',
            'compileQueryScope',
            'resourceActionFlag',
            'enforceRelatedResourceAction',
          ].includes(name)
        ) {
          const offset = ['evaluateAccess', 'compileQueryScope'].includes(name)
            ? 2
            : name === 'resourceActionFlag'
              ? 1
              : 0;
          let actions = literals(node.arguments[offset + 1]);
          // Unannotated string-array map parameters widen to string; inspect their literal source array.
          if (actions.length === 0) {
            let ancestor: ts.Node | undefined = node.parent;
            while (ancestor && !ts.isSourceFile(ancestor)) {
              if (
                ts.isCallExpression(ancestor) &&
                ts.isPropertyAccessExpression(ancestor.expression) &&
                ancestor.expression.name.text === 'map' &&
                ts.isArrayLiteralExpression(ancestor.expression.expression)
              ) {
                actions = ancestor.expression.expression.elements.flatMap(literals);
                break;
              }
              ancestor = ancestor.parent;
            }
          }
          record(literals(node.arguments[offset]), actions);
        }
        if (name === 'resourcePolicyWhere') record(literals(node.arguments[1]), ['read']);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  const missing = POLICY_RESOURCES.flatMap((resource) =>
    resource.actions
      .filter((action) => action !== '*' && !enforced.get(resource.resource)?.has(action))
      .map((action) => `${resource.resource}:${action}`),
  );
  assert.deepEqual(
    missing,
    [],
    `Unenforced advertised actions: ${missing.join(', ')} (root ${path.basename(process.cwd())})`,
  );
});
