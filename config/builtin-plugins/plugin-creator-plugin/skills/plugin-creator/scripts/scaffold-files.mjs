/** 仅生成所选组件；模板明确为待实现的源码，不宣称已经安装或验证业务能力。 */
export function scaffoldFiles(
  name,
  components,
  { description, author = "Lemon", version = "0.1.0" } = {},
) {
  const manifest = { name, version, description, author: { name: author } };
  const files = new Map();
  const rootVariable = "$" + "{LCODE_PLUGIN_ROOT}";
  files.set(
    "README.md",
    "# " +
      name +
      "\n\n" +
      description +
      "\n\nThis is a source scaffold. Implement the requested behavior and test it before reporting capability success.\nOptional LCode validation: lcode plugins validate .\n",
  );
  if (components.includes("skills")) {
    manifest.skills = "./skills";
    files.set(
      "skills/" + name + "/SKILL.md",
      [
        "---",
        "name: " + name,
        "description: |-",
        ...description.split(/\r?\n/u).map((line) => "  " + line),
        "---",
        "",
        "# " + name,
        "",
        "Read the plugin README and implement the user's requested workflow with actual inputs and observable results.",
        "",
      ].join("\n"),
    );
  }
  if (components.includes("commands")) {
    manifest.commands = "./commands";
    // /help 是当前 LCode 保留名；具名帮助命令才能在真实会话入口触达。
    files.set(
      "commands/" + name + "-help.md",
      "---\ndescription: Explain this plugin's available capabilities\n---\n\nRead the plugin README, distinguish implemented behavior from scaffolding, and explain the available usage.\n",
    );
  }
  if (components.includes("agents")) {
    manifest.agents = "./agents";
    files.set(
      "agents/" + name + ".md",
      "---\nname: " +
        name +
        "\ndescription: " +
        description.replace(/\r?\n/gu, " ") +
        "\n---\n\nUse the current task, repository instructions and available tools. Implement and verify the requested work before reporting success.\n",
    );
  }
  if (components.includes("hooks")) {
    manifest.hooks = "./hooks/hooks.json";
    files.set(
      "hooks/hooks.json",
      JSON.stringify(
        {
          hooks: {
            SessionStart: [
              {
                hooks: [
                  {
                    type: "process",
                    command: "node",
                    args: [rootVariable + "/scripts/session-start.mjs"],
                    enabled: false,
                    timeoutMs: 5000,
                  },
                ],
              },
            ],
          },
        },
        null,
        2,
      ) + "\n",
    );
    files.set(
      "scripts/session-start.mjs",
      "// Draft Hook: disabled in hooks.json until its requested behavior has been implemented and authorized.\n",
    );
  }
  if (components.includes("mcp")) {
    manifest.mcpServers = "./.mcp.json";
    files.set(
      ".mcp.json",
      JSON.stringify(
        {
          mcpServers: {
            [name]: {
              type: "stdio",
              command: "node",
              args: [rootVariable + "/scripts/mcp-server.mjs"],
            },
          },
        },
        null,
        2,
      ) + "\n",
    );
    files.set(
      "scripts/mcp-server.mjs",
      [
        'import { createInterface } from "node:readline";',
        "// Handshake scaffold only: implement and test real tools before reporting an integration.",
        "for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {",
        "  let message;",
        "  try { message = JSON.parse(line); } catch { continue; }",
        "  if (!message || typeof message !== 'object' || message.id === undefined) continue;",
        "  const version = message.params?.protocolVersion;",
        "  const result = message.method === 'initialize' && typeof version === 'string'",
        "    ? { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: " +
          JSON.stringify(name) +
          ", version: " +
          JSON.stringify(version) +
          " } }",
        "    : message.method === 'tools/list' ? { tools: [] } : message.method === 'ping' ? {} : undefined;",
        "  const reply = { jsonrpc: '2.0', id: message.id, ...(result ? { result } : { error: { code: -32601, message: 'Method not found or invalid initialization' } }) };",
        '  process.stdout.write(JSON.stringify(reply) + "\\n");',
        "}",
        "",
      ].join("\n"),
    );
  }
  for (const directory of ["scripts", "assets"])
    if (components.includes(directory)) files.set(directory + "/.gitkeep", "");
  files.set(".lcode-plugin/plugin.json", JSON.stringify(manifest, null, 2) + "\n");
  return files;
}
