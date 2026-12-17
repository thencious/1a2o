export function assistantAccount(filingPrompt: string | null = null) {
  return {
    id: "email-account-1",
    email: "user@test.com",
    timezone: "America/Los_Angeles",
    about: "Keep replies concise.",
    multiRuleSelectionEnabled: false,
    meetingBriefingsEnabled: true,
    meetingBriefingsMinutesBefore: 240,
    meetingBriefsSendEmail: true,
    filingEnabled: false,
    filingPrompt,
    writingStyle: "Friendly",
    signature: "Best,\nUser",
    includeReferralSignature: false,
    followUpAwaitingReplyDays: 3,
    followUpNeedsReplyDays: 2,
    followUpAutoDraftEnabled: true,
  };
}
