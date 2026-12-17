import { test } from 'node:test';
import assert from 'node:assert';
import { evaluate } from '../fabrika/tools/workspace-guard.fixed.mjs';

// The guard is a Windows PowerShell hook and these cases use Windows path
// semantics; on Linux (the PIOS build box) they are skipped visibly, not deleted.
test('guard false positives', { skip: process.platform !== 'win32' && 'Windows-only path semantics' }, () => {
  const ROOTS = ['C:/Users/mehmet.ugur.EKOS/AI-Workspace'];
  const opts = { writeRoots: ROOTS, protectedRead: [] };
  const ps = (command) => evaluate({ tool_name: 'PowerShell', tool_input: { command } }, opts);

  // False positive 1: URL parsed as a drive path.
  assert.equal(ps('Invoke-RestMethod https://github.com/Mhmtugrr01/repo').decision, 'allow');

  // False positive 2: -replace with HTML/XML tags parsed as a redirect.
  assert.equal(ps("$t = $x -replace '<[^>]+>', ''").decision, 'allow');

  // False positive 3: read-only Get-Content with an external path.
  assert.equal(ps('Get-Content "C:\\Windows\\win.ini"').decision, 'allow');

  // False positive 4: Copy-Item source is outside, destination is inside.
  assert.equal(
    ps('Copy-Item "C:\\Users\\mehmet.ugur.EKOS\\Desktop\\r03.zip" "C:\\Users\\mehmet.ugur.EKOS\\AI-Workspace\\r03.zip"').decision,
    'allow'
  );

  // Read-only git must not be treated as a write.
  assert.equal(ps('git ls-remote origin').decision, 'allow');
  assert.equal(ps('git status --short').decision, 'allow');

  // Real writes outside the workspace must still be denied.
  assert.equal(ps('Set-Content "C:\\Windows\\x.txt" "y"').decision, 'deny');
  assert.equal(ps('Remove-Item "C:\\Windows\\x.txt" -Force').decision, 'deny');
  assert.equal(
    evaluate({ tool_name: 'Write', tool_input: { file_path: 'C:/Windows/x.txt' } }, opts).decision,
    'deny'
  );
  assert.equal(
    evaluate({ tool_name: 'Write', tool_input: { file_path: 'C:/Users/mehmet.ugur.EKOS/AI-Workspace/x.txt' } }, opts).decision,
    'allow'
  );

  console.log('✅ GUARD FALSE-POSITIVE TESTS PASSED (10/10)');
});
