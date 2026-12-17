const fs = require('fs');
let code = fs.readFileSync('server/agents/orchestrator.ts', 'utf8');

const targetCheckCode = `
  const maxPotential = Math.max(targets.t1.percentage || 0, targets.t2.percentage || 0, targets.t3.percentage || 0);
  if (maxPotential < 10.0) {
    return {
      passed: false,
      rejectionReason: \`REJECTED: Potansiyel getiri (% \${maxPotential.toFixed(2)}) minimum %10 eşiğinin altında.\`,
      stageDropped: 'LOW_POTENTIAL_RETURN'
    };
  }
`;

// Insert the target check after targets calculation and late entry logic
if (code.includes('// Programmatic consistency check 2: Late Entry (Missed Train) Logic')) {
  // Let's find a safe spot after targets are finalized.
  const splitPoint = code.indexOf('// Programmatic consistency check 2: Late Entry (Missed Train) Logic');
  code = code.substring(0, splitPoint) + targetCheckCode + '\n  ' + code.substring(splitPoint);
  fs.writeFileSync('server/agents/orchestrator.ts', code);
  console.log('Orchestrator patched to reject <10% returns before qualification.');
} else {
  console.log('Orchestrator patch failed.');
}
