const fs = require('fs');
let content = fs.readFileSync('server.ts', 'utf8');

const importStr = "import { startBacktest, getBacktestRuns, getBacktestTrades, clearAllBacktestData } from './server/backtest/backtest-service';";
const newImportStr = "import { startBacktest, getBacktestRuns, getBacktestTrades, clearAllBacktestData, runKnownCasesValidation } from './server/backtest/backtest-service';";
content = content.replace(importStr, newImportStr);

const endpoint = `
  app.post('/api/backtest/known-cases', async (req, res) => {
    try {
      const { cases } = req.body;
      const result = await runKnownCasesValidation(cases);
      res.json({ success: true, results: result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
`;

content = content.replace("app.post('/api/backtest/trigger'", endpoint + "\n  app.post('/api/backtest/trigger'");
fs.writeFileSync('server.ts', content);
