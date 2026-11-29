// mc-flow ledger panel renderer (heartbeat-refreshed).
// Usage: node render-panel.mjs [outPath]
// Reads the live mcflow.sqlite3 and writes a static HTML panel.
import { McFlowDb } from './db.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const out = resolve(process.argv[2] || resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../mcflow-panel.html'));

// db lives at <dataDir>/mcflow.sqlite3; default to the deployed one
const DB = process.env.MCFLOW_DB || 'F:/pet/Coopanion/data/home/companion/data/mcflow.sqlite3';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const badge = (st) => {
  const color = { PENDING: '#888', RUNNING: '#e6a23c', DONE: '#67c23a', REVIEW: '#409eff', FAILED: '#f56c6c', CANCELLED: '#909399', ACTIVE: '#67c23a' }[st] || '#888';
  return `<span style="background:${color};color:#fff;border-radius:4px;padding:1px 8px;font-size:12px">${esc(st || '')}</span>`;
};
const summarize = (detail) => {
  try {
    const d = JSON.parse(detail || '{}');
    const map = { project_created: '项目创建', steps_written: '写入步骤', step_updated: '步骤状态更新', note_added: '添加备注', stage_updated: '阶段更新' };
    let label = map[d.type] || d.type || '';
    if (d.type === 'steps_written') label += ` ×${d.count ?? '?'}`;
    const fields = d.fields || {};
    const bits = Object.entries(fields).slice(0, 3).map(([k, v]) => `${k}=${v}`);
    if (bits.length) label += '：' + bits.join('，');
    else if (d.note) label += '：' + String(d.note).slice(0, 60);
    return label;
  } catch { return String(detail || '').slice(0, 120); }
};

const db = new McFlowDb(DB);
try {
  const projects = db.listProjects().slice(-20).reverse();
  const pid2name = {};
  for (const p of projects) pid2name[p.project_id] = p.name || p.project_id;
  const cards = projects.map((p) => {
    const rows = db.stepsOf(p.project_id).map((s) =>
      `<tr><td>${esc(String(s.seq ?? ''))}</td><td>${esc(String(s.title || ''))}</td><td>${badge(s.status)}</td><td>${esc(String(s.agent || ''))}</td><td class="muted">${esc(String(s.task_id || ''))}</td></tr>`).join('');
    return `<div class="card"><b>${esc(String(p.name || ''))}</b> ${badge(p.status)} <span class="muted">${esc(String(p.repo || ''))} · ${esc(String(p.branch || ''))}</span><div class="muted">${esc(String(p.goal || ''))}</div>` +
      (rows ? `<table><tr><th>#</th><th>标题</th><th>状态</th><th>负责人</th><th>任务</th></tr>${rows}</table>` : '') + `</div>`;
  }).join('');
  const evRows = db.eventsOf(null, 30).map((e) =>
    `<tr><td class="muted">${esc(String(e.created_at || '').slice(11, 19))}</td><td>${esc(pid2name[e.project_id] || e.project_id || '')}</td><td>${esc(summarize(e.detail))}</td></tr>`).join('');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>mc-flow 账本面板</title><style>body{font-family:"Microsoft YaHei",sans-serif;background:#1e1e2e;color:#cdd6f4;margin:0;padding:20px}h1{font-size:20px}h2{font-size:16px;margin:24px 0 8px;color:#89b4fa}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #45475a;padding:4px 8px;text-align:left}th{background:#313244}.muted{color:#7f849c;font-size:12px}.card{background:#313244;border-radius:8px;padding:12px 16px;margin-bottom:12px}</style></head><body><h1>mc-flow 账本面板</h1><div class="muted">生成于 ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC · 心跳自动刷新</div><h2>项目（${projects.length}）</h2>${cards}<h2>最近事件（${evRows.length ? 30 : 0}）</h2><table><tr><th>时间</th><th>项目</th><th>干了啥</th></tr>${evRows}</table></body></html>`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html, 'utf-8');
  console.log(`panel written: ${projects.length} projects -> ${out}`);
} finally {
  db.close();
}
