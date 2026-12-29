window.THURSDAY_SOCIAL_CONFIG = {
  apiEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/signup",
  activeCountEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/active-count",
  sendMessagesEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/sendMessages",
  testActiveCountEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/test/active-count",
  testSendMessagesEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/test/sendMessages",
  adminJobsEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/jobs",
  adminEventsEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/events",
  adminBroadcastHosts: ["www.thursdaysocialclub.com", "thezachmartin.github.io"],
  adminComposer: {
    costPerSegment: 0.012,
    maxEstimatedCostUsd: 250,
    maxRecipients: 10000,
    maxSegmentsPerRecipient: 10,
    pollIntervalMs: 3000,
    mockAdminFlowOnLocalhost: true,
  },
  cognito: {
    region: "us-east-1",
    userPoolId: "us-east-1_MgIIQ8dKB",
    userPoolClientId: "7g5h92qh2k10tv7edrnsqlk50n",
  },
};
