# About "MCP connection"

**Google AI Studio's Build mode cannot connect to MCP servers.** There is no place in the build chat to add one, so
this kit does not depend on any. Instead of live tools, everything the model would have fetched is delivered as files
it can read: the design tokens, tested reference code, the app map, the feature spec and the copy guide.

If you later work on WOLI OS in a tool that does support MCP (Claude Code, Gemini CLI, Cursor and similar), the optional
`mcp.json` here adds one server that is actually useful for this project:

- **context7**: looks up current documentation for the libraries in your stack (Tailwind v4, `motion`, Dexie, Vite) so
  the model does not rely on memory for API details. It runs locally with `npx`; no account needed for basic use.

I checked that the package exists on npm. I did not run it inside AI Studio because it cannot be used there.
Copy the file to `.mcp.json` in your project root (Claude Code) or into your tool's MCP settings.
