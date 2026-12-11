export function getAccountRecoveryAction(emailAccountId: string) {
  return {
    actionUrl: `/${emailAccountId}/permissions/consent`,
    actionLabel: "Reconnect account",
  };
}
