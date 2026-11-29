# AI connections

PasteReel supports two different AI modes.

## Website Copilot

The browser Copilot calls an OpenAI-compatible chat endpoint. Configure:

```powershell
$env:OPENAI_API_KEY="..."
$env:OPENAI_MODEL="gpt-4o-mini"
npm start
```

## Claude/GPT agent

The MCP bridge lets Claude Desktop or Cursor control PasteReel:

```json
{
  "mcpServers": {
    "pastereel": {
      "command": "node",
      "args": ["C:/path/to/PasteReel/mcp/server.mjs"]
    }
  }
}
```

The agent can create projects, update code, render, and read status.

## OAuth

Global website OAuth requires provider-approved OAuth client credentials.
Users must never paste provider passwords into PasteReel. Configure client
IDs, client secrets, authorization URLs, token URLs, and a public callback URL
on the server before enabling provider buttons.
