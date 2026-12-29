window.THURSDAY_SOCIAL_CONFIG = {
  apiEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/signup",
  adminAudiencesEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/audiences",
  adminJobsEndpoint:
    "https://gacse1myqa.execute-api.us-east-1.amazonaws.com/prod/admin/jobs",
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
