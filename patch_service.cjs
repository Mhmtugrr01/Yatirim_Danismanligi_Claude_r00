const fs = require('fs');
let content = fs.readFileSync('server/backtest/backtest-service.ts', 'utf8');

const newFunc = `
export async function runKnownCasesValidation(cases: any[]): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const runId = \`kc-\${Date.now()}\`;
    const workerPath = path.resolve(process.cwd(), 'server/backtest/backtest-worker.ts');
    
    const worker = new Worker(workerPath, {
      workerData: { mode: 'KNOWN_CASES', runId, knownCases: cases },
      execArgv: ['--import', 'tsx']
    });

    worker.on('message', (message) => {
      if (message.success) resolve(message.results);
      else reject(new Error(message.error));
    });

    worker.on('error', reject);
    worker.on('exit', (code) => {
      if (code !== 0) reject(new Error(\`Worker stopped with exit code \${code}\`));
    });
  });
}
`;

content += newFunc;
fs.writeFileSync('server/backtest/backtest-service.ts', content);
