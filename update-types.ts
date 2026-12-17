import fs from 'fs';

let content = fs.readFileSync('server/types.ts', 'utf-8');

const targetStr = `export interface TechnicalIndicators {`;

const replacement = `export interface TechnicalIndicators {
  operativeBOS?: {
    detected: boolean;
    direction?: 'LONG' | 'SHORT';
    level?: number;
    operativeLine?: any;
  };`;

content = content.replace(targetStr, replacement);
fs.writeFileSync('server/types.ts', content);
