/**
 * Deployment environment integrity checks for mc-flow.
 * Filesystem and hashing helpers are kept separate from database access so the
 * validation rules can be unit-tested with temporary directories.
 */
import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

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

function workspaceRoot() {
  return resolve(process.env.CORTICO_WORKSPACE || process.cwd());
}

function backupDirectory(changeId) {
  if (typeof changeId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(changeId)) {
    throw new TypeError('changeId must contain only letters, numbers, underscores, or hyphens');
  }
  return join(workspaceRoot(), 'tmp', 'env-backups', changeId);
}

function resolveOriginalPath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) throw new TypeError('file path must be a non-empty string');
  return isAbsolute(filePath) ? resolve(filePath) : resolve(workspaceRoot(), filePath);
}

function isWithin(parent, candidate) {
  const rel = relative(parent, candidate);
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel));
}

/**
 * Preserve original files before an environment change. `files` accepts
 * absolute paths or paths relative to CORTICO_WORKSPACE (default: cwd),
 * including the `{ path, exists }` entries returned by validateEnvironment.
 */
export function createEnvironmentBackup(changeId, files) {
  const errors = [];
  let backupDir = null;
  let createdBackupDir = false;
  try {
    if (!Array.isArray(files) || files.length === 0) throw new TypeError('files must be a non-empty array');
    backupDir = backupDirectory(changeId);
    if (exists(backupDir)) throw new Error(`backup already exists: ${backupDir}`);
    mkdirSync(backupDir, { recursive: true });
    createdBackupDir = true;
    const manifest = [];
    const seen = new Set();
    files.forEach((entry, index) => {
      const sourcePath = resolveOriginalPath(typeof entry === 'string' ? entry : entry?.path);
      if (seen.has(sourcePath)) throw new Error(`duplicate source path: ${sourcePath}`);
      seen.add(sourcePath);
      if (entry && typeof entry === 'object' && entry.exists === false) throw new Error(`source file does not exist: ${sourcePath}`);
      const sourceStat = lstatSync(sourcePath);
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) throw new Error(`source is not a regular file: ${sourcePath}`);
      const backupName = `${String(index).padStart(4, '0')}.backup`;
      copyFileSync(sourcePath, join(backupDir, backupName));
      manifest.push({ originalPath: sourcePath, backupName });
    });
    writeFileSync(join(backupDir, 'manifest.json'), JSON.stringify({ changeId, files: manifest }, null, 2), { flag: 'wx' });
    return { ok: true, backupDir, errors };
  } catch (error) {
    errors.push(String(error?.message || error));
    if (createdBackupDir && backupDir && exists(backupDir)) {
      try { rmSync(backupDir, { recursive: true, force: true }); }
      catch (cleanupError) { errors.push(`backup cleanup failed: ${String(cleanupError?.message || cleanupError)}`); }
    }
    return { ok: false, backupDir, errors };
  }
}

/** Restore original files from a previously created environment backup. */
export function restoreEnvironment(changeId) {
  const errors = [];
  try {
    const backupDir = backupDirectory(changeId);
    const manifestPath = join(backupDir, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest.changeId !== changeId || !Array.isArray(manifest.files)) throw new Error('backup manifest is invalid or belongs to another change');
    const restored = [];
    for (const [index, entry] of manifest.files.entries()) {
      try {
        if (!entry || typeof entry.originalPath !== 'string' || typeof entry.backupName !== 'string'
          || entry.backupName !== `${String(index).padStart(4, '0')}.backup`) throw new Error('invalid backup manifest entry');
        const originalPath = resolve(entry.originalPath);
        const backupPath = resolve(backupDir, entry.backupName);
        if (!isAbsolute(originalPath) || !isWithin(backupDir, backupPath)) throw new Error('backup path escapes backup directory');
        const backupStat = lstatSync(backupPath);
        if (!backupStat.isFile() || backupStat.isSymbolicLink()) throw new Error(`backup is not a regular file: ${entry.backupName}`);
        mkdirSync(dirname(originalPath), { recursive: true });
        const tempPath = `${originalPath}.mcflow-restore-${changeId}.tmp`;
        try {
          copyFileSync(backupPath, tempPath);
          renameSync(tempPath, originalPath);
          restored.push(entry);
        } catch (error) {
          try { rmSync(tempPath, { force: true }); } catch { /* preserve restore error */ }
          throw error;
        }
      } catch (error) {
        errors.push(String(error?.message || error));
      }
    }
    return { ok: errors.length === 0 && restored.length === manifest.files.length, errors };
  } catch (error) {
    errors.push(String(error?.message || error));
    return { ok: false, errors };
  }
}