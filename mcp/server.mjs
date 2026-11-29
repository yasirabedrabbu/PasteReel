#!/usr/bin/env node
/**
 * PasteReel MCP bridge for Claude Desktop, Cursor, and other MCP clients.
 * No SDK required: this is the small JSON-RPC stdio transport used by MCP.
 */
import readline from 'node:readline';

const base = process.env.PASTEREEL_URL || 'http://localhost:3200';
const headers = {'content-type': 'application/json', ...(process.env.PASTEREEL_TOKEN ? {authorization: `Bearer ${process.env.PASTEREEL_TOKEN}`} : {})};
const tools = [
  {name: 'create_project', description: 'Create a PasteReel project from Remotion TSX.', inputSchema: {type: 'object', required: ['code'], properties: {name: {type: 'string'}, code: {type: 'string'}}}},
  {name: 'update_video_code', description: 'Replace the Remotion code in a project.', inputSchema: {type: 'object', required: ['projectId', 'code'], properties: {projectId: {type: 'string'}, code: {type: 'string'}}}},
  {name: 'render_video', description: 'Render a project to MP4.', inputSchema: {type: 'object', required: ['projectId'], properties: {projectId: {type: 'string'}, width: {type: 'number'}, height: {type: 'number'}, fps: {type: 'number'}, duration: {type: 'number'}}}},
  {name: 'render_status', description: 'Check render progress.', inputSchema: {type: 'object', required: ['jobId'], properties: {jobId: {type: 'string'}}}},
];

async function call(method, path, body) {
  const r = await fetch(base + path, {method, headers, ...(body ? {body: JSON.stringify(body)} : {})});
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `PasteReel returned ${r.status}`);
  return data;
}

async function tool(name, args) {
  if (name === 'create_project') return call('POST', '/api/projects', args);
  if (name === 'update_video_code') return call('PUT', `/api/projects/${args.projectId}/code`, {code: args.code});
  if (name === 'render_video') {
    const {projectId, ...options} = args;
    return call('POST', `/api/projects/${projectId}/render`, options);
  }
  if (name === 'render_status') return call('GET', `/api/jobs/${args.jobId}`);
  throw new Error(`Unknown tool: ${name}`);
}

const rl = readline.createInterface({input: process.stdin});
rl.on('line', async (line) => {
  try {
    const request = JSON.parse(line);
    let result;
    if (request.method === 'initialize') result = {protocolVersion: '2024-11-05', capabilities: {tools: {}}, serverInfo: {name: 'pastereel', version: '1.0.0'}};
    else if (request.method === 'notifications/initialized') return;
    else if (request.method === 'tools/list') result = {tools};
    else if (request.method === 'tools/call') {
      const data = await tool(request.params.name, request.params.arguments || {});
      result = {content: [{type: 'text', text: JSON.stringify(data, null, 2)}]};
    } else result = {};
    if (request.id !== undefined) process.stdout.write(JSON.stringify({jsonrpc: '2.0', id: request.id, result}) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({jsonrpc: '2.0', id: JSON.parse(line).id, error: {code: -32000, message: error.message}}) + '\n');
  }
});
