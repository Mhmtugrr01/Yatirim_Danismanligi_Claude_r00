import { spawn } from 'node:child_process';
import path from 'node:path';

const proj = process.cwd();
const memory = path.join(proj, 'olympus_factory_memory_http.jsonl');
const env = {
  ...process.env,
  OLYMPUS_ENV: 'test',
  FACTORY_LLM: '0',
  OLYMPUS_FACTORY_MEMORY_PATH: memory
};

const child = spawn(process.execPath, ['dist/server.cjs'], {
  cwd: proj,
  env,
  stdio: ['ignore', 'pipe', 'pipe']
});

let logs = '';
child.stdout.on('data', (d) => { logs += String(d); });
child.stderr.on('data', (d) => { logs += String(d); });

const base = 'http://localhost:3000';

async function waitHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(base + '/api/health');
      if (r.ok) return true;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function kill() {
  try { child.kill('SIGTERM'); } catch {}
}

try {
  const ok = await waitHealth();
  if (!ok) {
    console.log('HEALTH_FAIL');
    console.log(logs.slice(-3000));
    kill();
    process.exit(1);
  }

  const status = await (await fetch(base + '/api/factory/status')).json();
  const before = await (await fetch(base + '/api/factory/briefing')).json();
  const run = await (
    await fetch(base + '/api/factory/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trigger: 'MANUAL', force: true, independentAudit: false })
    })
  ).json();

  console.log(
    JSON.stringify(
      {
        health: ok,
        status: status.status,
        briefingNullBeforeRun: before.briefing === null,
        runSuccess: run.success === true,
        decision: run.briefing?.decision?.action,
        scenarios: run.briefing?.scenarios?.length,
        auditCritical: run.briefing?.audit?.critical,
        llmUsed: run.briefing?.llmUsed,
        riskKillSwitch: run.briefing?.risk?.killSwitch
      },
      null,
      2
    )
  );
} finally {
  kill();
  await new Promise((r) => setTimeout(r, 800));
}
