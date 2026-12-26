export const TOKEN_POLICY = {
  accessTtlSeconds: 15 * 60,
  refreshSessionTtlSeconds: 30 * 24 * 60 * 60,
  authCodeTtlSeconds: 60,
  deviceCodeTtlSeconds: 10 * 60,
  devicePollIntervalSeconds: 5,
  patDefaultTtlDays: 30,
  patMaxTtlDays: 365,
  securityEventRetentionDays: 90,
  maxAuthBodyBytes: 8 * 1024,
  maxLabelLength: 80,
} as const;

export const TOKEN_PREFIX = {
  access: "dma_",
  refresh: "dmr_",
  authCode: "dmc_",
  deviceCode: "dmd_",
  pat: "dmp_",
} as const;

export const DEVELOPER_SCOPES = [
  "profile:read",
  "workspaces:read",
  "contracts:read",
  "contracts:write",
  "comparisons:read",
  "comparisons:write",
  "reports:read",
  "reports:write",
  "reviews:read",
  "reviews:write",
  "monitors:read",
  "monitors:write",
] as const;

export type DeveloperScope = (typeof DEVELOPER_SCOPES)[number];

export const SCOPE_DESCRIPTIONS: Record<DeveloperScope, string> = {
  "profile:read": "Read your account email, name, and active plan summary",
  "workspaces:read": "List workspaces you own or collaborate on",
  "contracts:read": "Read saved contract snapshots and baselines",
  "contracts:write": "Upload or update contract snapshots and baselines",
  "comparisons:read": "Read saved contract comparisons and diffs",
  "comparisons:write": "Run and save cloud contract comparisons",
  "reports:read": "Read compatibility reports",
  "reports:write": "Export or share compatibility reports",
  "reviews:read": "View workspace review activity and comments",
  "reviews:write": "Submit review comments and approvals",
  "monitors:read": "View API monitor status and incidents",
  "monitors:write": "Manage API monitors and alert channels",
};

export const DEFAULT_INTERACTIVE_SCOPES: readonly DeveloperScope[] = [
  "profile:read",
  "workspaces:read",
  "contracts:read",
  "comparisons:read",
  "comparisons:write",
  "reports:read",
  "reviews:read",
  "monitors:read",
];

export const DEVELOPER_CLIENTS = {
  cli: { kind: "cli", name: "DriftMap CLI" },
  vscode: { kind: "vscode", name: "DriftMap for Visual Studio Code" },
} as const;

export type DeveloperClientKind = keyof typeof DEVELOPER_CLIENTS;

export const VSCODE_CALLBACK_URI = "vscode://driftmap.driftmap/auth-callback";
