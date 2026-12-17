const http = require('http');

const data = JSON.stringify({
  cases: [
    { symbol: 'NVDA', expected_direction: 'LONG', expected_signal_window_start: new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0], user_note: 'test' },
    { symbol: 'BTCUSDT', expected_direction: 'NONE', expected_signal_window_start: new Date(Date.now() - 15 * 86400000).toISOString().split('T')[0], user_note: 'test 2' }
  ]
});

const req = http.request({
  hostname: 'localhost',
  port: 3000,
  path: '/api/backtest/known-cases',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length
  }
}, (res) => {
  let body = '';
  res.on('data', d => body += d);
  res.on('end', () => console.log(body));
});

req.on('error', console.error);
req.write(data);
req.end();
