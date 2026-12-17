#!/usr/bin/env node
/**
 * WORKSPACE-GUARD (fixed)
 *
 * Fixes these false positives in .claude/hooks/workspace-guard.mjs:
 *  1. `https://...` was parsed as a drive path `s://...` and treated as a write target.
 *  2. `-replace '<[^>]+>', ''` was parsed as a `>` redirection.
 *  3. `git ...` and `install` in any command forced every path through the write check,
 *     blocking read-only git and read-only commands containing `git`.
 *  4. Copy-Item source (read) outside the workspace was treated as a write target.
 *
 * The guard still denies writes outside WRITE_ROOTS and protected reads.
 * It also allows the declared code boundary: fabrika/tools, tests, spec.
 */
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..', '..');
const DEFAULT_WORKSPACE = path.resolve(
  process.env.FACTORY_WORKSPACE || 'C:/Users/mehmet.ugur.EKOS/AI-Workspace'
);

export const DEFAULT_WRITE_ROOTS = [
  DEFAULT_WORKSPACE,
  path.join(DEFAULT_ROOT, 'fabrika'),
  path.join(DEFAULT_ROOT, 'tests'),
  path.join(DEFAULT_ROOT, 'spec')
];

const DEFAULT_READ_DENY = [
  '~/.ssh', '~/.aws', '~/.gnupg', '~/.azure', '~/.kube',
  '~/AppData/Local/Google/Chrome/User Data',
  '~/AppData/Local/Microsoft/Edge/User Data',
  '~/AppData/Roaming/Mozilla/Firefox',
  '~/AppData/Local/BraveSoftware',
  '~/AppData/Roaming/claude-code-router',
  '~/.config/nvd-claude-proxy', '~/.config/nim-proxy', '~/.fcc', '~/.codex/auth.json',
  'Z:/', 'Z:\\', '//Ekosfilesrv', '\\\\Ekosfilesrv'
].map((p) => path.resolve(p.replace(/^~(?=$|[\\/])/, os.homedir())));

const norm = (p) => path.resolve(p).toLowerCase();
const under = (child, root) => {
  const c = norm(child);
  const r = norm(root);
  return c === r || c.startsWith(r + path.sep) || c.startsWith(r + '/');
};
const isUrl = (s) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s);

export function stripQuoted(cmd) {
  return String(cmd)
    .replace(/`[^`]*`/g, '')
    .replace(/'(?:[^']|'')*'/g, '')
    .replace(/"(?:[^"]|"")*"/g, '');
}

export function extractPaths(cmd) {
  const text = String(cmd);
  const paths = [];

  for (const m of text.matchAll(/[A-Za-z]:[\\/][^"'\s|&;<>]+/g)) {
    if (!isUrl(m[0])) paths.push(m[0]);
  }
  for (const m of text.matchAll(/\\\\[^\\\s"']+\\[^\s"']*/g)) {
    paths.push(m[0]);
  }
  for (const m of text.matchAll(/"([^"]+)"|'([^']+)'/g)) {
    const v = m[1] || m[2];
    if (/^[A-Za-z]:[\\/]/.test(v) || v.startsWith('\\\\')) paths.push(v);
  }
  return [...new Set(paths)];
}

export function writeTargets(cmd, paths) {
  const text = String(cmd);
  const targets = [];
  const clean = (s) => String(s).replace(/^["']|["']$/g, '');

  const dest =
    text.match(/-Destination\s+("[^"]+"|'[^']+'|\S+)/i) ||
    text.match(/-(?:Path|LiteralPath|FilePath|OutFile)\s+("[^"]+"|'[^']+'|\S+)/i);
  if (dest) targets.push(clean(dest[1]));

  if (/\b(Copy-Item|Move-Item|cp|mv|robocopy)\b/i.test(text) && targets.length === 0 && paths.length > 0) {
    targets.push(paths[paths.length - 1]); // destination is last; source is read-only
  }

  if (
    /\b(Remove-Item|New-Item|Set-Content|Add-Content|Out-File|mkdir|touch|tee)\b/i.test(text) &&
    targets.length === 0
  ) {
    targets.push(...paths);
  }

  if (
    /\b(WriteAllText|WriteAllLines|writeFileSync|appendFileSync|createWriteStream)\b/.test(text) &&
    targets.length === 0 &&
    paths.length > 0
  ) {
    targets.push(paths[0]);
  }

  // Redirection targets. Quoted strings are stripped first so `-replace '<[^>]+>'`
  // is not mistaken for a `>` redirect; if the target itself was quoted, use paths.
  const unquoted = stripQuoted(text);
  const redirect = /(?:^|[^0-9&])>{1,2}\s*("[^"]+"|'[^']+'|\S+)/g;
  const redirectTargets = [];
  for (const m of unquoted.matchAll(redirect)) redirectTargets.push(clean(m[1]));
  if (redirectTargets.length > 0) targets.push(...redirectTargets);
  else if (/(?:^|[^0-9&])>{1,2}\s*/.test(unquoted) && paths.length > 0) targets.push(...paths);

  return [...new Set(targets)];
}

export function evaluate(event, options = {}) {
  const tool = event?.tool_name || '';
  const input = event?.tool_input || {};
  const file = input.file_path || input.notebook_path || '';
  const writeRoots = options.writeRoots || DEFAULT_WRITE_ROOTS;
  const readDeny = options.protectedRead || DEFAULT_READ_DENY;
  const insideWrite = (p) => writeRoots.some((r) => under(p, r));
  const protectedRead = (p) => readDeny.some((r) => under(p, r));
  const allow = (reason = 'allowed') => ({ decision: 'allow', reason });
  const deny = (reason) => ({ decision: 'deny', reason });

  if (tool === 'Read') {
    if (file && protectedRead(file)) return deny(`workspace-guard: korumali okuma reddedildi (${file})`);
    return allow('read-only');
  }

  if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = String(input.command || '');
    const paths = extractPaths(cmd);
    for (const p of paths) {
      if (protectedRead(p)) return deny(`workspace-guard: korumali yol reddedildi (${p})`);
    }

    const unquoted = stripQuoted(cmd);
    const hasRedirect = /(?:^|[^0-9&])>{1,2}\s*[^\s&]/.test(unquoted);
    const writeIntent =
      /\b(Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Copy-Item|Move-Item|Rename-Item|rm|del|cp|mv|mkdir|touch|tee|writeFile|appendFile|createWriteStream|writeFileSync|rmSync|unlinkSync|copyFileSync|renameSync|mkdirSync)\b/i.test(cmd) ||
      hasRedirect;

    if (!writeIntent) return allow('read-only command');

    const targets = writeTargets(cmd, paths);
    const bad = targets.filter((p) => !insideWrite(p));
    if (bad.length > 0) {
      return deny(`workspace-guard: yazma hedefi workspace disinda (${bad.join(', ')})`);
    }
    return allow('write inside workspace');
  }

  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    if (file && !insideWrite(file)) {
      return deny(`workspace-guard: yazma hedefi workspace disinda (${file})`);
    }
    return allow('write inside workspace');
  }

  return allow('unmanaged tool');
}

function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => { raw += chunk; });
  process.stdin.on('end', () => {
    let event;
    try { event = JSON.parse(raw); } catch { process.exit(0); }
    const decision = evaluate(event);
    if (decision.decision === 'deny') {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: decision.reason
        }
      }));
    }
    process.exit(0);
  });
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) main();
