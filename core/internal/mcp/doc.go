// Package mcp reads the MCP servers of Claude Code and Codex, converts one agent's definition into the other's, and
// projects both for the shell with every secret masked (docs/internals/mcp.md). It starts and contacts no server.
//
// An Entry holds the raw definition, secrets included, for the writes of internal/mutate. Only the types of rows.go and definition.go
// leave the core.
package mcp
