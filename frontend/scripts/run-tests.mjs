import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(frontendRoot, '..');
const normalize = (path) => path.split(sep).join('/').replace(/^\.\//, '');
const repoPath = (path) => normalize(relative(repoRoot, path));

export function testFiles(suite = 'all') {
  const files = readdirSync(resolve(frontendRoot, 'tests'))
    .filter((name) => name.endsWith('.test.js'))
    .filter((name) => suite === 'all' || (suite === 'battle') === name.startsWith('battle-'))
    .map((name) => resolve(frontendRoot, 'tests', name));
  if (!files.length) throw new Error(`No tests found for suite: ${suite}`);
  return files;
}

function git(args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

// The commit the change is measured against: the CI diff base, or the merge base with origin/main locally.
export function diffBase(env = process.env, runGit = git) {
  const base = env.TEST_BASE_SHA || env.CI_MERGE_REQUEST_DIFF_BASE_SHA;
  try {
    return base || runGit(['merge-base', 'HEAD', 'origin/main'])[0] || null;
  } catch {
    return null;
  }
}

export function changedFiles(env = process.env, runGit = git) {
  const changed = new Set();
  try {
    const diffBaseSha = diffBase(env, (args) => runGit(args));
    if (!diffBaseSha) return null;
    for (const path of runGit(['diff', '--name-only', '--diff-filter=ACMRT', `${diffBaseSha}..HEAD`])) changed.add(normalize(path));
  } catch {
    return null; // shallow checkout or missing base: fail safe by running the whole requested suite
  }
  if (!env.CI) {
    for (const path of runGit(['diff', '--name-only', '--diff-filter=ACMRT'])) changed.add(normalize(path));
    for (const path of runGit(['ls-files', '--others', '--exclude-standard'])) changed.add(normalize(path));
  }
  return [...changed];
}

function resolveLocal(from, specifier) {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(from), specifier);
  for (const path of [base, `${base}.js`, `${base}.mjs`, `${base}.json`, resolve(base, 'index.js')]) {
    if (existsSync(path)) return path;
  }
  return null;
}

// A quoted path right after `from`, `import` or `import(` is a module import; anything else (readFileSync, new URL,
// a list of paths) reads the file as data.
const IMPORT_BEFORE = /(?:\bfrom|\bimport)\s*\(?\s*$/;

// Node runs the tests without a CSS loader, so `import './x.css'` can never execute under `node --test`: a stylesheet
// reached only through an import statement cannot change a test result. Stylesheets a test reads as text still count.
const importOnlyAsset = (path, viaImport) => viaImport && /\.css$/i.test(path);

// Direct edges of one file: [{ path, viaImport }]. Cached per selection.
function dependencyEdges(path, dependencyCache) {
  if (!dependencyCache.has(path)) {
    const edges = [];
    dependencyCache.set(path, edges);
    if (existsSync(path) && ['.js', '.mjs'].includes(extname(path))) {
      const source = readFileSync(path, 'utf8');
      const quotedRelative = /["'](\.\.?\/[^"']+)["']/g;
      for (const match of source.matchAll(quotedRelative)) {
        const dependency = resolveLocal(path, match[1]);
        if (!dependency) continue;
        const viaImport = IMPORT_BEFORE.test(source.slice(Math.max(0, match.index - 40), match.index));
        if (importOnlyAsset(dependency, viaImport)) continue;
        edges.push({ path: dependency, viaImport });
      }
    }
  }
  return dependencyCache.get(path);
}

export function localDependencies(entry, seen = new Set(), dependencyCache = new Map()) {
  const path = resolve(entry);
  if (seen.has(path)) return seen;
  if (!existsSync(path)) return seen;
  seen.add(path);
  for (const { path: dependency } of dependencyEdges(path, dependencyCache)) localDependencies(dependency, seen, dependencyCache);
  return seen;
}

// Files a test (or anything it reaches) reads as data rather than importing.
function dataReads(closure, dependencyCache) {
  const read = new Set();
  for (const file of closure) {
    for (const { path, viaImport } of dependencyEdges(file, dependencyCache)) if (!viaImport) read.add(path);
  }
  return read;
}

// Changes that can affect every test or the build itself select the whole requested suite:
// dependencies, the Vite build entry/config, and this selector.
export function isGlobalInput(path) {
  return ['frontend/package.json', 'frontend/package-lock.json', 'frontend/index.html', 'frontend/scripts/run-tests.mjs'].includes(path)
    || /^frontend\/vite\.config\.[cm]?[jt]s$/.test(path);
}

// Paths a test reads through assembled paths the import scan cannot follow, declared as
//   // @covers shared/racing-tracks/      (a trailing "/" covers everything below that folder)
//   // @covers frontend/src/ .js .jsx     (only files with these extensions below that folder)
export function declaredCoverage(test) {
  const source = readFileSync(test, 'utf8');
  return [...source.matchAll(/^\s*\/\/\s*@covers\s+(\S+)((?:[ \t]+\.[A-Za-z0-9]+)*)[ \t]*$/gm)].flatMap((match) => {
    const path = normalize(match[1]);
    const extensions = match[2].trim().split(/\s+/).filter(Boolean);
    return extensions.length && path.endsWith('/') ? extensions.map((extension) => `${path}**/*${extension}`) : [path];
  });
}

function covers(cover, path) {
  if (cover.includes('**/*')) {
    const [folder, extension] = cover.split('**/*');
    return path.startsWith(folder) && path.endsWith(extension);
  }
  return cover.endsWith('/') ? path.startsWith(cover) : path === cover;
}

// ---------------------------------------------------------------------------------------------------------------
// Name-level refinement (2026-11-09).
// The import graph alone selected ~210 of 710 test files whenever an MR added a locale key or an API endpoint,
// because almost every module imports i18n.js and api/v1.js. A changed JS file is refined only when the base → head
// difference is proven to be confined to names:
//   - properties added, removed or changed in a static object literal (`{...}` or `Object.freeze({...})`, no spread,
//     no computed keys) held by a top-level declaration or the default export, and the object never escapes its
//     module except through member access (`obj.key`, `obj[key]`);
//   - top-level function declarations, or `const`/`let` declarations with side-effect-free initializers, added,
//     removed or changed.
// Imports, re-exports, side-effect statements, unparseable code or anything else → no refinement (whole graph).
// A test the graph reaches is then kept when anything in its closure can observe a changed name:
//   - it reads the changed file as data (non-import reference, @covers, a quoted folder);
//   - it imports the module as a namespace, dynamically or through a re-export, or lets a changed object escape
//     (passed, spread, enumerated, aliased) instead of only member access;
//   - a file in it can produce the name: the exact word anywhere (identifier, string, comment, data file), a
//     template literal or `+` / `.join` chain whose static parts match it, or a string literal that is a prefix or
//     suffix of it (case and punctuation ignored, 3+ characters) — this covers keys built at runtime.
// Locale catalogs (frontend/src/i18n/locales/*.js) are consumed by i18n/catalog.js as `LOCALES[x].messages` and
// looked up by key in i18n.js; that shape is re-verified on every run (localeGuard), and every file that names
// `LOCALES` or `auditCatalogs` (catalog enumeration) is an observer.

const JS_SOURCE = /\.(?:m?js|jsx|cjs)$/;
const LOCALE_FILE = /^frontend\/src\/i18n\/locales\/[^/]+\.js$/;
const I18N_CATALOG = 'frontend/src/i18n/catalog.js';
const I18N_RUNTIME = 'frontend/src/i18n.js';
const AST_SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'range', 'comments', 'tokens']);

let parserModule;
function babelParser() {
  if (parserModule === undefined) {
    try {
      parserModule = createRequire(resolve(frontendRoot, 'package.json'))('@babel/parser');
    } catch {
      parserModule = null; // no node_modules: no refinement, the import graph decides
    }
  }
  return parserModule;
}

export function parseModule(code) {
  const parser = babelParser();
  if (!parser) return null;
  try {
    return parser.parse(code, { sourceType: 'module', plugins: ['jsx'] });
  } catch {
    return null;
  }
}

function walk(node, visit, ancestors = []) {
  if (!node || typeof node.type !== 'string') return;
  visit(node, ancestors);
  ancestors.push(node);
  for (const key of Object.keys(node)) {
    if (AST_SKIP.has(key)) continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) if (child && typeof child.type === 'string') walk(child, visit, ancestors);
    } else if (value && typeof value.type === 'string') walk(value, visit, ancestors);
  }
  ancestors.pop();
}

const sourceText = (code, node) => code.slice(node.start, node.end);
const isMember = (node) => node?.type === 'MemberExpression' || node?.type === 'OptionalMemberExpression';

function frozenObject(node) {
  if (node?.type === 'ObjectExpression') return node;
  if (node?.type === 'CallExpression' && isMember(node.callee) && !node.callee.computed
    && node.callee.object.type === 'Identifier' && node.callee.object.name === 'Object'
    && node.callee.property.name === 'freeze' && node.arguments.length === 1
    && node.arguments[0].type === 'ObjectExpression') return node.arguments[0];
  return null;
}

function propertyKey(property) {
  if ((property.type !== 'ObjectProperty' && property.type !== 'ObjectMethod') || property.computed) return null;
  if (property.key.type === 'Identifier') return property.key.name;
  if (property.key.type === 'StringLiteral') return property.key.value;
  if (property.key.type === 'NumericLiteral') return String(property.key.value);
  return null;
}

// Evaluating these at module load runs no code of other modules and has no side effects.
function isPure(node) {
  if (!node) return true;
  switch (node.type) {
    case 'ArrowFunctionExpression': case 'FunctionExpression': case 'StringLiteral': case 'NumericLiteral':
    case 'BooleanLiteral': case 'NullLiteral': case 'BigIntLiteral': case 'RegExpLiteral':
      return true;
    case 'TemplateLiteral': return node.expressions.length === 0;
    case 'UnaryExpression': return ['-', '+', '!'].includes(node.operator) && isPure(node.argument);
    case 'ArrayExpression': return node.elements.every((element) => element && element.type !== 'SpreadElement' && isPure(element));
    case 'ObjectExpression':
      return node.properties.every((property) => property.type === 'ObjectMethod'
        || (property.type === 'ObjectProperty' && !property.computed && isPure(property.value)));
    case 'CallExpression': return frozenObject(node) !== null && isPure(node.arguments[0]);
    default: return false;
  }
}

// Top-level declarations by name; everything else must stay byte-identical (`fixed`).
function topLevel(ast, code) {
  const entries = new Map();
  const fixed = [];
  const exportAliases = new Map(); // local name → exported names (export { a as b })
  const add = (name, entry) => {
    if (entries.has(name)) return false;
    entries.set(name, entry);
    return true;
  };
  for (const statement of ast.program.body) {
    let declaration = statement;
    let exported = null;
    if (statement.type === 'ExportNamedDeclaration' && statement.declaration) {
      declaration = statement.declaration;
      exported = 'named';
    } else if (statement.type === 'ExportDefaultDeclaration') {
      const value = statement.declaration;
      if (value.type === 'FunctionDeclaration' && value.id) {
        declaration = value;
        exported = 'default';
      } else {
        if (!add('default', { kind: 'value', statement, value, exported: 'default', text: sourceText(code, statement) })) return null;
        continue;
      }
    } else if (statement.type === 'ExportNamedDeclaration' && !statement.source) {
      for (const specifier of statement.specifiers) {
        const local = specifier.local?.name;
        const name = specifier.exported?.name ?? specifier.exported?.value;
        if (local && name) exportAliases.set(local, [...(exportAliases.get(local) || []), name]);
      }
    }
    if (declaration.type === 'FunctionDeclaration' && declaration.id) {
      if (!add(declaration.id.name, { kind: 'function', statement, exported, text: sourceText(code, statement) })) return null;
      continue;
    }
    if (declaration.type === 'VariableDeclaration' && declaration.declarations.length === 1
      && declaration.declarations[0].id.type === 'Identifier') {
      const [declarator] = declaration.declarations;
      if (!add(declarator.id.name, {
        kind: 'value', statement, value: declarator.init, exported, declKind: declaration.kind, text: sourceText(code, statement),
      })) return null;
      continue;
    }
    fixed.push(sourceText(code, statement));
  }
  return { entries, fixed, exportAliases };
}

// Property-level difference of two object-holding declarations, or null when anything else differs.
function propertyChange(before, after, baseCode, headCode) {
  if (before.kind !== 'value' || after.kind !== 'value' || before.exported !== after.exported || before.declKind !== after.declKind) return null;
  const oldObject = frozenObject(before.value);
  const newObject = frozenObject(after.value);
  if (!oldObject || !newObject) return null;
  const shell = (code, entry, object) => code.slice(entry.statement.start, object.start) + code.slice(object.end, entry.statement.end);
  if (shell(baseCode, before, oldObject) !== shell(headCode, after, newObject)) return null;
  const properties = (object, code) => {
    const map = new Map();
    for (const property of object.properties) {
      const key = propertyKey(property);
      if (key === null || map.has(key)) return null;
      map.set(key, { text: sourceText(code, property), node: property });
    }
    return map;
  };
  const oldProperties = properties(oldObject, baseCode);
  const newProperties = properties(newObject, headCode);
  if (!oldProperties || !newProperties) return null;
  const keys = new Set();
  const spans = [];
  for (const key of new Set([...oldProperties.keys(), ...newProperties.keys()])) {
    if (oldProperties.get(key)?.text === newProperties.get(key)?.text) continue;
    keys.add(key);
    const node = newProperties.get(key)?.node;
    if (node) spans.push([node.start, node.end]);
  }
  return { keys, spans };
}

// References to `name` that are not just a property name or a binding site, with their ancestors.
function references(ast, name, skip = () => false) {
  const found = [];
  walk(ast.program, (node, ancestors) => {
    if ((node.type !== 'Identifier' && node.type !== 'JSXIdentifier') || node.name !== name) return;
    const parent = ancestors.at(-1);
    if (skip(node, parent)) return;
    if (isMember(parent) && parent.property === node && !parent.computed) return;
    if ((parent?.type === 'ObjectProperty' || parent?.type === 'ObjectMethod' || parent?.type === 'ClassMethod'
      || parent?.type === 'ClassProperty') && parent.key === node && !parent.computed && !parent.shorthand) return;
    if (['ImportSpecifier', 'ImportDefaultSpecifier', 'ImportNamespaceSpecifier'].includes(parent?.type)) return;
    found.push({ node, ancestors: [...ancestors] });
  });
  return found;
}

// Only `name.key`, `name?.key`, `name[expr]`: the object never leaves the expression, so only named lookups see it.
const memberOnly = (refs) => refs.every(({ node, ancestors }) => {
  const parent = ancestors.at(-1);
  return isMember(parent) && parent.object === node;
});

export function describeChange(path, baseCode, headCode) {
  const base = parseModule(baseCode);
  const head = parseModule(headCode);
  if (!base || !head) return null;
  const before = topLevel(base, baseCode);
  const after = topLevel(head, headCode);
  if (!before || !after) return null;
  if (before.fixed.join('\n\u0000') !== after.fixed.join('\n\u0000')) return null;
  const owners = new Map(); // object holder → changed property keys
  const moduleNames = new Set(); // changed top-level declarations
  const spans = [];
  for (const name of new Set([...before.entries.keys(), ...after.entries.keys()])) {
    const old = before.entries.get(name);
    const now = after.entries.get(name);
    if (old && now && old.text === now.text) continue;
    if (old && now) {
      const properties = propertyChange(old, now, baseCode, headCode);
      if (properties) {
        owners.set(name, properties.keys);
        spans.push(...properties.spans);
        continue;
      }
      const sameShape = old.kind === now.kind && old.exported === now.exported && old.declKind === now.declKind;
      if (sameShape && name !== 'default' && (old.kind === 'function' || (isPure(old.value) && isPure(now.value)))) {
        moduleNames.add(name);
        spans.push([now.statement.start, now.statement.end]);
        continue;
      }
      return null;
    }
    const entry = now || old;
    if (name === 'default' || !(entry.kind === 'function' || isPure(entry.value))) return null;
    moduleNames.add(name);
    if (now) spans.push([now.statement.start, now.statement.end]);
  }
  // An object holder must not escape its own module except through member access or its export.
  for (const owner of owners.keys()) {
    if (owner === 'default') continue;
    // `export { owner as x }` is not an escape: importers of x are checked like importers of owner.
    const refs = references(head, owner, (node, parent) => (parent?.type === 'VariableDeclarator' && parent.id === node)
      || (parent?.type === 'ExportSpecifier' && (parent.local === node || parent.exported === node)));
    if (!memberOnly(refs)) return null;
  }
  const exportNames = (name) => {
    const entry = after.entries.get(name) || before.entries.get(name);
    const names = new Set(after.exportAliases.get(name) || []);
    if (name === 'default' || entry?.exported === 'default') names.add('default');
    else if (entry?.exported === 'named') names.add(name);
    return names;
  };
  const tokens = new Set([...moduleNames, ...[...owners.values()].flatMap((keys) => [...keys])]);
  for (const name of moduleNames) for (const alias of exportNames(name)) if (alias !== 'default') tokens.add(alias);
  return {
    path,
    owners: new Map([...owners].map(([name, keys]) => [name, { keys, exports: exportNames(name) }])),
    moduleNames: new Map([...moduleNames].map((name) => [name, exportNames(name)])),
    tokens,
    spans,
  };
}

// i18n/catalog.js and i18n.js must still consume the catalogs only as described above.
export function localeGuard(readSource = (path) => readFileSync(resolve(repoRoot, path), 'utf8')) {
  let catalogCode;
  let runtimeCode;
  try {
    catalogCode = readSource(I18N_CATALOG);
    runtimeCode = readSource(I18N_RUNTIME);
  } catch {
    return false;
  }
  const catalog = parseModule(catalogCode);
  const runtime = parseModule(runtimeCode);
  if (!catalog || !runtime) return false;
  const localeImports = catalog.program.body.filter((statement) => statement.type === 'ImportDeclaration'
    && /\/locales\/[^/]+\.js$/.test(statement.source.value));
  const aliases = localeImports.flatMap((statement) => statement.specifiers.map((specifier) => [specifier.type, specifier.local.name]));
  if (!aliases.length || aliases.some(([type]) => type !== 'ImportDefaultSpecifier')) return false;
  // catalog.js: each catalog only as `messages: <catalog>`; `messages` otherwise only inside auditCatalogs.
  for (const [, alias] of aliases) {
    const refs = references(catalog, alias);
    if (!refs.every(({ node, ancestors }) => {
      const parent = ancestors.at(-1);
      return parent?.type === 'ObjectProperty' && parent.value === node && propertyKey(parent) === 'messages';
    })) return false;
  }
  const audit = catalog.program.body.map((statement) => statement.declaration || statement)
    .find((declaration) => declaration.type === 'FunctionDeclaration' && declaration.id?.name === 'auditCatalogs');
  let ok = true;
  walk(catalog.program, (node, ancestors) => {
    if (node.type !== 'Identifier' || node.name !== 'messages') return;
    if (audit && node.start >= audit.start && node.end <= audit.end) return;
    const parent = ancestors.at(-1);
    if (parent?.type === 'ObjectProperty' && parent.key === node && aliases.some(([, alias]) => parent.value?.name === alias)) return;
    ok = false;
  });
  if (!ok) return false;
  // i18n.js: `.messages` only as `X.messages[key]` or `Object.hasOwn(X.messages, key)`.
  walk(runtime.program, (node, ancestors) => {
    if (!isMember(node) || node.computed || node.property.name !== 'messages') return;
    const parent = ancestors.at(-1);
    if (isMember(parent) && parent.object === node && parent.computed) return;
    if (parent?.type === 'CallExpression' && parent.arguments[0] === node && sourceText(runtimeCode, parent.callee) === 'Object.hasOwn') return;
    ok = false;
  });
  if (!ok) return false;
  return !/\bmessages\b/.test(runtimeCode.replace(/\.messages\b/g, ''));
}

const normalizedName = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const wordPattern = (token) => new RegExp(`(?<![A-Za-z0-9_$])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_$])`);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// String shapes a file can build at runtime: anchored patterns and plain literals.
export function shapesOf(ast, skipSpans = []) {
  const patterns = [];
  const literals = new Set();
  const skipped = (node) => skipSpans.some(([start, end]) => node.start >= start && node.end <= end);
  // A shape with no static text (`${a}${b}`) says nothing by itself: its pieces are strings made elsewhere, and
  // those pieces are checked where they are written (the literals below). Shapes with static text are kept whole.
  const pattern = (parts) => {
    // Like plain literals, a shape needs 2+ static characters (`w${x}` is no more a key shape than 'w').
    if (parts.some((part) => part === null) && parts.filter(Boolean).join('').length >= 2) {
      patterns.push(new RegExp(`^${parts.map((part) => (part === null ? '[\\s\\S]*' : escapeRegex(part))).join('')}$`));
    }
  };
  const plusParts = (node) => (node.type === 'BinaryExpression' && node.operator === '+'
    ? [...plusParts(node.left), ...plusParts(node.right)]
    : [node.type === 'StringLiteral' ? node.value : null]);
  walk(ast.program, (node, ancestors) => {
    if (skipped(node)) return;
    if (node.type === 'StringLiteral') literals.add(node.value);
    if (node.type === 'TemplateLiteral') {
      for (const quasi of node.quasis) literals.add(quasi.value.cooked ?? quasi.value.raw);
      if (node.expressions.length) {
        const parts = [];
        node.quasis.forEach((quasi, index) => {
          parts.push(quasi.value.cooked ?? quasi.value.raw);
          if (index < node.expressions.length) parts.push(null);
        });
        pattern(parts);
      }
    }
    if (node.type === 'BinaryExpression' && node.operator === '+') {
      const parent = ancestors.at(-1);
      if (!(parent?.type === 'BinaryExpression' && parent.operator === '+')) {
        const parts = plusParts(node);
        if (parts.some((part) => part !== null)) pattern(parts);
      }
    }
    if (node.type === 'CallExpression' && isMember(node.callee) && node.callee.property?.name === 'join'
      && node.callee.object.type === 'ArrayExpression') {
      const separator = node.arguments[0]?.type === 'StringLiteral' ? node.arguments[0].value : node.arguments.length ? null : ',';
      const parts = [];
      node.callee.object.elements.forEach((element, index) => {
        if (index) parts.push(separator);
        parts.push(element?.type === 'StringLiteral' ? element.value : null);
      });
      pattern(parts);
    }
  });
  return { patterns, literals: [...literals].map(normalizedName).filter((literal) => literal.length >= 2) };
}

// Pieces a name can be assembled from: prefixes and suffixes on camelCase / snake_case / dotted boundaries
// (questLogAbandon ← quest + Log + Abandon, questLog + Abandon, …), case and punctuation ignored.
export function nameParts(token) {
  const segments = token.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2').replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/).filter(Boolean).map((segment) => segment.toLowerCase());
  const parts = new Set();
  for (let i = 1; i <= segments.length; i += 1) {
    parts.add(segments.slice(0, i).join(''));
    parts.add(segments.slice(-i).join(''));
  }
  return parts;
}

function producesAny(shapes, tokens) {
  return [...tokens].some((token) => {
    if (shapes.patterns.some((pattern) => pattern.test(token))) return true;
    const parts = nameParts(token);
    return shapes.literals.some((literal) => parts.has(literal));
  });
}

// Per-selection caches: file text, AST and string shapes.
function createContext(options = {}) {
  return {
    dependencyCache: new Map(),
    texts: new Map(),
    asts: new Map(),
    shapes: new Map(),
    produces: new Map(),
    localeGuard: undefined,
    readHead: options.readHead || ((path) => readFileSync(resolve(repoRoot, path), 'utf8')),
    readBase: options.readBase || null,
    trace: options.trace || null,
    decisions: [],
  };
}

function fileText(context, path) {
  if (!context.texts.has(path)) {
    let text = '';
    try {
      text = statSync(path).isDirectory() ? '' : readFileSync(path, 'utf8');
    } catch { /* unreadable: no text */ }
    context.texts.set(path, text);
  }
  return context.texts.get(path);
}

function fileAst(context, path) {
  if (!context.asts.has(path)) context.asts.set(path, JS_SOURCE.test(path) ? parseModule(fileText(context, path)) : null);
  return context.asts.get(path);
}

// Can `file` produce one of the change's names at runtime?
function fileProduces(context, change, file) {
  const key = `${change.path}\u0000${file}`;
  if (context.produces.has(key)) return context.produces.get(key);
  let result;
  const own = repoPath(file) === change.path;
  const locale = LOCALE_FILE.test(change.path);
  if (locale && LOCALE_FILE.test(repoPath(file))) {
    result = false; // catalogs only define keys; reading them is covered by the catalog-consumer rule
  } else if (own) {
    // The changed module minus the changed declarations themselves.
    const ast = change.headAst;
    const shapes = shapesOf(ast, change.spans);
    let text = change.headCode;
    for (const [start, end] of [...change.spans].sort((a, b) => b[0] - a[0])) text = text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);
    result = [...change.tokens].some((token) => wordPattern(token).test(text)) || producesAny(shapes, change.tokens);
  } else {
    const text = fileText(context, file);
    if ([...change.tokens].some((token) => wordPattern(token).test(text))) result = true;
    else if (JS_SOURCE.test(file)) {
      const ast = fileAst(context, file);
      if (!ast) result = true; // cannot read its string shapes: assume it can
      else {
        if (!context.shapes.has(file)) context.shapes.set(file, shapesOf(ast));
        result = producesAny(context.shapes.get(file), change.tokens);
      }
    } else {
      const literals = [...text.matchAll(/"((?:[^"\\\n]|\\.){2,200})"|'((?:[^'\\\n]|\\.){2,200})'/g)]
        .map((match) => normalizedName(match[1] ?? match[2])).filter((literal) => literal.length >= 2);
      result = producesAny({ patterns: [], literals }, change.tokens);
    }
  }
  context.produces.set(key, result);
  return result;
}

// Does importer `file` hand the changed module, or a changed object, to code that could enumerate it?
function importerExposes(context, change, file) {
  const changedFile = resolve(repoRoot, change.path);
  const ast = fileAst(context, file);
  if (!ast) return true;
  const targetsChange = (source) => typeof source === 'string' && resolveLocal(file, source) === changedFile;
  let exposed = false;
  walk(ast.program, (node) => {
    if (exposed) return;
    if ((node.type === 'ExportAllDeclaration' || node.type === 'ExportNamedDeclaration') && targetsChange(node.source?.value)) exposed = true;
    if (node.type === 'ImportExpression' && targetsChange(node.source?.value)) exposed = true;
    if (node.type === 'CallExpression' && node.callee.type === 'Import' && targetsChange(node.arguments[0]?.value)) exposed = true;
  });
  if (exposed) return true;
  const ownerExports = new Map();
  for (const [owner, { exports }] of change.owners) for (const name of exports) ownerExports.set(name, owner);
  const moduleExports = new Set([...change.moduleNames.values()].flatMap((names) => [...names]));
  for (const statement of ast.program.body) {
    if (statement.type !== 'ImportDeclaration' || !targetsChange(statement.source.value)) continue;
    for (const specifier of statement.specifiers) {
      const local = specifier.local.name;
      if (specifier.type === 'ImportNamespaceSpecifier') {
        // ns.member is fine unless member is a changed object that then escapes; anything else could enumerate.
        for (const { node, ancestors } of references(ast, local)) {
          const parent = ancestors.at(-1);
          if (!isMember(parent) || parent.object !== node || parent.computed) return true;
          const member = parent.property.name;
          if (ownerExports.has(member)) {
            const grand = ancestors.at(-2);
            if (!isMember(grand) || grand.object !== parent) return true;
          }
          if (moduleExports.has(member)) return true; // ns.changedName is a named use the word check also sees
        }
        continue;
      }
      const imported = specifier.type === 'ImportDefaultSpecifier' ? 'default' : (specifier.imported.name ?? specifier.imported.value);
      if (ownerExports.has(imported) && !memberOnly(references(ast, local))) return true;
      if (imported === 'default' && moduleExports.has('default')) return true; // default-exported function changed
    }
  }
  return false;
}

function changeFor(context, path) {
  if (!context.readBase || !JS_SOURCE.test(path) || !path.startsWith('frontend/src/')) return null;
  let baseCode;
  let headCode;
  try {
    baseCode = context.readBase(path);
    headCode = context.readHead(path);
  } catch {
    return null;
  }
  if (typeof baseCode !== 'string' || typeof headCode !== 'string') return null;
  // A Windows checkout has CRLF on disk while `git show` gives LF: compare code, not line endings.
  baseCode = baseCode.replace(/\r\n/g, '\n');
  headCode = headCode.replace(/\r\n/g, '\n');
  const change = describeChange(path, baseCode, headCode);
  if (!change) return null;
  if (LOCALE_FILE.test(path)) {
    if (context.localeGuard === undefined) context.localeGuard = localeGuard();
    if (!context.localeGuard) return null;
  }
  change.headCode = headCode;
  change.headAst = parseModule(headCode);
  return change;
}

// Does `test` (whose import closure reaches the changed file) observe the change? Returns the reason, or null.
function observes(context, change, test, closure, reads) {
  const changedFile = resolve(repoRoot, change.path);
  if (reads.has(changedFile)) return 'reads the file as data';
  const locale = LOCALE_FILE.test(change.path);
  for (const file of closure) {
    const path = repoPath(file);
    if (file === changedFile) {
      if (fileProduces(context, change, file)) return 'the module itself uses a changed name';
      continue;
    }
    if (locale) {
      if (path === I18N_CATALOG || path === I18N_RUNTIME) {
        // Verified by localeGuard: lookups by key only; enumeration is reached through LOCALES / auditCatalogs.
        if (fileProduces(context, change, file)) return `${path} can build a changed key`;
        continue;
      }
      if (!LOCALE_FILE.test(path) && /\b(?:LOCALES|auditCatalogs)\b/.test(fileText(context, file))) return `${path} reads whole catalogs`;
    }
    if (dependencyEdges(file, context.dependencyCache).some((edge) => edge.viaImport && edge.path === changedFile)
      && importerExposes(context, change, file)) return `${path} exposes the module or a changed object`;
    if (fileProduces(context, change, file)) return `${path} can produce a changed name`;
  }
  return null;
}

export function relatedTests(changed, suite = 'all', options = {}) {
  const candidates = testFiles(suite);
  if (changed === null) return candidates;
  const paths = new Set(changed.map(normalize));
  if (!paths.size) return [];
  if ([...paths].some(isGlobalInput)) return candidates;

  const context = options.context || createContext(options);
  const { dependencyCache } = context;
  const changes = new Map([...paths].map((path) => [path, changeFor(context, path)]));
  const reachedBy = new Map([...paths].map((path) => [path, 0]));
  const selected = candidates.filter((test) => {
    if (paths.has(repoPath(test))) return true;
    const own = repoPath(test);
    const closure = localDependencies(test, new Set(), dependencyCache);
    const reached = [...closure].map((dependency) => {
      const path = repoPath(dependency);
      if (!statSync(dependency).isDirectory()) return path;
      // A quoted relative folder (a test that lists a directory) covers every file below it,
      // except folders that hold the test itself (the repository or frontend root).
      return own.startsWith(`${path}/`) || !path ? null : `${path}/`;
    }).filter(Boolean);
    const declared = declaredCoverage(test);
    const coverage = [...reached, ...declared];
    let reads;
    let keep = false;
    for (const path of paths) {
      if (!coverage.some((cover) => covers(cover, path))) continue;
      reachedBy.set(path, reachedBy.get(path) + 1);
      const change = changes.get(path);
      // Folder listings and @covers read files as data, so they always observe.
      const asData = !reached.includes(path) || declared.some((cover) => covers(cover, path));
      if (!change || asData) {
        keep = true;
        continue;
      }
      reads ??= dataReads(closure, dependencyCache);
      if (keep) continue;
      const reason = observes(context, change, test, closure, reads);
      if (reason) {
        keep = true;
        context.trace?.push({ test: repoPath(test), path, reason });
      }
    }
    return keep;
  });
  context.decisions = [...changes].filter(([, change]) => change).map(([path, change]) => ({
    path, names: [...change.tokens].slice(0, 12), reached: reachedBy.get(path),
  }));
  return selected;
}

// A frontend source change that no test imports still has to build (frontend-build job, 10번 E).
export function needsBuildOnly(changed, selected) {
  return Array.isArray(changed) && selected.length === 0 && changed.some((path) => normalize(path).startsWith('frontend/src/'));
}

// Counts executed test cases in node's JUnit report; null when the file is missing or unreadable.
export function junitTestCount(path) {
  if (!existsSync(path)) return null;
  const xml = readFileSync(path, 'utf8');
  if (!xml.includes('<testsuites')) return null;
  return (xml.match(/<testcase\b/g) || []).length;
}

// ci-report/frontend.json records what was selected, why, and what really ran (for the MR report job).
function writeReport(reportDir, report) {
  try {
    mkdirSync(reportDir, { recursive: true });
    writeFileSync(resolve(reportDir, 'frontend.json'), `${JSON.stringify(report)}\n`);
  } catch (error) {
    console.warn(`Could not write frontend test report: ${error.message}`);
  }
}

function gitShow(base, path) {
  return execFileSync('git', ['show', `${base}:${path}`], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
}

export function run(mode = 'all', suite = 'all', env = process.env, spawn = spawnSync) {
  const started = Date.now();
  const changed = mode === 'related' ? changedFiles(env) : null;
  const base = mode === 'related' && changed ? diffBase(env) : null;
  const context = createContext({ readBase: base ? (path) => gitShow(base, path) : null });
  const files = mode === 'related' ? relatedTests(changed, suite, { context }) : testFiles(suite);
  for (const { path, names, reached } of context.decisions) {
    console.log(`Name-level selection: ${path} changes ${names.join(', ') || '(no names)'}; ${reached} reaching tests checked.`);
  }
  const reportDir = env.CI_REPORT_DIR || resolve(repoRoot, 'ci-report');
  const junitPath = resolve(reportDir, 'frontend-junit.xml');
  const buildOnly = needsBuildOnly(changed, files);
  const report = (reason, executed) => writeReport(reportDir, {
    mode, suite, selected: files.length, buildOnly, reason, executed, seconds: Math.round((Date.now() - started) / 1000),
  });
  if (!files.length) {
    console.log(`No ${suite} tests are affected.`);
    if (buildOnly) console.log('Frontend source changed without a test importing it: only the frontend build checks it.');
    report(changed && changed.length ? 'no frontend test imports the changed files' : 'no changed files', 0);
    return 0;
  }
  console.log(`Running ${files.length} ${suite} test files (${mode}).`);
  const concurrency = env.TEST_CONCURRENCY || '2';
  const timeout = env.TEST_TIMEOUT_MS || '60000';
  mkdirSync(reportDir, { recursive: true });
  rmSync(junitPath, { force: true });
  const result = spawn(process.execPath, [
    '--test', `--test-concurrency=${concurrency}`, `--test-timeout=${timeout}`,
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=junit', `--test-reporter-destination=${junitPath}`,
    ...files.map(path => relative(frontendRoot, path)),
  ], {
    cwd: frontendRoot,
    env,
    stdio: 'inherit',
  });
  const status = result.status ?? 1;
  const executed = junitTestCount(junitPath);
  if (status === 0 && !executed) {
    console.error(`Selected ${files.length} ${suite} test files but ${executed === null ? 'no readable JUnit report was written' : '0 tests were executed'}.`);
    report('selected but 0 executed', executed ?? 0);
    return 1;
  }
  report(status === 0 ? `${mode} selection` : 'test run failed', executed ?? 0);
  return status;
}

const direct = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (direct) process.exitCode = run(process.argv[2] || 'all', process.argv[3] || 'all');
