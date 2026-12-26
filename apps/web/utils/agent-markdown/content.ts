import { tiers } from "@/app/(app)/premium/config";

import { SOURCE_REPOSITORY } from "@/utils/branding";

interface AgentContentBranding {
  brandName: string;
  selfHosted: boolean;
  supportEmail: string;
}

function productOverview(
  base: string,
  { brandName, supportEmail }: AgentContentBranding,
) {
  return `# ${brandName}

${brandName} brings mail, messages, calendars, tasks, notes, contacts and AI tools into one workspace.

- Mail combines Gmail and Outlook with automations, labels, reply drafts and subscription cleanup.
- Messages groups conversations across connected networks. Contacts links profiles across sources.
- Calendar shows events across accounts. Tasks can add deadlines to a calendar. Notes and Tasks share a Markdown editor and support offline edits.
- Chat uses connected tools. Agents runs local coding sessions and scheduled prompts when the host enables them.
- Tools manages automations and AI usage. Available actions depend on provider support and account permissions.

## Getting started

- [Sign in](${base}/login)
- [Setup guide](${SOURCE_REPOSITORY}/blob/HEAD/docs/GETTING-STARTED.md)
- [Local server](${SOURCE_REPOSITORY}/blob/HEAD/LOCAL-SETUP.md)
- [Source code](${SOURCE_REPOSITORY})
${supportEmail ? `- [Support](mailto:${supportEmail})\n` : ""}`;
}

export function getHomepageMarkdown(
  origin: string,
  branding: AgentContentBranding,
) {
  const base = normalizeOrigin(origin);
  return `${productOverview(base, branding)}
[Available interfaces](${base}/llms.txt)

${getPricingMarkdown(base, branding)}`;
}

export function getPricingMarkdown(
  origin: string,
  branding: AgentContentBranding,
) {
  const base = normalizeOrigin(origin);
  const pricing = branding.selfHosted
    ? "This installation uses its own connected services. Hosting and AI provider charges depend on the services and models you choose."
    : tiers
        .map(
          (tier) => `### ${tier.name}

${tier.description}

- $${tier.price.monthly} USD per user per month with monthly billing.
- $${tier.price.annually} USD per user per month with annual billing.
${tier.features.map((feature) => `- ${feature.text}`).join("\n")}`,
        )
        .join("\n\n");
  return `## ${branding.brandName} pricing

${pricing}

[Home](${base}/) · [Interfaces](${base}/llms.txt)
`;
}

export function getLlmsTxt(
  origin: string,
  branding: AgentContentBranding,
  capabilities: { externalApiEnabled: boolean; mcpServerAvailable: boolean },
) {
  const base = normalizeOrigin(origin);
  const interfaces = [
    `- [Workspace overview](${base}/) is also available as Markdown with the \`Accept: text/markdown\` header.`,
    `- [Architecture](${SOURCE_REPOSITORY}/blob/HEAD/docs/ARCHITECTURE.md) describes the workspace, providers and background services.`,
  ];
  if (capabilities.mcpServerAvailable)
    interfaces.push(
      `- [MCP server](${base}/mcp) supports Streamable HTTP and OAuth. Discover the available tools and their input schemas with tools/list. Read, write and send permissions are scoped separately.`,
    );
  if (capabilities.externalApiEnabled)
    interfaces.push(
      `- [OpenAPI schema](${base}/openapi.json) describes the public HTTP API. Use an account-scoped API key with the required permissions.`,
    );
  return `${productOverview(base, branding)}
## Interfaces on this installation

${interfaces.join("\n")}
`;
}

export function markdownResponse(
  body: string,
  init?: { status?: number },
): Response {
  return new Response(body, {
    status: init?.status ?? 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Vary: "Accept",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}

export function getMarkdownForPath(
  pathname: string,
  origin: string,
  branding: AgentContentBranding,
): string | null {
  const path =
    pathname.endsWith("/") && pathname !== "/"
      ? pathname.slice(0, -1)
      : pathname;

  if (path === "/" || path === "") {
    return getHomepageMarkdown(origin, branding);
  }
  if (path === "/pricing") return getPricingMarkdown(origin, branding);
  return null;
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/$/, "");
}
