/**
 * Deployment environment integrity checks for mc-flow.
 * Filesystem and hashing helpers are kept separate from database access so the
 * validation rules can be unit-tested with temporary directories.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export function computeSha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function readJson(filePath, label, checks, errors) {
  try {
    const value = JSON.parse(readFileSync(filePath, 'utf8'));
    checks.push({ name: label, pass: true, detail: 'valid JSON' });
    return value;
  } catch (error) {
    checks.push({ name: label, pass: false, detail: String(error?.message || error) });
    errors.push(`${label}: ${String(error?.message || error)}`);
    return null;
  }
}

function exists(path) {
  try { statSync(path); return true; } catch { return false; }
}

function packageNames(expectedPackages) {
  return (expectedPackages ?? []).map((item) => typeof item === 'string' ? item : item?.name).filter(Boolean);
}

function safePackagePath(name) {
  if (typeof name !== 'string' || !name || name.startsWith('/') || name.split('/').some((part) => part === '..')) {
    throw new TypeError(`Invalid package name: ${String(name)}`);
  }
  return name;
}

function collectFile(files, root, filePath) {
  const absolute = resolve(filePath);
  const existsOnDisk = exists(absolute);
  let sha256 = null;
  if (existsOnDisk) {
    try { sha256 = computeSha256(absolute); } catch { /* surfaced by the relevant check */ }
  }
  files.push({ path: relative(root, absolute).replace(/\\/g, '/'), sha256, exists: existsOnDisk });
}

export function validateEnvironment({ deploymentDir, extensionsDir, expectedPackages = [] }) {
  const root = resolve(deploymentDir);
  const extRoot = resolve(extensionsDir);
  const checks = [];
  const errors = [];
  const files = [];
  const change_id = randomUUID();

  const configPath = join(root, 'config.json');
  const config = readJson(configPath, 'config.json', checks, errors);
  collectFile(files, root, configPath);

  const extensionManifestPath = join(extRoot, 'package.json');
  const extensionManifest = readJson(extensionManifestPath, 'extensions/package.json', checks, errors);
  collectFile(files, root, extensionManifestPath);

  const registered = new Set();
  if (extensionManifest && typeof extensionManifest === 'object' && !Array.isArray(extensionManifest)) {
    const candidates = [
      ...(Array.isArray(extensionManifest.extensions) ? extensionManifest.extensions : []),
      ...(Array.isArray(extensionManifest.packages) ? extensionManifest.packages : []),
      ...Object.keys(extensionManifest.dependencies ?? {}),
      ...Object.keys(extensionManifest.devDependencies ?? {}),
    ];
    for (const item of candidates) registered.add(typeof item === 'string' ? item : item?.name);
  }

  const expected = packageNames(expectedPackages);
  const missingRegistrations = expected.filter((name) => !registered.has(name));
  checks.push({
    name: 'extensions registration',
    pass: missingRegistrations.length === 0,
    detail: missingRegistrations.length ? `not registered: ${missingRegistrations.join(', ')}` : `registered ${expected.length} expected package(s)`,
  });
  if (missingRegistrations.length) errors.push(`extensions/package.json missing registrations: ${missingRegistrations.join(', ')}`);

  const nodeModulesDir = join(extRoot, 'node_modules');
  const nodeModulesExists = exists(nodeModulesDir) && (() => {
    try { return statSync(nodeModulesDir).isDirectory(); } catch { return false; }
  })();
  checks.push({ name: 'node_modules', pass: nodeModulesExists, detail: nodeModulesExists ? 'directory exists' : 'node_modules directory is missing' });
  if (!nodeModulesExists) errors.push('extensions/node_modules directory is missing');

  for (const packageName of expected) {
    let packagePath;
    try { packagePath = join(nodeModulesDir, safePackagePath(packageName), 'package.json'); }
    catch (error) {
      checks.push({ name: `package ${packageName}`, pass: false, detail: String(error.message || error) });
      errors.push(String(error.message || error));
      continue;
    }
    const pkg = readJson(packagePath, `package ${packageName}/package.json`, checks, errors);
    collectFile(files, root, packagePath);
    const cortico = pkg?.cortico;
    const consistent = !!pkg && pkg.name === packageName
      && pkg.type === 'module'
      && !!cortico && typeof cortico === 'object' && !Array.isArray(cortico)
      && cortico.kind === 'world' && Number.isInteger(cortico.api);
    checks.push({
      name: `manifest ${packageName}`,
      pass: consistent,
      detail: consistent ? 'package name, ESM type and cortico manifest agree' : 'expected matching name, type=module and cortico world manifest',
    });
    if (!consistent) errors.push(`manifest inconsistency in ${packageName}/package.json`);
  }

  const ok = errors.length === 0 && checks.every((check) => check.pass);
  return { ok, change_id, files, checks, errors };
}

function normalizeFiles(files = []) {
  return files.map((file) => ({
    path: String(file.path),
    sha256: file.sha256 ?? null,
    exists: Boolean(file.exists),
  })).sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Load the most recent successful env verification event and compare its
 * recorded file fingerprints with the current deployment. Pass the McFlowDb
 * instance and the same directories used by validateEnvironment.
 */
export function loadLastVerified({ db, deploymentDir, extensionsDir } = {}) {
  if (!db || typeof db.lastVerifiedEnvChange !== 'function') {
    throw new TypeError('loadLastVerified requires a McFlowDb instance');
  }
  const event = db.lastVerifiedEnvChange();
  if (!event) return { ok: false, change_id: null, drift: [{ type: 'no_verified_baseline' }] };

  const detail = event.detail ?? {};
  const baseline = detail.validation ?? detail;
  const previousFiles = normalizeFiles(baseline.files);
  const current = validateEnvironment({
    deploymentDir,
    extensionsDir,
    expectedPackages: baseline.expectedPackages ?? [],
  });
  const currentByPath = new Map(normalizeFiles(current.files).map((file) => [file.path, file]));
  const drift = [];
  for (const before of previousFiles) {
    const after = currentByPath.get(before.path);
    if (!after) drift.push({ path: before.path, type: 'untracked_in_current_scan' });
    else if (before.exists !== after.exists || before.sha256 !== after.sha256) {
      drift.push({ path: before.path, type: !after.exists ? 'missing' : !before.exists ? 'created' : 'changed', before: before.sha256, after: after.sha256 });
    }
  }
  for (const after of currentByPath.values()) {
    if (!previousFiles.some((before) => before.path === after.path)) drift.push({ path: after.path, type: 'new' });
  }
  return { ok: current.ok && drift.length === 0, change_id: event.change_id ?? null, drift, checks: current.checks, errors: current.errors };
}
