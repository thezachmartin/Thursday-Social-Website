"use strict";

const loginView = document.querySelector("#login-view");
const adminView = document.querySelector("#admin-view");
const loginForm = document.querySelector("#login-form");
const loginStatus = document.querySelector("#login-status");
const signOutButton = document.querySelector("#sign-out");
const refreshEstimateButton = document.querySelector("#refresh-estimate");
const syncEventButton = document.querySelector("#sync-event");
const activeCount = document.querySelector("#active-count");
const countStatus = document.querySelector("#count-status");
const messageForm = document.querySelector("#message-form");
const audienceSelect = document.querySelector("#audience");
const messageBody = document.querySelector("#message-body");
const characterCount = document.querySelector("#character-count");
const messageCharacterCount = document.querySelector("#message-character-count");
const segmentCount = document.querySelector("#segment-count");
const remainingCount = document.querySelector("#remaining-count");
const segmentProgress = document.querySelector("#segment-progress");
const segmentUsage = document.querySelector("#segment-usage");
const segmentLabel = document.querySelector("#segment-label");
const encodingBadge = document.querySelector("#encoding-badge");
const messageError = document.querySelector("#message-error");
const reviewButton = document.querySelector("#review-message");
const estimatedCost = document.querySelector("#estimated-cost");
const costSubscribers = document.querySelector("#cost-subscribers");
const costSegments = document.querySelector("#cost-segments");
const costTotalSegments = document.querySelector("#cost-total-segments");
const confirmationDialog = document.querySelector("#confirmation-dialog");
const confirmationMessage = document.querySelector("#confirmation-message");
const confirmationRecipients = document.querySelector("#confirmation-recipients");
const confirmationSegments = document.querySelector("#confirmation-segments");
const confirmationTotalSegments = document.querySelector("#confirmation-total-segments");
const confirmationCost = document.querySelector("#confirmation-cost");
const confirmationAudience = document.querySelector("#confirmation-audience");
const confirmationWarning = document.querySelector("#confirmation-warning");
const confirmSendButton = document.querySelector("#confirm-send");
const cancelSendButton = document.querySelector("#cancel-send");
const jobPanel = document.querySelector("#job-panel");
const jobSent = document.querySelector("#job-sent");
const jobFailed = document.querySelector("#job-failed");
const jobProgressTrack = document.querySelector(".job-progress-track");
const jobProgress = document.querySelector("#job-progress");
const jobProgressLabel = document.querySelector("#job-progress-label");
const jobError = document.querySelector("#job-error");
const dismissJobButton = document.querySelector("#dismiss-job");
const config = window.THURSDAY_SOCIAL_CONFIG ?? {};
const composerConfig = config.adminComposer ?? {};
const cognitoConfig = config.cognito ?? {};
const Cognito = window.AmazonCognitoIdentity;
const core = window.ThursdaySocialAdminCore;
const api = core.createAdminApi(window.fetch.bind(window), {
  audiences: config.adminAudiencesEndpoint,
  jobs: config.adminJobsEndpoint,
});
const newRetryKey = () => window.crypto.randomUUID();
let audience = audienceSelect.value;
let attemptStore = core.createAttemptStore(localStorage, newRetryKey, audience);
let currentJobStore = core.createJobStore(localStorage, audience);
const limits = {
  costPerSegment: composerConfig.costPerSegment ?? 0.012,
  maxEstimatedCostUsd: composerConfig.maxEstimatedCostUsd ?? 250,
  maxRecipients: composerConfig.maxRecipients ?? 10000,
  maxSegmentsPerRecipient: composerConfig.maxSegmentsPerRecipient ?? 10,
};
const pollIntervalMs = composerConfig.pollIntervalMs ?? 3000;
const isLocalMockPreview =
  composerConfig.mockAdminFlowOnLocalhost === true &&
  ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
const isBroadcastEnvironment = core.isAllowedBroadcastEnvironment(
  window.location,
  config.adminBroadcastHosts,
);
const canSubmitBroadcast = isBroadcastEnvironment || isLocalMockPreview;

let currentUser = null;
let currentJwt = "";
let activeSubscriberCount = null;
let currentEstimate = core.estimateBroadcast("", null, limits);
let countController = null;
let pollTimer = null;
let pollGeneration = 0;
let submissionInProgress = false;
let currentJobStatus = "";
let jobLookupFailures = 0;
const confirmationGate = core.createConfirmationGate(submitConfirmedBroadcast);
const mockJobs = new Map();
const mockAudiences = [
  { id: "main", label: "Main subscribers", requiresSync: false, count: 100 },
  { id: "santa-crawl", label: "Santa Crawl", requiresSync: true, count: 24 },
  { id: "test", label: "Test", requiresSync: false, count: 2 },
];
let audiences = new Map();
let audienceGeneration = 0;

function formatNumber(value) {
  return Number.isFinite(value) ? value.toLocaleString() : "—";
}

function formatCurrency(value) {
  return Number.isFinite(value)
    ? new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(value)
    : "—";
}

function setLoginStatus(message, state = "") {
  loginStatus.textContent = message;
  loginStatus.dataset.state = state;
}

function getUserPool() {
  if (!Cognito || !cognitoConfig.userPoolId || !cognitoConfig.userPoolClientId) {
    return null;
  }

  return new Cognito.CognitoUserPool({
    UserPoolId: cognitoConfig.userPoolId,
    ClientId: cognitoConfig.userPoolClientId,
    Storage: sessionStorage,
  });
}

const userPool = getUserPool();

function stopPolling() {
  pollGeneration += 1;
  window.clearTimeout(pollTimer);
  pollTimer = null;
}

function showLogin(message = "") {
  currentUser = null;
  currentJwt = "";
  adminView.hidden = true;
  loginView.hidden = false;
  setLoginStatus(message, message ? "error" : "");
}

function signOut(message = "") {
  stopPolling();
  cancelReview();
  countController?.abort();
  countController = null;
  (currentUser ?? userPool?.getCurrentUser())?.signOut();
  loginForm.reset();
  audienceGeneration += 1;
  audiences = new Map();
  activeSubscriberCount = null;
  activeCount.textContent = "—";
  countStatus.textContent = "";
  showLogin(message);
}

function handleApiError(error, target) {
  if (error instanceof core.AdminApiError && [401, 403].includes(error.status)) {
    signOut(error.message);
    return true;
  }

  target.textContent =
    error instanceof core.AdminApiError
      ? error.message
      : "We couldn't reach the broadcast service. Check your connection and try again.";
  return false;
}

function updateComposer() {
  currentEstimate = core.estimateBroadcast(
    messageBody.value,
    activeSubscriberCount,
    limits,
  );
  const { metrics } = currentEstimate;
  const used = metrics.capacity - metrics.remaining;

  characterCount.textContent = formatNumber(metrics.characters);
  messageCharacterCount.textContent = formatNumber(metrics.characters);
  segmentCount.textContent = formatNumber(currentEstimate.segmentsPerRecipient);
  remainingCount.textContent = metrics.isGsm ? formatNumber(metrics.remaining) : "—";
  segmentLabel.textContent = metrics.isGsm ? `Segment ${metrics.segments || 1}` : "Segment —";
  segmentProgress.style.width = `${metrics.isGsm ? used / metrics.capacity * 100 : 0}%`;
  segmentUsage.textContent = metrics.isGsm
    ? `${used} / ${metrics.capacity} septets`
    : "Unsupported GSM-7 characters";
  encodingBadge.textContent = metrics.isGsm ? "GSM-7" : "Unsupported";
  encodingBadge.dataset.encoding = metrics.isGsm ? "gsm" : "unicode";
  messageForm.dataset.invalid = String(!metrics.isGsm);
  messageForm.dataset.overLimit = String(metrics.segments > limits.maxSegmentsPerRecipient);
  messageError.textContent =
    (messageBody.value ? currentEstimate.errors[0] : null) ??
    (!canSubmitBroadcast && messageBody.value
      ? "Broadcast submission is enabled only on the configured production host."
      : "");
  reviewButton.disabled =
    !currentEstimate.isValid ||
    submissionInProgress ||
    !canSubmitBroadcast ||
    !core.canStartBroadcast(currentJobStatus);
  syncEventButton.disabled = !canSubmitBroadcast || submissionInProgress ||
    Boolean(countController) || !core.canStartBroadcast(currentJobStatus);
  costSubscribers.textContent = formatNumber(activeSubscriberCount);
  costSegments.textContent = formatNumber(currentEstimate.segmentsPerRecipient);
  costTotalSegments.textContent = formatNumber(currentEstimate.totalSegments);
  estimatedCost.textContent = formatCurrency(currentEstimate.estimatedCostUsd);
}

function invalidateCount() {
  cancelReview();
  countController?.abort();
  countController = null;
  activeSubscriberCount = null;
  activeCount.textContent = "—";
  updateComposer();
}

async function loadAudiences() {
  const generation = ++audienceGeneration;
  audiences = new Map();
  invalidateCount();
  audienceSelect.disabled = true;
  audienceSelect.replaceChildren();
  refreshEstimateButton.hidden = false;
  refreshEstimateButton.disabled = true;
  syncEventButton.hidden = true;
  countStatus.textContent = "Loading audiences…";

  try {
    const list = isLocalMockPreview ? mockAudiences : await api.listAudiences(currentJwt);
    if (generation !== audienceGeneration) return;
    audiences = new Map(list.map((item) => [item.id, item]));
    audienceSelect.replaceChildren(...list.map(({ id, label }) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = label;
      return option;
    }));
    audienceSelect.value = audiences.has("main") ? "main" : list[0].id;
    audienceSelect.disabled = false;
    selectAudience();
  } catch (error) {
    if (generation !== audienceGeneration) return;
    if (!handleApiError(error, countStatus)) {
      countStatus.textContent =
        "Broadcast audiences could not be loaded. Sending is disabled. Select Refresh to try again.";
    }
  } finally {
    if (generation === audienceGeneration) refreshEstimateButton.disabled = false;
  }
}

async function loadActiveCount(syncEvent = false) {
  const selected = audiences.get(audience);
  const requiresSync = selected?.requiresSync === true;
  if (syncEvent && (!requiresSync || syncEventButton.disabled)) return;
  invalidateCount();
  refreshEstimateButton.hidden = requiresSync;
  syncEventButton.hidden = !requiresSync;
  if (!selected) {
    countStatus.textContent = "This broadcast audience is unavailable.";
    return;
  }
  const { label } = selected;
  syncEventButton.textContent = `Sync ${label} guest list`;
  if (requiresSync && !syncEvent) {
    countStatus.textContent = `Sync the ${label} guest list before reviewing a broadcast.`;
    return;
  }
  if (isLocalMockPreview) {
    activeSubscriberCount = selected.count ?? null;
    activeCount.textContent = formatNumber(activeSubscriberCount);
    countStatus.textContent = `${label} (local preview).`;
    updateComposer();
    return;
  }

  const controller = new AbortController();
  countController = controller;
  refreshEstimateButton.disabled = true;
  syncEventButton.disabled = true;

  try {
    if (requiresSync) {
      countStatus.textContent = `Syncing the ${label} guest list…`;
      await api.syncAudience(currentJwt, audience, controller.signal);
      if (countController !== controller) return;
    }
    countStatus.textContent = `Refreshing count for ${label}…`;
    const count = await api.getActiveCount(currentJwt, {
      audience, signal: controller.signal,
    });
    if (countController !== controller) return;
    activeSubscriberCount = count;
    activeCount.textContent = formatNumber(activeSubscriberCount);
    countStatus.textContent = `Eligible recipients for ${label}.`;
  } catch (error) {
    if (countController !== controller || error.name === "AbortError") return;
    if (error.status === 404) countStatus.textContent = `${label} is unavailable.`;
    else handleApiError(error, countStatus);
  } finally {
    if (countController === controller) {
      countController = null;
      refreshEstimateButton.disabled = false;
      updateComposer();
    }
  }
}

function showAdmin(user, jwt) {
  currentUser = user;
  currentJwt = jwt;
  loginView.hidden = true;
  adminView.hidden = false;
  if (isLocalMockPreview) {
    confirmationWarning.textContent =
      "Local preview only. Sending simulates broadcast progress without contacting the production backend.";
    confirmationWarning.classList.add("preview-warning");
    if (!mockJobs.has("main")) mockJobs.set("main", {
      jobId: "local-preview",
      status: "completed",
      totalRecipients: 100,
      queued: 0,
      sent: 98,
      failed: 2,
      remaining: 0,
    });
  }
  loadAudiences();
}

function cancelReview() {
  confirmationGate.cancel();
  if (confirmationDialog.open) confirmationDialog.close();
}

function selectAudience() {
  if (submissionInProgress) {
    audienceSelect.value = audience;
    return;
  }
  audience = audienceSelect.value;
  attemptStore = core.createAttemptStore(localStorage, newRetryKey, audience);
  currentJobStore = core.createJobStore(localStorage, audience);
  stopPolling();
  currentJobStatus = "";
  jobLookupFailures = 0;
  jobPanel.hidden = true;
  jobError.textContent = "";
  loadActiveCount();
  if (!audiences.has(audience)) return;
  if (isLocalMockPreview) {
    if (mockJobs.get(audience)) renderJob(mockJobs.get(audience));
  } else {
    restoreCurrentJob();
  }
}

function completeAuthentication(user, session) {
  try {
    const { jwt } = core.getAdminSession(session);
    loginForm.reset();
    setLoginStatus("");
    showAdmin(user, jwt);
  } catch (error) {
    user?.signOut();
    showLogin(error.message);
  }
}

function openConfirmation() {
  if (!canSubmitBroadcast) {
    messageError.textContent =
      "Broadcast submission is enabled only on the configured production host.";
    return;
  }

  if (!core.canStartBroadcast(currentJobStatus)) {
    return;
  }

  currentEstimate = core.estimateBroadcast(
    messageBody.value,
    activeSubscriberCount,
    limits,
  );
  if (!currentEstimate.isValid) {
    updateComposer();
    return;
  }

  confirmationMessage.textContent = messageBody.value;
  confirmationRecipients.textContent = formatNumber(currentEstimate.recipients);
  confirmationSegments.textContent = formatNumber(
    currentEstimate.segmentsPerRecipient,
  );
  confirmationTotalSegments.textContent = formatNumber(
    currentEstimate.totalSegments,
  );
  confirmationCost.textContent = formatCurrency(
    currentEstimate.estimatedCostUsd,
  );
  const { label } = audiences.get(audience);
  confirmationAudience.textContent = label;
  confirmSendButton.textContent = `Send to ${label}`;
  confirmationGate.review(messageBody.value, currentEstimate, audience);
  confirmationDialog.showModal();
}

function saveCurrentJob(id) {
  currentJobStore.save(id);
}

function clearCurrentJob() {
  currentJobStore.clear();
  currentJobStatus = "";
  jobLookupFailures = 0;
}

function renderJob(job) {
  const percentage = core.getProgressPercentage(job);
  const isComplete = job.status === "completed" && percentage === 100;
  const isTerminal = core.TERMINAL_JOB_STATUSES.has(job.status);
  currentJobStatus = job.status;
  jobLookupFailures = 0;
  jobPanel.hidden = false;
  jobPanel.dataset.state = isComplete
    ? "complete"
    : isTerminal
      ? "failed"
      : "loading";
  jobSent.textContent = formatNumber(job.sent);
  jobFailed.textContent = formatNumber(job.failed);
  jobProgress.style.width = `${percentage}%`;
  jobProgressTrack.setAttribute("aria-valuenow", String(Math.round(percentage)));
  jobProgressLabel.textContent = `${Math.round(percentage)}%`;
  dismissJobButton.hidden = !isComplete;
  updateComposer();
}

function runLocalMockBroadcast(totalRecipients) {
  const steps = [
    { status: "queued", sent: 0, failed: 0, remaining: totalRecipients },
    {
      status: "sending",
      sent: Math.floor(totalRecipients * 0.4),
      failed: 0,
      remaining: totalRecipients - Math.floor(totalRecipients * 0.4),
    },
    {
      status: "sending",
      sent: Math.max(0, totalRecipients - 3),
      failed: 1,
      remaining: Math.min(2, totalRecipients),
    },
    {
      status: "completed",
      sent: Math.max(0, totalRecipients - 1),
      failed: Math.min(1, totalRecipients),
      remaining: 0,
    },
  ];
  const target = audience;
  let stepIndex = 0;

  function advance() {
    const step = steps[stepIndex];
    const job = {
      jobId: "local-preview",
      totalRecipients,
      queued: step.remaining,
      ...step,
    };
    mockJobs.set(target, job);
    if (audience === target && !adminView.hidden) renderJob(job);
    stepIndex += 1;
    if (stepIndex < steps.length) {
      window.setTimeout(advance, 1200);
    }
  }

  advance();
}

async function pollJob(id, generation = ++pollGeneration) {
  try {
    const job = await api.getJob(currentJwt, id);
    if (generation !== pollGeneration) return;

    jobError.textContent = "";
    renderJob(job);
    if (!core.TERMINAL_JOB_STATUSES.has(job.status)) {
      pollTimer = window.setTimeout(() => pollJob(id, generation), pollIntervalMs);
    }
  } catch (error) {
    if (generation !== pollGeneration) return;
    if (handleApiError(error, jobError)) return;

    if (error instanceof core.AdminApiError && error.status === 404) {
      jobLookupFailures += 1;
      if (jobLookupFailures >= 3) {
        jobError.textContent =
          "The job could not be found after several attempts.";
        return;
      }
    }

    pollTimer = window.setTimeout(() => pollJob(id, generation), pollIntervalMs);
  }
}

function restoreCurrentJob() {
  const storedJobId = currentJobStore.get();
  if (storedJobId) {
    currentJobStatus = "restoring";
    jobPanel.hidden = false;
    jobPanel.dataset.state = "loading";
    jobSent.textContent = "—";
    jobFailed.textContent = "—";
    jobProgress.style.width = "0%";
    jobProgressTrack.setAttribute("aria-valuenow", "0");
    jobProgressLabel.textContent = "Loading…";
    dismissJobButton.hidden = true;
    pollJob(storedJobId);
    updateComposer();
  }
}

async function submitConfirmedBroadcast(confirmed) {
  if (submissionInProgress || !confirmationDialog.open || confirmed.audience !== audience ||
      confirmed.message !== messageBody.value || confirmed.estimate.recipients !== activeSubscriberCount ||
      !currentEstimate.isValid || !core.canStartBroadcast(currentJobStatus)) return;

  submissionInProgress = true;
  audienceSelect.disabled = true;
  confirmSendButton.disabled = true;
  cancelSendButton.disabled = true;
  reviewButton.disabled = true;
  jobError.textContent = "";

  if (currentJobStore.get()) {
    stopPolling();
    clearCurrentJob();
    attemptStore.clear();
    jobPanel.hidden = true;
  }

  const attempt = attemptStore.beginConfirmedAttempt(confirmed.message);
  let submissionError;

  try {
    if (isLocalMockPreview) {
      confirmationDialog.close();
      attemptStore.clear();
      runLocalMockBroadcast(currentEstimate.recipients);
      return;
    }

    const result = await api.submitBroadcast(
      currentJwt,
      attempt.message,
      attempt.idempotencyKey,
      confirmed.audience,
    );
    if (!result?.jobId) {
      throw new core.AdminApiError("The service returned an invalid job.", 200);
    }

    stopPolling();
    clearCurrentJob();
    saveCurrentJob(result.jobId);
    confirmationDialog.close();
    renderJob({
      jobId: result.jobId,
      status: result.status,
      totalRecipients: result.estimate?.recipients ?? 0,
      queued: 0,
      sent: 0,
      failed: 0,
      remaining: result.estimate?.recipients ?? 0,
    });
    pollJob(result.jobId);
  } catch (error) {
    confirmationDialog.close();
    if (
      error instanceof core.AdminApiError &&
      error.status === 409 &&
      error.code === "broadcast_failed"
    ) {
      attemptStore.clear();
    }
    submissionError = error;
  } finally {
    submissionInProgress = false;
    audienceSelect.disabled = false;
    confirmSendButton.disabled = false;
    cancelSendButton.disabled = false;
    if (audiences.get(confirmed.audience)?.requiresSync) loadActiveCount();
    else updateComposer();
    if (submissionError) handleApiError(submissionError, messageError);
  }
}

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!loginForm.reportValidity()) return;

  if (isLocalMockPreview) {
    loginForm.reset();
    setLoginStatus("");
    showAdmin(null, "");
    return;
  }

  if (!userPool) {
    setLoginStatus("The authentication service is unavailable.", "error");
    return;
  }

  const formData = new FormData(loginForm);
  const username = formData.get("email").trim();
  const submitButton = loginForm.querySelector("button[type='submit']");
  const user = new Cognito.CognitoUser({
    Username: username,
    Pool: userPool,
    Storage: sessionStorage,
  });
  const authenticationDetails = new Cognito.AuthenticationDetails({
    Username: username,
    Password: formData.get("password"),
  });

  user.setAuthenticationFlowType("USER_SRP_AUTH");
  submitButton.disabled = true;
  setLoginStatus("Signing in…");
  user.authenticateUser(authenticationDetails, {
    onSuccess(session) {
      submitButton.disabled = false;
      completeAuthentication(user, session);
    },
    onFailure(error) {
      submitButton.disabled = false;
      const invalidCredentials = [
        "NotAuthorizedException",
        "UserNotFoundException",
      ].includes(error?.code ?? error?.name);
      setLoginStatus(
        invalidCredentials
          ? "The email or password is incorrect."
          : "The authentication service is unavailable. Please try again.",
        "error",
      );
    },
    newPasswordRequired() {
      submitButton.disabled = false;
      user.signOut();
      setLoginStatus(
        "This account requires an administrator password update before sign-in.",
        "error",
      );
    },
  });
});

messageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  openConfirmation();
});
messageBody.addEventListener("input", () => {
  attemptStore.messageEdited(messageBody.value);
  updateComposer();
});
audienceSelect.addEventListener("change", selectAudience);
refreshEstimateButton.addEventListener("click", () =>
  audiences.size ? loadActiveCount() : loadAudiences());
syncEventButton.addEventListener("click", () => loadActiveCount(true));
confirmSendButton.addEventListener("click", () => confirmationGate.confirm());
cancelSendButton.addEventListener("click", cancelReview);
confirmationDialog.addEventListener("cancel", (event) => {
  if (submissionInProgress) event.preventDefault();
  else confirmationGate.cancel();
});
signOutButton.addEventListener("click", () => signOut());
dismissJobButton.addEventListener("click", () => {
  stopPolling();
  clearCurrentJob();
  if (isLocalMockPreview) mockJobs.set(audience, null);
  attemptStore.clear();
  jobPanel.hidden = true;
  updateComposer();
});

updateComposer();

if (!isLocalMockPreview && userPool) {
  const storedUser = userPool.getCurrentUser();
  if (storedUser) {
    storedUser.getSession((error, session) => {
      if (error) {
        storedUser.signOut();
        showLogin();
        return;
      }
      completeAuthentication(storedUser, session);
    });
  }
}
